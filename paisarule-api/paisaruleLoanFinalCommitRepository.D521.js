"use strict";

// PAISARULE D521 - TASK H
// Transaction-bound final Loan repository.
// Internal server use only.
// No HTTP registration or production enablement.

const {
    randomUUID,
    createHash
}=require("node:crypto");

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const CUSTOMER_ID=
    /^PAISA-CUS-(?!000000$)[0-9]{6}$/;

function fail(code){
    const error=new Error(code);
    error.code=code;
    throw error;
}

function canonical(value){

    if(Array.isArray(value)){
        return "["+
            value.map(canonical).join(",")+
            "]";
    }

    if(value!==null &&
       typeof value==="object"){

        return "{"+
            Object.keys(value).sort().map(
                key=>JSON.stringify(key)+":"+
                    canonical(value[key])
            ).join(",")+
            "}";
    }

    return JSON.stringify(value);
}

function fingerprint(value){

    return createHash("sha256")
        .update(canonical(value),"utf8")
        .digest("hex");
}

function createLoanFinalCommitRepository({
    client,
    scope,
    buildValidatedLoan
}={}){

    if(typeof client?.query!=="function" ||
       typeof buildValidatedLoan!=="function" ||
       !scope ||
       ![scope.ownerId,
         scope.businessId,
         scope.branchId].every(
            value=>typeof value==="string" &&
                   UUID.test(value)
       )){
        fail("LOAN_COMMIT_DEPENDENCIES_REQUIRED");
    }

    const tenant=Object.freeze([
        scope.ownerId,
        scope.businessId,
        scope.branchId
    ]);

    async function commit(input){

        if(!input ||
           typeof input.draftId!=="string" ||
           typeof input.requestId!=="string" ||
           !UUID.test(input.draftId) ||
           !UUID.test(input.requestId) ||
           !Number.isSafeInteger(input.revision) ||
           input.revision<1 ||
           input.revision>=Number.MAX_SAFE_INTEGER){
            fail("INVALID_FINAL_LOAN_REQUEST");
        }

        const identity=await client.query(`
            SELECT
                current_setting(
                    'paisarule.owner_id',true
                ) AS owner_id,
                current_setting(
                    'paisarule.business_id',true
                ) AS business_id,
                current_setting(
                    'paisarule.branch_id',true
                ) AS branch_id,
                current_setting(
                    'transaction_read_only'
                ) AS read_only,
                r.rolsuper,
                r.rolbypassrls
            FROM pg_roles r
            WHERE r.rolname=current_user
        `);

        const runtime=identity.rows[0];

        if(identity.rowCount!==1 ||
           runtime.owner_id!==tenant[0] ||
           runtime.business_id!==tenant[1] ||
           runtime.branch_id!==tenant[2] ||
           runtime.read_only!=="off" ||
           runtime.rolsuper!==false ||
           runtime.rolbypassrls!==false){

            fail("UNSAFE_FINAL_LOAN_RUNTIME");
        }

        const draftResult=await client.query(`
            SELECT
                draft_id,
                mode,
                status,
                current_step,
                revision,
                draft_payload
            FROM public.paisarule_loan_drafts
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND draft_id=$4
            FOR UPDATE
        `,[...tenant,input.draftId]);

        if(draftResult.rowCount!==1){
            fail("LOAN_DRAFT_NOT_FOUND");
        }

        const draft=draftResult.rows[0];

        const hash=fingerprint(
            draft.draft_payload
        );

        const existing=await client.query(`
            SELECT
                request_id,
                draft_id,
                draft_revision,
                payload_sha256,
                status,
                loan_id
            FROM public.paisarule_loan_save_requests
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND (
                  request_id=$4
                  OR draft_id=$5
              )
            FOR UPDATE
        `,[
            ...tenant,
            input.requestId,
            input.draftId
        ]);

        if(existing.rowCount>0){

            if(existing.rowCount!==1){
                fail("LOAN_REQUEST_CONFLICT");
            }

            const previous=existing.rows[0];

            if(previous.draft_id!==input.draftId ||
               Number(previous.draft_revision)!==
                   input.revision ||
               previous.payload_sha256!==hash ||
               previous.status!=="COMMITTED" ||
               draft.status!=="COMMITTED" ||
               !previous.loan_id){

                fail("LOAN_REQUEST_RECONCILIATION_REQUIRED");
            }

            const saved=await client.query(`
                SELECT loan_payload
                FROM public.paisarule_loans
                WHERE owner_id=$1
                  AND business_id=$2
                  AND branch_id=$3
                  AND loan_id=$4
                  AND source_draft_id=$5
            `,[
                ...tenant,
                previous.loan_id,
                input.draftId
            ]);

            if(saved.rowCount!==1){
                fail("COMMITTED_LOAN_MISSING");
            }

            return {
                status:"COMMITTED",
                replayed:true,
                loan:saved.rows[0].loan_payload
            };
        }

        if(draft.mode!=="STANDARD" ||
           draft.status!=="UNFINISHED" ||
           draft.current_step!==6 ||
           Number(draft.revision)!==
               input.revision){

            fail("LOAN_DRAFT_NOT_READY");
        }

        const payload=draft.draft_payload;
        const customerId=payload?.customerId;

        if(typeof customerId!=="string" ||
           !CUSTOMER_ID.test(customerId)){

            fail("INVALID_LOAN_CUSTOMER");
        }

        // Validate the complete requested document manifest.
        if(!Array.isArray(payload.documents)){
            fail("LOAN_DOCUMENT_VERIFICATION_REQUIRED");
        }

        const requested=payload.documents;
        const mediaIds=requested.map(item=>item?.mediaId);

        if(mediaIds.some(id=>typeof id!=="string" || !UUID.test(id)) ||
           new Set(mediaIds).size!==mediaIds.length){
            fail("LOAN_DOCUMENT_VERIFICATION_REQUIRED");
        }

        const documents=await client.query(`
            SELECT *
            FROM public.paisarule_loan_documents
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND draft_id=$4
              AND NOT (
                  status='ABORTED'
                  AND loan_id IS NULL
                  AND reconciliation_required=FALSE
              )
            ORDER BY media_id
            FOR UPDATE
        `,[...tenant,input.draftId]);

        if(documents.rowCount!==mediaIds.length){
            fail("LOAN_DOCUMENT_VERIFICATION_REQUIRED");
        }

        const rowsByMedia=new Map(documents.rows.map(row=>[row.media_id,row]));

        const verifiedDocuments=mediaIds.map(mediaId=>{
            const row=rowsByMedia.get(mediaId);

            if(!row ||
               row.customer_id!==customerId ||
               row.loan_id!==null ||
               row.status!=="VERIFIED" ||
               !row.request_id ||
               row.reconciliation_required!==false ||
               !row.verified_at ||
               row.stored_sha256!==row.original_sha256 ||
               String(row.stored_bytes)!==String(row.original_bytes)){
                fail("LOAN_DOCUMENT_VERIFICATION_REQUIRED");
            }

            if(!["loan","bonds","vehicle","collateral"].includes(row.category_id) ||
               !["application/pdf","image/jpeg","image/png","image/webp"].includes(row.mime_type)){
                fail("LOAN_DOCUMENT_VERIFICATION_REQUIRED");
            }

            const size=Number(row.original_bytes);
            const key=["loans",...tenant,mediaId,"original"].join("/");

            if(!Number.isSafeInteger(size) || size<1 ||
               row.object_key!==key ||
               !/^[a-f0-9]{64}$/.test(row.original_sha256)){
                fail("LOAN_DOCUMENT_VERIFICATION_REQUIRED");
            }

            return {
                id:row.document_id,
                mediaId,
                customerId,
                categoryId:row.category_id,
                name:row.file_name,
                originalName:row.original_name,
                type:row.mime_type==="application/pdf"?"pdf":"image",
                mimeType:row.mime_type,
                size,
                sha256:row.original_sha256,
                createdAt:new Date(row.created_at).toISOString(),
                url:"",
                persistenceMode:"cloud",
                persisted:true
            };
        });

        const customer=await client.query(`
            SELECT customer_id,profile
            FROM public.paisarule_customers
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND customer_id=$4
        `,[...tenant,customerId]);

        if(customer.rowCount!==1){
            fail("LOAN_CUSTOMER_NOT_FOUND");
        }

        // Trusted server builder only.
        // Never accept a client-calculated Loan
        // object as the financial authority.

        const loan=await buildValidatedLoan({
            draft:{...payload,documents:[]},
            customer:customer.rows[0].profile
        });

        if(!loan ||
           typeof loan!=="object" ||
           loan.customerId!==customerId ||
           loan.status!=="ACTIVE" ||
           !Number.isFinite(loan.amount) ||
           loan.amount<=0 ||
           !Array.isArray(loan.schedule) ||
           loan.schedule.length===0 ||
           !Array.isArray(loan.documents) ||
           loan.documents.length!==0){

            fail("INVALID_SERVER_LOAN");
        }

        // Serialize all Loan creates for this
        // scoped Customer, including first Loan.

        await client.query(`
            SELECT pg_advisory_xact_lock(
                hashtextextended($1,0)
            )
        `,[
            JSON.stringify([
                ...tenant,customerId
            ])
        ]);

        const duplicates=await client.query(`
            SELECT loan_id
            FROM public.paisarule_loans
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND customer_id=$4
              AND lower(btrim(
                  loan_payload->>'title'
              ))=lower(btrim($5))
              AND loan_payload->'amount'=
                  to_jsonb($6::numeric)
              AND upper(
                  loan_payload->>'status'
              ) IN (
                  'ACTIVE',
                  'RUNNING',
                  'PENDING',
                  'PENDING APPROVAL',
                  'APPROVED',
                  'DISBURSED'
              )
            LIMIT 1
        `,[
            ...tenant,
            customerId,
            loan.title,
            loan.amount
        ]);

        if(duplicates.rowCount!==0){
            fail("ACTIVE_DUPLICATE_LOAN");
        }

        await client.query(`
            INSERT INTO
                public.paisarule_loan_save_requests
            (
                owner_id,business_id,branch_id,
                request_id,draft_id,draft_revision,
                payload_sha256
            )
            VALUES ($1,$2,$3,$4,$5,$6,$7)
        `,[
            ...tenant,
            input.requestId,
            input.draftId,
            input.revision,
            hash
        ]);

        const historical=await client.query(`
            SELECT COALESCE(
                max(right(loan_number,3)::integer),
                0
            ) AS highest
            FROM public.paisarule_loans
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND customer_id=$4
              AND loan_number ~
                  '^(PAISA|FIN)-LOAN-([A-Z0-9]+-){0,2}[0-9]{6}-[0-9]{3}$'
        `,[...tenant,customerId]);

        const highest=Number(
            historical.rows[0].highest
        );

        if(!Number.isInteger(highest) ||
           highest<0 ||
           highest>=999){

            fail("LOAN_SEQUENCE_EXHAUSTED");
        }

        const series=await client.query(`
            INSERT INTO public.paisarule_loan_series
            (
                owner_id,business_id,branch_id,
                customer_id,last_issued_number
            )
            VALUES ($1,$2,$3,$4,$5+1)
            ON CONFLICT (
                owner_id,business_id,
                branch_id,customer_id
            )
            DO UPDATE SET
                last_issued_number=GREATEST(
                    paisarule_loan_series.last_issued_number,
                    $5
                )+1,
                updated_at=clock_timestamp()
            WHERE GREATEST(
                paisarule_loan_series.last_issued_number,
                $5
            )<999
            RETURNING last_issued_number
        `,[...tenant,customerId,highest]);

        if(series.rowCount!==1){
            fail("LOAN_SEQUENCE_EXHAUSTED");
        }

        const sequence=Number(
            series.rows[0].last_issued_number
        );

        if(!Number.isInteger(sequence) ||
           sequence<1 || sequence>999){

            fail("INVALID_LOAN_SEQUENCE");
        }

        const loanId=randomUUID();

        const loanNumber=
            "PAISA-LOAN-"+
            customerId.slice(-6)+"-"+
            String(sequence).padStart(3,"0");

        const record={
            ...loan,
            documents:verifiedDocuments.map(document=>({...document,loanId})),
            documentCount:verifiedDocuments.length,
            documentsCustomerId:customerId,
            id:loanId,
            loanNumber
        };

        const inserted=await client.query(`
            INSERT INTO public.paisarule_loans
            (
                owner_id,business_id,branch_id,
                loan_id,customer_id,loan_number,
                loan_payload,source_draft_id
            )
            VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)
            RETURNING loan_id
        `,[
            ...tenant,
            loanId,
            customerId,
            loanNumber,
            JSON.stringify(record),
            input.draftId
        ]);

        if(inserted.rowCount!==1){
            fail("LOAN_INSERT_FAILED");
        }

        if(mediaIds.length>0){
            const linked=await client.query(`
                UPDATE public.paisarule_loan_documents
                SET loan_id=$6,
                    revision=revision+1,
                    updated_at=clock_timestamp()
                WHERE owner_id=$1
                  AND business_id=$2
                  AND branch_id=$3
                  AND draft_id=$4
                  AND customer_id=$5
                  AND media_id=ANY($7::uuid[])
                  AND loan_id IS NULL
                  AND status='VERIFIED'
                  AND reconciliation_required=FALSE
                  AND stored_bytes=original_bytes
                  AND stored_sha256=original_sha256
            `,[...tenant,input.draftId,customerId,loanId,mediaIds]);

            if(linked.rowCount!==mediaIds.length){
                fail("LOAN_DOCUMENT_LINK_FAILED");
            }
        }

        const completedDraft=await client.query(`
            UPDATE public.paisarule_loan_drafts
            SET status='COMMITTED',
                revision=revision+1,
                updated_at=clock_timestamp()
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND draft_id=$4
              AND revision=$5
              AND status='UNFINISHED'
        `,[
            ...tenant,
            input.draftId,
            input.revision
        ]);

        if(completedDraft.rowCount!==1){
            fail("LOAN_DRAFT_COMMIT_FAILED");
        }

        const completedRequest=await client.query(`
            UPDATE public.paisarule_loan_save_requests
            SET status='COMMITTED',
                loan_id=$5,
                completed_at=clock_timestamp()
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND request_id=$4
              AND status='PENDING'
        `,[
            ...tenant,
            input.requestId,
            loanId
        ]);

        if(completedRequest.rowCount!==1){
            fail("LOAN_REQUEST_COMMIT_FAILED");
        }

        // Caller MUST commit the surrounding
        // authenticated database transaction
        // before exposing this result to HTTP.

        return {
            status:"COMMITTED",
            replayed:false,
            loan:record
        };
    }

    return Object.freeze({commit});
}

module.exports=Object.freeze({
    createLoanFinalCommitRepository
});