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

    // T150: Internal transaction-bound document removal.
    // Caller must rollback the entire transaction on failure.

    async function removeDocument(input){

        if(
            !input ||
            typeof input!=="object" ||
            Array.isArray(input) ||
            Object.keys(input).length!==4 ||
            !["draftId","customerId","mediaId","expectedRevision"]
                .every(key=>Object.hasOwn(input,key))
        ){
            fail("INVALID_DOCUMENT_REMOVE_INPUT");
        }

        const draftId=verifyDraftId(input.draftId);

        const mediaId=verifyDraftId(input.mediaId);

        const revision=verifyRevision(
            input.expectedRevision
        );

        const customerId=input.customerId;

        if(
            typeof customerId!=="string" ||
            !/^PAISA-CUS-(?!000000$)\d{6}$/.test(customerId)
        ){
            fail("INVALID_DOCUMENT_REMOVE_CUSTOMER");
        }

        await verifyTransactionScope();

        // Lock the parent draft before its document.
        // Use the same parent-first lock ordering as approval.

        const locked=await client.query(`
            SELECT ${RETURNING}
            FROM public.paisarule_loan_drafts
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND draft_id=$4
              AND status='UNFINISHED'
              AND mode='STANDARD'
              AND draft_payload->>'customerId'=$5
            FOR UPDATE
        `,[...keys,draftId,customerId]);

        if(locked.rowCount!==1){
            fail("DOCUMENT_REMOVE_DRAFT_NOT_AVAILABLE");
        }

        const draft=mapDraft(locked.rows[0]);

        if(draft.revision!==revision){
            fail("LOAN_DRAFT_SAVE_CONFLICT");
        }

        const manifest=draft.payload.documents;

        if(!Array.isArray(manifest)){
            fail("INVALID_DOCUMENT_REMOVE_MANIFEST");
        }

        const seen=new Set();

        for(const item of manifest){

            if(
                !item ||
                typeof item!=="object" ||
                !validUuid(item.mediaId) ||
                seen.has(item.mediaId)
            ){
                fail("INVALID_DOCUMENT_REMOVE_MANIFEST");
            }

            seen.add(item.mediaId);
        }

        // Explicit removal only. Never infer removal from
        // an omitted document in an ordinary Save Draft.

        if(!seen.has(mediaId)){
            fail("DOCUMENT_REMOVE_MANIFEST_MISMATCH");
        }

        const remaining=manifest.filter(
            item=>item.mediaId!==mediaId
        );

        if(remaining.length!==manifest.length-1){
            fail("DOCUMENT_REMOVE_MANIFEST_MISMATCH");
        }

        const document=await client.query(`
            SELECT media_id,revision,status
            FROM public.paisarule_loan_documents
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND draft_id=$4
              AND customer_id=$5
              AND media_id=$6
              AND loan_id IS NULL
              AND request_id IS NOT NULL
              AND status='VERIFIED'
              AND reconciliation_required=FALSE
              AND verified_at IS NOT NULL
              AND stored_bytes=original_bytes
              AND stored_sha256=original_sha256
            FOR UPDATE
        `,[...keys,draftId,customerId,mediaId]);

        if(document.rowCount!==1){
            fail("DOCUMENT_REMOVE_NOT_AVAILABLE");
        }

        const documentRevision=verifyRevision(
            Number(document.rows[0].revision)
        );

        // Preserve original metadata and R2 object.
        // Clear active verification fields to comply
        // with the existing non-VERIFIED constraint.

        const removed=await client.query(`
            UPDATE public.paisarule_loan_documents
            SET status='ABORTED',
                verified_at=NULL,
                stored_bytes=NULL,
                stored_sha256=NULL,
                revision=revision+1,
                updated_at=NOW()
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND draft_id=$4
              AND customer_id=$5
              AND media_id=$6
              AND revision=$7
              AND status='VERIFIED'
              AND loan_id IS NULL
              AND reconciliation_required=FALSE
            RETURNING media_id,status,revision
        `,[
            ...keys,
            draftId,
            customerId,
            mediaId,
            documentRevision
        ]);

        if(
            removed.rowCount!==1 ||
            removed.rows[0].media_id!==mediaId ||
            removed.rows[0].status!=="ABORTED" ||
            Number(removed.rows[0].revision)
                !==documentRevision+1
        ){
            fail("DOCUMENT_REMOVE_UPDATE_FAILED");
        }

        // Save the manifest in the same transaction.
        // The ordinary draft save engine remains unchanged.

        const next=await save({
            draftId,
            expectedRevision:revision,
            currentStep:draft.currentStep,
            payload:{
                ...draft.payload,
                documents:remaining
            }
        });

        if(
            next.draftId!==draftId ||
            next.revision!==revision+1 ||
            next.status!=="UNFINISHED" ||
            next.payload.customerId!==customerId ||
            !Array.isArray(next.payload.documents) ||
            next.payload.documents.length!==remaining.length ||
            next.payload.documents.some(
                item=>item.mediaId===mediaId
            )
        ){
            fail("DOCUMENT_REMOVE_CONFIRMATION_MISMATCH");
        }

        return next;
    }

    // T150: Transaction-bound rejection.
    // Preserve the application snapshot and documents.
    // Caller owns authentication and transaction commit.

    async function rejectDraft(input){

        if(
            !input ||
            typeof input!=="object" ||
            Array.isArray(input) ||
            Object.keys(input).length!==5 ||
            ![
                "draftId",
                "customerId",
                "expectedRevision",
                "requestId",
                "rejectionReason"
            ].every(key=>Object.hasOwn(input,key))
        ){
            fail("INVALID_LOAN_REJECT_INPUT");
        }

        const draftId=verifyDraftId(
            input.draftId
        );

        const requestId=verifyDraftId(
            input.requestId
        );

        const revision=verifyRevision(
            input.expectedRevision
        );

        const customerId=input.customerId;

        if(
            typeof customerId!=="string" ||
            !/^PAISA-CUS-(?!000000$)\d{6}$/.test(customerId)
        ){
            fail("INVALID_LOAN_REJECT_CUSTOMER");
        }

        if(typeof input.rejectionReason!=="string"){
            fail("INVALID_LOAN_REJECTION_REASON");
        }

        const rejectionReason=
            input.rejectionReason.trim();

        if(
            rejectionReason.length===0 ||
            rejectionReason.length>1000 ||
            rejectionReason.includes("\u0000")
        ){
            fail("INVALID_LOAN_REJECTION_REASON");
        }

        await verifyTransactionScope();

        // Parent-first lock ordering prevents competing
        // draft terminal transitions on the same row.

        const locked=await client.query(`
            SELECT ${RETURNING}
            FROM public.paisarule_loan_drafts
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND draft_id=$4
              AND mode='STANDARD'
              AND draft_payload->>'customerId'=$5
              AND status IN ('UNFINISHED','REJECTED')
            FOR UPDATE
        `,[
            ...keys,
            draftId,
            customerId
        ]);

        if(locked.rowCount!==1){
            fail("LOAN_REJECT_DRAFT_NOT_AVAILABLE");
        }

        const draft=mapDraft(locked.rows[0]);

        if(
            !draft.payload ||
            typeof draft.payload!=="object" ||
            Array.isArray(draft.payload) ||
            draft.payload.customerId!==customerId
        ){
            fail("INVALID_LOAN_REJECT_SNAPSHOT");
        }

        // An exact retry returns the original confirmation.
        // No additional revision or business write.

        if(draft.status==="REJECTED"){

            const previous=draft.payload.rejection;

            if(
                !previous ||
                previous.requestId!==requestId ||
                previous.originalRevision!==revision ||
                previous.reason!==rejectionReason ||
                draft.revision!==revision+1
            ){
                fail("LOAN_REJECT_ALREADY_COMPLETED");
            }

            return draft;
        }

        if(
            draft.status!=="UNFINISHED" ||
            draft.revision!==revision
        ){
            fail("LOAN_DRAFT_SAVE_CONFLICT");
        }

        if(revision>=Number.MAX_SAFE_INTEGER){
            fail("INVALID_LOAN_DRAFT_REVISION");
        }

        if(
            Object.hasOwn(draft.payload,"rejection") ||
            Object.hasOwn(draft.payload,"rejectionReason")
        ){
            fail("LOAN_REJECT_METADATA_CONFLICT");
        }

        // Keep all existing application fields.
        // Rejection metadata is server-controlled.

        const nextPayload={
            ...draft.payload,
            rejectionReason,
            rejection:{
                requestId,
                originalRevision:revision,
                reason:rejectionReason
            }
        };

        const serialized=serializePayload(
            nextPayload
        );

        const result=await client.query(`
            UPDATE public.paisarule_loan_drafts
            SET status='REJECTED',
                draft_payload=$6::jsonb,
                revision=revision+1,
                updated_at=NOW()
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND draft_id=$4
              AND revision=$5
              AND status='UNFINISHED'
              AND mode='STANDARD'
              AND draft_payload->>'customerId'=$7
            RETURNING ${RETURNING}
        `,[
            ...keys,
            draftId,
            revision,
            serialized,
            customerId
        ]);

        if(result.rowCount!==1){
            fail("LOAN_DRAFT_SAVE_CONFLICT");
        }

        const confirmed=mapDraft(
            result.rows[0]
        );

        if(
            confirmed.draftId!==draftId ||
            confirmed.status!=="REJECTED" ||
            confirmed.revision!==revision+1 ||
            confirmed.currentStep!==draft.currentStep ||
            confirmed.payload?.customerId!==customerId ||
            confirmed.payload?.rejectionReason!==rejectionReason ||
            confirmed.payload?.rejection?.requestId!==requestId ||
            confirmed.payload?.rejection?.originalRevision!==revision ||
            confirmed.payload?.rejection?.reason!==rejectionReason
        ){
            fail("LOAN_REJECT_CONFIRMATION_MISMATCH");
        }

        return confirmed;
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
        listUnfinished,
        removeDocument,
        rejectDraft
    });
}

module.exports=Object.freeze({
    createLoanDraftRepository
});