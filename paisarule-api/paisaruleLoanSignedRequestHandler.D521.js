"use strict";

// PAISARULE D521 - TASK H
// Signed Loan Draft request dispatch.
//
// Authentication is performed by the authenticated
// transaction boundary using the verified bearer token.
//
// Never connect an unsigned public HTTP route directly
// to the repository or scope-only transaction service.
//
// Production router registration remains disabled.

const {TextDecoder}=require("node:util");

const ROUTES=Object.freeze({

    "/owner/storage/loans/draft/create":"CREATE",

    "/owner/storage/loans/draft/save":"SAVE",

    "/owner/storage/loans/draft/get":"GET",

    "/owner/storage/loans/draft/list":"LIST_UNFINISHED", "/owner/storage/loans/draft/commit":"FINAL_COMMIT", "/owner/storage/loans/draft/recover":"RECOVER_FINAL", "/owner/storage/loans/draft/history":"LIST_CUSTOMER_LOANS", "/owner/storage/loans/draft/details":"GET_LOAN_DETAILS", "/owner/storage/loans/draft/portfolio":"LIST_BRANCH_LOANS", "/owner/storage/loans/draft/confirmations":"LIST_COMMITTED_CONFIRMATIONS"
});

const FIELDS=Object.freeze({

    CREATE:Object.freeze([
        "requestId",
        "mode",
        "currentStep",
        "payload"
    ]),

    SAVE:Object.freeze([
        "draftId",
        "expectedRevision",
        "currentStep",
        "payload"
    ]),

    GET:Object.freeze([
        "draftId"
    ]),

    LIST_UNFINISHED:Object.freeze([]), FINAL_COMMIT:Object.freeze(["draftId","requestId","revision"]), RECOVER_FINAL:Object.freeze(["draftId"]), LIST_CUSTOMER_LOANS:Object.freeze(["customerId","page","pageSize"]), GET_LOAN_DETAILS:Object.freeze(["loanId"]), LIST_BRANCH_LOANS:Object.freeze(["page","pageSize"]), LIST_COMMITTED_CONFIRMATIONS:Object.freeze(["limit"])
});

const VALIDATION_ERRORS=new Set([
    "INVALID_COMMITTED_DISCOVERY_REQUEST",
    "INVALID_LOAN_READ_INPUT",
    "INVALID_LOAN_READ_PAGINATION",
    "INVALID_LOAN_READ_ID",

    "INVALID_LOAN_CREATE_REQUEST_ID",

    "INVALID_LOAN_REQUEST_FIELDS",

    "LOAN_DRAFT_INPUT_REQUIRED",

    "INVALID_LOAN_DRAFT_ID",

    "INVALID_LOAN_DRAFT_STEP",

    "INVALID_LOAN_DRAFT_REVISION",

    "INVALID_LOAN_DRAFT_MODE",

    "INVALID_LOAN_DRAFT_PAYLOAD",

    "LOAN_DRAFT_SERIALIZATION_FAILED"
]);

function response(status,body){

    return {

        status,

        headers:{

            "Content-Type":
                "application/json; charset=utf-8",

            "Cache-Control":"no-store",

            "X-Content-Type-Options":"nosniff"
        },

        body
    };
}

function denied(status,error){

    return response(status,{

        success:false,
        error
    });
}

function parseInput(body,operation){

    if(!Buffer.isBuffer(body)){

        return null;
    }

    let parsed;

    try{

        const decoder=new TextDecoder(
            "utf-8",
            {fatal:true}
        );

        parsed=JSON.parse(
            decoder.decode(body)
        );

    }catch{

        return null;
    }

    if(
        !parsed ||
        typeof parsed!=="object" ||
        Array.isArray(parsed)
    ){

        return null;
    }

    const allowed=FIELDS[operation];

    const keys=Object.keys(parsed);

    if(
        keys.length!==allowed.length ||
        !keys.every(key=>
            allowed.includes(key)
        )
    ){

        return null;
    }

    return parsed;
}

