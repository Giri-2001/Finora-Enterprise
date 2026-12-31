-- OFFLINE DESIGN CANDIDATE ONLY.
-- NOT APPROVED FOR PRODUCTION EXECUTION.
-- Requires isolated PostgreSQL compatibility testing.
-- Requires coordinated mapper and transaction integration.

ALTER TABLE public.paisarule_loan_documents
ADD COLUMN upload_customer_id text;

ALTER TABLE public.paisarule_loan_documents
ADD CONSTRAINT pr_doc_upload_customer_identity_chk
CHECK (
    upload_customer_id IS NULL
    OR (
        request_id IS NOT NULL
        AND length(btrim(upload_customer_id)) > 0
    )
);