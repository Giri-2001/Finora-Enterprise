"use strict";

// PAISARULE D521 - TASK H
// Internal Loan Draft transaction service.
//
// IMPORTANT:
// verifiedScope must come from existing server authentication.
// Never construct verifiedScope from an HTTP request body.
// This module does not authenticate sessions independently.

const {
    createLoanDraftRepository
}=require("./paisaruleLoanDraftRepository.D521.js");

const UUID=
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(code){

    const error=new Error(code);

    error.code=code;

    throw error;
}

function normalizeScope(scope){

    if(!scope || typeof scope!=="object"){
        fail("VERIFIED_LOAN_SCOPE_REQUIRED");
    }

    const keys=[
        scope.ownerId,
        scope.businessId,
        scope.branchId
    ];

    if(keys.some(value=>
        typeof value!=="string" ||
        !UUID.test(value)
    )){
        fail("VERIFIED_LOAN_SCOPE_REQUIRED");
    }

    return Object.freeze({
        ownerId:keys[0].toLowerCase(),
        businessId:keys[1].toLowerCase(),
        branchId:keys[2].toLowerCase()
    });
}

function createLoanDraftTransactionService(pool){

    if(!pool || typeof pool.connect!=="function"){
        fail("LOAN_DATABASE_POOL_REQUIRED");
    }

    async function execute(
        verifiedScope,
        operation,
        input
    ){

        const scope=normalizeScope(verifiedScope);

        const allowed=new Set([
            "CREATE",
            "SAVE",
            "GET",
            "LIST_UNFINISHED",
            "REMOVE_DOCUMENT"
        ]);

        if(!allowed.has(operation)){
            fail("INVALID_LOAN_DRAFT_OPERATION");
        }

        const readOnly=
            operation==="GET" ||
            operation==="LIST_UNFINISHED";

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
                "SET LOCAL statement_timeout='15s'"
            );

            await client.query(
                "SET LOCAL lock_timeout='5s'"
            );

            const runtime=await client.query(`
                SELECT
                    rolsuper,
                    rolbypassrls
                FROM pg_roles
                WHERE rolname=current_user
            `);

            if(
                runtime.rows.length!==1 ||
                runtime.rows[0].rolsuper!==false ||
                runtime.rows[0].rolbypassrls!==false
            ){
                fail("UNSAFE_LOAN_DATABASE_ROLE");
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

            const repo=createLoanDraftRepository(
                client,scope
            );

            let result;

            switch(operation){

                case "CREATE":

                    result=await repo.create(input);
                    break;

                case "SAVE":

                    result=await repo.save(input);
                    break;

                case "REMOVE_DOCUMENT":

                    result=await repo.removeDocument(input);
                    break;

                case "GET":

                    result=await repo.get(
                        input?.draftId
                    );
                    break;

                case "LIST_UNFINISHED":

                    result=await repo.listUnfinished();
                    break;
            }

            commitStarted=true;

            await client.query("COMMIT");

            transactionStarted=false;

            return result;

        }catch(error){

            if(commitStarted){

                // A connection error during COMMIT may mean
                // the database committed but the response
                // was lost. Do not report confirmed failure
                // or automatically repeat a write.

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

            if(commitStarted && !readOnly){

                const uncertain=new Error(
                    "LOAN_DRAFT_COMMIT_OUTCOME_UNKNOWN"
                );

                uncertain.code=
                    "LOAN_DRAFT_COMMIT_OUTCOME_UNKNOWN";

                throw uncertain;
            }

            throw error;

        }finally{

            client.release(
                destroyConnection
            );
        }
    }

    return Object.freeze({

        create(scope,input){

            return execute(
                scope,"CREATE",input
            );
        },

        save(scope,input){

            return execute(
                scope,"SAVE",input
            );
        },

        removeDocument(scope,input){

            return execute(
                scope,"REMOVE_DOCUMENT",input
            );
        },

        get(scope,draftId){

            return execute(
                scope,"GET",{draftId}
            );
        },

        listUnfinished(scope){

            return execute(
                scope,"LIST_UNFINISHED"
            );
        }
    });
}

module.exports=Object.freeze({
    createLoanDraftTransactionService
});