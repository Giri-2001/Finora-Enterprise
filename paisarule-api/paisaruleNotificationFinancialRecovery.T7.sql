BEGIN;

CREATE TABLE public.paisarule_notification_financial_recovery (
    owner_id uuid NOT NULL,
    business_id uuid NOT NULL,
    branch_id uuid NOT NULL,

    notification_type text NOT NULL
        CHECK (
            notification_type IN (
                'LOAN_DISBURSEMENT',
                'COLLECTION_RECEIPT'
            )
        ),

    financial_record_id uuid NOT NULL,

    recorded_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    recovery_status text NOT NULL
        DEFAULT 'REVIEW_REQUIRED'
        CHECK (recovery_status='REVIEW_REQUIRED'),

    PRIMARY KEY (
        owner_id,business_id,branch_id,
        notification_type,financial_record_id
    )
);

ALTER TABLE
    public.paisarule_notification_financial_recovery
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE
    public.paisarule_notification_financial_recovery
    FORCE ROW LEVEL SECURITY;

CREATE POLICY notification_recovery_insert
ON public.paisarule_notification_financial_recovery
FOR INSERT
TO paisarule_api_runtime
WITH CHECK (
    owner_id::text =
        current_setting('paisarule.owner_id',true)
    AND business_id::text =
        current_setting('paisarule.business_id',true)
    AND branch_id::text =
        current_setting('paisarule.branch_id',true)
);

REVOKE ALL ON
    public.paisarule_notification_financial_recovery
FROM PUBLIC, paisarule_api_runtime;

GRANT INSERT (
    owner_id,business_id,branch_id,
    notification_type,financial_record_id
)
ON public.paisarule_notification_financial_recovery
TO paisarule_api_runtime;

COMMIT;