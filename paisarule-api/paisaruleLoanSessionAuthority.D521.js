"use strict";

// PAISARULE D521 - TASK H
// Internal Loan session authority.
// Existing Customer eligibility SQL is preserved exactly.
//
// This module must run after signed gateway admission.
// It does not register HTTP routes or enable a release.

const {
    createHash
}=require("node:crypto");

const SESSION_LOOKUP_SQL=`
WITH db_clock AS MATERIALIZED (
  SELECT clock_timestamp() AS server_now
)
SELECT
  s.owner_id,
  s.branch_id,
  b.business_id,
  p.owner_name,
  p.business_name,
  s.created_at AS login_at,
  s.revoked_at,
  s.expires_at,
  t.server_now AS database_now
FROM public.paisarule_owner_sessions s

JOIN public.paisarule_owner_credentials c
  ON c.registration_intent_id=s.owner_id

JOIN public.paisarule_registration_applications a
  ON a.registration_intent_id=c.registration_intent_id
 AND a.branch_id=s.branch_id

JOIN public.paisarule_registration_application_profiles p
  ON p.registration_intent_id=c.registration_intent_id

JOIN public.paisarule_owner_username_reservations u
  ON u.registration_intent_id=c.registration_intent_id
 AND u.username=p.username

JOIN public.paisarule_businesses b
  ON b.registration_intent_id=c.registration_intent_id
 AND b.business_id=a.business_id

JOIN public.paisarule_branches br
  ON br.registration_intent_id=c.registration_intent_id
 AND br.branch_id=a.branch_id
 AND br.business_id=b.business_id

CROSS JOIN db_clock t

WHERE s.token_digest=$1
  AND s.revoked_at IS NULL
  AND s.expires_at > t.server_now
  AND a.approval_status IN ('APPROVED','SELF_REGISTERED')
  AND u.reservation_status='ACTIVE'
  AND b.access_status='ACTIVE'
  AND br.access_status='ACTIVE'
`;

const {
    runWithCustomerRequest,
    createTransactionWriteGuard
}=require("./paisaruleCustomerTransactionGuard.D521.js");

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const OPERATIONS=new Set([
    "COLLECTION_QUOTE",
    "COLLECTION_SAVE",
    "COLLECTION_LIST",
    "COLLECTION_RECOVER",
    "COLLECTION_DISCOVER",
    "COLLECTION_PREPARE",
    "COLLECTION_CANCEL",
    "COLLECTION_ACKNOWLEDGE",
    "CREATE",
    "SAVE", "REMOVE_DOCUMENT", "REJECT_DRAFT",
    "GET",
    "LIST_UNFINISHED", "LIST_REJECTED", "FINAL_COMMIT", "RECOVER_FINAL", "LIST_CUSTOMER_LOANS", "GET_LOAN_DETAILS","LIST_BRANCH_LOANS","LIST_COMMITTED_CONFIRMATIONS"
]);

const WRITE_OPERATIONS=new Set([
    "COLLECTION_SAVE",
    "COLLECTION_PREPARE",
    "COLLECTION_CANCEL",
    "COLLECTION_ACKNOWLEDGE",
    "CREATE",
    "SAVE", "REMOVE_DOCUMENT", "REJECT_DRAFT", "FINAL_COMMIT"
]);

function fail(code){

    const error=new Error(code);
    error.code=code;

    throw error;
}

function validScope(scope){

    return Boolean(
        scope &&
        [scope.ownerId,
         scope.businessId,
         scope.branchId].every(
            v=>typeof v==="string" &&
               UUID.test(v)
        )
    );
}

function sameScope(a,b){

    return validScope(a) &&
        validScope(b) &&
        a.ownerId===b.ownerId &&
        a.businessId===b.businessId &&
        a.branchId===b.branchId;
}