function createLoanSignedRequestHandler(options){

    if(
        !options ||
        typeof options.gateway?.verify!=="function" ||
        typeof options.transaction?.execute!=="function" ||
        typeof options.isReleased!=="function"
    ){

        throw Error(
            "LOAN_SIGNED_HANDLER_DEPENDENCIES_REQUIRED"
        );
    }

    const {
        gateway,
        transaction,
        isReleased
    }=options;

    return async function handle(
        request,
        signature
    ){

        try{

            if(await isReleased()!==true){

                return denied(
                    503,
                    "LOAN_CLOUD_NOT_RELEASED"
                );
            }

            if(
                !request ||
                request.method!=="POST" ||
                !Object.prototype.hasOwnProperty.call(
                    ROUTES,request.path
                )
            ){

                return denied(
                    404,
                    "LOAN_OPERATION_NOT_FOUND"
                );
            }

            // verify() must complete durable nonce
            // admission before returning a request.

            const verified=await gateway.verify(
                request,
                signature
            );

            if(!verified){

                return denied(
                    403,
                    "LOAN_SIGNED_REQUEST_DENIED"
                );
            }

            if(
                !Object.prototype.hasOwnProperty.call(
                    ROUTES,verified.path
                )
            ){

                return denied(
                    403,
                    "LOAN_SIGNED_REQUEST_DENIED"
                );
            }

            if(
                typeof verified.authorization!=="string" ||
                !/^Bearer [a-f0-9]{64}$/.test(
                    verified.authorization
                )
            ){

                return denied(
                    401,
                    "LOAN_SESSION_REQUIRED"
                );
            }

            const operation=ROUTES[
                verified.path
            ];

            // Parse only the authenticated byte snapshot.
            // Never use a separately supplied parsed body.

            const input=parseInput(
                verified.body,
                operation
            );

            if(input===null){

                return denied(
                    400,
                    "INVALID_LOAN_REQUEST_FIELDS"
                );
            }

            if(await isReleased()!==true){

                return denied(
                    503,
                    "LOAN_CLOUD_NOT_RELEASED"
                );
            }

            // Scope is derived from the authoritative
            // session lookup inside the transaction.
            // No client-supplied scope is forwarded.

            if(operation==="FINAL_COMMIT"){

                const runtime=options.finalRuntime;

                if(runtime?.enabled!==true ||
                   typeof runtime.execute!=="function"){

                    return denied(
                        503,"FINAL_LOAN_NOT_RELEASED"
                    );
                }

                const uuid=
                    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

                if(typeof input.draftId!=="string" ||
                   typeof input.requestId!=="string" ||
                   !uuid.test(input.draftId) ||
                   !uuid.test(input.requestId) ||
                   !Number.isSafeInteger(input.revision) ||
                   input.revision<1 ||
                   input.revision>=Number.MAX_SAFE_INTEGER){

                    return denied(
                        400,"INVALID_FINAL_LOAN_REQUEST"
                    );
                }

                const committed=await runtime.execute({

                    authorization:
                        verified.authorization,

                    request:input
                });

                if(committed?.status!=="COMMITTED" ||
                   typeof committed.replayed!=="boolean" ||
                   typeof committed.loan?.id!=="string" ||
                   typeof committed.loan?.loanNumber!=="string"){

                    return response(503,{

                        success:false,
                        error:"FINAL_LOAN_RECONCILIATION_REQUIRED",
                        recoveryRequired:true,
                        automaticRetry:false
                    });
                }

                return response(
                    committed.replayed?200:201,
                    {
                        success:true,
                        status:"COMMITTED",
                        replayed:committed.replayed,
                        draftId:input.draftId,
                        requestId:input.requestId,
                        loan:committed.loan
                    }
                );
            }

            const result=await transaction.execute(
                verified.authorization,
                operation,
                input
            );

            if(operation==="LIST_COMMITTED_CONFIRMATIONS"){

                if(
                    !result ||
                    typeof result.hasMore!=="boolean" ||
                    !Array.isArray(result.confirmations) ||
                    result.confirmations.length>input.limit
                ){

                    throw Error(
                        "INVALID_COMMITTED_DISCOVERY_RESULT"
                    );
                }

                return {

                    status:200,

                    body:{

                        success:true,

                        discovery:result
                    }
                };
            }

            if(operation==="LIST_BRANCH_LOANS"){

                if(
                    !result ||
                    result.page!==input.page ||
                    result.pageSize!==input.pageSize ||
                    !Number.isSafeInteger(result.totalCount) ||
                    result.totalCount<0 ||
                    result.totalPages!==
                        Math.ceil(result.totalCount/input.pageSize) ||
                    typeof result.hasMore!=="boolean" ||
                    !Array.isArray(result.loans) ||
                    result.loans.length!==Math.min(
                        input.pageSize,
                        Math.max(
                            0,
                            result.totalCount-
                            (input.page-1)*input.pageSize
                        )
                    )
                ){
                    throw Error("INVALID_BRANCH_PORTFOLIO_RESULT");
                }

                return {
                    status:200,
                    body:{
                        success:true,
                        portfolio:result
                    }
                };
            }

            if(operation==="LIST_CUSTOMER_LOANS"){

                if(
                    !result ||
                    result.customerId!==input.customerId ||
                    result.page!==input.page ||
                    result.pageSize!==input.pageSize ||
                    typeof result.hasMore!=="boolean" ||
                    !Array.isArray(result.loans)
                ){

                    throw Error("INVALID_LOAN_HISTORY_RESULT");
                }

                return {
                    status:200,
                    body:{
                        success:true,
                        history:result
                    }
                };
            }

            if(operation==="GET_LOAN_DETAILS"){

                if(
                    !result ||
                    result.loanId!==input.loanId ||
                    !["FOUND","NOT_FOUND"].includes(result.status) ||
                    (
                        result.status==="FOUND" &&
                        result.loan?.id!==input.loanId
                    )
                ){

                    throw Error("INVALID_LOAN_DETAILS_RESULT");
                }

                return {
                    status:200,
                    body:{
                        success:true,
                        details:result
                    }
                };
            }

            if(operation==="RECOVER_FINAL"){

                if(
                    !result ||
                    ![
                        "COMMITTED",
                        "UNFINISHED",
                        "NOT_FOUND"
                    ].includes(result.status) ||
                    result.draftId!==input.draftId
                ){

                    return denied(
                        503,
                        "LOAN_RECOVERY_UNAVAILABLE"
                    );
                }

                return response(200,{
                    success:true,
                    confirmation:result
                });
            }

            if(operation==="GET" && result===null){

                return denied(
                    404,
                    "LOAN_DRAFT_NOT_FOUND"
                );
            }

            if(operation==="LIST_UNFINISHED"){

                return response(
                    200,
                    {
                        success:true,
                        drafts:result
                    }
                );
            }

            return response(

                operation==="CREATE" &&
                result?.createReplayed!==true
                    ?201:200,

                {
                    success:true,
                    draft:result
                }
            );

        }catch(error){

            const code=error?.code;

            if(code==="FINAL_LOAN_RECONCILIATION_REQUIRED" ||
               code==="LOAN_REQUEST_RECONCILIATION_REQUIRED" ||
               code==="COMMITTED_LOAN_MISSING"){

                return response(503,{

                    success:false,

                    error:"FINAL_LOAN_RECONCILIATION_REQUIRED",

                    recoveryRequired:true,

                    automaticRetry:false
                });
            }

            if(code==="FINAL_LOAN_NOT_RELEASED"){

                return denied(503,code);
            }

            if(code==="FINAL_LOAN_AUTHORITY_DENIED"){

                return denied(403,code);
            }

            if(code==="LOAN_DRAFT_NOT_FOUND" ||
               code==="LOAN_CUSTOMER_NOT_FOUND"){

                return denied(404,code);
            }

            if([
                "ACTIVE_DUPLICATE_LOAN",
                "LOAN_DRAFT_NOT_READY",
                "LOAN_REQUEST_CONFLICT",
                "LOAN_SEQUENCE_EXHAUSTED",
                "LOAN_DOCUMENT_VERIFICATION_REQUIRED"
            ].includes(code)){

                return denied(409,code);
            }

            if(code==="INVALID_FINAL_TRANSACTION_REQUEST" ||
               code==="INVALID_FINAL_LOAN_REQUEST_FIELDS" ||
               code==="INVALID_FINANCIAL_DRAFT" ||
               code==="LOAN_TRANSACTION_NOT_COMPLETED" ||
               code==="FINANCIAL_RECONCILIATION_FAILED"){

                return denied(400,code);
            }

            // D521: Map only the exact unfinished
            // workspace unique-index conflict.
            if(
                code==="23505" &&
                error?.constraint===
                    "paisarule_loan_one_unfinished_mode_d521"
            ){

                return denied(
                    409,
                    "LOAN_UNFINISHED_DRAFT_EXISTS"
                );
            }


            if(code==="INVALID_LOAN_RECOVERY_REQUEST"){

                return denied(400,code);
            }

            if(VALIDATION_ERRORS.has(code)){

                return denied(400,code);
            }

            if(code==="LOAN_DRAFT_PAYLOAD_TOO_LARGE"){

                return denied(413,code);
            }

            if(
                code==="LOAN_SESSION_REQUIRED" ||
                code==="LOAN_SESSION_INVALID"
            ){

                return denied(
                    401,
                    "LOAN_SESSION_REQUIRED"
                );
            }

            if(
                code==="LOAN_ACCESS_DENIED" ||
                code==="LOAN_WRITE_NOT_ALLOWED" ||
                code==="LOAN_SESSION_SCOPE_CHANGED"
            ){

                return denied(403,code);
            }

            if(
                code==="LOAN_CREATE_REQUEST_PAYLOAD_CONFLICT" ||
                code==="LOAN_CREATE_REQUEST_ALREADY_FINALIZED"
            ){

                return denied(409,code);
            }

            if(code==="LOAN_DRAFT_SAVE_CONFLICT"){

                return denied(409,code);
            }

            if(code==="LOAN_CLOUD_NOT_RELEASED"){

                return denied(503,code);
            }

            if(
                code===
                "LOAN_DRAFT_COMMIT_OUTCOME_UNKNOWN"
            ){

                return response(

                    503,

                    {
                        success:false,

                        error:code,

                        recoveryRequired:true,

                        automaticRetry:false
                    }
                );
            }

            // Do not disclose SQL, token, signature,
            // credentials or database diagnostics.

            return denied(
                503,
                "LOAN_DRAFT_SERVICE_UNAVAILABLE"
            );
        }
    };
}

module.exports=Object.freeze({

    createLoanSignedRequestHandler
});