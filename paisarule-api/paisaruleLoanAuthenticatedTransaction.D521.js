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

const {
    classifyRecoveryCommand,
    isRecoveryCommandOperation
}=require(
    "./paisaruleCollectionRecoveryAuthority.D521.cjs"
);

const READ_OPERATIONS=new Set([
    "COLLECTION_QUOTE",
    "COLLECTION_DISCOVER",
    "COLLECTION_LIST","COLLECTION_RECOVER",
    "GET",
    "LIST_UNFINISHED","LIST_REJECTED","RECOVER_FINAL","LIST_CUSTOMER_LOANS","GET_LOAN_DETAILS","LIST_BRANCH_LOANS","LIST_COMMITTED_CONFIRMATIONS"
]);

const WRITE_OPERATIONS=new Set([
    "COLLECTION_SAVE",
    "COLLECTION_PREPARE",
    "COLLECTION_CANCEL",
    "COLLECTION_ACKNOWLEDGE",
    "CREATE",
    "SAVE", "REMOVE_DOCUMENT", "REJECT_DRAFT"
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

        if(isRecoveryCommandOperation(operation)){

            if(
                classifyRecoveryCommand(input)!==
                    operation
            ){

                fail(
                    "RECOVERY_COMMAND_OPERATION_MISMATCH"
                );
            }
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



                case "COLLECTION_QUOTE": {

                    const quote=require(
                        "./paisaruleCollectionQuote.D521.cjs"
                    ).createCollectionQuoteAction({

                        client,
                        scope,

                        resolveVerifiedContract:
                            typeof options.resolveVerifiedCollectionContract==="function"
                                ? (loan,date)=>
                                    options.resolveVerifiedCollectionContract(
                                        client,
                                        scope,
                                        loan,
                                        date
                                    )
                                : undefined
                    });

                    result=await quote(input);

                    break;
                }

                case "COLLECTION_SAVE":
                case "COLLECTION_LIST":
                case "COLLECTION_RECOVER":
                case "COLLECTION_DISCOVER":
                case "COLLECTION_PREPARE":
                case "COLLECTION_CANCEL":
                case "COLLECTION_ACKNOWLEDGE": {

                    const actions=require(
                        "./paisaruleCollectionActions.D521.cjs"
                    ).createCollectionActions({

                        client,
                        scope,

                        authorizeWrite:async()=>(
                            verified.authenticated===true &&
                            verified.authorized===true &&
                            verified.writeAllowed===true &&
                            scope.role==="OWNER" &&
                            [
                                "COLLECTION_SAVE",
                                "COLLECTION_PREPARE",
                                "COLLECTION_CANCEL"
                            ].includes(operation)
                        ),

                        authorizeAcknowledge:async()=>(
                            operation===
                                "COLLECTION_ACKNOWLEDGE" &&
                            verified.authenticated===true &&
                            verified.authorized===true &&
                            verified.writeAllowed===true &&
                            scope.role==="OWNER"
                        ),

                        resolveVerifiedContract:
                            typeof options.resolveVerifiedCollectionContract==="function"
                                ? (loan,date)=>
                                    options.resolveVerifiedCollectionContract(
                                        client,
                                        scope,
                                        loan,
                                        date
                                    )
                                : undefined

                    });

                    const action={
                        COLLECTION_SAVE:"save",
                        COLLECTION_LIST:"list",
                        COLLECTION_RECOVER:"recover",
                        COLLECTION_DISCOVER:"recoveryCommand",
                        COLLECTION_PREPARE:"recoveryCommand",
                        COLLECTION_CANCEL:"recoveryCommand",
                        COLLECTION_ACKNOWLEDGE:"recoveryCommand"
                    }[operation];

                    result=await actions[action](input);

                    break;
                }

                case "CREATE":

                    result=await createIdempotentLoanDraft(
                        client,
                        scope,
                        repository,
                        input
                    );

                    break;


                case "REJECT_DRAFT":

                    result=await repository.rejectDraft(
                        input
                    );

                    break;

                case "REMOVE_DOCUMENT":

                    result=await repository.removeDocument(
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

                case "LIST_REJECTED":

                    result=await repository.listRejected();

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

            const finalAuthority=
                await authority.authenticateTransaction(
                client,
                authorization,
                operation,
                scope
            );

            if(operation.startsWith("COLLECTION_")){

                if(
                    finalAuthority?.authenticated!==true ||
                    finalAuthority?.authorized!==true ||
                    finalAuthority.scope?.role!=="OWNER" ||
                    finalAuthority.scope.ownerId!==scope.ownerId ||
                    finalAuthority.scope.businessId!==scope.businessId ||
                    finalAuthority.scope.branchId!==scope.branchId ||
                    (write && finalAuthority.writeAllowed!==true)
                ){

                    fail("LOAN_ACCESS_DENIED");
                }
            }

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