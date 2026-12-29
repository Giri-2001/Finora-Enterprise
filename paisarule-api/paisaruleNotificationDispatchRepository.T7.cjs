'use strict';

const crypto=require('node:crypto');

const UUID=
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CUSTOMER_LIMIT=80;

async function authority(client,scope) {
  const keys=[scope.ownerId,scope.businessId,scope.branchId];

  if (!keys.every(x=>typeof x==='string' && UUID.test(x))) {
    throw Error('DISPATCH_SCOPE_INVALID');
  }

  const tenant=keys.map(x=>x.toLowerCase());

  const r=await client.query(`
    SELECT current_user::text AS role,
           current_setting('paisarule.owner_id',true) AS owner_id,
           current_setting('paisarule.business_id',true) AS business_id,
           current_setting('paisarule.branch_id',true) AS branch_id,
           rolsuper,rolbypassrls
    FROM pg_catalog.pg_roles
    WHERE rolname=current_user
  `);

  const a=r.rows[0];

  if(r.rowCount!==1 ||
     a.role!=='paisarule_notification_dispatcher' ||
     a.rolsuper || a.rolbypassrls ||
     a.owner_id!==tenant[0] ||
     a.business_id!==tenant[1] ||
     a.branch_id!==tenant[2]) {
    throw Error('DISPATCH_AUTHORITY_DENIED');
  }

  return tenant;
}

function positiveId(value) {
  if(!/^[1-9]\d{0,18}$/.test(String(value)) ||
     BigInt(value)>9223372036854775807n) {
    throw Error('DISPATCH_ID_INVALID');
  }
  return String(value);
}

/*
 * Internal worker primitive.
 * Caller must obtain the current, locked customer identity
 * from the authoritative server customer repository.
 * Caller owns the transaction.
 * Never expose directly to public HTTP requests.
 */

async function lockEvent(client,scope,id,customer) {
  const tenant=await authority(client,scope);

  if(!customer || !/^PAISA-CUS-\d{6}$/.test(
      customer.customerId || ''
  )) {
    throw Error('DISPATCH_CUSTOMER_REQUIRED');
  }

  const preference=await client.query(`
    SELECT *
    FROM public.paisarule_notification_preferences
    WHERE owner_id=$1::uuid
      AND business_id=$2::uuid
      AND branch_id=$3::uuid
      AND customer_id=$4
    FOR UPDATE
  `,[...tenant,customer.customerId]);

  const keys=[...tenant,positiveId(id)];

  const event=await client.query(`
    SELECT *
    FROM public.paisarule_notification_outbox
    WHERE owner_id=$1::uuid
      AND business_id=$2::uuid
      AND branch_id=$3::uuid
      AND notification_id=$4::bigint
    FOR UPDATE
  `,keys);

  if(event.rowCount!==1 ||
     event.rows[0].customer_id!==customer.customerId) {
    throw Error('DISPATCH_EVENT_NOT_FOUND');
  }

  return {
    tenant,keys,
    event:event.rows[0],
    preference:preference.rows[0]
  };
}

function allowed(p,customer) {
  return !!p &&
    p.enabled===true &&
    !!p.consent_at &&
    !!p.email_verified_at &&
    typeof customer.email==='string' &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email) &&
    customer.email===p.verified_email;
}

