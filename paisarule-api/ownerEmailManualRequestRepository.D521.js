"use strict";

const {randomUUID}=require("node:crypto");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ACTOR =
  /^[A-Za-z0-9._:@-]{3,100}$/;

const GMAIL =
  /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/i;

function validId(value) {
  return typeof value==="string" &&
    UUID.test(value);
}

function fail(status) {
  return Object.freeze({
    success:false,
    status
  });
}

function allowedAction(action,status) {

  if(action==="RETRY") {

    return [
      "DELIVERY_FAILED",
      "BOUNCED"
    ].includes(status);
  }

  if(action==="RESEND") {

    return [
      "PROVIDER_ACCEPTED",
      "DELIVERED"
    ].includes(status);
  }

  return false;
}

function chooseTemplate(decision,activated) {

  if(typeof activated!=="boolean") {

    return null;
  }

  if(decision==="REJECTED") {

    return "REJECTION_NOTICE";
  }

  if(decision==="APPROVED") {

    return activated
      ?"APPROVAL_CONFIRMATION"
      :"OWNER_SETUP";
  }

  return null;
}

function createOwnerEmailManualRequestRepository({
  pool,
  assertDatabaseIdentity,
  loadVerifiedRecipient,
  prepareDelivery
}={}) {

  if(
    !pool ||
    typeof pool.connect!=="function" ||
    typeof assertDatabaseIdentity!=="function" ||
    typeof loadVerifiedRecipient!=="function" ||
    typeof prepareDelivery!=="function"
  ) {

    throw Error(
      "MANUAL_EMAIL_DEPENDENCIES_REQUIRED"
    );
  }

  async function request(input={}) {

    if(input.authorized!==true) {

      return fail("UNAUTHORIZED");
    }

    const permitted=new Set([
      "authorized",
      "actorId",
      "registrationIntentId",
      "parentDeliveryId",
      "requestId",
      "action"
    ]);

    if(
      Object.keys(input).some(
        key=>!permitted.has(key)
      )
    ) {

      return fail(
        "UNEXPECTED_REQUEST_FIELD"
      );
    }

    if(
      typeof input.actorId!=="string" ||
      !ACTOR.test(input.actorId) ||
      !validId(input.registrationIntentId) ||
      !validId(input.parentDeliveryId) ||
      !validId(input.requestId) ||
      !["RETRY","RESEND"].includes(input.action)
    ) {

      return fail(
        "INVALID_MANUAL_EMAIL_REQUEST"
      );
    }

    const registrationId=
      input.registrationIntentId.toLowerCase();

    const parentId=
      input.parentDeliveryId.toLowerCase();

    const requestId=
      input.requestId.toLowerCase();

    const action=input.action;
    const actorId=input.actorId;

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

      // Serialize all manual requests
      // belonging to this registration.

      const registration=await client.query(`
        SELECT registration_intent_id,
               approval_status,
               owner_email
        FROM public.paisarule_registration_applications
        WHERE registration_intent_id=$1::uuid
        FOR UPDATE
      `,[registrationId]);

      if(registration.rowCount!==1) {

        return await commit(
          fail("REGISTRATION_NOT_FOUND")
        );
      }

      const application=registration.rows[0];

      if(
        !["APPROVED","REJECTED"].includes(
          application.approval_status
        )
      ) {

        return await commit(
          fail("REGISTRATION_NOT_REVIEWED")
        );
      }

      // The same request UUID must never
      // create another delivery.

      const previous=await client.query(`
        SELECT delivery_id,
               registration_intent_id,
               parent_delivery_id,
               delivery_kind,
               requested_by,
               delivery_status
        FROM public.paisarule_owner_email_deliveries
        WHERE request_id=$1::uuid
      `,[requestId]);

      if(previous.rowCount===1) {

        const row=previous.rows[0];

        if(
          row.registration_intent_id!==registrationId ||
          row.parent_delivery_id!==parentId ||
          row.delivery_kind!==action ||
          row.requested_by!==actorId
        ) {

          return await commit(
            fail("REQUEST_ID_CONFLICT")
          );
        }

        return await commit({
          success:true,
          status:"REQUEST_ALREADY_RECORDED",
          deliveryId:row.delivery_id,
          deliveryStatus:row.delivery_status
        });
      }

      if(previous.rowCount!==0) {

        throw Error(
          "REQUEST_LOOKUP_UNCONFIRMED"
        );
      }

      // Verify that the selected parent is
      // still the latest delivery.

      const latest=await client.query(`
        SELECT delivery_id,
               decision,
               recipient_email,
               delivery_status
        FROM public.paisarule_owner_email_deliveries
        WHERE registration_intent_id=$1::uuid
        ORDER BY requested_at DESC,
                 delivery_id DESC
        LIMIT 1
        FOR UPDATE
      `,[registrationId]);

      if(latest.rowCount!==1) {

        return await commit(
          fail("EMAIL_HISTORY_NOT_FOUND")
        );
      }

      const parent=latest.rows[0];

      if(parent.delivery_id!==parentId) {

        return await commit(
          fail("STALE_DELIVERY_REFRESH_REQUIRED")
        );
      }

      if(
        parent.decision!==
          application.approval_status
      ) {

        return await commit(
          fail("REVIEW_DECISION_MISMATCH")
        );
      }

      // Never resend uncertain or
      // currently active deliveries.

      const unresolved=await client.query(`
        SELECT delivery_id
        FROM public.paisarule_owner_email_deliveries
        WHERE registration_intent_id=$1::uuid
          AND delivery_status IN (
            'QUEUED',
            'SENDING',
            'DELIVERY_UNCERTAIN'
          )
        LIMIT 1
      `,[registrationId]);

      if(unresolved.rowCount!==0) {

        return await commit(
          fail("DELIVERY_ALREADY_ACTIVE")
        );
      }

      if(
        !allowedAction(
          action,parent.delivery_status
        )
      ) {

        return await commit(
          fail("EMAIL_ACTION_NOT_ALLOWED")
        );
      }

      // Recipient verification MUST use
      // authoritative database evidence.
      // Never trust a browser-supplied Gmail.

      const profile=
        await loadVerifiedRecipient(
          client,
          registrationId
        );

      if(
        !profile ||
        profile.verified!==true ||
        profile.registrationIntentId!==registrationId ||
        typeof profile.email!=="string" ||
        profile.email.length>254 ||
        !GMAIL.test(profile.email) ||
        profile.email!==application.owner_email ||
        profile.email!==parent.recipient_email
      ) {

        return await commit(
          fail("VERIFIED_RECIPIENT_REQUIRED")
        );
      }

      const credentials=await client.query(`
        SELECT 1
        FROM public.paisarule_owner_credentials
        WHERE registration_intent_id=$1::uuid
        LIMIT 1
      `,[registrationId]);

      const activated=
        credentials.rowCount===1;

      const template=chooseTemplate(
        application.approval_status,
        activated
      );

      if(
        !template ||
        (
          application.approval_status==="REJECTED" &&
          activated
        )
      ) {

        return await commit(
          fail("INVALID_OWNER_ACTIVATION_STATE")
        );
      }

      const deliveryId=randomUUID();

      const providerKey=
        "paisarule/owner-email/v2/"+
        deliveryId;

      const inserted=await client.query(`
        INSERT INTO
          public.paisarule_owner_email_deliveries (
            delivery_id,
            registration_intent_id,
            decision,
            delivery_kind,
            template_kind,
            parent_delivery_id,
            request_id,
            requested_by,
            recipient_email,
            provider_idempotency_key,
            delivery_status
          )
        VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
          'QUEUED'
        )
        RETURNING delivery_id
      `,[
        deliveryId,
        registrationId,
        application.approval_status,
        action,
        template,
        parentId,
        requestId,
        actorId,
        profile.email,
        providerKey
      ]);

      if(
        inserted.rowCount!==1 ||
        inserted.rows[0].delivery_id!==deliveryId
      ) {

        throw Error(
          "MANUAL_DELIVERY_INSERT_UNCONFIRMED"
        );
      }

      // Mandatory transactional preparation.
      // Future trusted adapter must persist
      // encrypted email payload and rotate
      // the invitation when necessary.
      //
      // It MUST NOT send email, commit,
      // open another connection or expose tokens.

      const prepared=await prepareDelivery(
        client,
        Object.freeze({
          deliveryId,
          registrationIntentId:registrationId,
          decision:application.approval_status,
          templateKind:template,
          recipientEmail:profile.email,
          action,
          actorId
        })
      );

      if(
        !prepared ||
        prepared.success!==true ||
        prepared.deliveryId!==deliveryId ||
        prepared.templateKind!==template
      ) {

        throw Error(
          "DELIVERY_PREPARATION_UNCONFIRMED"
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
        VALUES (
          $1,$2,'QUEUED',$3,$4
        )
        RETURNING event_id
      `,[
        randomUUID(),
        deliveryId,
        actorId,
        action==="RETRY"
          ?"ADMIN_RETRY"
          :"ADMIN_RESEND"
      ]);

      if(audit.rowCount!==1) {

        throw Error(
          "MANUAL_EMAIL_AUDIT_UNCONFIRMED"
        );
      }

      return await commit({
        success:true,
        status:"EMAIL_REQUEST_QUEUED",
        deliveryId,
        deliveryStatus:"QUEUED",
        action,
        templateKind:template
      });

    } catch {

      discard=true;

      if(active) {

        await client.query("ROLLBACK")
          .catch(()=>{});
      }

      throw Error(
        "MANUAL_EMAIL_TRANSACTION_FAILED_OR_UNCONFIRMED"
      );

    } finally {

      client.release(
        discard ? true : undefined
      );
    }
  }

  return Object.freeze({request});
}

module.exports=Object.freeze({
  allowedAction,
  chooseTemplate,
  createOwnerEmailManualRequestRepository
});