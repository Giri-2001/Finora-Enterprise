"use strict";

// PAISARULE D521 - TASK H
//
// Internal Cloud Loan Draft repository.
//
// This module does not authenticate HTTP requests.
// The caller must supply a server-verified owner scope
// and an existing transaction-bound PostgreSQL client.
//
// No direct endpoint, deployment or production activation.

const {
    randomUUID
}=require("node:crypto");

const UUID=
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MODES=new Set([
    "STANDARD",
    "GOLD"
]);

function fail(code){

    const error=new Error(code);

    error.code=code;

    throw error;
}

function validUuid(value){

    return typeof value==="string" &&
        UUID.test(value);
}

function verifyScope(scope){

    if(
        !scope ||
        !validUuid(scope.ownerId) ||
        !validUuid(scope.businessId) ||
        !validUuid(scope.branchId)
    ){
        fail("VERIFIED_LOAN_SCOPE_REQUIRED");
    }

    return [
        scope.ownerId.toLowerCase(),
        scope.businessId.toLowerCase(),
        scope.branchId.toLowerCase()
    ];
}

function verifyDraftId(value){

    if(!validUuid(value)){
        fail("INVALID_LOAN_DRAFT_ID");
    }

    return value.toLowerCase();
}

function verifyStep(value){

    if(
        !Number.isInteger(value) ||
        value<1 ||
        value>6
    ){
        fail("INVALID_LOAN_DRAFT_STEP");
    }

    return value;
}

function verifyRevision(value){

    if(
        !Number.isSafeInteger(value) ||
        value<1
    ){
        fail("INVALID_LOAN_DRAFT_REVISION");
    }

    return value;
}

function verifyMode(value){

    if(!MODES.has(value)){
        fail("INVALID_LOAN_DRAFT_MODE");
    }

    return value;
}

function serializePayload(value){

    if(
        !value ||
        typeof value!=="object" ||
        Array.isArray(value)
    ){
        fail("INVALID_LOAN_DRAFT_PAYLOAD");
    }

    let serialized;

    try{
        serialized=JSON.stringify(value);
    }catch{
        fail("LOAN_DRAFT_SERIALIZATION_FAILED");
    }

    if(
        typeof serialized!=="string" ||
        !serialized.startsWith("{")
    ){
        fail("INVALID_LOAN_DRAFT_PAYLOAD");
    }

    // Provisional JSON metadata limit.
    // Original document binaries belong in private R2.

    if(Buffer.byteLength(serialized,"utf8")>2097152){
        fail("LOAN_DRAFT_PAYLOAD_TOO_LARGE");
    }

    return serialized;
}

const RETURNING=`
    draft_id,
    mode,
    current_step,
    status,
    draft_payload,
    revision,
    created_at,
    updated_at
`;

function mapDraft(row){

    const revision=Number(row.revision);

    if(
        !Number.isSafeInteger(revision) ||
        revision<1
    ){
        fail("INVALID_STORED_DRAFT_REVISION");
    }

    return {
        draftId:row.draft_id,
        mode:row.mode,
        currentStep:row.current_step,
        status:row.status,
        payload:row.draft_payload,
        revision,
        createdAt:row.created_at,
        updatedAt:row.updated_at
    };
}

function createLoanDraftRepository(client,scope){

    if(
        !client ||
        typeof client.query!=="function"
    ){
        fail("TRANSACTION_CLIENT_REQUIRED");
    }

    const keys=verifyScope(scope);

    async function verifyTransactionScope(){

        const result=await client.query(`
            SELECT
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

        const row=result.rows[0];

        if(
            !row ||
            row.owner_id!==keys[0] ||
            row.business_id!==keys[1] ||
            row.branch_id!==keys[2]
        ){
            fail("LOAN_TRANSACTION_SCOPE_MISMATCH");
        }
    }

    async function create(input){

        if(!input){
            fail("LOAN_DRAFT_INPUT_REQUIRED");
        }

        const mode=verifyMode(input.mode);

        const currentStep=verifyStep(
            input.currentStep
        );

        const payload=serializePayload(
            input.payload
        );

        const draftId=randomUUID();

        await verifyTransactionScope();

        const result=await client.query(`
            INSERT INTO public.paisarule_loan_drafts (
                owner_id,
                business_id,
                branch_id,
                draft_id,
                mode,
                current_step,
                draft_payload
            ) VALUES (
                $1,$2,$3,$4,$5,$6,$7::jsonb
            )
            RETURNING ${RETURNING}
        `,[
            ...keys,
            draftId,
            mode,
            currentStep,
            payload
        ]);

        if(result.rows.length!==1){
            fail("LOAN_DRAFT_CREATE_FAILED");
        }

        return mapDraft(result.rows[0]);
    }

    async function save(input){

        if(!input){
            fail("LOAN_DRAFT_INPUT_REQUIRED");
        }

        const draftId=verifyDraftId(
            input.draftId
        );

        const revision=verifyRevision(
            input.expectedRevision
        );

        const currentStep=verifyStep(
            input.currentStep
        );

        const payload=serializePayload(
            input.payload
        );

        await verifyTransactionScope();

        const result=await client.query(`
            UPDATE public.paisarule_loan_drafts
            SET current_step=$6,
                draft_payload=$7::jsonb,
                revision=revision+1
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND draft_id=$4
              AND revision=$5
              AND status='UNFINISHED'
            RETURNING ${RETURNING}
        `,[
            ...keys,
            draftId,
            revision,
            currentStep,
            payload
        ]);

        if(result.rows.length!==1){
            fail("LOAN_DRAFT_SAVE_CONFLICT");
        }

        return mapDraft(result.rows[0]);
    }

    async function get(draftId){

        draftId=verifyDraftId(draftId);

        await verifyTransactionScope();

        const result=await client.query(`
            SELECT ${RETURNING}
            FROM public.paisarule_loan_drafts
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND draft_id=$4
              AND status='UNFINISHED'
        `,[
            ...keys,
            draftId
        ]);

        if(result.rows.length===0){
            return null;
        }

        if(result.rows.length!==1){
            fail("LOAN_DRAFT_IDENTITY_CONFLICT");
        }

        return mapDraft(result.rows[0]);
    }

    async function listUnfinished(){

        await verifyTransactionScope();

        const result=await client.query(`
            SELECT
                draft_id,
                mode,
                current_step,
                status,
                revision,
                created_at,
                updated_at
            FROM public.paisarule_loan_drafts
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND status='UNFINISHED'
            ORDER BY updated_at DESC,draft_id
        `,keys);

        return result.rows.map(row=>{

            const draft=mapDraft(row);

            delete draft.payload;

            return draft;
        });
    }

    return Object.freeze({
        create,
        save,
        get,
        listUnfinished
    });
}

module.exports=Object.freeze({
    createLoanDraftRepository
});