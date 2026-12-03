"use strict";

const {randomUUID}=require("node:crypto");

const UUID=
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ACTOR=/^[A-Za-z0-9._:@-]{3,100}$/;

const EVENTS=new Set([
  "sent",
  "queued",
  "scheduled",
  "delivered",
  "delivery_delayed",
  "bounced",
  "suppressed",
  "failed",
  "complained",
  "opened",
  "clicked"
]);

const validId=value=>
  typeof value==="string" &&
  UUID.test(value);

const fail=status=>
  Object.freeze({
    success:false,
    status
  });

function summarizeProviderEvidence(events){

  if(!Array.isArray(events) ||
     events.some(event=>!EVENTS.has(event))){

    throw Error(
      "PROVIDER_EVIDENCE_INVALID"
    );
  }

  const seen=new Set(events);

  if(seen.has("complained")){

    return {
      status:"COMPLAINT_REVIEW_REQUIRED",
      retryAllowed:false,
      resendAllowed:false
    };
  }

  if(seen.has("suppressed")){

    return {
      status:"SUPPRESSED",
      retryAllowed:false,
      resendAllowed:false
    };
  }

  if(seen.has("bounced")){

    return {
      status:"BOUNCED",
      retryAllowed:false,
      resendAllowed:false
    };
  }

  if(seen.has("delivered") &&
     seen.has("failed")){

    return {
      status:"CONFLICTING_PROVIDER_EVIDENCE",
      retryAllowed:false,
      resendAllowed:false
    };
  }

  if(seen.has("delivered")){

    return {
      status:"DELIVERED",
      retryAllowed:false,
      resendAllowed:true
    };
  }

  if(seen.has("failed")){

    return {
      status:"PROVIDER_FAILED",
      retryAllowed:false,
      resendAllowed:false
    };
  }

  if(seen.has("delivery_delayed")){

    return {
      status:"DELIVERY_DELAYED",
      retryAllowed:false,
      resendAllowed:false
    };
  }

  return {
    status:"PROVIDER_ACCEPTED",
    retryAllowed:false,
    resendAllowed:false
  };
}

