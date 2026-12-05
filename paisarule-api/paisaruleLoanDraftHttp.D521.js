"use strict";

// PAISARULE D521 - TASK H
// Internal authenticated HTTP adapter.
//
// Not registered with the production HTTP router.
// Authentication and release authorization must be
// supplied by the existing server authority.
//
// No client-supplied tenant scope is trusted.

const UUID=
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const OPERATIONS=new Set([
    "CREATE",
    "SAVE",
    "GET",
    "LIST_UNFINISHED"
]);

const WRITE_OPERATIONS=new Set([
    "CREATE",
    "SAVE"
]);

const SAFE_ERRORS=new Set([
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
            "Cache-Control":"no-store",
            "Content-Type":"application/json"
        },
        body
    };
}

function denied(status,code){

    return response(status,{
        success:false,
        error:code
    });
}

function validScope(scope){

    return Boolean(
        scope &&
        [
            scope.ownerId,
            scope.businessId,
            scope.branchId
        ].every(
            value=>
                typeof value==="string" &&
                UUID.test(value)
        )
    );
}

function object(value){

    return Boolean(
        value &&
        typeof value==="object" &&
        !Array.isArray(value)
    );
}

function ownKeysAllowed(value,allowed){

    return object(value) &&
        Object.keys(value).every(
            key=>allowed.includes(key)
        );
}

function createLoanDraftHttpAdapter(options){

    if(
        !options ||
        typeof options.authorize!=="function" ||
        typeof options.isReleased!=="function" ||
        !options.service
    ){
        throw Error(
            "LOAN_HTTP_AUTHORITY_REQUIRED"
        );
    }

    const {
        authorize,
        isReleased,
        service
    }=options;

    for(const method of [
        "create",
        "save",
        "get",
        "listUnfinished"
    ]){

        if(typeof service[method]!=="function"){

            throw Error(
                "LOAN_HTTP_SERVICE_REQUIRED"
            );
        }
    }

    return async function handle(
        request,
        operation
    ){

        if(!OPERATIONS.has(operation)){

            return denied(
                404,
                "LOAN_OPERATION_NOT_FOUND"
            );
        }

        let auth;

        try{

            if(await isReleased()!==true){

                return denied(
                    503,
                    "LOAN_CLOUD_NOT_RELEASED"
                );
            }

            auth=await authorize(
                request,
                operation
            );

        }catch{

            return denied(
                503,
                "LOAN_AUTHORITY_UNAVAILABLE"
            );
        }

        if(
            !auth ||
            auth.authenticated!==true
        ){

            return denied(
                401,
                "LOAN_SESSION_REQUIRED"
            );
        }

        if(
            auth.authorized!==true ||
            !validScope(auth.scope)
        ){

            return denied(
                403,
                "LOAN_ACCESS_DENIED"
            );
        }

        const write=WRITE_OPERATIONS.has(
            operation
        );

        if(
            write &&
            auth.writeAllowed!==true
        ){

            return denied(
                403,
                "LOAN_WRITE_NOT_ALLOWED"
            );
        }

        // Copy only server-authorized identity.

        const scope=Object.freeze({

            ownerId:auth.scope.ownerId,
            businessId:auth.scope.businessId,
            branchId:auth.scope.branchId
        });

        const input=request?.input;

        let result;

        try{

            switch(operation){

                case "CREATE":

                    if(!ownKeysAllowed(
                        input,
                        [
                            "mode",
                            "currentStep",
                            "payload"
                        ]
                    )){

                        return denied(
                            400,
                            "INVALID_LOAN_REQUEST_FIELDS"
                        );
                    }

                    result=await service.create(
                        scope,
                        {
                            mode:input.mode,
                            currentStep:input.currentStep,
                            payload:input.payload
                        }
                    );

                    return response(
                        201,
                        {
                            success:true,
                            draft:result
                        }
                    );

                case "SAVE":

                    if(!ownKeysAllowed(
                        input,
                        [
                            "draftId",
                            "expectedRevision",
                            "currentStep",
                            "payload"
                        ]
                    )){

                        return denied(
                            400,
                            "INVALID_LOAN_REQUEST_FIELDS"
                        );
                    }

                    result=await service.save(
                        scope,
                        {
                            draftId:input.draftId,
                            expectedRevision:
                                input.expectedRevision,
                            currentStep:
                                input.currentStep,
                            payload:input.payload
                        }
                    );

                    return response(
                        200,
                        {
                            success:true,
                            draft:result
                        }
                    );

                case "GET":

                    if(!ownKeysAllowed(
                        input,
                        ["draftId"]
                    )){

                        return denied(
                            400,
                            "INVALID_LOAN_REQUEST_FIELDS"
                        );
                    }

                    result=await service.get(
                        scope,
                        input.draftId
                    );

                    if(result===null){

                        return denied(
                            404,
                            "LOAN_DRAFT_NOT_FOUND"
                        );
                    }

                    return response(
                        200,
                        {
                            success:true,
                            draft:result
                        }
                    );

                case "LIST_UNFINISHED":

                    if(
                        input!==undefined &&
                        !ownKeysAllowed(input,[])
                    ){

                        return denied(
                            400,
                            "INVALID_LOAN_REQUEST_FIELDS"
                        );
                    }

                    result=await service
                        .listUnfinished(scope);

                    return response(
                        200,
                        {
                            success:true,
                            drafts:result
                        }
                    );
            }

        }catch(error){

            const code=error?.code;

            if(SAFE_ERRORS.has(code)){

                return denied(400,code);
            }

            if(
                code===
                "LOAN_DRAFT_PAYLOAD_TOO_LARGE"
            ){

                return denied(413,code);
            }

            if(
                code===
                "LOAN_DRAFT_SAVE_CONFLICT"
            ){

                return denied(409,code);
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

            // Never expose database errors,
            // SQL statements or connection details.

            return denied(
                503,
                "LOAN_DRAFT_SERVICE_UNAVAILABLE"
            );
        }

        return denied(
            404,
            "LOAN_OPERATION_NOT_FOUND"
        );
    };
}

module.exports=Object.freeze({
    createLoanDraftHttpAdapter
});