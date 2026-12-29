"use strict";

// PAISARULE D521 TASK H.
// Internal authenticated transaction boundary.
// No public HTTP route or release activation.

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

function fail(code){
    const error=new Error(code);
    error.code=code;
    throw error;
}

function verifiedScope(authority){

    if(!authority ||
       authority.authenticated!==true ||
       authority.sessionActive!==true ||
       authority.authorized!==true ||
       authority.writeAllowed!==true ||
       authority.ownerWritePolicyApproved!==true ||
       authority.releaseApproved!==true){

        fail("FINAL_LOAN_AUTHORITY_DENIED");
    }

    const scope=authority.scope;

    if(!scope ||
       ![
           scope.ownerId,
           scope.businessId,
           scope.branchId
       ].every(value=>
           typeof value==="string" &&
           UUID.test(value)
       )){

        fail("FINAL_LOAN_SCOPE_INVALID");
    }

    return Object.freeze({
        ownerId:scope.ownerId,
        businessId:scope.businessId,
        branchId:scope.branchId
    });
}

function sameScope(a,b){

    return a.ownerId===b.ownerId &&
        a.businessId===b.businessId &&
        a.branchId===b.branchId;
}

function createLoanFinalTransaction({
    pool,
    authenticateAndAuthorize,
    createRepository
}={}){

    if(typeof pool?.connect!=="function" ||
       typeof authenticateAndAuthorize!=="function" ||
       typeof createRepository!=="function"){

        fail("FINAL_TRANSACTION_DEPENDENCIES_REQUIRED");
    }

    return async function execute({
        session,
        request
    }={}){

        if(!session ||
           !request ||
           typeof request.draftId!=="string" ||
           typeof request.requestId!=="string" ||
           !UUID.test(request.draftId) ||
           !UUID.test(request.requestId) ||
           !Number.isSafeInteger(request.revision) ||
           request.revision<1 ||
           request.revision>=Number.MAX_SAFE_INTEGER){

            fail("INVALID_FINAL_TRANSACTION_REQUEST");
        }

        // Immutable request identity.
        const input=Object.freeze({
            draftId:request.draftId,
            requestId:request.requestId,
            revision:request.revision
        });

        const client=await pool.connect();

        let transactionStarted=false;
        let commitAttempted=false;
        let committed=false;
        let discardConnection=false;

        try{

            try{

                await client.query("BEGIN");

            }catch(error){

                discardConnection=true;
                throw error;
            }

            transactionStarted=true;

            await client.query(
                "SET LOCAL lock_timeout = '5s'"
            );

            await client.query(
                "SET LOCAL statement_timeout = '30s'"
            );

            const role=await client.query(`
                SELECT current_user AS role,
                       rolsuper,
                       rolbypassrls,
                       pg_has_role(
                           current_user,
                           'paisarule_api_runtime',
                           'USAGE'
                       ) AS inherited
                FROM pg_roles
                WHERE rolname=current_user
            `);

            if(role.rowCount!==1 ||
               role.rows[0].role!=="paisarule_api_login" ||
               role.rows[0].inherited!==true ||
               role.rows[0].rolsuper!==false ||
               role.rows[0].rolbypassrls!==false){

                fail("UNSAFE_FINAL_TRANSACTION_ROLE");
            }

            // Trusted server callback.
            // Never construct authority from HTTP
            // request booleans or tenant IDs.

            const firstAuthority=
                await authenticateAndAuthorize({
                    client,
                    session,
                    operation:"FINAL_COMMIT"
                });

            const scope=
                verifiedScope(firstAuthority);

            await client.query(`
                SELECT
                    set_config(
                        'paisarule.owner_id',$1,true
                    ),
                    set_config(
                        'paisarule.business_id',$2,true
                    ),
                    set_config(
                        'paisarule.branch_id',$3,true
                    )
            `,[
                scope.ownerId,
                scope.businessId,
                scope.branchId
            ]);

            const repository=createRepository({
                client,scope
            });

            const result=
                await repository.commit(input);

            if(!result ||
               result.status!=="COMMITTED" ||
               !result.loan ||
               typeof result.loan.id!=="string" ||
               !result.loan.id){

                fail("INVALID_FINAL_REPOSITORY_RESULT");
            }

            // Recheck authority before durable COMMIT.
            const finalAuthority=
                await authenticateAndAuthorize({
                    client,
                    session,
                    operation:"FINAL_COMMIT"
                });

            const finalScope=
                verifiedScope(finalAuthority);

            if(!sameScope(scope,finalScope)){

                fail("FINAL_LOAN_SCOPE_CHANGED");
            }

            // TASK7: Queue only after final owner authority.
            // This outbox shares the financial transaction.
            await require(
                "./paisaruleNotificationFinancialHooks.T7.cjs"
            ).afterLoan(client,scope,result);

            commitAttempted=true;

            const confirmation=
                await client.query("COMMIT");

            if(confirmation.command!=="COMMIT"){

                fail("FINAL_COMMIT_NOT_CONFIRMED");
            }

            committed=true;

            return result;

        }catch(error){

            if(transactionStarted && !committed){

                try{

                    await client.query("ROLLBACK");

                }catch{

                    discardConnection=true;
                }
            }

            if(commitAttempted && !committed){

                discardConnection=true;

                const uncertain=new Error(
                    "FINAL_LOAN_RECONCILIATION_REQUIRED"
                );

                uncertain.code=
                    "FINAL_LOAN_RECONCILIATION_REQUIRED";

                uncertain.requestId=input.requestId;
                uncertain.draftId=input.draftId;

                throw uncertain;
            }

            throw error;

        }finally{

            client.release(discardConnection);
        }
    };
}

module.exports=Object.freeze({
    createLoanFinalTransaction
});