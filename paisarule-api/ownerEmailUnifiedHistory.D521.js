"use strict";

const {
  summarizeProviderEvidence
}=require(
  "./ownerEmailProviderReconciliation.D521"
);

const UUID=
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ACTIVE=new Set([
  "QUEUED",
  "SENDING",
  "DELIVERY_UNCERTAIN"
]);

const BASE_STATES=new Set([
  "QUEUED",
  "SENDING",
  "PROVIDER_ACCEPTED",
  "DELIVERED",
  "DELIVERY_FAILED",
  "DELIVERY_UNCERTAIN",
  "BOUNCED",
  "CANCELLED"
]);

const validId=v=>
  typeof v==="string" && UUID.test(v);

const fail=status=>
  Object.freeze({
    success:false,
    status
  });

function iso(value){

  if(value===null ||
     value===undefined){

    return null;
  }

  const date=new Date(value);

  if(!Number.isFinite(date.getTime())){

    throw Error(
      "EMAIL_HISTORY_TIMESTAMP_INVALID"
    );
  }

  return date.toISOString();
}

function count(value){

  const n=Number(value);

  if(
    !Number.isSafeInteger(n) ||
    n<0
  ){

    throw Error(
      "EMAIL_HISTORY_COUNT_INVALID"
    );
  }

  return n;
}

function projectDelivery(row){

  if(
    !row ||
    !validId(row.delivery_id) ||
    !BASE_STATES.has(
      row.delivery_status
    ) ||
    !["AUTOMATIC","RETRY","RESEND"]
      .includes(row.delivery_kind) ||
    ![
      "OWNER_SETUP",
      "APPROVAL_CONFIRMATION",
      "REJECTION_NOTICE"
    ].includes(row.template_kind) ||
    !["APPROVED","REJECTED"]
      .includes(row.decision)
  ){

    throw Error(
      "EMAIL_HISTORY_ROW_INVALID"
    );
  }

  const events=
    row.provider_events || [];

  const evidence=
    summarizeProviderEvidence(events);

  let effectiveStatus=
    row.delivery_status;

  if([
    "PROVIDER_ACCEPTED",
    "DELIVERED",
    "BOUNCED"
  ].includes(row.delivery_status)){

    if([
      "BOUNCED",
      "SUPPRESSED",
      "COMPLAINT_REVIEW_REQUIRED",
      "CONFLICTING_PROVIDER_EVIDENCE",
      "PROVIDER_FAILED"
    ].includes(evidence.status)){

      effectiveStatus=evidence.status;

    } else if(
      row.delivery_status==="BOUNCED"
    ){

      effectiveStatus="BOUNCED";

    } else if(
      evidence.status==="DELIVERED" ||
      row.delivery_status==="DELIVERED"
    ){

      effectiveStatus="DELIVERED";

    } else if(
      evidence.status==="DELIVERY_DELAYED"
    ){

      effectiveStatus="DELIVERY_DELAYED";
    }
  }

  if(
    row.delivery_status==="QUEUED" &&
    row.safety_reason
  ){

    effectiveStatus=
      "VERIFICATION_REQUIRED";
  }

  if(
    row.delivery_status===
      "DELIVERY_UNCERTAIN"
  ){

    effectiveStatus=
      "VERIFICATION_REQUIRED";
  }

  // Explicit allowlist.
  // Never serialize raw database rows.

  return Object.freeze({

    deliveryId:row.delivery_id,

    decision:row.decision,

    deliveryKind:row.delivery_kind,

    templateKind:row.template_kind,

    status:effectiveStatus,

    requestedAt:
      iso(row.requested_at),

    sendingAt:
      iso(row.sending_at),

    sentAt:
      iso(row.sent_at),

    // Existing authoritative event time,
    // when actually present.

    deliveredAt:
      iso(row.delivered_at),

    // Observation time is not delivery time.

    deliveryVerifiedAt:
      iso(row.delivery_verified_at),

    failedAt:
      iso(row.failed_at),

    attemptCount:
      count(row.attempt_count),

    safetyHold:
      Boolean(row.safety_reason) ||
      [
        "BOUNCED",
        "SUPPRESSED",
        "COMPLAINT_REVIEW_REQUIRED",
        "CONFLICTING_PROVIDER_EVIDENCE",
        "PROVIDER_FAILED",
        "DELIVERY_DELAYED",
        "VERIFICATION_REQUIRED"
      ].includes(effectiveStatus)
  });
}

