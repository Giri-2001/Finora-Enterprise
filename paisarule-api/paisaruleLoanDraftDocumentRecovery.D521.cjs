"use strict";

// PAISARULE D521 - Verified unfinished draft document recovery.
// Internal reader. Requires an authenticated transaction.
// No public route, storage keys or original bytes returned.

const {
    mapDocumentRow
} = require("./paisaruleLoanDocumentRowMapper.D521.js");

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

function fail(code){

    const error = new Error(code);

    error.code = code;

    throw error;
}

function createLoanDraftDocumentRecovery({
    client,
    scope,
    policy,
    verifyTransaction,
    isReleased
}={}){

    if(
        typeof client?.query!=="function" ||
        scope?.role!=="OWNER" ||
        typeof verifyTransaction!=="function" ||
        typeof isReleased!=="function"
    ){
        fail("DRAFT_DOCUMENT_RECOVERY_AUTHORITY_REQUIRED");
    }

    const tenant = Object.freeze([
        scope.ownerId,
        scope.businessId,
        scope.branchId
    ]);

    if(!tenant.every(id=>
        typeof id==="string" && UUID.test(id)
    )){
        fail("INVALID_DRAFT_DOCUMENT_RECOVERY_SCOPE");
    }

    if(
        !Number.isSafeInteger(policy?.maxFileBytes) ||
        policy.maxFileBytes<1 ||
        policy.maxFileBytes>8388608
    ){
        fail("DOCUMENT_SIZE_POLICY_REQUIRED");
    }

    const sizePolicy = Object.freeze({
        maxFileBytes:policy.maxFileBytes
    });

    async function ensureAuthority(){

        if(await isReleased()!==true){
            fail("DOCUMENT_CLOUD_NOT_RELEASED");
        }

        if(
            await verifyTransaction(client,scope)!==true
        ){
            fail("DRAFT_DOCUMENT_RECOVERY_AUTHORITY_REQUIRED");
        }
    }

    async function recover(input){

        if(
            !input ||
            typeof input!=="object" ||
            Array.isArray(input) ||
            Object.keys(input).length!==2 ||
            typeof input.draftId!=="string" ||
            !UUID.test(input.draftId) ||
            typeof input.customerId!=="string" ||
            !/^PAISA-CUS-(?!000000$)\d{6}$/.test(
                input.customerId
            )
        ){
            fail("INVALID_DRAFT_DOCUMENT_RECOVERY_INPUT");
        }

        const draftId=input.draftId;

        const customerId=input.customerId;

        await ensureAuthority();

        const draft=await client.query(`
            SELECT
                draft_id,
                revision,
                draft_payload

            FROM public.paisarule_loan_drafts

            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND draft_id=$4
              AND status='UNFINISHED'
              AND mode='STANDARD'
              AND draft_payload->>'customerId'=$5
        `,[
            ...tenant,
            draftId,
            customerId
        ]);

        if(draft.rowCount!==1){
            fail("DRAFT_DOCUMENT_RECOVERY_NOT_AVAILABLE");
        }

        const draftRow=draft.rows[0];

        const result=await client.query(`
            SELECT d.*

            FROM public.paisarule_loan_documents d

            INNER JOIN public.paisarule_loan_drafts f
              ON f.owner_id=d.owner_id
             AND f.business_id=d.business_id
             AND f.branch_id=d.branch_id
             AND f.draft_id=d.draft_id

            WHERE d.owner_id=$1
              AND d.business_id=$2
              AND d.branch_id=$3
              AND d.draft_id=$4
              AND d.customer_id=$5

              AND f.status='UNFINISHED'
              AND f.mode='STANDARD'
              AND f.draft_payload->>'customerId'=$5

              AND d.loan_id IS NULL
              AND d.status='VERIFIED'
              AND d.reconciliation_required=FALSE
              AND d.request_id IS NOT NULL
              AND d.stored_bytes=d.original_bytes
              AND d.stored_sha256=d.original_sha256

            ORDER BY d.created_at,d.media_id
        `,[
            ...tenant,
            draftId,
            customerId
        ]);

        const seen=new Set();

        const documents=result.rows.map(row=>{

            const record=mapDocumentRow(
                row,
                scope,
                sizePolicy
            );

            if(
                record.draftId!==draftId ||
                record.customerId!==customerId ||
                record.loanId!==null ||
                record.status!=="VERIFIED" ||
                row.reconciliation_required!==false ||
                seen.has(record.mediaId)
            ){
                fail("DRAFT_DOCUMENT_RECOVERY_IDENTITY_MISMATCH");
            }

            seen.add(record.mediaId);

            if(
                !["loan","bonds","vehicle"].includes(
                    record.categoryId
                )
            ){
                fail("INVALID_STANDARD_DOCUMENT_CATEGORY");
            }

            return Object.freeze({

                id:record.documentId,

                mediaId:record.mediaId,

                customerId:record.customerId,

                categoryId:record.categoryId,

                originalName:record.originalName,

                name:record.name,

                mimeType:record.mimeType,

                type:record.mimeType==="application/pdf"
                    ?"pdf":"image",

                size:record.verifiedSize,

                sha256:record.verifiedSha256,

                createdAt:record.createdAt,

                persistenceMode:"cloud",

                persisted:true,

                url:""
            });
        });

        // Every previously saved manifest entry must
        // still have its exact verified database record.

        const manifest=draftRow.draft_payload?.documents;

        if(!Array.isArray(manifest)){
            fail("INVALID_DRAFT_DOCUMENT_MANIFEST");
        }

        const manifestIds=new Set();

        for(const item of manifest){

            if(
                !item ||
                typeof item.mediaId!=="string" ||
                !UUID.test(item.mediaId) ||
                manifestIds.has(item.mediaId) ||
                !seen.has(item.mediaId)
            ){
                fail("DRAFT_DOCUMENT_MANIFEST_MISMATCH");
            }

            manifestIds.add(item.mediaId);
        }

        // Verified uploads not yet reflected in the
        // draft manifest are included for reconciliation.

        const confirmation=await client.query(`
            SELECT revision

            FROM public.paisarule_loan_drafts

            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND draft_id=$4
              AND status='UNFINISHED'
              AND mode='STANDARD'
              AND draft_payload->>'customerId'=$5
              AND revision=$6
        `,[
            ...tenant,
            draftId,
            customerId,
            draftRow.revision
        ]);

        if(confirmation.rowCount!==1){
            fail("DRAFT_DOCUMENT_RECOVERY_CONFLICT");
        }

        await ensureAuthority();

        const revision=Number(draftRow.revision);

        if(
            !Number.isSafeInteger(revision) ||
            revision<1
        ){
            fail("INVALID_DRAFT_RECOVERY_REVISION");
        }

        return Object.freeze({

            draftId,

            customerId,

            revision,

            documents:Object.freeze(documents),

            manifestSyncRequired:
                documents.length!==manifestIds.size
        });
    }

    return Object.freeze({recover});
}

module.exports=Object.freeze({
    createLoanDraftDocumentRecovery
});