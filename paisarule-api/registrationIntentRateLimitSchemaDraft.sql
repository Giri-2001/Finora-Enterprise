-- PAISARULE REGISTRATION INTENT RATE LIMITS
-- DRAFT ONLY. DO NOT APPLY TO PRODUCTION.
-- PostgreSQL 17-compatible fixed-window counters.
-- Separate migration authorization required.

CREATE TABLE paisarule_registration_intent_rate_limits (
    scope_type TEXT NOT NULL,
    scope_hash CHAR(64) NOT NULL,
    window_start TIMESTAMPTZ NOT NULL,
    hit_count INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT pr_intent_limit_scope
      CHECK (scope_type IN ('GMAIL', 'IP')),

    CONSTRAINT pr_intent_limit_hash
      CHECK (scope_hash ~ '^[a-f0-9]{64}$'),

    CONSTRAINT pr_intent_limit_count
      CHECK (hit_count BETWEEN 1 AND 30),

    CONSTRAINT pr_intent_limit_pk
      PRIMARY KEY (
        scope_type,
        scope_hash,
        window_start
      )
);

CREATE INDEX pr_intent_limit_window_idx
ON paisarule_registration_intent_rate_limits
    (window_start);

-- Old buckets may be pruned by a separately approved,
-- bounded retention job after integrity review.
-- No deletion is performed by this draft.