function actionAvailability({
  latest,
  recipientVerified,
  activeCount,
  safetyReason
}){

  if(!latest){

    return {
      retryAllowed:false,
      resendAllowed:false,
      actionBlockReason:
        "NO_DELIVERY_HISTORY"
    };
  }

  if(recipientVerified!==true){

    return {
      retryAllowed:false,
      resendAllowed:false,
      actionBlockReason:
        "RECIPIENT_NOT_VERIFIED"
    };
  }

  if(
    safetyReason ||
    latest.safetyHold
  ){

    return {
      retryAllowed:false,
      resendAllowed:false,
      actionBlockReason:
        "VERIFICATION_REQUIRED"
    };
  }

  if(
    activeCount>0 ||
    ACTIVE.has(latest.status)
  ){

    return {
      retryAllowed:false,
      resendAllowed:false,
      actionBlockReason:
        "DELIVERY_ALREADY_ACTIVE"
    };
  }

  const retryAllowed=
    latest.status==="DELIVERY_FAILED";

  const resendAllowed=[
    "PROVIDER_ACCEPTED",
    "DELIVERED"
  ].includes(latest.status);

  return {
    retryAllowed,
    resendAllowed,
    actionBlockReason:
      retryAllowed || resendAllowed
        ?null
        :"ACTION_NOT_AVAILABLE"
  };
}

