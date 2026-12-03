"use strict";

const {
  loadVerifiedRecipient
}=require("./ownerVerifiedEmailRecipient.D521");

const {
  createAutomaticVerifiedRecipientGuard
}=require("./ownerAutomaticVerifiedRecipientGuard.D521");

const automaticRecipientGuard=
  createAutomaticVerifiedRecipientGuard({
    loadVerifiedRecipient
  });

const {randomUUID}=require("node:crypto");

const UUID=
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const GMAIL=
  /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/;

const ACTOR=
  /^[A-Za-z0-9._:@-]{3,100}$/;

const CODE=
  /^[A-Z0-9_]{1,80}$/;

const validId=v=>
  typeof v==="string" && UUID.test(v);

const FINAL_STATES=new Set([
  "PROVIDER_ACCEPTED",
  "DELIVERY_FAILED",
  "DELIVERY_UNCERTAIN"
]);

function mapLegacyStatus(status){

  switch(status){

    case "NOT_SENT":
      return "QUEUED";

    case "SENDING":
      return "SENDING";

    case "PROVIDER_ACCEPTED":
      return "PROVIDER_ACCEPTED";

    case "DELIVERY_FAILED":
      return "DELIVERY_FAILED";

    case "DELIVERY_UNCERTAIN":
      return "DELIVERY_UNCERTAIN";

    default:
      return null;
  }
}

