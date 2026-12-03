"use strict";

const {
  loadVerifiedRecipient
}=require("./ownerVerifiedEmailRecipient.D521");

const {
  createAutomaticVerifiedRecipientGuard
}=require("./ownerAutomaticVerifiedRecipientGuard.D521");

const UUID=
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createVerifiedClaimedProfileWrapper({
  pool,
  assertDatabaseIdentity,
  loadOriginalClaimedProfile,
  verifiedRecipientLoader=loadVerifiedRecipient
}={}){

  if(

    !pool ||
    typeof pool.connect!=="function" ||

    typeof assertDatabaseIdentity!=="function" ||

    typeof loadOriginalClaimedProfile!=="function" ||

    typeof verifiedRecipientLoader!=="function"

  ){

    throw Error(
      "VERIFIED_PROFILE_DEPENDENCIES_REQUIRED"
    );
  }

  const guard=
    createAutomaticVerifiedRecipientGuard({

      loadVerifiedRecipient:
        verifiedRecipientLoader
    });

  return async function loadClaimedProfile(input){

    if(

      !input ||

      typeof input.registrationIntentId!=="string" ||

      !UUID.test(input.registrationIntentId) ||

      typeof input.claimId!=="string" ||

      !UUID.test(input.claimId) ||

      ![
        "APPROVED",
        "REJECTED"
      ].includes(input.decision)

    ){

      return null;
    }

    let client;
    let active=false;
    let discard=false;

    try{

      const profile=
        await loadOriginalClaimedProfile(input);

      if(

        !profile ||

        profile.registrationIntentId!==
          input.registrationIntentId.toLowerCase() ||

        profile.approvalStatus!==input.decision ||

        typeof profile.email!=="string"

      ){

        return null;
      }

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
        "SET LOCAL search_path = pg_catalog, public"
      );

      const verified=
        await guard.requireVerifiedRecipient(
          client,
          {
            registrationIntentId:
              input.registrationIntentId,

            decision:input.decision,

            expectedEmail:profile.email
          }
        );

      // Confirm the original claim is still active
      // in both legacy and unified delivery records.

      const legacySql=
        input.decision==="APPROVED"
        ?`
          SELECT 1

          FROM public.paisarule_owner_welcome_outbox

          WHERE registration_intent_id=$1::uuid

            AND claim_id=$2::uuid

            AND delivery_status='SENDING'
        `
        :`
          SELECT 1

          FROM public.paisarule_owner_rejection_outbox

          WHERE registration_intent_id=$1::uuid

            AND claim_id=$2::uuid

            AND delivery_status='SENDING'
        `;

      const legacy=await client.query(

        legacySql,

        [
          input.registrationIntentId,
          input.claimId
        ]
      );

      const history=await client.query(`

        SELECT 1

        FROM public.paisarule_owner_email_deliveries

        WHERE registration_intent_id=$1::uuid

          AND claim_id=$2::uuid

          AND decision=$3

          AND recipient_email=$4

          AND delivery_kind='AUTOMATIC'

          AND delivery_status='SENDING'

      `,[

        input.registrationIntentId,

        input.claimId,

        input.decision,

        verified.email
      ]);

      if(

        legacy.rowCount!==1 ||

        history.rowCount!==1

      ){

        throw Error(
          "AUTOMATIC_CLAIM_NO_LONGER_ACTIVE"
        );
      }

      await client.query("COMMIT");

      active=false;

      return profile;

    } catch {

      discard=true;

      if(active && client){

        await client.query("ROLLBACK")
          .catch(()=>{});
      }

      return null;

    } finally {

      if(client){

        client.release(
          discard?true:undefined
        );
      }
    }
  };
}

module.exports=Object.freeze({
  createVerifiedClaimedProfileWrapper
});