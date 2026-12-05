"use strict";

// PAISARULE D521 - TASK H
//
// Authenticated transaction boundary for Cloud Loan Drafts.
// Only server-admitted requests may invoke this module.
//
// The session is checked on the same PostgreSQL client
// used for the actual repository operation.
//
// No production routing or release activation.

const {
    createLoanDraftRepository
}=require("./paisaruleLoanDraftRepository.D521.js");

const {
    createLoanSessionAuthority
}=require("./paisaruleLoanSessionAuthority.D521.js");

const {
    createIdempotentLoanDraft
}=require("./paisaruleLoanDraftCreateIdempotency.D521.js");

const READ_OPERATIONS=new Set([
    "GET",
    "LIST_UNFINISHED","RECOVER_FINAL","LIST_CUSTOMER_LOANS","GET_LOAN_DETAILS","LIST_BRANCH_LOANS","LIST_COMMITTED_CONFIRMATIONS"
]);

const WRITE_OPERATIONS=new Set([
    "CREATE",
    "SAVE"
]);

function fail(code){

    const error=new Error(code);

    error.code=code;

    throw error;
}

function createLoanAuthenticatedTransaction(options){

    if(
        !options ||
        typeof options.pool?.connect!=="function" ||
        typeof options.assertDatabaseIdentity!=="function" ||
        typeof options.authorizeOperation!=="function" ||
        typeof options.isReleased!=="function"
    ){

        fail(
            "LOAN_AUTHENTICATED_TRANSACTION_DEPENDENCIES_REQUIRED"
        );
    }

    const {
        pool,
        assertDatabaseIdentity,
        authorizeOperation,
        isReleased
    }=options;

    const authority=createLoanSessionAuthority({

        assertDatabaseIdentity,
        authorizeOperation
    });

    async function execute(
        authorization,
        operation,
        input,
        expectedScope
    ){

        const readOnly=READ_OPERATIONS.has(
            operation
        );

        const write=WRITE_OPERATIONS.has(
            operation
        );

        if(!readOnly && !write){

            fail("INVALID_LOAN_AUTH_OPERATION");
        }

        if(await isReleased()!==true){

            fail("LOAN_CLOUD_NOT_RELEASED");
        }

        if(
            typeof authorization!=="string" ||
            !/^Bearer [a-f0-9]{64}$/.test(
                authorization
            )
        ){

            fail("LOAN_SESSION_REQUIRED");
        }

        const client=await pool.connect();

        let transactionStarted=false;
        let commitStarted=false;
        let destroyConnection=false;

        try{

            await client.query(
                readOnly?
                    "BEGIN READ ONLY":
                    "BEGIN"
            );

            transactionStarted=true;

            await client.query(
                "SET TRANSACTION ISOLATION LEVEL READ COMMITTED"
            );

            await client.query(
                "SET LOCAL search_path=pg_catalog,public"
            );

            await client.query(
                "SET LOCAL statement_timeout='15s'"
            );

            await client.query(
                "SET LOCAL lock_timeout='5s'"
            );

            const runtime=await client.query(`
                SELECT
                    rolsuper,
                    rolbypassrls
                FROM pg_catalog.pg_roles
                WHERE rolname=current_user
            `);

            if(
                runtime.rows.length!==1 ||
                runtime.rows[0].rolsuper!==false ||
                runtime.rows[0].rolbypassrls!==false
            ){

                fail("UNSAFE_LOAN_DATABASE_ROLE");
            }

            // AUTHENTICATION BEFORE BUSINESS ACCESS.
            // This lookup uses the authoritative DB clock.

            const verified=
                await authority.authenticateTransaction(
                    client,
                    authorization,
                    operation,
                    expectedScope
                );

            const scope=verified.scope;

            if(
                verified.authenticated!==true ||
                verified.authorized!==true ||
                scope?.role!=="OWNER"
            ){

                fail("LOAN_ACCESS_DENIED");
            }

            if(
                write &&
                verified.writeAllowed!==true
            ){

                fail("LOAN_WRITE_NOT_ALLOWED");
            }

            if(await isReleased()!==true){

                fail("LOAN_CLOUD_NOT_RELEASED");
            }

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

            const repository=
                createLoanDraftRepository(
                    client,
                    scope
                );

            let result;

            switch(operation){

                case "CREATE":

                    result=await createIdempotentLoanDraft(
                        client,
                        scope,
                        repository,
                        input
                    );

                    break;

                case "SAVE":

                    result=await repository.save(
                        input
                    );

                    break;

                case "LIST_COMMITTED_CONFIRMATIONS":

                    result=await require(
                        "./paisaruleLoanRecoveryRepository.D521.cjs"
                    ).createLoanRecoveryRepository({
                        client,
                        scope
                    }).listCommittedConfirmations(input);

                    break;

                case "LIST_BRANCH_LOANS":

                    result=await require(
                        "./paisaruleLoanReadRepository.D521.cjs"
                    ).createLoanReadRepository({
                        client,
                        scope
                    }).listBranchLoans(input);

                    break;

                case "LIST_CUSTOMER_LOANS":

                    result=await require(
                        "./paisaruleLoanReadRepository.D521.cjs"
                    ).createLoanReadRepository({
                        client,
                        scope
                    }).listCustomerLoans(input);

                    break;

                case "GET_LOAN_DETAILS":

                    result=await require(
                        "./paisaruleLoanReadRepository.D521.cjs"
                    ).createLoanReadRepository({
                        client,
                        scope
                    }).getLoan(input);

                    break;

                case "RECOVER_FINAL":

                    result=await require(
                        "./paisaruleLoanRecoveryRepository.D521.cjs"
                    ).createLoanRecoveryRepository({
                        client,
                        scope
                    }).getConfirmation(input);

                    break;

                case "GET":

                    result=await repository.get(
                        input?.draftId
                    );

                    break;

                case "LIST_UNFINISHED":

                    result=await repository
                        .listUnfinished();

                    break;
            }

            // Revalidate after the repository operation.
            // Failure rolls back any pending business write.
            // Concurrent session revocation serialization
            // still requires a dedicated runtime test.

            await authority.authenticateTransaction(
                client,
                authorization,
                operation,
                scope
            );

            if(await isReleased()!==true){

                fail("LOAN_CLOUD_NOT_RELEASED");
            }

            commitStarted=true;

            const committed=await client.query(
                "COMMIT"
            );

            if(committed.command!=="COMMIT"){

                fail("LOAN_COMMIT_NOT_CONFIRMED");
            }

            transactionStarted=false;

            return result;

        }catch(error){

            if(commitStarted){

                destroyConnection=true;
            }

            if(transactionStarted){

                try{

                    await client.query("ROLLBACK");

                    transactionStarted=false;

                }catch{

                    destroyConnection=true;
                }

            }else{

                destroyConnection=true;
            }

            if(commitStarted && write){

                fail(
                    "LOAN_DRAFT_COMMIT_OUTCOME_UNKNOWN"
                );
            }

            throw error;

        }finally{

            client.release(
                destroyConnection
            );
        }
    }

    return Object.freeze({execute});
}

module.exports=Object.freeze({
    createLoanAuthenticatedTransaction
});