async function claim(client,scope,id,customer) {
  const locked=await lockEvent(client,scope,id,customer);
  const {tenant,keys,event:e,preference:p}=locked;

  if(!['QUEUED','QUOTA_PENDING'].includes(e.status)) {
    return {status:'NOT_CLAIMABLE'};
  }

  const clock=await client.query(`
    SELECT
      (clock_timestamp() AT TIME ZONE 'Asia/Kolkata')::date::text AS day,
      clock_timestamp()>=$1::timestamptz AS due
  `,[e.scheduled_at]);

  if(!clock.rows[0].due) {
    return {status:'NOT_DUE'};
  }

  let denied=null;

  if(!p || p.enabled!==true) {
    denied='CANCELLED_OFF';
  } else if(!allowed(p,customer) ||
            String(e.preference_revision)!==String(p.revision)) {
    denied='SKIPPED_EMAIL';
  }

  if(denied) {
    await client.query(`
      UPDATE public.paisarule_notification_outbox
      SET status=$5,updated_at=clock_timestamp()
      WHERE owner_id=$1::uuid
        AND business_id=$2::uuid
        AND branch_id=$3::uuid
        AND notification_id=$4::bigint
    `,[...keys,denied]);

    return {status:denied};
  }

  const day=clock.rows[0].day;

  await client.query(`
    INSERT INTO public.paisarule_notification_quota(quota_date)
    VALUES($1::date)
    ON CONFLICT(quota_date) DO NOTHING
  `,[day]);

  const quota=await client.query(`
    UPDATE public.paisarule_notification_quota
    SET reserved_count=reserved_count+1,
        updated_at=clock_timestamp()
    WHERE quota_date=$1::date
      AND reserved_count<$2
    RETURNING reserved_count
  `,[day,CUSTOMER_LIMIT]);

  if(quota.rowCount!==1) {
    const pending=await client.query(`
      UPDATE public.paisarule_notification_outbox
      SET status='QUOTA_PENDING',
          scheduled_at=(
            ($5::date+1)+time '08:00'
          ) AT TIME ZONE 'Asia/Kolkata',
          updated_at=clock_timestamp()
      WHERE owner_id=$1::uuid
        AND business_id=$2::uuid
        AND branch_id=$3::uuid
        AND notification_id=$4::bigint
      RETURNING scheduled_at
    `,[...keys,day]);

    return {
      status:'QUOTA_PENDING',
      scheduledAt:pending.rows[0].scheduled_at
    };
  }

  const attemptId=crypto.randomUUID();

  const claimed=await client.query(`
    UPDATE public.paisarule_notification_outbox
    SET status='PROCESSING',
        recipient_email=$5,
        attempt_count=attempt_count+1,
        lease_token=$6::uuid,
        lease_expires_at=clock_timestamp()+interval '2 minutes',
        dispatch_quota_date=$7::date,
        claimed_at=clock_timestamp(),
        updated_at=clock_timestamp()
    WHERE owner_id=$1::uuid
      AND business_id=$2::uuid
      AND branch_id=$3::uuid
      AND notification_id=$4::bigint
    RETURNING *,business_date::text AS business_date_text
  `,[...keys,customer.email,attemptId,day]);

  assertRow(claimed);

  const row=claimed.rows[0];

  await client.query(`
    INSERT INTO public.paisarule_notification_dispatch_attempts
    (
      attempt_id,owner_id,business_id,branch_id,
      notification_id,attempt_number,
      quota_date,recipient_email
    )
    VALUES($1::uuid,$2::uuid,$3::uuid,$4::uuid,
           $5::bigint,$6,$7::date,$8)
  `,[attemptId,...tenant,id,row.attempt_count,day,customer.email]);

  const attemptKey=crypto.createHash('sha256')
    .update(JSON.stringify([
      row.provider_idempotency_key,row.attempt_count
    ]))
    .digest('hex');

  return {
    status:'PROCESSING',
    attemptId,
    attemptKey,
    event:row
  };
}

function assertRow(result) {
  if(result.rowCount!==1) {
    throw Error('DISPATCH_STATE_CONFLICT');
  }
}

