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

const {
    classifyRecoveryCommand,
    isRecoveryCommandOperation
}=require(
    "./paisaruleCollectionRecoveryAuthority.D521.cjs"
);

const ROUTES=Object.freeze({
    "/owner/storage/collections/quote":"COLLECTION_QUOTE",
    "/owner/storage/collections/save":"COLLECTION_SAVE",
    "/owner/storage/collections/list":"COLLECTION_LIST",
    "/owner/storage/collections/recover":"COLLECTION_RECOVER",

    "/owner/storage/loans/draft/create":"CREATE",

    "/owner/storage/loans/draft/save":"SAVE",

    "/owner/storage/loans/draft/get":"GET",

    "/owner/storage/loans/draft/list":"LIST_UNFINISHED", "/owner/storage/loans/draft/rejected":"LIST_REJECTED", "/owner/storage/loans/draft/commit":"FINAL_COMMIT", "/owner/storage/loans/draft/recover":"RECOVER_FINAL", "/owner/storage/loans/draft/history":"LIST_CUSTOMER_LOANS", "/owner/storage/loans/draft/details":"GET_LOAN_DETAILS", "/owner/storage/loans/draft/portfolio":"LIST_BRANCH_LOANS", "/owner/storage/loans/draft/confirmations":"LIST_COMMITTED_CONFIRMATIONS", "/owner/storage/loans/draft/document-upload":"UPLOAD_DOCUMENT", "/owner/storage/loans/draft/document-download":"DOWNLOAD_DOCUMENT", "/owner/storage/loans/draft/document-recovery":"RECOVER_DOCUMENTS", "/owner/storage/loans/draft/document-preview":"PREVIEW_DRAFT_DOCUMENT", "/owner/storage/loans/draft/document-remove":"REMOVE_DOCUMENT", "/owner/storage/loans/draft/reject":"REJECT_DRAFT"
});