function createProviderReconciliationRepository({
  pool,
  assertDatabaseIdentity,
  providerStatus
}={}){

  if(
    !pool ||
    typeof pool.connect!=="function" ||
    typeof assertDatabaseIdentity!=="function" ||
    !providerStatus ||
    typeof providerStatus.retrieve!=="function"
  ){

    throw Error(
      "RECONCILIATION_DEPENDENCIES_REQUIRED"
    );
  }

  async function transaction(
    operation,readOnly=false
  ){

    const client=await pool.connect();

    let active=false;
    let discard=false;

    try{

      await client.query(
        readOnly?"BEGIN READ ONLY":"BEGIN"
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

      if(active){

        await client.query("ROLLBACK")
          .catch(()=>{});
      }

      throw Error(
        "RECONCILIATION_TRANSACTION_UNCONFIRMED"
      );

    } finally {

      client.release(
        discard?true:undefined
      );
    }
  }

  async function reconcile(input={}){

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
          "deliveryId",
          "actorId"
        ].includes(key)
      )
    ){

      return fail(
        "UNEXPECTED_RECONCILIATION_FIELD"
      );
    }

    if(
      !validId(input.deliveryId) ||
      typeof input.actorId!=="string" ||
      !ACTOR.test(input.actorId)
    ){

      return fail(
        "INVALID_RECONCILIATION_REQUEST"
      );
    }

    const id=input.deliveryId.toLowerCase();

    try{

      // Read trusted provider ID and recipient.
      // Never accept these fields from UI.

      const snapshot=await transaction(
        async client=>{

          const result=await client.query(`
            SELECT
              delivery_id,
              registration_intent_id,
              recipient_email,
              provider_message_id,
              delivery_status

            FROM
              public.paisarule_owner_email_deliveries

            WHERE delivery_id=$1::uuid

          `,[id]);

          return result.rowCount===1
            ?result.rows[0]
            :null;

        },true
      );

      if(!snapshot){

        return fail("DELIVERY_NOT_FOUND");
      }

      if(
        !validId(snapshot.provider_message_id) ||
        !validId(snapshot.registration_intent_id) ||
        ![
          "PROVIDER_ACCEPTED",
          "DELIVERED",
          "BOUNCED"
        ].includes(snapshot.delivery_status)
      ){

        return fail(
          "PROVIDER_EVIDENCE_LOOKUP_NOT_ELIGIBLE"
        );
      }

      // No database transaction remains open
      // while waiting for the provider.

      const evidence=await providerStatus.retrieve({

        authorized:true,

        deliveryId:id,

        providerMessageId:
          snapshot.provider_message_id,

        recipientEmail:
          snapshot.recipient_email
      });

      if(
        !evidence ||
        evidence.success!==true
      ){

        return fail(
          "PROVIDER_EVIDENCE_UNAVAILABLE"
        );
      }

      if(
        evidence.deliveryId!==id ||
        evidence.providerMessageId!==
          snapshot.provider_message_id ||
        !EVENTS.has(evidence.providerEvent) ||
        typeof evidence.providerCreatedAt!=="string" ||
        !Number.isFinite(
          Date.parse(evidence.providerCreatedAt)
        )
      ){

        return fail(
          "PROVIDER_EVIDENCE_IDENTITY_MISMATCH"
        );
      }

      return await transaction(
        async client=>{

          // Application-first lock prevents
          // concurrent manual request admission
          // while evidence is being committed.

          const app=await client.query(`
            SELECT registration_intent_id,
                   owner_email

            FROM
              public.paisarule_registration_applications

            WHERE registration_intent_id=$1::uuid

            FOR UPDATE

          `,[snapshot.registration_intent_id]);

          if(
            app.rowCount!==1 ||
            app.rows[0].owner_email!==
              snapshot.recipient_email
          ){

            return fail(
              "REGISTRATION_RECIPIENT_CHANGED"
            );
          }

          const current=await client.query(`
            SELECT delivery_id,
                   registration_intent_id,
                   recipient_email,
                   provider_message_id,
                   delivery_status

            FROM
              public.paisarule_owner_email_deliveries

            WHERE delivery_id=$1::uuid

            FOR UPDATE

          `,[id]);

          if(current.rowCount!==1){

            return fail("DELIVERY_NOT_FOUND");
          }

          const row=current.rows[0];

          for(const field of [
            "registration_intent_id",
            "recipient_email",
            "provider_message_id",
            "delivery_status"
          ]){

            if(row[field]!==snapshot[field]){

              return fail(
                "DELIVERY_CONTEXT_CHANGED"
              );
            }
          }

          const history=await client.query(`
            SELECT provider_event

            FROM
              public.paisarule_owner_email_provider_evidence

            WHERE delivery_id=$1::uuid

          `,[id]);

          const events=history.rows.map(
            row=>row.provider_event
          );

          // Do not append identical event
          // observations on every poll.

          if(events.includes(
            evidence.providerEvent
          )){

            return Object.freeze({
              success:true,
              deliveryId:id,
              recorded:false,
              ...summarizeProviderEvidence(events)
            });
          }

          const inserted=await client.query(`
            INSERT INTO
              public.paisarule_owner_email_provider_evidence (
                evidence_id,
                delivery_id,
                registration_intent_id,
                provider_message_id,
                provider_event,
                provider_created_at
              )

            VALUES ($1,$2,$3,$4,$5,$6)

            RETURNING observed_at

          `,[
            randomUUID(),
            id,
            row.registration_intent_id,
            row.provider_message_id,
            evidence.providerEvent,
            evidence.providerCreatedAt
          ]);

          if(inserted.rowCount!==1){

            throw Error(
              "PROVIDER_EVIDENCE_INSERT_UNCONFIRMED"
            );
          }

          const event=await client.query(`
            INSERT INTO
              public.paisarule_owner_email_delivery_events (
                event_id,
                delivery_id,
                event_type,
                actor_id,
                event_code
              )

            VALUES (
              $1,$2,'RECONCILED',$3,$4
            )

            RETURNING event_id

          `,[
            randomUUID(),
            id,
            input.actorId,
            "PROVIDER_"+evidence.providerEvent.toUpperCase()
          ]);

          if(event.rowCount!==1){

            throw Error(
              "RECONCILIATION_AUDIT_UNCONFIRMED"
            );
          }

          events.push(evidence.providerEvent);

          return Object.freeze({
            success:true,
            deliveryId:id,
            recorded:true,

            observedAt:
              inserted.rows[0].observed_at,

            ...summarizeProviderEvidence(events)
          });

        }
      );

    } catch {

      return fail(
        "PROVIDER_RECONCILIATION_UNCONFIRMED"
      );
    }
  }

  return Object.freeze({reconcile});
}

module.exports=Object.freeze({
  createProviderReconciliationRepository,
  summarizeProviderEvidence
});