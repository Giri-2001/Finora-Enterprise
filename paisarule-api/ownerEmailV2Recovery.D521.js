"use strict";

const UUID=
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const validId=value=>
  typeof value==="string" &&
  UUID.test(value);

const STALE_MINUTES=15;
const MAX_BATCH=25;

function createV2StaleRecovery({
  pool,
  assertDatabaseIdentity,
  finalizeAtomic
}={}){

  if(
    !pool ||
    typeof pool.connect!=="function" ||
    typeof assertDatabaseIdentity!=="function" ||
    typeof finalizeAtomic!=="function"
  ){

    throw Error(
      "V2_RECOVERY_DEPENDENCIES_REQUIRED"
    );
  }

  // No email transport dependency.
  // No timer or automatic execution.
  // No QUEUED status updates.

  async function selectStale(limit){

    const client=await pool.connect();

    let active=false;
    let discard=false;

    try{

      await client.query(
        "BEGIN READ ONLY"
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

      const result=await client.query(`
        SELECT
          delivery_id,
          registration_intent_id,
          claim_id

        FROM public.paisarule_owner_email_deliveries

        WHERE delivery_kind IN (
          'RETRY','RESEND'
        )

          AND delivery_status='SENDING'

          AND claim_id IS NOT NULL

          AND sending_at <=
            clock_timestamp()
            - interval '15 minutes'

        ORDER BY sending_at,delivery_id

        LIMIT $1::int

      `,[limit]);

      if(
        !result ||
        !Array.isArray(result.rows) ||
        result.rows.length>limit
      ){

        throw Error(
          "STALE_SELECTION_INVALID"
        );
      }

      const rows=result.rows.map(row=>{

        if(
          !validId(row.delivery_id) ||
          !validId(row.registration_intent_id) ||
          !validId(row.claim_id)
        ){

          throw Error(
            "STALE_CLAIM_IDENTITY_INVALID"
          );
        }

        return Object.freeze({
          deliveryId:row.delivery_id,
          registrationIntentId:
            row.registration_intent_id,
          claimId:row.claim_id
        });
      });

      await client.query("COMMIT");

      active=false;

      return rows;

    } catch {

      discard=true;

      if(active){

        await client.query("ROLLBACK")
          .catch(()=>{});
      }

      throw Error(
        "STALE_SELECTION_UNCONFIRMED"
      );

    } finally {

      client.release(
        discard ? true : undefined
      );
    }
  }

  async function recover({
    authorized,
    limit=MAX_BATCH
  }={}){

    if(authorized!==true){

      return Object.freeze({
        success:false,
        status:"UNAUTHORIZED"
      });
    }

    if(
      !Number.isInteger(limit) ||
      limit<1 ||
      limit>MAX_BATCH
    ){

      return Object.freeze({
        success:false,
        status:"INVALID_RECOVERY_LIMIT"
      });
    }

    let rows;

    try{

      rows=await selectStale(limit);

    } catch {

      return Object.freeze({
        success:false,
        status:"RECOVERY_SELECTION_UNCONFIRMED"
      });
    }

    let recovered=0;
    let conflicts=0;
    let unconfirmed=0;

    for(const row of rows){

      try{

        // Reuse the existing claim-fenced
        // atomic finalizer.
        //
        // Invitation + delivery + audit are
        // committed together.
        //
        // If another worker already finalized
        // this claim, no new update is allowed.

        const result=await finalizeAtomic({
          authorized:true,

          deliveryId:row.deliveryId,

          registrationIntentId:
            row.registrationIntentId,

          claimId:row.claimId,

          workerId:"system:v2-recovery",

          nextStatus:"DELIVERY_UNCERTAIN",

          providerMessageId:null,

          failureCode:
            "STALE_CLAIM_OUTCOME_UNCONFIRMED"
        });

        if(
          result &&
          result.success===true &&
          result.deliveryId===row.deliveryId &&
          result.status==="DELIVERY_UNCERTAIN"
        ){

          recovered++;

        } else if(
          result &&
          result.success===false &&
          result.status==="DELIVERY_NOT_FINALIZABLE"
        ){

          conflicts++;

        } else {

          unconfirmed++;
        }

      } catch {

        unconfirmed++;
      }
    }

    return Object.freeze({
      success:unconfirmed===0,

      status:unconfirmed===0
        ?"RECOVERY_COMPLETED"
        :"RECOVERY_PARTIALLY_UNCONFIRMED",

      scanned:rows.length,
      recovered,
      conflicts,
      unconfirmed
    });
  }

  return Object.freeze({recover});
}

module.exports=Object.freeze({
  createV2StaleRecovery,
  STALE_MINUTES,
  MAX_BATCH
});