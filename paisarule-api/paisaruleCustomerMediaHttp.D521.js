"use strict";

const {createHash}=require("node:crypto");

const PREFIX="/owner/storage/customers/media/";

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const SHA=/^[a-f0-9]{64}$/;

const OPERATIONS=new Set([
    "start",
    "status",
    "part",
    "finish",
    "replace"
]);

const JSON_LIMIT=4096;

function failure(code,status=400) {

    const error=new Error(code);

    error.httpStatus=status;

    return error;
}

function uuid(value) {

    if(typeof value!=="string" || !UUID.test(value)) {

        throw failure("INVALID_MEDIA_IDENTITY");
    }

    return value;
}

function integer(value,min,max) {

    if(
        !Number.isSafeInteger(value) ||
        value<min ||
        value>max
    ) {

        throw failure("INVALID_MEDIA_INTEGER");
    }

    return value;
}

function checksum(value) {

    if(typeof value!=="string" || !SHA.test(value)) {

        throw failure("INVALID_MEDIA_CHECKSUM");
    }

    return value;
}

function exactKeys(input,keys) {

    if(
        !input ||
        typeof input!=="object" ||
        Array.isArray(input) ||
        Object.keys(input).length!==keys.length ||
        keys.some(
            key=>!Object.hasOwn(input,key)
        )
    ) {

        throw failure("INVALID_MEDIA_REQUEST_FIELDS");
    }
}

function response(status,data) {

    return new Response(JSON.stringify(data),{

        status,

        headers:{

            "Content-Type":"application/json; charset=utf-8",

            "Cache-Control":"no-store",

            "X-Content-Type-Options":"nosniff"
        }
    });
}

async function readBounded(request,limit) {

    const length=request.headers.get("content-length");

    if(length!==null) {

        if(!/^\d+$/.test(length)) {

            throw failure("INVALID_CONTENT_LENGTH");
        }

        const declared=Number(length);

        if(
            !Number.isSafeInteger(declared) ||
            declared<1 ||
            declared>limit
        ) {

            throw failure("MEDIA_REQUEST_TOO_LARGE",413);
        }
    }

    if(!request.body) {

        throw failure("MEDIA_REQUEST_BODY_REQUIRED");
    }

    const reader=request.body.getReader();

    const chunks=[];

    let total=0;

    try {

        while(true) {

            const result=await reader.read();

            if(result.done) {

                break;
            }

            if(!(result.value instanceof Uint8Array)) {

                throw failure("INVALID_BINARY_REQUEST");
            }

            total+=result.value.byteLength;

            if(total>limit) {

                throw failure("MEDIA_REQUEST_TOO_LARGE",413);
            }

            chunks.push(Buffer.from(result.value));
        }

        if(
            total===0 ||
            (
                length!==null &&
                Number(length)!==total
            )
        ) {

            throw failure("MEDIA_REQUEST_LENGTH_MISMATCH");
        }

        return Buffer.concat(chunks,total);

    } catch(error) {

        try {

            await reader.cancel();

        } catch {}

        throw error;

    } finally {

        reader.releaseLock();
    }
}

function parseJson(body) {

    try {

        return JSON.parse(

            new TextDecoder("utf-8",{fatal:true})
                .decode(body)

        );

    } catch {

        throw failure("INVALID_MEDIA_JSON");
    }
}

function validateJson(operation,input,maxPartBytes) {

    if(operation==="start") {

        exactKeys(input,[

            "mediaId",
            "draftId",
            "originalBytes",
            "originalSha256",
            "partBytes"
        ]);

        integer(input.originalBytes,1,5*1024**4);

        integer(input.partBytes,5242880,maxPartBytes);

        if(
            Math.ceil(
                input.originalBytes/input.partBytes
            )>10000
        ) {

            throw failure("MEDIA_PART_PLAN_UNSUPPORTED");
        }

        checksum(input.originalSha256);

    } else if(operation==="replace") {

        exactKeys(input,[

            "mediaId",
            "draftId",
            "revision",
            "originalBytes",
            "originalSha256"
        ]);

        integer(
            input.revision,
            1,
            Number.MAX_SAFE_INTEGER-1
        );

        integer(input.originalBytes,1,5*1024**4);

        checksum(input.originalSha256);

    } else {

        exactKeys(input,["mediaId","draftId"]);
    }

    uuid(input.mediaId);

    uuid(input.draftId);

    return Object.freeze({...input});
}