function createUnifiedEmailHistoryRepository({
  pool,
  assertDatabaseIdentity,
  loadVerifiedRecipient
}={}){

  if(
    !pool ||
    typeof pool.connect!=="function" ||
    typeof assertDatabaseIdentity!=="function" ||
    typeof loadVerifiedRecipient!=="function"
  ){

    throw Error(
      "UNIFIED_HISTORY_DEPENDENCIES_REQUIRED"
    );
  }

  async function history(input={}){

    if(
      !input ||
      input.authorized!==true
    ){

      return fail("UNAUTHORIZED");
    }

    if(
      Object.keys(input).some(
        key=>![
          "authorized",
          "registrationIntentId",
          "limit",
          "offset"
        ].includes(key)
      )
    ){

      return fail(
        "UNEXPECTED_HISTORY_REQUEST_FIELD"
      );
    }

    const {
      registrationIntentId,
      limit=25,
      offset=0
    }=input;

    if(
      !validId(registrationIntentId) ||
      !Number.isInteger(limit) ||
      limit<1 ||
      limit>100 ||
      !Number.isInteger(offset) ||
      offset<0 ||
      offset>100000
    ){

      return fail(
        "INVALID_HISTORY_REQUEST"
      );
    }

    const id=
      registrationIntentId.toLowerCase();

    let client;
    let active=false;
    let discard=false;

    try{

      client=await pool.connect();

      await client.query(
        "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"
      );

      active=true;

      await assertDatabaseIdentity(client);

      await client.query(
        "SET LOCAL statement_timeout = '10s'"
      );

      await client.query(
        "SET LOCAL lock_timeout = '5s'"
      );

      await client.query(
        "SET LOCAL search_path = pg_catalog, public"
      );

      const app=await client.query(`
        SELECT registration_intent_id,
               approval_status,
               owner_email

        FROM
          public.paisarule_registration_applications

        WHERE registration_intent_id=$1::uuid

      `,[id]);

      if(app.rowCount!==1){

        await client.query("COMMIT");

        active=false;

        return fail(
          "REGISTRATION_NOT_FOUND"
        );
      }

      const application=app.rows[0];

      const profile=
        await loadVerifiedRecipient(
          client,id
        );

      const recipientVerified=Boolean(
        profile &&
        profile.verified===true &&
        profile.registrationIntentId===id &&
        profile.email===
          application.owner_email &&
        profile.approvalStatus===
          application.approval_status
      );

      const totals=await client.query(`
        SELECT

          count(*)::int AS total,

          COALESCE(
            sum(attempt_count),0
          ) AS total_attempts,

          count(*) FILTER (
            WHERE delivery_kind='RETRY'
          )::int AS retry_count,

          count(*) FILTER (
            WHERE delivery_kind='RESEND'
          )::int AS resend_count,

          count(*) FILTER (
            WHERE delivery_status IN (
              'QUEUED',
              'SENDING',
              'DELIVERY_UNCERTAIN'
            )
          )::int AS active_count

        FROM
          public.paisarule_owner_email_deliveries

        WHERE registration_intent_id=$1::uuid

      `,[id]);

      if(totals.rowCount!==1){

        throw Error(
          "EMAIL_HISTORY_TOTALS_UNCONFIRMED"
        );
      }

      const stats=totals.rows[0];

      // Explicit public-safe history projection.
      // No token hashes, payloads, claim IDs,
      // provider IDs or idempotency keys.

      const historySql=`
        SELECT

          d.delivery_id,

          d.decision,

          d.delivery_kind,

          d.template_kind,

          d.delivery_status,

          d.requested_at,

          d.sending_at,

          d.sent_at,

          d.delivered_at,

          d.failed_at,

          d.attempt_count,

          COALESCE(
            p.provider_events,
            ARRAY[]::text[]
          ) AS provider_events,

          p.delivery_verified_at,

          public.pr_owner_email_safety_reason(

            d.registration_intent_id,

            CASE
              WHEN d.delivery_status='QUEUED'
               AND d.delivery_kind IN (
                 'RETRY','RESEND'
               )
              THEN d.parent_delivery_id
              ELSE d.delivery_id
            END

          ) AS safety_reason

        FROM
          public.paisarule_owner_email_deliveries d

        LEFT JOIN LATERAL (

          SELECT

            array_agg(
              DISTINCT e.provider_event
            ) AS provider_events,

            min(e.observed_at) FILTER (
              WHERE e.provider_event='delivered'
            ) AS delivery_verified_at

          FROM
            public.paisarule_owner_email_provider_evidence e

          WHERE e.delivery_id=d.delivery_id

            AND e.registration_intent_id=
                d.registration_intent_id

            AND e.provider_message_id=
                d.provider_message_id

        ) p ON TRUE

        WHERE d.registration_intent_id=$1::uuid

        ORDER BY
          d.requested_at DESC,
          d.delivery_id DESC

        LIMIT $2::int

        OFFSET $3::int
      `;

      const page=await client.query(
        historySql,
        [id,limit,offset]
      );

      const latestResult=
        offset===0
          ?page
          :await client.query(
              historySql,
              [id,1,0]
            );

      const latestRow=
        latestResult.rows[0] || null;

      const latest=
        latestRow
          ?projectDelivery(latestRow)
          :null;

      const actions=actionAvailability({

        latest,

        recipientVerified:
          recipientVerified &&
          application.approval_status!=="PENDING",

        activeCount:
          count(stats.active_count),

        safetyReason:
          latestRow?.safety_reason || null
      });

      const deliveries=
        page.rows.map(projectDelivery);

      await client.query("COMMIT");

      active=false;

      return Object.freeze({

        success:true,

        status:"EMAIL_HISTORY_READY",

        registrationIntentId:id,

        approvalStatus:
          application.approval_status,

        registeredEmail:
          application.owner_email,

        recipientVerified,

        total:
          count(stats.total),

        totalAttempts:
          count(stats.total_attempts),

        retryCount:
          count(stats.retry_count),

        resendCount:
          count(stats.resend_count),

        limit,

        offset,

        latest,

        actions:Object.freeze(actions),

        deliveries:Object.freeze(
          deliveries
        )
      });

    } catch {

      discard=true;

      if(active && client){

        await client.query("ROLLBACK")
          .catch(()=>{});
      }

      return fail(
        "EMAIL_HISTORY_UNCONFIRMED"
      );

    } finally {

      if(client){

        client.release(
          discard?true:undefined
        );
      }
    }
  }

  return Object.freeze({history});
}

module.exports=Object.freeze({
  createUnifiedEmailHistoryRepository,
  projectDelivery,
  actionAvailability
});