async function settle(client,scope,id,attemptId,outcome) {
  const tenant=await authority(client,scope);
  const keys=[...tenant,positiveId(id)];

  if(!UUID.test(attemptId || '') ||
     !outcome ||
     !['ACCEPTED','REJECTED','UNCERTAIN'].includes(outcome.status)) {
    throw Error('DISPATCH_RESULT_INVALID');
  }

  if(outcome.status==='ACCEPTED' &&
     !UUID.test(outcome.messageId || '')) {
    throw Error('DISPATCH_PROVIDER_ID_REQUIRED');
  }

  const row=await client.query(`
    SELECT *
    FROM public.paisarule_notification_outbox
    WHERE owner_id=$1::uuid
      AND business_id=$2::uuid
      AND branch_id=$3::uuid
      AND notification_id=$4::bigint
      AND status='PROCESSING'
      AND lease_token=$5::uuid
    FOR UPDATE
  `,[...keys,attemptId]);

  if(row.rowCount!==1) {
    return {status:'STALE_ATTEMPT'};
  }

  const state={
    ACCEPTED:'SENT',
    REJECTED:'FAILED',
    UNCERTAIN:'RECONCILIATION_REQUIRED'
  }[outcome.status];

  const providerId=outcome.status==='ACCEPTED'
    ? outcome.messageId : null;

  const attempt=await client.query(`
    UPDATE public.paisarule_notification_dispatch_attempts
    SET outcome=$5,
        provider_message_id=$6,
        completed_at=clock_timestamp()
    WHERE owner_id=$1::uuid
      AND business_id=$2::uuid
      AND branch_id=$3::uuid
      AND attempt_id=$4::uuid
      AND outcome='PROCESSING'
    RETURNING quota_date
  `,[...tenant,attemptId,outcome.status,providerId]);

  assertRow(attempt);

  if(state==='SENT') {
    const q=await client.query(`
      UPDATE public.paisarule_notification_quota
      SET accepted_count=accepted_count+1,
          updated_at=clock_timestamp()
      WHERE quota_date=$1::date
        AND accepted_count<reserved_count
    `,[attempt.rows[0].quota_date]);

    assertRow(q);
  }

  const updated=await client.query(`
    UPDATE public.paisarule_notification_outbox
    SET status=$5,
        provider_message_id=$6,
        sent_at=CASE WHEN $5='SENT'
          THEN clock_timestamp() ELSE NULL END,
        failed_at=CASE WHEN $5='FAILED'
          THEN clock_timestamp() ELSE NULL END,
        failure_code=CASE
          WHEN $5='FAILED' THEN 'PROVIDER_REJECTED'
          WHEN $5='RECONCILIATION_REQUIRED' THEN 'DELIVERY_UNCERTAIN'
          ELSE NULL END,
        lease_token=NULL,
        lease_expires_at=NULL,
        updated_at=clock_timestamp()
    WHERE owner_id=$1::uuid
      AND business_id=$2::uuid
      AND branch_id=$3::uuid
      AND notification_id=$4::bigint
  `,[...keys,state,providerId]);

  assertRow(updated);

  return {status:state};
}

async function resend(client,scope,id,customer) {
  const {keys,event:e,preference:p}=await lockEvent(
    client,scope,id,customer
  );

  if(!allowed(p,customer)) {
    return {status:'RECIPIENT_NOT_ALLOWED'};
  }

  if(!['FAILED','SKIPPED_EMAIL'].includes(e.status)) {
    return {status:'RESEND_NOT_ALLOWED'};
  }

  const r=await client.query(`
    UPDATE public.paisarule_notification_outbox
    SET status='QUEUED',
        scheduled_at=clock_timestamp(),
        preference_revision=$5::bigint,
        provider_message_id=NULL,
        recipient_email=NULL,
        failure_code=NULL,
        failure_reason=NULL,
        failed_at=NULL,
        lease_token=NULL,
        lease_expires_at=NULL,
        updated_at=clock_timestamp()
    WHERE owner_id=$1::uuid
      AND business_id=$2::uuid
      AND branch_id=$3::uuid
      AND notification_id=$4::bigint
  `,[...keys,p.revision]);

  assertRow(r);

  return {status:'QUEUED'};
}

module.exports=Object.freeze({
  CUSTOMER_LIMIT,
  claim,
  settle,
  resend
});