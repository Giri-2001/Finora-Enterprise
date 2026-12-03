"use strict";

const {randomUUID}=require("node:crypto");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ACTOR=/^[A-Za-z0-9._:@-]{3,100}$/;

const CODE=/^[A-Z0-9_]{1,80}$/;

const STATES=new Set([
  "PROVIDER_ACCEPTED",
  "DELIVERY_FAILED",
  "DELIVERY_UNCERTAIN"
]);

const validId=v=>
  typeof v==="string" && UUID.test(v);

const fail=status=>
  Object.freeze({success:false,status});

function createAtomicV2Finalizer({
  pool,
  assertDatabaseIdentity
}={}) {

  if(
    !pool ||
    typeof pool.connect!=="function" ||
    typeof assertDatabaseIdentity!=="function"
  ) {

    throw Error(
      "V2_FINALIZER_DEPENDENCIES_REQUIRED"
    );
  }

  async function finalize(input={}) {

    if(input.authorized!==true) {

      return fail("UNAUTHORIZED");
    }

    const {
      deliveryId,
      registrationIntentId,
      claimId,
      workerId,
      nextStatus,
      providerMessageId=null,
      failureCode=null
    }=input;

    if(
      !validId(deliveryId) ||
      !validId(registrationIntentId) ||
      !validId(claimId) ||
      typeof workerId!=="string" ||
      !ACTOR.test(workerId) ||
      !STATES.has(nextStatus)
    ) {

      return fail(
        "INVALID_FINALIZATION_REQUEST"
      );
    }

    if(nextStatus==="PROVIDER_ACCEPTED") {

      if(
        !validId(providerMessageId) ||
        failureCode!==null
      ) {

        return fail(
          "INVALID_PROVIDER_RECEIPT"
        );
      }

    } else {

      if(
        providerMessageId!==null ||
        typeof failureCode!=="string" ||
        !CODE.test(failureCode)
      ) {

        return fail(
          "INVALID_FAILURE_RESULT"
        );
      }
    }

    const id=deliveryId.toLowerCase();

    const reg=registrationIntentId.toLowerCase();

    const claim=claimId.toLowerCase();

    const client=await pool.connect();

    let active=false;
    let discard=false;

    async function commit(result) {

      await client.query("COMMIT");

      active=false;

      return Object.freeze(result);
    }

    try {

      await client.query("BEGIN");

      active=true;

      await assertDatabaseIdentity(client);

      await client.query(
        "SET LOCAL lock_timeout = '5s'"
      );

      await client.query(
        "SET LOCAL statement_timeout = '10s'"
      );

      await client.query(
        "SET LOCAL search_path = pg_catalog, public"
      );

      // Serialize against manual requests.

      const application=await client.query(`
        SELECT registration_intent_id,
               approval_status,
               owner_email
        FROM public.paisarule_registration_applications
        WHERE registration_intent_id=$1::uuid
        FOR UPDATE
      `,[reg]);

      if(application.rowCount!==1) {

        return await commit(
          fail("REGISTRATION_NOT_FOUND")
        );
      }

      const delivery=await client.query(`
        SELECT delivery_id,
               registration_intent_id,
               decision,
               template_kind,
               recipient_email,
               delivery_kind
        FROM public.paisarule_owner_email_deliveries
        WHERE delivery_id=$1::uuid
          AND registration_intent_id=$2::uuid
          AND claim_id=$3::uuid
          AND delivery_status='SENDING'
          AND delivery_kind IN ('RETRY','RESEND')
        FOR UPDATE
      `,[id,reg,claim]);

      if(delivery.rowCount!==1) {

        return await commit(
          fail("DELIVERY_NOT_FINALIZABLE")
        );
      }

      const row=delivery.rows[0];

      const app=application.rows[0];

      if(
        row.decision!==app.approval_status ||
        row.recipient_email!==app.owner_email
      ) {

        throw Error(
          "FINALIZATION_CONTEXT_MISMATCH"
        );
      }

      // The application and delivery rows are
      // already locked. Payloads are insert-only
      // for the restricted runtime role.
      // Reading this immutable payload must not
      // require UPDATE privileges.

      const payload=await client.query(`
        SELECT template_kind,
               invitation_token_hash,
               invitation_expires_at
        FROM public.paisarule_owner_email_payloads
        WHERE delivery_id=$1::uuid
          AND registration_intent_id=$2::uuid
      `,[id,reg]);

      if(
        payload.rowCount!==1 ||
        payload.rows[0].template_kind!==
          row.template_kind
      ) {

        throw Error(
          "FINALIZATION_PAYLOAD_MISSING"
        );
      }

      const privateRow=payload.rows[0];

      // Only setup emails update invitation
      // delivery status. Confirmation and
      // rejection emails never change credentials.

      if(row.template_kind==="OWNER_SETUP") {

        if(
          row.decision!=="APPROVED" ||
          typeof privateRow.invitation_token_hash!=="string" ||
          !/^[a-f0-9]{64}$/.test(
            privateRow.invitation_token_hash
          ) ||
          privateRow.invitation_expires_at===null
        ) {

          throw Error(
            "FINALIZATION_INVITATION_INVALID"
          );
        }

        const invitation=await client.query(`
          UPDATE public.paisarule_owner_setup_invitations
          SET delivery_status=$4,
              provider_message_id=$5,
              updated_at=clock_timestamp()
          WHERE registration_intent_id=$1::uuid
            AND token_hash=$2
            AND expires_at=$3::timestamptz
            AND delivery_status='NOT_SENT'
          RETURNING registration_intent_id
        `,[
          reg,
          privateRow.invitation_token_hash,
          privateRow.invitation_expires_at,
          nextStatus,
          providerMessageId
        ]);

        if(invitation.rowCount!==1) {

          throw Error(
            "INVITATION_FINALIZATION_CONFLICT"
          );
        }

      } else if(
        row.template_kind==="APPROVAL_CONFIRMATION" ||
        row.template_kind==="REJECTION_NOTICE"
      ) {

        if(
          privateRow.invitation_token_hash!==null ||
          privateRow.invitation_expires_at!==null
        ) {

          throw Error(
            "UNEXPECTED_INVITATION_PAYLOAD"
          );
        }

      } else {

        throw Error(
          "UNKNOWN_FINALIZATION_TEMPLATE"
        );
      }

      const updated=await client.query(`
        UPDATE public.paisarule_owner_email_deliveries
        SET delivery_status=$4,
            provider_message_id=$5::uuid,
            failure_code=$6,

            sent_at=CASE
              WHEN $4='PROVIDER_ACCEPTED'
              THEN clock_timestamp()
              ELSE NULL
            END,

            failed_at=CASE
              WHEN $4='DELIVERY_FAILED'
              THEN clock_timestamp()
              ELSE NULL
            END,

            updated_at=clock_timestamp()

        WHERE delivery_id=$1::uuid
          AND registration_intent_id=$2::uuid
          AND claim_id=$3::uuid
          AND delivery_status='SENDING'
          AND delivery_kind IN ('RETRY','RESEND')

        RETURNING delivery_id,
                  delivery_status,
                  sent_at,
                  failed_at
      `,[
        id,
        reg,
        claim,
        nextStatus,
        providerMessageId,
        failureCode
      ]);

      if(updated.rowCount!==1) {

        throw Error(
          "DELIVERY_FINALIZATION_CONFLICT"
        );
      }

      const audit=await client.query(`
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
        id,
        nextStatus,
        workerId,
        failureCode
      ]);

      if(audit.rowCount!==1) {

        throw Error(
          "FINALIZATION_AUDIT_UNCONFIRMED"
        );
      }

      return await commit({
        success:true,
        deliveryId:id,
        status:nextStatus,
        sentAt:updated.rows[0].sent_at,
        failedAt:updated.rows[0].failed_at
      });

    } catch {

      discard=true;

      if(active) {

        await client.query("ROLLBACK")
          .catch(()=>{});
      }

      // Caller must reconcile this result.
      // Never automatically send the email again.

      throw Error(
        "V2_FINALIZATION_FAILED_OR_UNCONFIRMED"
      );

    } finally {

      client.release(
        discard ? true : undefined
      );
    }
  }

  return Object.freeze({finalize});
}

module.exports=Object.freeze({
  createAtomicV2Finalizer
});