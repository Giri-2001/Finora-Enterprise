"use strict";

const {randomUUID}=require("node:crypto");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ACTOR=/^[A-Za-z0-9._:@-]{3,100}$/;

const validId=v=>
  typeof v==="string" && UUID.test(v);

const fail=status=>
  Object.freeze({success:false,status});

const manualKind=v=>
  ["RETRY","RESEND"].includes(v);

function createV2ClaimedContextRepository({
  pool,
  assertDatabaseIdentity,
  loadVerifiedRecipient
}={}) {

  if(
    !pool ||
    typeof pool.connect!=="function" ||
    typeof assertDatabaseIdentity!=="function" ||
    typeof loadVerifiedRecipient!=="function"
  ) {

    throw Error(
      "CLAIMED_CONTEXT_DEPENDENCIES_REQUIRED"
    );
  }

  async function transaction(operation,readOnly=false) {

    const client=await pool.connect();

    let active=false;
    let discard=false;

    try {

      await client.query(
        readOnly
          ?"BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"
          :"BEGIN"
      );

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

      const result=await operation(client);

      await client.query("COMMIT");

      active=false;

      return result;

    } catch {

      discard=true;

      if(active) {

        await client.query("ROLLBACK")
          .catch(()=>{});
      }

      throw Error(
        "V2_CONTEXT_TRANSACTION_UNCONFIRMED"
      );

    } finally {

      client.release(
        discard ? true : undefined
      );
    }
  }

  async function claimManual({
    authorized,
    deliveryId,
    workerId
  }={}) {

    if(authorized!==true) {

      return fail("UNAUTHORIZED");
    }

    if(
      !validId(deliveryId) ||
      typeof workerId!=="string" ||
      !ACTOR.test(workerId)
    ) {

      return fail("INVALID_CLAIM_REQUEST");
    }

    const id=deliveryId.toLowerCase();
    const claimId=randomUUID();

    return transaction(async client=>{

      // Lock application before the delivery.
      // Serialize against provider reconciliation.

      const applicationLock=await client.query(`
        SELECT a.registration_intent_id

        FROM public.paisarule_registration_applications a

        JOIN public.paisarule_owner_email_deliveries d
          ON d.registration_intent_id=
             a.registration_intent_id

        WHERE d.delivery_id=$1::uuid
          AND d.delivery_kind IN ('RETRY','RESEND')
          AND d.delivery_status='QUEUED'

        FOR UPDATE OF a

      `,[id]);

      if(applicationLock.rowCount!==1){

        return fail("DELIVERY_NOT_CLAIMABLE");
      }

      const safety=await client.query(`
        SELECT public.pr_owner_email_safety_reason(
          registration_intent_id,
          parent_delivery_id
        ) AS reason

        FROM public.paisarule_owner_email_deliveries

        WHERE delivery_id=$1::uuid
          AND delivery_status='QUEUED'

      `,[id]);

      if(safety.rowCount!==1){

        return fail("DELIVERY_NOT_CLAIMABLE");
      }

      if(safety.rows[0].reason!==null){

        return fail("PROVIDER_SAFETY_HOLD");
      }

      // Restrict V2 claims to manual deliveries.
      // Original automatic delivery stays untouched.

      const result=await client.query(`
        UPDATE
          public.paisarule_owner_email_deliveries d
        SET delivery_status='SENDING',
            claim_id=$2::uuid,
            attempt_count=d.attempt_count+1,
            sending_at=clock_timestamp(),
            updated_at=clock_timestamp()
        FROM
          public.paisarule_registration_applications a,
          public.paisarule_owner_email_payloads p
        WHERE d.delivery_id=$1::uuid
          AND d.delivery_status='QUEUED'
          AND d.delivery_kind IN ('RETRY','RESEND')
          AND d.registration_intent_id=
              a.registration_intent_id
          AND d.decision=a.approval_status
          AND d.recipient_email=a.owner_email
          AND p.delivery_id=d.delivery_id
          AND p.registration_intent_id=
              d.registration_intent_id
          AND p.template_kind=d.template_kind
        RETURNING
          d.delivery_id,
          d.registration_intent_id,
          d.claim_id,
          d.decision,
          d.delivery_kind,
          d.template_kind,
          d.provider_idempotency_key
      `,[id,claimId]);

      if(result.rowCount===0) {

        return fail(
          "DELIVERY_NOT_CLAIMABLE"
        );
      }

      if(result.rowCount!==1) {

        throw Error("MANUAL_CLAIM_UNCONFIRMED");
      }

      const row=result.rows[0];

      if(
        row.delivery_id!==id ||
        row.claim_id!==claimId ||
        !validId(row.registration_intent_id) ||
        !manualKind(row.delivery_kind) ||
        row.provider_idempotency_key!==
          "paisarule/owner-email/v2/"+id
      ) {

        throw Error(
          "MANUAL_CLAIM_CONTEXT_MISMATCH"
        );
      }

      const event=await client.query(`
        INSERT INTO
          public.paisarule_owner_email_delivery_events (
            event_id,
            delivery_id,
            event_type,
            actor_id
          )
        VALUES ($1,$2,'CLAIMED',$3)
        RETURNING event_id
      `,[randomUUID(),id,workerId]);

      if(event.rowCount!==1) {

        throw Error(
          "CLAIM_AUDIT_UNCONFIRMED"
        );
      }

      return Object.freeze({
        success:true,
        status:"CLAIMED",
        deliveryId:id,
        claimId,
        registrationIntentId:
          row.registration_intent_id,
        decision:row.decision,
        deliveryKind:row.delivery_kind,
        templateKind:row.template_kind,
        providerIdempotencyKey:
          row.provider_idempotency_key
      });
    });
  }

  async function loadClaimedContext(claim={}) {

    if(
      !claim ||
      claim.success!==true ||
      claim.status!=="CLAIMED" ||
      !validId(claim.deliveryId) ||
      !validId(claim.claimId) ||
      !validId(claim.registrationIntentId) ||
      !manualKind(claim.deliveryKind)
    ) {

      return null;
    }

    const id=claim.deliveryId;
    const reg=claim.registrationIntentId;

    if(
      claim.providerIdempotencyKey!==
        "paisarule/owner-email/v2/"+id
    ) {

      return null;
    }

    return transaction(async client=>{

      const result=await client.query(`
        SELECT
          d.delivery_id,
          d.registration_intent_id,
          d.claim_id,
          d.decision,
          d.delivery_kind,
          d.template_kind,
          d.recipient_email,
          d.delivery_status,
          d.provider_idempotency_key,

          p.encrypted_payload,
          p.invitation_token_hash,
          p.invitation_expires_at,

          i.registration_intent_id AS invitation_id,
          i.token_hash,
          i.expires_at,
          i.consumed_at,
          i.revoked_at,
          i.delivery_status AS invitation_status,

          EXISTS (
            SELECT 1
            FROM public.paisarule_owner_credentials c
            WHERE c.registration_intent_id=
                  d.registration_intent_id
          ) AS activated,

          clock_timestamp() AS db_now

        FROM public.paisarule_owner_email_deliveries d

        JOIN public.paisarule_owner_email_payloads p
          ON p.delivery_id=d.delivery_id
         AND p.registration_intent_id=
             d.registration_intent_id
         AND p.template_kind=d.template_kind

        JOIN public.paisarule_registration_applications a
          ON a.registration_intent_id=
             d.registration_intent_id
         AND a.approval_status=d.decision
         AND a.owner_email=d.recipient_email

        LEFT JOIN public.paisarule_owner_setup_invitations i
          ON i.registration_intent_id=
             d.registration_intent_id

        WHERE d.delivery_id=$1::uuid
          AND d.registration_intent_id=$2::uuid
          AND d.claim_id=$3::uuid
          AND d.delivery_status='SENDING'
          AND d.delivery_kind IN ('RETRY','RESEND')
          AND public.pr_owner_email_safety_reason(
                d.registration_intent_id,
                d.parent_delivery_id
              ) IS NULL

      `,[id,reg,claim.claimId]);

      if(result.rowCount!==1) {

        return null;
      }

      const row=result.rows[0];

      if(
        row.delivery_id!==id ||
        row.registration_intent_id!==reg ||
        row.claim_id!==claim.claimId ||
        row.decision!==claim.decision ||
        row.delivery_kind!==claim.deliveryKind ||
        row.template_kind!==claim.templateKind ||
        row.provider_idempotency_key!==
          claim.providerIdempotencyKey ||
        row.delivery_status!=="SENDING" ||
        typeof row.activated!=="boolean" ||
        !(row.db_now instanceof Date) ||
        !Number.isFinite(row.db_now.getTime())
      ) {

        return null;
      }

      // Read actual verification evidence within
      // the same database snapshot.

      const profile=await loadVerifiedRecipient(
        client,reg
      );

      if(
        !profile ||
        profile.verified!==true ||
        profile.registrationIntentId!==reg ||
        profile.approvalStatus!==row.decision ||
        profile.email!==row.recipient_email
      ) {

        return null;
      }

      const invitation=
        row.invitation_id===null
          ?null
          :Object.freeze({

            registrationIntentId:
              row.invitation_id,

            tokenHash:
              row.token_hash,

            expiresAt:
              row.expires_at,

            consumedAt:
              row.consumed_at,

            revokedAt:
              row.revoked_at,

            deliveryStatus:
              row.invitation_status
          });

      if(row.template_kind==="OWNER_SETUP") {

        if(
          row.decision!=="APPROVED" ||
          row.activated ||
          !invitation ||
          invitation.registrationIntentId!==reg ||
          invitation.consumedAt!==null ||
          invitation.revokedAt!==null ||
          invitation.deliveryStatus!=="NOT_SENT" ||
          invitation.tokenHash!==
            row.invitation_token_hash ||
          !(invitation.expiresAt instanceof Date) ||
          !(row.invitation_expires_at instanceof Date) ||
          invitation.expiresAt.getTime()!==
            row.invitation_expires_at.getTime() ||
          invitation.expiresAt.getTime()<=
            row.db_now.getTime() ||
          !row.encrypted_payload
        ) {

          return null;
        }

      } else {

        if(
          row.encrypted_payload!==null ||
          row.invitation_token_hash!==null ||
          row.invitation_expires_at!==null
        ) {

          return null;
        }

        if(
          row.template_kind===
            "APPROVAL_CONFIRMATION"
        ) {

          if(
            row.decision!=="APPROVED" ||
            !row.activated ||
            !invitation ||
            invitation.registrationIntentId!==reg ||
            invitation.consumedAt===null
          ) {

            return null;
          }

        } else if(
          row.template_kind==="REJECTION_NOTICE"
        ) {

          if(
            row.decision!=="REJECTED" ||
            row.activated ||
            invitation!==null
          ) {

            return null;
          }

        } else {

          return null;
        }
      }

      // Private worker context only.
      // Never expose through Admin HTTP routes.

      return Object.freeze({

        profile,

        activated:row.activated,

        databaseNow:row.db_now,

        invitation,

        delivery:Object.freeze({

          deliveryId:id,
          registrationIntentId:reg,
          claimId:row.claim_id,
          decision:row.decision,
          templateKind:row.template_kind,
          recipientEmail:row.recipient_email,
          deliveryStatus:row.delivery_status
        }),

        payload:Object.freeze({

          deliveryId:id,
          registrationIntentId:reg,
          templateKind:row.template_kind,
          encryptedPayload:row.encrypted_payload,
          invitationTokenHash:
            row.invitation_token_hash,
          invitationExpiresAt:
            row.invitation_expires_at
        })
      });

    },true);
  }

  return Object.freeze({
    claimManual,
    loadClaimedContext
  });
}

module.exports=Object.freeze({
  createV2ClaimedContextRepository
});