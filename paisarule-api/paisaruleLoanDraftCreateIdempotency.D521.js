"use strict";

const {
    createHash
}=require("node:crypto");

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

function fail(code){

    const error=Error(code);

    error.code=code;

    throw error;
}

function canonical(value,depth=0){

    if(depth>64){

        fail("INVALID_LOAN_DRAFT_PAYLOAD");
    }

    if(value===null){

        return "null";
    }

    if(typeof value==="string" ||
       typeof value==="boolean"){

        return JSON.stringify(value);
    }

    if(typeof value==="number"){

        if(!Number.isFinite(value)){

            fail("INVALID_LOAN_DRAFT_PAYLOAD");
        }

        return JSON.stringify(value);
    }

    if(Array.isArray(value)){

        return "["+
            value.map(item=>
                canonical(item,depth+1)
            ).join(",")+
            "]";
    }

    if(
        value &&
        typeof value==="object" &&
        (
            Object.getPrototypeOf(value)===
                Object.prototype ||
            Object.getPrototypeOf(value)===null
        )
    ){

        return "{"+
            Object.keys(value)
                .sort()
                .map(key=>
                    JSON.stringify(key)+":"+
                    canonical(value[key],depth+1)
                )
                .join(",")+
            "}";
    }

    fail("INVALID_LOAN_DRAFT_PAYLOAD");
}

function normalizeInput(input){

    if(
        !input ||
        typeof input!=="object" ||
        Array.isArray(input)
    ){

        fail("LOAN_DRAFT_INPUT_REQUIRED");
    }

    const fields=[
        "requestId",
        "mode",
        "currentStep",
        "payload"
    ];

    const keys=Object.keys(input);

    if(
        keys.length!==fields.length ||
        !keys.every(key=>
            fields.includes(key)
        )
    ){

        fail("INVALID_LOAN_REQUEST_FIELDS");
    }

    if(
        typeof input.requestId!=="string" ||
        !UUID.test(input.requestId)
    ){

        fail("INVALID_LOAN_CREATE_REQUEST_ID");
    }

    if(
        input.mode!=="STANDARD" &&
        input.mode!=="GOLD"
    ){

        fail("INVALID_LOAN_DRAFT_MODE");
    }

    if(
        !Number.isInteger(input.currentStep) ||
        input.currentStep<1 ||
        input.currentStep>6
    ){

        fail("INVALID_LOAN_DRAFT_STEP");
    }

    if(
        !input.payload ||
        typeof input.payload!=="object" ||
        Array.isArray(input.payload)
    ){

        fail("INVALID_LOAN_DRAFT_PAYLOAD");
    }

    const payloadJson=canonical(
        input.payload
    );

    if(
        Buffer.byteLength(
            payloadJson,"utf8"
        )>2097152
    ){

        fail("LOAN_DRAFT_PAYLOAD_TOO_LARGE");
    }

    const createInput={

        mode:input.mode,

        currentStep:input.currentStep,

        payload:JSON.parse(payloadJson)
    };

    const fingerprint=createHash("sha256")

        .update(
            canonical(createInput),
            "utf8"
        )

        .digest("hex");

    return {

        requestId:input.requestId,

        createInput,

        fingerprint
    };
}

async function createIdempotentLoanDraft(
    client,
    scope,
    repository,
    input
){

    if(
        typeof client?.query!=="function" ||
        typeof repository?.create!=="function" ||
        typeof repository?.get!=="function"
    ){

        fail(
            "LOAN_IDEMPOTENCY_DEPENDENCIES_REQUIRED"
        );
    }

    const normalized=normalizeInput(input);

    const parameters=[

        scope.ownerId,

        scope.businessId,

        scope.branchId,

        normalized.requestId
    ];

    // Must run inside an authenticated transaction.
    // Use READ COMMITTED so a waiting transaction
    // observes the preceding committed request.

    const state=await client.query(`
        SELECT

            current_setting(
                'transaction_isolation'
            ) AS isolation,

            current_setting(
                'paisarule.owner_id',true
            ) AS owner_id,

            current_setting(
                'paisarule.business_id',true
            ) AS business_id,

            current_setting(
                'paisarule.branch_id',true
            ) AS branch_id
    `);

    const row=state.rows[0];

    if(
        state.rows.length!==1 ||
        row.isolation!=="read committed" ||
        row.owner_id!==scope.ownerId ||
        row.business_id!==scope.businessId ||
        row.branch_id!==scope.branchId
    ){

        fail("LOAN_IDEMPOTENCY_SCOPE_INVALID");
    }

    // Serialize identical scoped request IDs.
    // Different IDs may occasionally share a
    // hash lock, but cannot share the SQL identity.

    const lockKey=JSON.stringify([

        "PAISARULE_LOAN_DRAFT_CREATE_V1",

        ...parameters
    ]);

    await client.query(`
        SELECT pg_advisory_xact_lock(
            hashtextextended($1::text,0)
        )
    `,[lockKey]);

    const existing=await client.query(`
        SELECT

            draft_id,

            payload_sha256

        FROM
            public.paisarule_loan_draft_create_requests

        WHERE owner_id=$1
          AND business_id=$2
          AND branch_id=$3
          AND request_id=$4
    `,parameters);

    if(existing.rowCount>1){

        fail("LOAN_CREATE_REQUEST_AMBIGUOUS");
    }

    if(existing.rowCount===1){

        const previous=existing.rows[0];

        if(
            previous.payload_sha256!==
            normalized.fingerprint
        ){

            fail(
                "LOAN_CREATE_REQUEST_PAYLOAD_CONFLICT"
            );
        }

        // The original draft may have advanced
        // to a later step after its creation.
        // Compare the immutable CREATE fingerprint,
        // not the latest mutable draft payload.

        const recovered=await repository.get(
            previous.draft_id
        );

        if(recovered===null){

            // Never create a replacement draft
            // for a committed or closed request.

            fail(
                "LOAN_CREATE_REQUEST_ALREADY_FINALIZED"
            );
        }

        return {

            ...recovered,

            createReplayed:true
        };
    }

    const draft=await repository.create(
        normalized.createInput
    );

    if(!UUID.test(draft?.draftId||"")){

        fail("INVALID_CREATED_LOAN_DRAFT_ID");
    }

    const inserted=await client.query(`
        INSERT INTO
            public.paisarule_loan_draft_create_requests (

                owner_id,
                business_id,
                branch_id,
                request_id,
                draft_id,
                payload_sha256
            )

        VALUES ($1,$2,$3,$4,$5,$6)

        RETURNING request_id

    `,[

        ...parameters,

        draft.draftId,

        normalized.fingerprint
    ]);

    if(inserted.rowCount!==1){

        fail("LOAN_CREATE_REQUEST_NOT_RECORDED");
    }

    // Draft and request record must commit together.

    return {

        ...draft,

        createReplayed:false
    };
}

module.exports=Object.freeze({

    createIdempotentLoanDraft,

    normalizeInput
});