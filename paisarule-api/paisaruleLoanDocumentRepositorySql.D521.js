"use strict";

const LOCK_DRAFT = `
    SELECT
        owner_id,
        business_id,
        branch_id,
        draft_id,
        mode,
        status,
        revision,
        draft_payload
    FROM public.paisarule_loan_drafts
    WHERE owner_id = $1
      AND business_id = $2
      AND branch_id = $3
      AND draft_id = $4
      AND mode = 'STANDARD'
      AND status = 'UNFINISHED'
    FOR UPDATE
`;

const RESERVE = `
    INSERT INTO public.paisarule_loan_documents (
        owner_id,
        business_id,
        branch_id,
        media_id,
        draft_id,
        document_id,
        customer_id,
        request_id,
        category_id,
        original_name,
        file_name,
        mime_type,
        original_bytes,
        original_sha256,
        object_key,
        request_fingerprint,
        status,
        revision,
        attempt_count,
        updated_at,
        reconciliation_required
    )
    VALUES (
        $1,$2,$3,$4,$5,
        $6,$7,$8,$9,$10,
        $11,$12,$13,$14,$15,
        $16,'CREATED',0,0,NOW(),FALSE
    )
    ON CONFLICT (
        owner_id,
        business_id,
        branch_id,
        request_id
    )
    DO NOTHING
    RETURNING *
`;

const FIND_REQUEST_FOR_UPDATE = `
    SELECT *
    FROM public.paisarule_loan_documents
    WHERE owner_id = $1
      AND business_id = $2
      AND branch_id = $3
      AND request_id = $4
    FOR UPDATE
`;

const FIND_MEDIA_FOR_UPDATE = `
    SELECT *
    FROM public.paisarule_loan_documents
    WHERE owner_id = $1
      AND business_id = $2
      AND branch_id = $3
      AND media_id = $4
      AND request_id IS NOT NULL
    FOR UPDATE
`;

const CLAIM = `
    UPDATE public.paisarule_loan_documents
    SET status = 'UPLOADING',
        revision = revision + 1,
        attempt_count = attempt_count + 1,
        reconciliation_required = FALSE,
        updated_at = NOW()
    WHERE owner_id = $1
      AND business_id = $2
      AND branch_id = $3
      AND media_id = $4
      AND revision = $5
      AND request_fingerprint = $6
      AND request_id IS NOT NULL
      AND status = 'CREATED'
      AND reconciliation_required = FALSE
      AND loan_id IS NULL
    RETURNING *
`;

const MARK_RECONCILIATION = `
    UPDATE public.paisarule_loan_documents
    SET reconciliation_required = TRUE,
        revision = revision + 1,
        updated_at = NOW()
    WHERE owner_id = $1
      AND business_id = $2
      AND branch_id = $3
      AND media_id = $4
      AND revision = $5
      AND request_fingerprint = $6
      AND request_id IS NOT NULL
      AND status = 'UPLOADING'
      AND reconciliation_required = FALSE
      AND loan_id IS NULL
    RETURNING *
`;

const VERIFY_ORIGINAL = `
    UPDATE public.paisarule_loan_documents
    SET status = 'VERIFIED',
        stored_bytes = $8,
        stored_sha256 = $9,
        verified_at = NOW(),
        revision = revision + 1,
        reconciliation_required = FALSE,
        updated_at = NOW()
    WHERE owner_id = $1
      AND business_id = $2
      AND branch_id = $3
      AND media_id = $4
      AND revision = $5
      AND request_fingerprint = $6
      AND object_key = $7
      AND original_bytes = $8
      AND original_sha256 = $9
      AND request_id IS NOT NULL
      AND status = 'UPLOADING'
      AND loan_id IS NULL
    RETURNING *
`;

// Caller must prove that the previous upload
// is fenced and the original object is absent.

const RESET_CONFIRMED_ABSENCE = `
    UPDATE public.paisarule_loan_documents
    SET status = 'CREATED',
        reconciliation_required = FALSE,
        revision = revision + 1,
        updated_at = NOW()
    WHERE owner_id = $1
      AND business_id = $2
      AND branch_id = $3
      AND media_id = $4
      AND revision = $5
      AND request_fingerprint = $6
      AND object_key = $7
      AND request_id IS NOT NULL
      AND status = 'UPLOADING'
      AND reconciliation_required = TRUE
      AND loan_id IS NULL
    RETURNING *
`;

const FIND_VERIFIED_MEDIA = `
    SELECT *
    FROM public.paisarule_loan_documents
    WHERE owner_id = $1
      AND business_id = $2
      AND branch_id = $3
      AND media_id = $4
      AND request_id IS NOT NULL
      AND status = 'VERIFIED'
      AND reconciliation_required = FALSE
      AND stored_bytes = original_bytes
      AND stored_sha256 = original_sha256
`;

const LIST_VERIFIED_DRAFT_DOCUMENTS = `
    SELECT *
    FROM public.paisarule_loan_documents
    WHERE owner_id = $1
      AND business_id = $2
      AND branch_id = $3
      AND customer_id = $4
      AND draft_id = $5
      AND request_id IS NOT NULL
      AND loan_id IS NULL
      AND status = 'VERIFIED'
      AND reconciliation_required = FALSE
      AND stored_bytes = original_bytes
      AND stored_sha256 = original_sha256
    ORDER BY created_at, media_id
`;

const LIST_VERIFIED_LOAN_DOCUMENTS = `
    SELECT d.*
    FROM public.paisarule_loan_documents d
    INNER JOIN public.paisarule_loans l
      ON l.owner_id = d.owner_id
     AND l.business_id = d.business_id
     AND l.branch_id = d.branch_id
     AND l.loan_id = d.loan_id
     AND l.customer_id = d.customer_id
     AND l.source_draft_id = d.draft_id
    WHERE d.owner_id = $1
      AND d.business_id = $2
      AND d.branch_id = $3
      AND d.customer_id = $4
      AND d.loan_id = $5
      AND d.request_id IS NOT NULL
      AND d.status = 'VERIFIED'
      AND d.reconciliation_required = FALSE
      AND d.stored_bytes = d.original_bytes
      AND d.stored_sha256 = d.original_sha256
    ORDER BY d.created_at, d.media_id
`;

module.exports = Object.freeze({
    LOCK_DRAFT,
    RESERVE,
    FIND_REQUEST_FOR_UPDATE,
    FIND_MEDIA_FOR_UPDATE,
    CLAIM,
    MARK_RECONCILIATION,
    VERIFY_ORIGINAL,
    RESET_CONFIRMED_ABSENCE,
    FIND_VERIFIED_MEDIA,
    LIST_VERIFIED_DRAFT_DOCUMENTS,
    LIST_VERIFIED_LOAN_DOCUMENTS
});