const FIELDS=Object.freeze({

    COLLECTION_QUOTE:Object.freeze([
        "loanId",
        "receiptDate",
        "mode",
        "selectedEmiNumbers",
        "discountAmount"
    ]),


    COLLECTION_SAVE:Object.freeze([
        "requestId","loanId","expectedRevision",
        "mode","receiptDate","selectedEmiNumbers",
        "cashReceived","penaltyReceived",
        "discountAmount","manualPrincipalAmount",
        "paymentMethod","paymentReference","remarks"
    ]),

    COLLECTION_LIST:Object.freeze([
        "page","pageSize"
    ]),

    COLLECTION_RECOVER:Object.freeze([
        "requestId"
    ]),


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

    LIST_UNFINISHED:Object.freeze([]), LIST_REJECTED:Object.freeze([]), FINAL_COMMIT:Object.freeze(["draftId","requestId","revision"]), RECOVER_FINAL:Object.freeze(["draftId"]), LIST_CUSTOMER_LOANS:Object.freeze(["customerId","page","pageSize"]), GET_LOAN_DETAILS:Object.freeze(["loanId"]), LIST_BRANCH_LOANS:Object.freeze(["page","pageSize"]), LIST_COMMITTED_CONFIRMATIONS:Object.freeze(["limit"]), UPLOAD_DOCUMENT:Object.freeze(["metadata","base64","expectedScope"]), DOWNLOAD_DOCUMENT:Object.freeze(["loanId","customerId","mediaId"]), RECOVER_DOCUMENTS:Object.freeze(["draftId","customerId"]), PREVIEW_DRAFT_DOCUMENT:Object.freeze(["draftId","customerId","mediaId"]), REMOVE_DOCUMENT:Object.freeze(["draftId","customerId","mediaId","expectedRevision"]), REJECT_DRAFT:Object.freeze(["draftId","customerId","expectedRevision","requestId","rejectionReason"])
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

    if(operation==="COLLECTION_RECOVER"){

        try{

            classifyRecoveryCommand(parsed);

            return parsed;

        }catch{

            return null;
        }
    }

    const allowed=
        operation==="COLLECTION_QUOTE" &&
        parsed.mode==="CONTEXT"

        ? ["loanId","mode"]

        : operation==="COLLECTION_QUOTE" &&
        parsed.mode==="MANUAL"

        ? [
            ...FIELDS[operation],
            "cashReceived",
            "manualPrincipalAmount"
        ]

        : operation==="COLLECTION_QUOTE" &&
          parsed.mode==="PRECLOSE" &&
          Object.prototype.hasOwnProperty.call(
              parsed,"cashReceived"
          )

        ? [
            ...FIELDS[operation],
            "cashReceived"
        ]

        : FIELDS[operation];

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

function getServerLoanBusinessDate(clock = new Date()) {

    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(clock);

    const get = type =>
        parts.find(part => part.type === type)?.value;

    const date =
        get("year") + "-" +
        get("month") + "-" +
        get("day");

    if (
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        date < "2026-01-01"
    ) {
        throw Error("SERVER_LOAN_DATE_UNAVAILABLE");
    }

    return date;
}

function validateDraftBusinessDate(payload, clock = new Date()) {

    if (
        !payload ||
        typeof payload !== "object" ||
        Array.isArray(payload)
    ) {
        return false;
    }

    const date = payload.loanBusinessDate;

    if (
        typeof date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        date < "2026-01-01"
    ) {
        return false;
    }

    const parsed = new Date(
        date + "T00:00:00.000Z"
    );

    if (
        !Number.isFinite(parsed.getTime()) ||
        parsed.toISOString().slice(0,10) !== date
    ) {
        return false;
    }

    return date <= getServerLoanBusinessDate(clock);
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

        let operation=null;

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

            operation=ROUTES[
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

            // Classify only after signed admission
            // and exact authenticated body validation.

            if(operation==="COLLECTION_RECOVER"){

                operation=
                    classifyRecoveryCommand(input);
            }

            // Scope is derived from the authoritative
            // session lookup inside the transaction.
            // No client-supplied scope is forwarded.

            if(operation==="RECOVER_DOCUMENTS"){

                const runtime=options.documentReadRuntime;

                if(typeof runtime?.recoverDraft!=="function"){
                    return denied(
                        503,"DOCUMENT_CLOUD_NOT_RELEASED"
                    );
                }

                const uuid=
                    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

                if(
                    typeof input.draftId!=="string" ||
                    !uuid.test(input.draftId) ||
                    typeof input.customerId!=="string" ||
                    !/^PAISA-CUS-(?!000000$)\d{6}$/.test(input.customerId)
                ){
                    return denied(
                        400,"INVALID_DRAFT_DOCUMENT_RECOVERY_INPUT"
                    );
                }

                let result;

                try{

                    result=await runtime.recoverDraft({
                        authorization:verified.authorization,
                        input
                    });

                }catch(error){
                    const recoveryCodes=new Set([
                        "INVALID_STANDARD_DOCUMENT_CATEGORY",
                        "INVALID_DOCUMENT_CATEGORY",
                        "DATABASE_DOCUMENT_FINGERPRINT_MISMATCH",
                        "DATABASE_DOCUMENT_INTEGRITY_MISMATCH",
                        "DATABASE_DOCUMENT_KEY_MISMATCH",
                        "DATABASE_DOCUMENT_SCOPE_MISMATCH",
                        "INVALID_DATABASE_DOCUMENT_STATE",
                        "INVALID_DATABASE_TIMESTAMP",
                        "INVALID_DATABASE_TIMESTAMP_ORDER",
                        "INVALID_DATABASE_INTEGER",
                        "INVALID_DATABASE_ATTEMPT_COUNT",
                        "INVALID_DATABASE_FINGERPRINT",
                        "DRAFT_DOCUMENT_MANIFEST_MISMATCH",
                        "INVALID_DRAFT_DOCUMENT_MANIFEST",
                        "DRAFT_DOCUMENT_RECOVERY_IDENTITY_MISMATCH",
                        "DRAFT_DOCUMENT_RECOVERY_CONFLICT",
                        "DRAFT_DOCUMENT_RECOVERY_NOT_AVAILABLE",
                        "DRAFT_DOCUMENT_RECOVERY_AUTHORITY_REQUIRED",
                        "DOCUMENT_READ_TRANSACTION_FAILED",
                        "DOCUMENT_CLOUD_NOT_RELEASED",
                        "INVALID_DRAFT_RECOVERY_REVISION",
                        "42501","42703","42P01","22P02",
                        "25006","57014","40001","40P01"
                    ]);

                    console.warn(
                        "[PAISARULE_DOCUMENT_RECOVERY_FAILURE]",
                        recoveryCodes.has(error?.code)
                            ?error.code
                            :"UNCLASSIFIED"
                    );


                    if(error?.code==="DRAFT_DOCUMENT_RECOVERY_NOT_AVAILABLE"){
                        return denied(
                            404,"DRAFT_DOCUMENT_RECOVERY_NOT_AVAILABLE"
                        );
                    }

                    if(error?.code==="DRAFT_DOCUMENT_RECOVERY_CONFLICT"){
                        return denied(
                            409,"DRAFT_DOCUMENT_RECOVERY_CONFLICT"
                        );
                    }

                    if([
                        "LOAN_SESSION_REQUIRED",
                        "DOCUMENT_READ_AUTHORITY_REQUIRED",
                        "DOCUMENT_FINAL_READ_AUTHORITY_DENIED",
                        "DRAFT_DOCUMENT_RECOVERY_AUTHORITY_REQUIRED"
                    ].includes(error?.code)){
                        return denied(
                            403,"DOCUMENT_ACCESS_DENIED"
                        );
                    }

                    return denied(
                        503,"DOCUMENT_RECOVERY_UNAVAILABLE"
                    );
                }

                if(
                    !result ||
                    result.draftId!==input.draftId ||
                    result.customerId!==input.customerId ||
                    !Number.isSafeInteger(result.revision) ||
                    result.revision<1 ||
                    typeof result.manifestSyncRequired!=="boolean" ||
                    !Array.isArray(result.documents) ||
                    result.documents.length>1000
                ){
                    return denied(
                        503,"DOCUMENT_RECOVERY_UNAVAILABLE"
                    );
                }

                const seen=new Set();

                const documents=[];

                for(const item of result.documents){

                    if(
                        !item ||
                        typeof item.id!=="string" ||
                        !item.id ||
                        item.id.length>255 ||
                        typeof item.mediaId!=="string" ||
                        !uuid.test(item.mediaId) ||
                        seen.has(item.mediaId) ||
                        item.customerId!==input.customerId ||
                        !["loan","bonds","vehicle","collateral"].includes(item.categoryId) ||
                        !["application/pdf","image/jpeg","image/png","image/webp"].includes(item.mimeType) ||
                        item.type!==(item.mimeType==="application/pdf"?"pdf":"image") ||
                        typeof item.originalName!=="string" ||
                        item.originalName.length<1 ||
                        item.originalName.length>255 ||
                        typeof item.name!=="string" ||
                        item.name.length<1 ||
                        item.name.length>255 ||
                        typeof item.sha256!=="string" ||
                        !/^[a-f0-9]{64}$/.test(item.sha256) ||
                        !Number.isSafeInteger(item.size) ||
                        item.size<1 ||
                        item.size>8388608 ||
                        item.persistenceMode!=="cloud" ||
                        item.persisted!==true ||
                        typeof item.createdAt!=="string" ||
                        !Number.isFinite(Date.parse(item.createdAt))
                    ){
                        return denied(
                            503,"DOCUMENT_RECOVERY_UNAVAILABLE"
                        );
                    }

                    seen.add(item.mediaId);

                    // Explicit allowlist. Never forward
                    // original bytes or storage credentials.

                    documents.push({

                        id:item.id,

                        mediaId:item.mediaId,

                        customerId:item.customerId,

                        categoryId:item.categoryId,

                        originalName:item.originalName,

                        name:item.name,

                        mimeType:item.mimeType,

                        type:item.type,

                        size:item.size,

                        sha256:item.sha256,

                        createdAt:item.createdAt,

                        persistenceMode:"cloud",

                        persisted:true,

                        url:""
                    });
                }

                const payload={

                    success:true,

                    recovery:{

                        draftId:result.draftId,

                        customerId:result.customerId,

                        revision:result.revision,

                        manifestSyncRequired:
                            result.manifestSyncRequired,

                        documents
                    }
                };

                if(
                    Buffer.byteLength(
                        JSON.stringify(payload),
                        "utf8"
                    )>2162688
                ){
                    return denied(
                        503,"DOCUMENT_RECOVERY_RESPONSE_LIMIT"
                    );
                }

                return response(200,payload);
            }

            if(operation==="DOWNLOAD_DOCUMENT"){

                const runtime=options.documentReadRuntime;

                if(typeof runtime?.execute!=="function"){
                    return denied(
                        503,"DOCUMENT_CLOUD_NOT_RELEASED"
                    );
                }

                const uuid=
                    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

                if(
                    typeof input.loanId!=="string" ||
                    !uuid.test(input.loanId) ||
                    typeof input.mediaId!=="string" ||
                    !uuid.test(input.mediaId) ||
                    typeof input.customerId!=="string" ||
                    !/^PAISA-CUS-(?!000000$)\d{6}$/.test(input.customerId)
                ){
                    return denied(
                        400,"INVALID_DOCUMENT_READ_INPUT"
                    );
                }

                let result;

                try{

                    result=await runtime.execute({
                        authorization:verified.authorization,
                        input
                    });

                }catch(error){

                    if(error?.code==="DOCUMENT_NOT_AVAILABLE"){
                        return denied(
                            404,"DOCUMENT_NOT_AVAILABLE"
                        );
                    }

                    if([
                        "LOAN_SESSION_REQUIRED",
                        "DOCUMENT_READ_AUTHORITY_REQUIRED",
                        "DOCUMENT_FINAL_READ_AUTHORITY_DENIED"
                    ].includes(error?.code)){
                        return denied(
                            403,"DOCUMENT_ACCESS_DENIED"
                        );
                    }

                    return denied(
                        503,"DOCUMENT_READ_UNAVAILABLE"
                    );
                }

                if(
                    !result ||
                    result.loanId!==input.loanId ||
                    result.customerId!==input.customerId ||
                    result.mediaId!==input.mediaId ||
                    !Number.isSafeInteger(result.size) ||
                    result.size<1 ||
                    result.size>8388608 ||
                    typeof result.base64!=="string" ||
                    result.base64.length!==Math.ceil(result.size/3)*4 ||
                    typeof result.sha256!=="string" ||
                    !/^[a-f0-9]{64}$/.test(result.sha256)
                ){
                    return denied(
                        503,"DOCUMENT_READ_UNAVAILABLE"
                    );
                }

                return response(200,{
                    success:true,
                    document:{
                        loanId:result.loanId,
                        customerId:result.customerId,
                        mediaId:result.mediaId,
                        originalName:result.originalName,
                        mimeType:result.mimeType,
                        size:result.size,
                        sha256:result.sha256,
                        base64:result.base64
                    }
                });
            }

            if(operation==="PREVIEW_DRAFT_DOCUMENT"){

                const runtime=options.documentReadRuntime;

                if(typeof runtime?.previewDraft!=="function"){
                    return denied(
                        503,"DOCUMENT_CLOUD_NOT_RELEASED"
                    );
                }

                const uuid=
                    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

                if(
                    typeof input.draftId!=="string" ||
                    !uuid.test(input.draftId) ||
                    typeof input.mediaId!=="string" ||
                    !uuid.test(input.mediaId) ||
                    typeof input.customerId!=="string" ||
                    !/^PAISA-CUS-(?!000000$)\d{6}$/.test(input.customerId)
                ){
                    return denied(
                        400,"INVALID_DOCUMENT_READ_INPUT"
                    );
                }

                let result;

                try{

                    result=await runtime.previewDraft({
                        authorization:verified.authorization,
                        input
                    });

                }catch(error){

                    if(error?.code==="DOCUMENT_NOT_AVAILABLE"){
                        return denied(
                            404,"DOCUMENT_NOT_AVAILABLE"
                        );
                    }

                    if([
                        "LOAN_SESSION_REQUIRED",
                        "DOCUMENT_READ_AUTHORITY_REQUIRED",
                        "DOCUMENT_FINAL_READ_AUTHORITY_DENIED"
                    ].includes(error?.code)){
                        return denied(
                            403,"DOCUMENT_ACCESS_DENIED"
                        );
                    }

                    return denied(
                        503,"DOCUMENT_READ_UNAVAILABLE"
                    );
                }

                if(
                    !result ||
                    result.draftId!==input.draftId ||
                    result.customerId!==input.customerId ||
                    result.mediaId!==input.mediaId ||
                    !Number.isSafeInteger(result.size) ||
                    result.size<1 ||
                    result.size>8388608 ||
                    typeof result.base64!=="string" ||
                    result.base64.length!==Math.ceil(result.size/3)*4 ||
                    typeof result.sha256!=="string" ||
                    !/^[a-f0-9]{64}$/.test(result.sha256)
                ){
                    return denied(
                        503,"DOCUMENT_READ_UNAVAILABLE"
                    );
                }

                return response(200,{
                    success:true,
                    document:{
                        draftId:result.draftId,
                        customerId:result.customerId,
                        mediaId:result.mediaId,
                        originalName:result.originalName,
                        mimeType:result.mimeType,
                        size:result.size,
                        sha256:result.sha256,
                        base64:result.base64
                    }
                });
            }

            if(operation==="UPLOAD_DOCUMENT"){
                const runtime=options.documentRuntime;
                if(typeof runtime?.upload!=="function"){
                    return denied(503,"DOCUMENT_CLOUD_NOT_RELEASED");
                }

                const encoded=input.base64;
                if(typeof encoded!=="string" ||
                   encoded.length<4 || encoded.length>11184812 ||
                   encoded.length%4!==0 ||
                   !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)){
                    return denied(400,"INVALID_DOCUMENT_ENCODING");
                }

                const bytes=Buffer.from(encoded,"base64");
                if(bytes.length<1 || bytes.length>8388608 ||
                   bytes.toString("base64")!==encoded){
                    return denied(400,"INVALID_DOCUMENT_BYTES");
                }

                const scope=input.expectedScope;
                const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
                if(!scope || Object.keys(scope).length!==3 ||
                   !["ownerId","businessId","branchId"].every(k=>
                       typeof scope[k]==="string" && uuid.test(scope[k]))){
                    return denied(400,"INVALID_DOCUMENT_SCOPE");
                }

                const result=await runtime.upload({
                    authorization:verified.authorization,
                    metadata:input.metadata,
                    expectedScope:scope,bytes
                });

                if(result?.status!=="VERIFIED" || !result.record){
                    return denied(503,"DOCUMENT_VERIFICATION_REQUIRED");
                }

                const row=result.record;

                return response(200,{
                    success:true,status:"VERIFIED",
                    document:{
                        mediaId:row.mediaId,
                        documentId:row.documentId,
                        requestId:row.requestId,
                        draftId:row.draftId,
                        customerId:row.customerId,
                        revision:row.revision,
                        size:row.verifiedSize,
                        sha256:row.verifiedSha256
                    }
                });
            }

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

            if (
                (operation === "CREATE" ||
                 operation === "SAVE") &&
                !validateDraftBusinessDate(input.payload)
            ) {
                return denied(
                    400,
                    "INVALID_LOAN_BUSINESS_DATE"
                );
            }


            if(operation==="REMOVE_DOCUMENT"){

                const uuid=
                    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

                if(
                    typeof input.draftId!=="string" ||
                    !uuid.test(input.draftId) ||
                    typeof input.mediaId!=="string" ||
                    !uuid.test(input.mediaId) ||
                    typeof input.customerId!=="string" ||
                    !/^PAISA-CUS-(?!000000$)\d{6}$/.test(input.customerId) ||
                    !Number.isSafeInteger(input.expectedRevision) ||
                    input.expectedRevision<1
                ){

                    return denied(
                        400,
                        "INVALID_DOCUMENT_REMOVE_INPUT"
                    );
                }
            }

            // T150: Cloud rejection input validation.
            if(operation==="REJECT_DRAFT"){

                const uuid=
                    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

                const reason=input.rejectionReason;

                if(
                    Object.keys(input).length!==5 ||
                    typeof input.draftId!=="string" ||
                    !uuid.test(input.draftId) ||
                    typeof input.requestId!=="string" ||
                    !uuid.test(input.requestId) ||
                    typeof input.customerId!=="string" ||
                    !/^PAISA-CUS-(?!000000$)\d{6}$/.test(input.customerId) ||
                    !Number.isSafeInteger(input.expectedRevision) ||
                    input.expectedRevision<1 ||
                    input.expectedRevision>=Number.MAX_SAFE_INTEGER ||
                    typeof reason!=="string" ||
                    reason.trim().length===0 ||
                    reason.trim().length>1000 ||
                    reason.includes("\u0000")
                ){

                    return denied(
                        400,
                        "INVALID_LOAN_REJECT_INPUT"
                    );
                }
            }

            const result=await transaction.execute(
                verified.authorization,
                operation,
                input
            );


            if(
                operation==="COLLECTION_QUOTE" &&
                input.mode==="CONTEXT"
            ){

                const validDate=value=>
                    typeof value==="string" &&
                    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
                    Number.isFinite(Date.parse(value)) &&
                    new Date(value).toISOString().slice(0,10)===value;

                if(
                    !result ||
                    result.mode!=="CONTEXT" ||
                    result.loanId!==input.loanId ||
                    result.previewOnly!==true ||
                    typeof result.revision!=="string" ||
                    !/^[1-9][0-9]*$/.test(result.revision) ||
                    !validDate(result.serverDate) ||
                    !validDate(result.loanDate) ||
                    !validDate(result.minimumCollectionDate) ||
                    result.maximumCollectionDate!==result.serverDate ||
                    result.minimumCollectionDate<result.loanDate ||
                    result.minimumCollectionDate>result.serverDate ||
                    (
                        result.latestCollectionDate===null
                        ? result.minimumCollectionDate!==result.loanDate
                        : !validDate(result.latestCollectionDate) ||
                          result.latestCollectionDate!==result.minimumCollectionDate
                    ) ||
                    typeof result.customerId!=="string" ||
                    typeof result.loanNumber!=="string" ||
                    typeof result.collectionNumber!=="string" ||
                    typeof result.receiptNumber!=="string"
                ){

                    return denied(
                        503,
                        "COLLECTION_CONTEXT_UNAVAILABLE"
                    );
                }

                return response(200,{
                    success:true,
                    quote:result
                });
            }

            if(operation==="COLLECTION_QUOTE"){

                if(
                    !result ||
                    result.loanId!==input.loanId ||
                    result.receiptDate!==input.receiptDate ||
                    result.mode!==input.mode ||
                    result.requestedDiscount!==input.discountAmount ||
                    JSON.stringify(result.selectedEmiNumbers)!==
                        JSON.stringify(input.selectedEmiNumbers) ||
                    typeof result.revision!=="string" ||
                    !/^[1-9][0-9]*$/.test(result.revision) ||
                    result.principalWaiver!==0 ||
                    (
                        input.mode==="PRECLOSE" &&
                        (
                            ![
                                result.cashReceived,
                                result.normalTotalPayable,
                                result.maximumExtraAmount,
                                result.extraAmount,
                                result.requiredCash,
                                result.maximumCash,
                                result.futureInterestSaving,
                                result.emiWaiver,
                                result.penaltyWaiver
                            ].every(value=>
                                typeof value==="number" &&
                                Number.isFinite(value) &&
                                value>=0
                            ) ||
                            (
                                Object.prototype.hasOwnProperty.call(
                                    input,"cashReceived"
                                ) &&
                                result.cashReceived!==input.cashReceived
                            ) ||
                            result.remainingOutstanding!==0 ||
                            result.extraAmount>result.maximumExtraAmount ||
                            result.cashReceived>result.maximumCash ||
                            result.cashReceived<result.protectedPrincipal ||
                            result.maximumDiscount<input.discountAmount ||
                            Math.round(result.requiredCash*100)+
                                Math.round(result.extraAmount*100)!==
                                Math.round(result.cashReceived*100) ||
                            Math.round(result.emiWaiver*100)+
                                Math.round(result.penaltyWaiver*100)!==
                                Math.round(input.discountAmount*100)
                        )
                    ) ||
                    (
                        input.mode==="MANUAL" &&
                        (
                            result.cashReceived!==input.cashReceived ||
                            result.manualPrincipalAmount!==
                                input.manualPrincipalAmount ||
                            ![
                                result.minimumCash,
                                result.maximumDiscount,
                                result.emiWaiver,
                                result.penaltyWaiver
                            ].every(value=>
                                typeof value==="number" &&
                                Number.isFinite(value) &&
                                value>=0
                            ) ||
                            result.maximumDiscount<input.discountAmount ||
                            Math.round(result.emiWaiver*100)+
                                Math.round(result.penaltyWaiver*100)!==
                                Math.round(input.discountAmount*100)
                        )
                    ) ||
                    ![
                        result.maximumDiscount,
                        result.cashReceived,
                        result.protectedPrincipal,
                        result.totalPayable
                    ].every(value=>
                        typeof value==="number" &&
                        Number.isFinite(value) &&
                        value>=0
                    ) ||
                    result.cashReceived<result.protectedPrincipal
                ){

                    return denied(
                        503,
                        "COLLECTION_QUOTE_UNAVAILABLE"
                    );
                }

                return response(200,{
                    success:true,
                    quote:result
                });
            }

            if(operation==="COLLECTION_SAVE"){

                // transaction.execute returns only
                // after confirmed PostgreSQL COMMIT.

                if(
                    !result ||
                    typeof result.alreadyCommitted!=="boolean" ||
                    typeof result.collection?.id!=="string" ||
                    result.collection.loanId!==input.loanId ||
                    result.collection.paymentAmount!==input.cashReceived ||
                    result.collection.discountAmount!==input.discountAmount ||
                    result.collection.paymentMethod!==input.paymentMethod ||
                    result.collection.paymentReference!==input.paymentReference.trim() ||
                    result.collection.remarks!==input.remarks.trim() ||
                    typeof result.collection.receiptNumber!=="string"
                ){

                    return response(503,{
                        success:false,
                        error:"COLLECTION_RECONCILIATION_REQUIRED",
                        recoveryRequired:true,
                        automaticRetry:false
                    });
                }

                return response(
                    result.alreadyCommitted?200:201,
                    {
                        success:true,
                        status:"COMMITTED",
                        requestId:input.requestId,
                        replayed:result.alreadyCommitted,
                        collection:result.collection
                    }
                );
            }

            if(operation==="COLLECTION_LIST"){

                if(
                    !result ||
                    result.page!==input.page ||
                    result.pageSize!==input.pageSize ||
                    !Number.isSafeInteger(result.total) ||
                    result.total<0 ||
                    !Array.isArray(result.collections) ||
                    result.collections.length!==Math.min(
                        input.pageSize,
                        Math.max(
                            0,
                            result.total-
                            (input.page-1)*input.pageSize
                        )
                    )
                ){

                    return denied(
                        503,"COLLECTION_LIST_UNAVAILABLE"
                    );
                }

                return response(200,{
                    success:true,
                    page:result.page,
                    pageSize:result.pageSize,
                    total:result.total,
                    collections:result.collections
                });
            }

            if(isRecoveryCommandOperation(operation)){

                const expected=input.operation;

                let valid=
                    result &&
                    result.operation===expected;

                if(valid && expected==="DISCOVER"){

                    valid=
                        typeof result.found==="boolean" &&
                        (
                            result.found===false
                                ? result.intent===null &&
                                  result.collection===null
                                : (
                                    typeof result.intent?.requestId==="string" &&
                                    (
                                        result.intent.state==="PREPARED"
                                            ? result.collection===null
                                            : result.intent.state==="COMMITTED" &&
                                              typeof result.intent.collectionId==="string" &&
                                              result.collection?.id===
                                                result.intent.collectionId
                                    )
                                )
                        );
                }

                if(valid && expected==="PREPARE"){

                    valid=
                        typeof result.alreadyPrepared==="boolean" &&
                        result.intent?.requestId===
                            input.request.requestId &&
                        result.intent?.loanId===
                            input.request.loanId &&
                        [
                            "PREPARED",
                            "COMMITTED",
                            "CANCELLED"
                        ].includes(result.intent?.state);
                }

                if(valid && expected==="CANCEL"){

                    valid=
                        result.intent?.requestId===
                            input.requestId &&
                        result.intent?.state==="CANCELLED";
                }

                if(valid && expected==="ACKNOWLEDGE"){

                    valid=
                        result.acknowledged===true &&
                        result.requestId===input.requestId &&
                        result.collectionId===input.collectionId &&
                        Number.isFinite(
                            Date.parse(result.acknowledgedAt)
                        );
                }

                if(!valid){

                    return response(503,{

                        success:false,

                        error:"COLLECTION_RECONCILIATION_REQUIRED",

                        recoveryRequired:true,

                        automaticRetry:false
                    });
                }

                const payload={

                    ...result,

                    success:true
                };

                if(
                    Buffer.byteLength(
                        JSON.stringify(payload),
                        "utf8"
                    )>2162688
                ){

                    return response(503,{

                        success:false,

                        error:"COLLECTION_RECONCILIATION_REQUIRED",

                        recoveryRequired:true,

                        automaticRetry:false
                    });
                }

                return response(200,payload);
            }

            if(operation==="COLLECTION_RECOVER"){

                if(
                    !result ||
                    typeof result.found!=="boolean" ||
                    (result.found &&
                        typeof result.collection?.id!=="string") ||
                    (!result.found &&
                        result.collection!==null)
                ){

                    return denied(
                        503,"COLLECTION_RECOVERY_UNAVAILABLE"
                    );
                }

                return response(200,{
                    success:true,
                    requestId:input.requestId,
                    found:result.found,
                    collection:result.collection
                });
            }




            if(operation==="REMOVE_DOCUMENT"){

                if(
                    !result ||
                    result.draftId!==input.draftId ||
                    result.revision!==input.expectedRevision+1 ||
                    result.status!=="UNFINISHED" ||
                    result.payload?.customerId!==input.customerId ||
                    !Array.isArray(result.payload?.documents) ||
                    result.payload.documents.some(
                        item=>item?.mediaId===input.mediaId
                    )
                ){

                    return response(503,{
                        success:false,
                        error:"DOCUMENT_REMOVE_RECONCILIATION_REQUIRED",
                        recoveryRequired:true,
                        automaticRetry:false
                    });
                }

                return response(200,{
                    success:true,
                    removedMediaId:input.mediaId,
                    draft:result
                });
            }

            // T150: Confirm only the server-returned
            // terminal rejection matching this request.
            if(operation==="REJECT_DRAFT"){

                const rejection=result?.payload?.rejection;

                if(
                    !result ||
                    result.draftId!==input.draftId ||
                    result.status!=="REJECTED" ||
                    result.revision!==input.expectedRevision+1 ||
                    result.payload?.customerId!==input.customerId ||
                    rejection?.requestId!==input.requestId ||
                    rejection?.originalRevision!==input.expectedRevision ||
                    rejection?.reason!==input.rejectionReason.trim()
                ){

                    return response(503,{
                        success:false,
                        error:"LOAN_REJECT_RECONCILIATION_REQUIRED",
                        recoveryRequired:true,
                        automaticRetry:false
                    });
                }

                return response(200,{
                    success:true,
                    status:"REJECTED",
                    draftId:result.draftId,
                    requestId:rejection.requestId,
                    revision:result.revision,
                    originalRevision:rejection.originalRevision,
                    customerId:result.payload.customerId
                });
            }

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

            if(operation==="LIST_REJECTED"){

                if(!Array.isArray(result)){
                    throw Error("INVALID_REJECTED_LIST_RESULT");
                }

                return response(
                    200,
                    {
                        success:true,
                        applications:result
                    }
                );
            }

            if(operation==="LIST_UNFINISHED"){

                return response(
                    200,
                    {
                        success:true,
                        drafts:result, serverBusinessDate:getServerLoanBusinessDate()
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

            if(operation?.startsWith("COLLECTION_")){

                const collectionCode=
                    error?.code || error?.message;

                if([
                    "RECOVERY_COMMAND_REQUIRED",
                    "RECOVERY_COMMAND_FIELDS_INVALID",
                    "RECOVERY_REQUEST_ID_INVALID",
                    "RECOVERY_SAVE_REQUEST_REQUIRED",
                    "RECOVERY_OPERATION_NOT_ALLOWED",
                    "RECOVERY_ACK_IDENTITY_INVALID",
                    "RECOVERY_COMMAND_OPERATION_MISMATCH",
                    "INTENT_REQUEST_ID_INVALID",
                    "INTENT_LOAN_ID_INVALID",
                    "ACK_COLLECTION_ID_INVALID"
                ].includes(collectionCode)){

                    return denied(400,collectionCode);
                }

                if([
                    "INTENT_WRITE_NOT_ALLOWED",
                    "INTENT_DATABASE_SCOPE_MISMATCH",
                    "INTENT_AUTHENTICATED_SCOPE_REQUIRED",
                    "RECOVERY_OWNER_AUTHORITY_REQUIRED",
                    "RECOVERY_ACK_AUTHORITY_REQUIRED"
                ].includes(collectionCode)){

                    return denied(
                        403,
                        "COLLECTION_ACCESS_DENIED"
                    );
                }

                if([
                    "PREVIOUS_COLLECTION_INTENT_PENDING",
                    "COLLECTION_INTENT_REQUIRED",
                    "COLLECTION_INTENT_CANCELLED",
                    "COLLECTION_INTENT_NOT_FOUND",
                    "COMMITTED_COLLECTION_CANNOT_CANCEL",
                    "COMMITTED_RECEIPT_ACK_REQUIRED",
                    "ACK_RECEIPT_IDENTITY_MISMATCH",
                    "LOAN_NOT_COLLECTIBLE"
                ].includes(collectionCode)){

                    return denied(409,collectionCode);
                }

                if([
                    "RECOVERY_RECEIPT_RECONCILIATION_REQUIRED",
                    "INTENT_STORED_IDENTITY_MISMATCH",
                    "INTENT_RECEIPT_IDENTITY_MISMATCH",
                    "INTENT_COMMIT_NOT_CONFIRMED",
                    "INTENT_COMMIT_TRANSITION_FAILED",
                    "RECEIPT_ACK_NOT_CONFIRMED",
                    "MULTIPLE_UNRESOLVED_COLLECTION_INTENTS"
                ].includes(collectionCode)){

                    return response(503,{

                        success:false,

                        error:"COLLECTION_RECONCILIATION_REQUIRED",

                        recoveryRequired:true,

                        automaticRetry:false
                    });
                }

                if([
                    "LOAN_DRAFT_COMMIT_OUTCOME_UNKNOWN",
                    "COLLECTION_RECONCILIATION_REQUIRED"
                ].includes(collectionCode)){

                    return response(503,{
                        success:false,
                        error:"COLLECTION_RECONCILIATION_REQUIRED",
                        recoveryRequired:true,
                        automaticRetry:false
                    });
                }

                if([
                    "LOAN_WRITE_NOT_ALLOWED",
                    "COLLECTION_WRITE_NOT_ALLOWED",
                    "COLLECTION_TRANSACTION_SCOPE_MISMATCH"
                ].includes(collectionCode)){

                    return denied(403,"COLLECTION_ACCESS_DENIED");
                }

                if([
                    "LOAN_REVISION_CHANGED",
                    "IDEMPOTENCY_REQUEST_CONFLICT",
                    "COLLECTION_BEFORE_LATEST_RECEIPT"
                ].includes(collectionCode)){

                    return denied(409,collectionCode);
                }

                if([
                    "MANUAL_QUOTE_INPUT_INVALID",
                    "MANUAL_AMOUNT_INVALID",
                    "MANUAL_PRECISION_INVALID",
                    "MANUAL_CASH_INVALID",
                    "MANUAL_UNVERIFIED_EXCESS_CASH",
                    "MANUAL_OUTSTANDING_RECONCILIATION_REQUIRED",
                    "MANUAL_PENALTY_QUOTE_CHANGED",
                    "QUOTE_INPUT_REQUIRED",
                    "QUOTE_FIELDS_INVALID",
                    "QUOTE_LOAN_ID_INVALID",
                    "QUOTE_DATE_INVALID",
                    "QUOTE_MODE_INVALID",
                    "QUOTE_SELECTION_INVALID",
                    "QUOTE_EMI_REQUIRED",
                    "QUOTE_SINGLE_EMI_REQUIRED",
                    "QUOTE_PRECLOSE_SELECTION_INVALID",
                    "QUOTE_EMI_DISCOUNT_INVALID",
                    "QUOTE_AMOUNT_INVALID",
                    "QUOTE_AMOUNT_PRECISION_INVALID",
                    "QUOTE_DISCOUNT_EXCEEDS_ELIGIBLE",
                    "QUOTE_DATE_OUT_OF_RANGE",
                    "COLLECTION_INPUT_FIELDS_INVALID",
                    "COLLECTION_REQUEST_ID_INVALID",
                    "COLLECTION_REVISION_INVALID",
                    "COLLECTION_LOAN_ID_INVALID",
                    "COLLECTION_MODE_INVALID",
                    "COLLECTION_PAGINATION_INVALID",
                    "COLLECTION_EMI_SELECTION_INVALID",
                    "COLLECTION_AMOUNT_INVALID",
                    "COLLECTION_AMOUNT_PRECISION_INVALID",
                    "COLLECTION_DATE_OUT_OF_RANGE",
                    "COLLECTION_PAYMENT_METHOD_INVALID",
                    "COLLECTION_PAYMENT_REFERENCE_INVALID",
                    "COLLECTION_REMARKS_INVALID",
                    "COLLECTION_PRECLOSE_REASON_REQUIRED",
                    "EMPTY_COLLECTION_REJECTED",
                    "DISCOUNT_EXCEEDS_ELIGIBLE_AMOUNT",
                    "PRECLOSE_DISCOUNT_EXCEEDS_ELIGIBLE",
                    "MATURITY_DISCOUNT_EXCEEDS_CAP",
                    "MATURITY_SETTLEMENT_REQUIRED"
                ].includes(collectionCode)){

                    return denied(400,collectionCode);
                }
            }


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
                [
                    "paisarule_loan_one_unfinished_mode_d521",
                    "paisarule_loan_one_unfinished_gold_f8"
                ].includes(error?.constraint)
            ){

                return denied(
                    409,
                    "LOAN_UNFINISHED_DRAFT_EXISTS"
                );
            }


            if(code==="INVALID_LOAN_RECOVERY_REQUEST"){

                return denied(400,code);
            }

            if(code==="INVALID_LOAN_BUSINESS_DATE"){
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

            if([
                "DOCUMENT_REMOVE_DRAFT_NOT_AVAILABLE",
                "DOCUMENT_REMOVE_NOT_AVAILABLE"
            ].includes(code)){

                return denied(404,code);
            }

            if([
                "DOCUMENT_REMOVE_MANIFEST_MISMATCH",
                "INVALID_DOCUMENT_REMOVE_MANIFEST"
            ].includes(code)){

                return denied(409,code);
            }

            if([
                "INVALID_DOCUMENT_REMOVE_INPUT",
                "INVALID_DOCUMENT_REMOVE_CUSTOMER"
            ].includes(code)){

                return denied(400,code);
            }

            if(operation==="REJECT_DRAFT"){

                if([
                    "INVALID_LOAN_REJECT_INPUT",
                    "INVALID_LOAN_REJECT_CUSTOMER",
                    "INVALID_LOAN_REJECTION_REASON"
                ].includes(code)){

                    return denied(400,code);
                }

                if(code==="LOAN_REJECT_DRAFT_NOT_AVAILABLE"){

                    return denied(404,code);
                }

                if([
                    "LOAN_REJECT_ALREADY_COMPLETED",
                    "LOAN_REJECT_METADATA_CONFLICT",
                    "LOAN_DRAFT_SAVE_CONFLICT"
                ].includes(code)){

                    return denied(409,code);
                }

                if([
                    "LOAN_DRAFT_COMMIT_OUTCOME_UNKNOWN",
                    "LOAN_REJECT_CONFIRMATION_MISMATCH"
                ].includes(code)){

                    return response(503,{
                        success:false,
                        error:"LOAN_REJECT_RECONCILIATION_REQUIRED",
                        recoveryRequired:true,
                        automaticRetry:false
                    });
                }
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

            if (operation === "UPLOAD_DOCUMENT") {

                require("./paisaruleLoanDocumentSafeDiagnostics.D521.cjs")
                    .logFailure("SIGNED_UPLOAD", code);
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