function createLoanSessionAuthority(options){

    if(
        !options ||
        typeof options.assertDatabaseIdentity
            !=="function" ||
        typeof options.authorizeOperation
            !=="function"
    ){

        fail(
            "LOAN_SESSION_DEPENDENCIES_REQUIRED"
        );
    }

    const {
        assertDatabaseIdentity,
        authorizeOperation
    }=options;

    async function authenticateTransaction(
        client,
        authorization,
        operation,
        expectedScope
    ){

        if(typeof client?.query!=="function"){

            fail(
                "LOAN_TRANSACTION_CLIENT_REQUIRED"
            );
        }

        if(!OPERATIONS.has(operation)){

            fail(
                "INVALID_LOAN_AUTH_OPERATION"
            );
        }

        const match=
            typeof authorization==="string"
                ? /^Bearer ([a-f0-9]{64})$/
                    .exec(authorization)
                : null;

        if(!match){

            fail("LOAN_SESSION_REQUIRED");
        }

        const identity=
            await assertDatabaseIdentity(client);

        if(
            identity!==true &&
            identity!==undefined
        ){

            fail(
                "LOAN_DATABASE_IDENTITY_DENIED"
            );
        }

        const digest=createHash("sha256")
            .update(match[1],"utf8")
            .digest("hex");

        // Serialize writes against session revocation.
        // This lock is retained until COMMIT or ROLLBACK.
        // The transaction must use the same checked-out client.

        // Write locks are acquired by the shared Customer guard.

        const result=await client.query(
            SESSION_LOOKUP_SQL,
            [digest]
        );

        if(result.rowCount!==1){

            fail("LOAN_SESSION_INVALID");
        }

        const row=result.rows[0];

        const scope=Object.freeze({

            role:"OWNER",

            ownerId:row.owner_id,
            businessId:row.business_id,
            branchId:row.branch_id
        });

        if(
            !validScope(scope) ||
            row.revoked_at!==null ||
            !(row.database_now instanceof Date) ||
            !(row.expires_at instanceof Date) ||
            !Number.isFinite(
                row.database_now.getTime()
            ) ||
            !Number.isFinite(
                row.expires_at.getTime()
            ) ||
            row.expires_at.getTime()<=
                row.database_now.getTime()
        ){

            fail("LOAN_SESSION_INVALID");
        }

        if(
            expectedScope!==undefined &&
            !sameScope(scope,expectedScope)
        ){

            fail("LOAN_SESSION_SCOPE_CHANGED");
        }

        // Only trusted server policy determines
        // access. No client subscription status,
        // wallet balance or tenant scope is trusted.

        const permission=
            await authorizeOperation(
                client,
                scope,
                operation
            );

        if(
            !permission ||
            permission.readAllowed!==true
        ){

            fail("LOAN_ACCESS_DENIED");
        }

        if(
            WRITE_OPERATIONS.has(operation) &&
            permission.writeAllowed!==true
        ){

            fail("LOAN_WRITE_NOT_ALLOWED");
        }

        if(WRITE_OPERATIONS.has(operation)){

            // Internal context derived only from the
            // already authenticated signed Loan request.
            const internalRequest=Object.freeze({

                method:"POST",

                url:operation==="COLLECTION_SAVE"
                    ?"/owner/storage/collections/save"
                    :["COLLECTION_PREPARE",
                      "COLLECTION_CANCEL",
                      "COLLECTION_ACKNOWLEDGE"].includes(operation)
                    ?"/owner/storage/collections/recover"
                    :operation==="FINAL_COMMIT"
                    ?"/owner/storage/loans/draft/commit"
                    :operation==="CREATE"
                        ?"/owner/storage/loans/draft/create"
                        :"/owner/storage/loans/draft/save",

                headers:Object.freeze({
                    authorization
                })
            });

            const guard=createTransactionWriteGuard({

                async authorizeWrite(guardScope){

                    if(!sameScope(scope,guardScope)){
                        return false;
                    }

                    const current=await authorizeOperation(
                        client,scope,operation
                    );

                    return current?.readAllowed===true &&
                        current?.writeAllowed===true;
                }
            });

            try{

                await runWithCustomerRequest(
                    internalRequest,
                    ()=>guard(client,scope)
                );

            }catch(error){

                if([
                    "TRANSACTION_SESSION_REQUIRED",
                    "TRANSACTION_SESSION_REVOKED",
                    "TRANSACTION_SESSION_EXPIRED",
                    "TRANSACTION_SESSION_INVALID"
                ].includes(error?.message)){

                    fail("LOAN_SESSION_INVALID");
                }

                if([
                    "TRANSACTION_WRITE_DENIED",
                    "TRANSACTION_ELIGIBILITY_DENIED",
                    "TRANSACTION_WRITE_EXPIRED"
                ].includes(error?.message)){

                    fail("LOAN_WRITE_NOT_ALLOWED");
                }

                throw error;
            }
        }

        return Object.freeze({

            authenticated:true,
            authorized:true,
            writeAllowed:
                permission.writeAllowed===true,
            scope
        });
    }

    return Object.freeze({
        authenticateTransaction
    });
}

module.exports=Object.freeze({
    createLoanSessionAuthority
});