function createAutomaticHistoryBridge(){

  // Internal transaction participant only.
  //
  // Does not own a pool.
  // Does not begin or commit transactions.
  // Does not call Resend.
  // Never used directly from an HTTP request.

  function validate(client,input){

    if(
      !client ||
      typeof client.query!=="function" ||
      !input ||
      !validId(input.registrationIntentId) ||
      !["APPROVED","REJECTED"].includes(
        input.decision
      ) ||
      typeof input.actorId!=="string" ||
      !ACTOR.test(input.actorId)
    ){

      throw Error(
        "AUTOMATIC_HISTORY_CONTEXT_INVALID"
      );
    }
  }

  async function event(
    client,deliveryId,eventType,actorId,code=null
  ){

    const result=await client.query(`
      INSERT INTO
        public.paisarule_owner_email_delivery_events (
          event_id,
          delivery_id,
          event_type,
          actor_id,
          event_code
        )
      VALUES ($1,$2,$3,$4,$5)
      RETURNING event_id
    `,[
      randomUUID(),
      deliveryId,
      eventType,
      actorId,
      code
    ]);

    if(result.rowCount!==1){

      throw Error(
        "AUTOMATIC_HISTORY_AUDIT_UNCONFIRMED"
      );
    }
  }

  async function application(client,input){

    validate(client,input);

    const result=await client.query(`
      SELECT registration_intent_id,
             approval_status,
             owner_email
      FROM public.paisarule_registration_applications
      WHERE registration_intent_id=$1::uuid
      FOR UPDATE
    `,[input.registrationIntentId]);

    if(result.rowCount!==1){

      throw Error(
        "AUTOMATIC_HISTORY_APPLICATION_REQUIRED"
      );
    }

    const row=result.rows[0];

    if(
      row.registration_intent_id!==
        input.registrationIntentId.toLowerCase() ||
      row.approval_status!==input.decision ||
      typeof row.owner_email!=="string" ||
      row.owner_email.length>254 ||
      !GMAIL.test(row.owner_email)
    ){

      throw Error(
        "AUTOMATIC_HISTORY_APPLICATION_MISMATCH"
      );
    }

    return row;
  }

  async function legacyState(client,input){

    // Table choice is fixed server-side.
    // Never interpolate browser-supplied SQL.

    const sql=input.decision==="APPROVED"
      ?`
        SELECT delivery_status
        FROM public.paisarule_owner_welcome_outbox
        WHERE registration_intent_id=$1::uuid
        FOR UPDATE
      `
      :`
        SELECT delivery_status
        FROM public.paisarule_owner_rejection_outbox
        WHERE registration_intent_id=$1::uuid
        FOR UPDATE
      `;

    const result=await client.query(
      sql,[input.registrationIntentId]
    );

    if(
      result.rowCount!==1 ||
      !mapLegacyStatus(
        result.rows[0].delivery_status
      )
    ){

      throw Error(
        "LEGACY_OUTBOX_STATE_UNCONFIRMED"
      );
    }

    return result.rows[0].delivery_status;
  }

  async function automaticRow(client,input){

    const result=await client.query(`
      SELECT delivery_id,
             registration_intent_id,
             delivery_status,
             decision,
             recipient_email,
             claim_id
      FROM public.paisarule_owner_email_deliveries
      WHERE registration_intent_id=$1::uuid
        AND delivery_kind='AUTOMATIC'
      FOR UPDATE
    `,[input.registrationIntentId]);

    if(
      !Array.isArray(result.rows) ||
      result.rows.length>1
    ){

      throw Error(
        "AUTOMATIC_HISTORY_ROW_UNCONFIRMED"
      );
    }

    return result.rows[0] || null;
  }

  function assertHistory(row,app,input){

    if(
      !row ||
      !validId(row.delivery_id) ||
      row.registration_intent_id!==
        app.registration_intent_id ||
      row.decision!==input.decision ||
      row.recipient_email!==app.owner_email
    ){

      throw Error(
        "AUTOMATIC_HISTORY_IDENTITY_MISMATCH"
      );
    }
  }

  // Called after the existing review transaction
  // creates its original NOT_SENT outbox record.
  // Must use that same database connection.

  async function recordQueued(client,input){

    const app=await application(client,input);

    await automaticRecipientGuard.requireVerifiedRecipient(
      client,
      {
        registrationIntentId:
          input.registrationIntentId,

        decision:input.decision,

        expectedEmail:app.owner_email
      }
    );

    const legacy=await legacyState(client,input);

    if(legacy!=="NOT_SENT"){

      throw Error(
        "NEW_AUTOMATIC_OUTBOX_REQUIRED"
      );
    }

    const existing=await automaticRow(
      client,input
    );

    if(existing){

      assertHistory(existing,app,input);

      if(existing.delivery_status!=="QUEUED"){

        throw Error(
          "AUTOMATIC_HISTORY_STATE_CONFLICT"
        );
      }

      return Object.freeze({
        success:true,
        deliveryId:existing.delivery_id,
        status:"ALREADY_RECORDED"
      });
    }

    const id=randomUUID();

    const template=
      input.decision==="APPROVED"
        ?"OWNER_SETUP"
        :"REJECTION_NOTICE";

    const inserted=await client.query(`
      INSERT INTO
        public.paisarule_owner_email_deliveries (
          delivery_id,
          registration_intent_id,
          decision,
          delivery_kind,
          template_kind,
          request_id,
          requested_by,
          recipient_email,
          provider_idempotency_key,
          delivery_status
        )
      VALUES (
        $1,$2,$3,'AUTOMATIC',$4,
        $5,$6,$7,$8,'QUEUED'
      )
      RETURNING delivery_id
    `,[
      id,
      app.registration_intent_id,
      input.decision,
      template,
      randomUUID(),
      input.actorId,
      app.owner_email,

      // Actual idempotency key used by the
      // original V1 automatic delivery worker.

      "paisarule/owner-review/v1/"+
        input.decision.toLowerCase()+"/"+
        app.registration_intent_id
    ]);

    if(
      inserted.rowCount!==1 ||
      inserted.rows[0].delivery_id!==id
    ){

      throw Error(
        "AUTOMATIC_HISTORY_INSERT_UNCONFIRMED"
      );
    }

    await event(
      client,id,"QUEUED",input.actorId
    );

    return Object.freeze({
      success:true,
      deliveryId:id,
      status:"QUEUED"
    });
  }

  // Called after the original V1 outbox claim
  // succeeds, but before its transaction commits.

  async function recordClaim(client,input){

    if(
      !input ||
      !validId(input.claimId)
    ){

      throw Error(
        "AUTOMATIC_CLAIM_ID_REQUIRED"
      );
    }

    const app=await application(client,input);

    await automaticRecipientGuard.requireVerifiedRecipient(
      client,
      {
        registrationIntentId:
          input.registrationIntentId,

        decision:input.decision,

        expectedEmail:app.owner_email
      }
    );

    const legacy=await legacyState(client,input);

    if(legacy!=="SENDING"){

      throw Error(
        "LEGACY_CLAIM_REQUIRED"
      );
    }

    const row=await automaticRow(client,input);

    assertHistory(row,app,input);

    const claimId=input.claimId.toLowerCase();

    if(
      row.delivery_status==="SENDING" &&
      row.claim_id===claimId
    ){

      return Object.freeze({
        success:true,
        deliveryId:row.delivery_id,
        status:"ALREADY_RECORDED"
      });
    }

    const updated=await client.query(`
      UPDATE public.paisarule_owner_email_deliveries
      SET delivery_status='SENDING',
          claim_id=$2::uuid,
          attempt_count=attempt_count+1,
          sending_at=clock_timestamp(),
          updated_at=clock_timestamp()
      WHERE delivery_id=$1::uuid
        AND delivery_kind='AUTOMATIC'
        AND delivery_status='QUEUED'
      RETURNING delivery_id
    `,[row.delivery_id,claimId]);

    if(updated.rowCount!==1){

      throw Error(
        "AUTOMATIC_HISTORY_CLAIM_CONFLICT"
      );
    }

    await event(
      client,
      row.delivery_id,
      "CLAIMED",
      input.actorId
    );

    return Object.freeze({
      success:true,
      deliveryId:row.delivery_id,
      status:"SENDING"
    });
  }

  // Called after V1 outbox finalization,
  // before that same transaction commits.

  async function recordFinal(client,input){

    if(
      !input ||
      !validId(input.claimId) ||
      !FINAL_STATES.has(input.nextStatus)
    ){

      throw Error(
        "AUTOMATIC_FINALIZATION_INVALID"
      );
    }

    const providerId=
      input.providerMessageId ?? null;

    const failureCode=
      input.failureCode ?? null;

    if(input.nextStatus==="PROVIDER_ACCEPTED"){

      if(
        !validId(providerId) ||
        failureCode!==null
      ){

        throw Error(
          "AUTOMATIC_PROVIDER_RECEIPT_REQUIRED"
        );
      }

    } else {

      if(
        providerId!==null ||
        typeof failureCode!=="string" ||
        !CODE.test(failureCode)
      ){

        throw Error(
          "AUTOMATIC_FAILURE_RESULT_INVALID"
        );
      }
    }

    const app=await application(client,input);

    const legacy=await legacyState(client,input);

    if(legacy!==input.nextStatus){

      throw Error(
        "LEGACY_FINAL_STATUS_MISMATCH"
      );
    }

    const row=await automaticRow(client,input);

    assertHistory(row,app,input);

    if(
      row.delivery_status!=="SENDING" ||
      row.claim_id!==input.claimId.toLowerCase()
    ){

      throw Error(
        "AUTOMATIC_FINALIZATION_CLAIM_MISMATCH"
      );
    }

    const result=await client.query(`
      UPDATE public.paisarule_owner_email_deliveries
      SET delivery_status=$3,
          provider_message_id=$4::uuid,
          failure_code=$5,

          sent_at=CASE
            WHEN $3='PROVIDER_ACCEPTED'
            THEN clock_timestamp()
            ELSE NULL
          END,

          failed_at=CASE
            WHEN $3='DELIVERY_FAILED'
            THEN clock_timestamp()
            ELSE NULL
          END,

          updated_at=clock_timestamp()

      WHERE delivery_id=$1::uuid
        AND claim_id=$2::uuid
        AND delivery_kind='AUTOMATIC'
        AND delivery_status='SENDING'

      RETURNING delivery_id,
                delivery_status,
                sent_at,
                failed_at
    `,[
      row.delivery_id,
      input.claimId.toLowerCase(),
      input.nextStatus,
      providerId,
      failureCode
    ]);

    if(result.rowCount!==1){

      throw Error(
        "AUTOMATIC_FINALIZATION_UNCONFIRMED"
      );
    }

    await event(
      client,
      row.delivery_id,
      input.nextStatus,
      input.actorId,
      failureCode
    );

    return Object.freeze({
      success:true,
      deliveryId:row.delivery_id,
      status:input.nextStatus,
      sentAt:result.rows[0].sent_at,
      failedAt:result.rows[0].failed_at
    });
  }

  return Object.freeze({
    recordQueued,
    recordClaim,
    recordFinal
  });
}

module.exports=Object.freeze({
  createAutomaticHistoryBridge,
  mapLegacyStatus
});