function createCustomerMediaHttp({

    releaseApproved=false,

    maxPartBytes=5242880,

    preAuthenticate,

    authenticateRequest,

    authorizeOperation,

    workflow,

    recovery,

    replacement

}) {

    integer(maxPartBytes,5242880,5368709120);

    if(

        typeof preAuthenticate!=="function" ||

        typeof authenticateRequest!=="function" ||

        typeof authorizeOperation!=="function" ||

        !workflow ||

        ["start","uploadPart","finish"].some(
            method=>typeof workflow[method]!=="function"
        ) ||

        typeof recovery?.status!=="function" ||

        typeof replacement?.replace!=="function"

    ) {

        throw Error("MEDIA_HTTP_BINDINGS_REQUIRED");
    }

    async function handle(request) {

        const url=new URL(request.url);

        if(!url.pathname.startsWith(PREFIX)) {

            return response(404,{error:"NOT_FOUND"});
        }

        const operation=url.pathname.slice(PREFIX.length);

        if(
            !OPERATIONS.has(operation) ||
            url.search
        ) {

            return response(404,{error:"NOT_FOUND"});
        }

        if(releaseApproved!==true) {

            return response(403,{

                error:"MEDIA_RELEASE_DISABLED"
            });
        }

        if(request.method!=="POST") {

            return response(405,{

                error:"METHOD_NOT_ALLOWED"
            });
        }

        try {

            const encoding=

                request.headers.get("content-encoding");

            if(
                encoding!==null &&
                encoding!=="identity"
            ) {

                throw failure(
                    "MEDIA_CONTENT_ENCODING_DENIED",415
                );
            }

            // Reject unsigned or untrusted callers before
            // receiving a potentially large binary request.

            const admission=await preAuthenticate({

                request,

                route:url.pathname,

                operation
            });

            if(!admission) {

                throw failure("MEDIA_AUTH_REQUIRED",401);
            }

            const isPart=operation==="part";

            const contentType=(

                request.headers.get("content-type") || ""

            ).split(";")[0].trim().toLowerCase();

            if(
                contentType!==
                    (
                        isPart ?

                        "application/octet-stream" :

                        "application/json"
                    )
            ) {

                throw failure(
                    "INVALID_MEDIA_CONTENT_TYPE",415
                );
            }

            let part=null;

            if(isPart) {

                const rawNumber=request.headers.get(
                    "x-paisarule-media-part-number"
                );

                if(
                    !rawNumber ||
                    !/^[1-9][0-9]{0,4}$/.test(rawNumber)
                ) {

                    throw failure("INVALID_PART_NUMBER");
                }

                part=Object.freeze({

                    mediaId:uuid(

                        request.headers.get(
                            "x-paisarule-media-id"
                        )
                    ),

                    draftId:uuid(

                        request.headers.get(
                            "x-paisarule-draft-id"
                        )
                    ),

                    partNumber:integer(

                        Number(rawNumber),1,10000
                    ),

                    sha256:checksum(

                        request.headers.get(
                            "x-paisarule-part-sha256"
                        )
                    )
                });
            }

            const body=await readBounded(

                request,

                isPart ? maxPartBytes : JSON_LIMIT
            );

            const bodySha256=createHash("sha256")

                .update(body)

                .digest("hex");

            // The actual production verifier must bind
            // route, method, session, nonce, timestamp,
            // body hash AND all binary part metadata.

            const identity=await authenticateRequest({

                request,

                admission,

                operation,

                route:url.pathname,

                bodySha256,

                part
            });

            if(
                !identity ||
                identity.role!=="OWNER" ||
                !identity.authority
            ) {

                throw failure("MEDIA_AUTH_REQUIRED",401);
            }

            if(isPart && bodySha256!==part.sha256) {

                throw failure(
                    "ORIGINAL_PART_SHA256_MISMATCH"
                );
            }

            const input=isPart ?

                part :

                validateJson(

                    operation,

                    parseJson(body),

                    maxPartBytes
                );

            // Must check current authenticated owner,
            // active draft and selected media association.
            // Mutation-level checks remain mandatory
            // inside the actual transactional services.

            const permitted=await authorizeOperation({

                identity,

                operation,

                input
            });

            if(permitted!==true) {

                throw failure(
                    "MEDIA_OPERATION_FORBIDDEN",403
                );
            }

            const authority=identity.authority;

            let result;

            switch(operation) {

                case "start":

                    result=await workflow.start(
                        authority,input
                    );

                    break;

                case "status":

                    result=await recovery.status(
                        authority,input
                    );

                    break;

                case "part":

                    result=await workflow.uploadPart(

                        authority,

                        input.mediaId,

                        input.partNumber,

                        body,

                        input.sha256
                    );

                    break;

                case "finish":

                    result=await workflow.finish(
                        authority,input.mediaId
                    );

                    break;

                case "replace":

                    result=await replacement.replace(
                        authority,input
                    );

                    break;
            }

            if(!result || typeof result!=="object") {

                throw Error("MEDIA_RESPONSE_REQUIRED");
            }

            // Strict public response projection.
            // Internal storage receipts and secrets
            // must never reach the browser.

            const fields=[

                "mediaId",
                "previousMediaId",
                "draftId",
                "revision",
                "status",
                "action",
                "reason",
                "originalBytes",
                "originalSha256",
                "partBytes",
                "partCount",
                "confirmedParts",
                "missingParts",
                "uncertainParts",
                "draftActive",
                "currentMedia",
                "saveRequested",
                "canContinueUpload",
                "canReplace",
                "readyForCustomerCommit",
                "committed",
                "replayed",
                "confirmed",
                "partNumber"
            ];

            const publicResult={};

            for(const field of fields) {

                if(Object.hasOwn(result,field)) {

                    publicResult[field]=result[field];
                }
            }

            if(Array.isArray(publicResult.confirmedParts)) {

                publicResult.confirmedParts=

                    publicResult.confirmedParts.map(

                        part=>typeof part==="number" ?

                            part :

                            {

                                partNumber:part.partNumber,

                                bytes:part.bytes,

                                sha256:part.sha256
                            }
                    );
            }

            return response(200,publicResult);

        } catch(error) {

            if(

                Number.isInteger(error.httpStatus) &&

                [400,401,403,413,415].includes(
                    error.httpStatus
                )

            ) {

                return response(error.httpStatus,{

                    error:error.message
                });
            }

            const conflicts=new Set([

                "MEDIA_OPERATION_BUSY",

                "MEDIA_REMOTE_RECOVERY_REQUIRED",

                "REPLACEMENT_DRAFT_REVISION_CONFLICT",

                "DURABLE_PART_INTENT_CONFLICT",

                "CONFIRMED_MEDIA_PART_CONFLICT",

                "CUSTOMER_SAVE_ALREADY_REQUESTED"
            ]);

            if(conflicts.has(error.message)) {

                return response(409,{

                    error:error.message,

                    reconcileRequired:true
                });
            }

            // Unknown outcomes must not be exposed
            // as a definite storage failure.

            return response(503,{

                error:"MEDIA_RECONCILIATION_REQUIRED",

                reconcileRequired:true
            });
        }
    }

    return Object.freeze({handle});
}

module.exports=Object.freeze({

    createCustomerMediaHttp
});