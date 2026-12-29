'use strict';

const {
  buildFinancialEvent
}=require('./paisaruleNotificationEventContract.T7.cjs');

const {
  readLatestCustomer,
  resolveRecipient
}=require('./paisaruleNotificationCustomerBinding.T7.cjs');

const UUID=
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function authorize(client,scope) {
  if(!client || typeof client.query!=='function' ||
     !scope || scope.role!=='OWNER' ||
     ![scope.ownerId,scope.businessId,scope.branchId]
       .every(x=>typeof x==='string' && UUID.test(x))) {
    throw Error('NOTIFICATION_ENQUEUE_SCOPE_DENIED');
  }

  const tenant=[
    scope.ownerId,scope.businessId,scope.branchId
  ];

  const result=await client.query(`
    SELECT current_user::text AS role_name,
           current_setting('paisarule.owner_id',true) AS owner_id,
           current_setting('paisarule.business_id',true) AS business_id,
           current_setting('paisarule.branch_id',true) AS branch_id,
           rolsuper,rolbypassrls,
           pg_has_role(
               current_user,
               'paisarule_api_runtime',
               'USAGE'
           ) AS runtime_inherited
    FROM pg_catalog.pg_roles
    WHERE rolname=current_user
  `);

  const a=result.rows[0];

  if(result.rowCount!==1 ||
     !(
       a.role_name==='paisarule_api_runtime' ||
       (
         a.role_name==='paisarule_api_login' &&
         a.runtime_inherited===true
       )
     ) ||
     a.rolsuper!==false || a.rolbypassrls!==false ||
     a.owner_id!==tenant[0] ||
     a.business_id!==tenant[1] ||
     a.branch_id!==tenant[2]) {
    throw Error('NOTIFICATION_ENQUEUE_AUTHORITY_DENIED');
  }

  return tenant;
}

/*
 * Internal transaction-only repository.
 *
 * evidence must originate from authoritative server financial
 * records, never directly from a browser request or receipt JSON.
 *
 * Caller controls begin/commit.
 * This module never sends email or changes financial records.
 */

async function enqueueFinancialEvent(client,scope,evidence) {
  const tenant=await authorize(client,scope);

  if(!evidence ||
     !/^PAISA-CUS-\d{6}$/.test(evidence.customerId || '') ||
     evidence.customerId==='PAISA-CUS-000000') {
    throw Error('NOTIFICATION_FINANCIAL_EVIDENCE_INVALID');
  }

  // Resolve current customer from PostgreSQL.
  const customer=await readLatestCustomer(
    client,scope,evidence.customerId
  );

  const preference=await client.query(`
    SELECT enabled,verified_email,email_verified_at,
           consent_at,revision
    FROM public.paisarule_notification_preferences
    WHERE owner_id=$1::uuid
      AND business_id=$2::uuid
      AND branch_id=$3::uuid
      AND customer_id=$4
  `,[...tenant,evidence.customerId]);

  if(preference.rowCount===0) {
    return {status:'SKIPPED_OFF'};
  }

  if(preference.rowCount!==1) {
    throw Error('NOTIFICATION_PREFERENCE_CONFLICT');
  }

  const p=preference.rows[0];
  const recipient=resolveRecipient(customer,p);

  if(!recipient.allowed) {
    return {status:'SKIPPED',reason:recipient.reason};
  }

  const event=buildFinancialEvent({
    ...evidence,

    // The authenticated server scope always overrides input.
    ownerId:tenant[0],
    businessId:tenant[1],
    branchId:tenant[2],
    customerId:customer.customerId,
    preferenceRevision:String(p.revision)
  });

  const args=[
    event.owner_id,
    event.business_id,
    event.branch_id,
    event.customer_id,
    event.notification_type,
    event.event_key,
    event.source_reference,
    event.business_date,
    event.amount_paise,
    event.preference_revision,
    event.provider_idempotency_key,
    JSON.stringify(event.event_payload)
  ];

  const inserted=await client.query(`
    INSERT INTO public.paisarule_notification_outbox
    (
      owner_id,business_id,branch_id,customer_id,
      notification_type,event_key,source_reference,
      business_date,amount_paise,preference_revision,
      provider_idempotency_key,event_payload
    )
    VALUES(
      $1::uuid,$2::uuid,$3::uuid,$4,$5,$6,$7,
      $8::date,$9::bigint,$10::bigint,$11,$12::jsonb
    )
    ON CONFLICT(
      owner_id,business_id,branch_id,
      notification_type,event_key
    ) DO NOTHING
    RETURNING notification_id
  `,args);

  if(inserted.rowCount===1) {
    return {
      status:'QUEUED',
      notificationId:String(inserted.rows[0].notification_id)
    };
  }

  const duplicate=await client.query(`
    SELECT notification_id,
           (
             customer_id=$4
             AND source_reference=$7
             AND business_date=$8::date
             AND amount_paise=$9::bigint
             AND provider_idempotency_key=$11
             AND event_payload=$12::jsonb
           ) AS exact_identity
    FROM public.paisarule_notification_outbox
    WHERE owner_id=$1::uuid
      AND business_id=$2::uuid
      AND branch_id=$3::uuid
      AND notification_type=$5
      AND event_key=$6
      AND $10::bigint>0
  `,args);

  if(duplicate.rowCount!==1 ||
     duplicate.rows[0].exact_identity!==true) {
    throw Error('NOTIFICATION_IMMUTABLE_EVENT_CONFLICT');
  }

  return {
    status:'ALREADY_EXISTS',
    notificationId:String(duplicate.rows[0].notification_id)
  };
}

/*
 * Protect the caller's financial transaction with a savepoint.
 * A notification exception must not invalidate a healthy loan
 * or collection transaction.
 *
 * RECOVERY_REQUIRED is an explicit result. The actual
 * financial caller must record it for recovery/reconciliation.
 */

async function enqueueWithoutFinancialFailure(client,scope,evidence) {
  await client.query('SAVEPOINT notification_enqueue_t7');

  try {
    const result=await enqueueFinancialEvent(
      client,scope,evidence
    );

    await client.query(
      'RELEASE SAVEPOINT notification_enqueue_t7'
    );

    return result;

  } catch(error) {
    try {
      await client.query(
        'ROLLBACK TO SAVEPOINT notification_enqueue_t7'
      );

      await client.query(
        'RELEASE SAVEPOINT notification_enqueue_t7'
      );
    } catch {
      throw Error('NOTIFICATION_TRANSACTION_UNRECOVERABLE');
    }

    return {
      status:'RECOVERY_REQUIRED',
      reason:'NOTIFICATION_ENQUEUE_FAILED'
    };
  }
}

module.exports=Object.freeze({
  enqueueFinancialEvent,
  enqueueWithoutFinancialFailure
});