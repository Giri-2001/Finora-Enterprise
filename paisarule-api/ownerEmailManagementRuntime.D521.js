"use strict";

const {randomUUID}=require("node:crypto");

const {
  createOwnerEmailManagementHttpRoute
}=require("./ownerEmailManagementHttpRoute.D521");

const {
  createUnifiedEmailHistoryRepository
}=require("./ownerEmailUnifiedHistory.D521");

const {
  createOwnerEmailManualRequestRepository
}=require("./ownerEmailManualRequestRepository.D521");

const {
  createProviderStatusAdapter
}=require("./ownerEmailProviderStatus.D521");

const {
  createProviderReconciliationRepository
}=require("./ownerEmailProviderReconciliation.D521");

const {
  createV2StaleRecovery
}=require("./ownerEmailV2Recovery.D521");

const {
  createEmailV2Worker
}=require("./ownerEmailV2Worker.D521");

const {
  createAtomicV2Finalizer
}=require("./ownerEmailV2Finalization.D521");

const {
  loadVerifiedRecipient
}=require("./ownerVerifiedEmailRecipient.D521");

const {
  createV2MessagePreparation
}=require("./ownerEmailV2MessagePreparation.D521");

const {
  createEmailV2Transport
}=require("./ownerEmailV2Transport.D521");

const {
  createInvitationRotation
}=require("./ownerEmailInvitationRotation.D521");

const {
  createEmailPreparationAdapter
}=require("./ownerEmailPreparationAdapter.D521");

const {
  createV2ClaimedContextRepository
}=require(
  "./R9-E-PROVIDER-SAFETY-CANDIDATE/"+
  "ownerEmailV2ClaimedContext.D521"
);

const UUID=
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const INTERVAL_MS=30000;
const BATCH_SIZE=25;

function createOwnerEmailManagementRuntime({
  enabled=false,
  pollingEnabled=false,
  pool,
  assertDatabaseIdentity,
  registrationAuth,
  tokenService,
  cryptoService,
  encryptionKey,
  keyId,
  apiKey,
  providerVerificationApiKey,
  createBaseTransport,
  composeBrandedEmail,
  composeActivatedConfirmation,
  fetchImpl,
  onError=()=>{}
}={}){

  if(enabled!==true){

    if(pollingEnabled===true){

      throw Error(
        "EMAIL_MANAGEMENT_RELEASE_REQUIRED"
      );
    }

    return Object.freeze({

      enabled:false,

      handle:
        createOwnerEmailManagementHttpRoute(),

      start:()=>false,

      stop:()=>false,

      runOnce:async()=>({
        success:false,
        status:"EMAIL_MANAGEMENT_DISABLED"
      })
    });
  }

  if(

    !pool ||
    typeof pool.connect!=="function" ||

    typeof assertDatabaseIdentity!=="function" ||

    !registrationAuth ||

    typeof registrationAuth.authenticateRead
      !=="function" ||

    typeof registrationAuth.authenticateWrite
      !=="function" ||

    !tokenService ||
    !cryptoService ||

    !Buffer.isBuffer(encryptionKey) ||
    encryptionKey.length!==32 ||

    typeof keyId!=="string" ||
    !/^[A-Za-z0-9_-]{1,32}$/.test(keyId) ||

    typeof apiKey!=="string" ||

    typeof createBaseTransport!=="function" ||

    typeof composeBrandedEmail!=="function" ||

    typeof composeActivatedConfirmation!=="function" ||

    typeof fetchImpl!=="function" ||

    typeof onError!=="function"

  ){

    throw Error(
      "EMAIL_MANAGEMENT_RUNTIME_DEPENDENCIES_REQUIRED"
    );
  }

  const common={
    pool,
    assertDatabaseIdentity
  };

  const rotation=createInvitationRotation({
    tokenService,
    cryptoService,
    encryptionKey,
    keyId
  });

  const prepareDelivery=
    createEmailPreparationAdapter({
      rotation,
      loadVerifiedRecipient
    });

  const historyRepository=
    createUnifiedEmailHistoryRepository({
      ...common,
      loadVerifiedRecipient
    });

  const manualRepository=
    createOwnerEmailManualRequestRepository({
      ...common,
      loadVerifiedRecipient,
      prepareDelivery
    });

  const providerStatus=
    createProviderStatusAdapter({
      apiKey:providerVerificationApiKey,
      fetchImpl
    });

  const reconciliationRepository=
    createProviderReconciliationRepository({
      ...common,
      providerStatus
    });

  const contexts=
    createV2ClaimedContextRepository({
      ...common,
      loadVerifiedRecipient
    });

  const preparation=
    createV2MessagePreparation({
      tokenService,
      cryptoService,
      encryptionKey,
      keyId,
      composeBrandedEmail,
      composeActivatedConfirmation
    });

  const transport=
    createEmailV2Transport({
      apiKey,
      createBaseTransport,
      fetchImpl
    });

  const finalizer=
    createAtomicV2Finalizer(common);

  const worker=createEmailV2Worker({

    claimManual:contexts.claimManual,

    loadClaimedContext:
      contexts.loadClaimedContext,

    prepareMessage:
      preparation.prepare,

    transport,

    finalizeAtomic:
      finalizer.finalize
  });

  const recovery=createV2StaleRecovery({

    ...common,

    finalizeAtomic:
      finalizer.finalize
  });

  const handle=
    createOwnerEmailManagementHttpRoute({

      enabled:true,

      registrationAuth,

      historyRepository,

      manualRepository,

      reconciliationRepository
    });

  const workerId=
    "email-v2:"+randomUUID();

  let timer=null;
  let running=false;

  function reportError(){

    try{

      onError(
        Error("EMAIL_MANAGEMENT_RUNTIME_ERROR")
      );

    } catch {}
  }

  async function readQueue(){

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

      // Skip held deliveries without altering
      // their state or blocking the whole batch.

      const result=await client.query(`
        SELECT d.delivery_id

        FROM public.paisarule_owner_email_deliveries d

        WHERE d.delivery_kind IN ('RETRY','RESEND')

          AND d.delivery_status='QUEUED'

          AND public.pr_owner_email_safety_reason(
                d.registration_intent_id,
                d.parent_delivery_id
              ) IS NULL

        ORDER BY d.requested_at,d.delivery_id

        LIMIT $1::int

      `,[BATCH_SIZE]);

      if(
        !Array.isArray(result.rows) ||
        result.rows.length>BATCH_SIZE ||
        result.rows.some(
          row=>
            typeof row.delivery_id!=="string" ||
            !UUID.test(row.delivery_id)
        )
      ){

        throw Error(
          "INVALID_EMAIL_QUEUE_RESULT"
        );
      }

      const ids=result.rows.map(
        row=>row.delivery_id
      );

      await client.query("COMMIT");

      active=false;

      return ids;

    } catch {

      discard=true;

      if(active){

        await client.query("ROLLBACK")
          .catch(()=>{});
      }

      throw Error(
        "EMAIL_QUEUE_SELECTION_UNCONFIRMED"
      );

    } finally {

      client.release(
        discard?true:undefined
      );
    }
  }

  async function runOnce(){

    if(pollingEnabled!==true){

      return {
        success:false,
        status:"EMAIL_POLLING_DISABLED"
      };
    }

    if(running){

      return {
        success:false,
        status:"EMAIL_POLLING_ALREADY_RUNNING"
      };
    }

    running=true;

    try{

      const recovered=await recovery.recover({

        authorized:true,

        limit:BATCH_SIZE
      });

      if(recovered?.success!==true){

        throw Error(
          "STALE_RECOVERY_UNCONFIRMED"
        );
      }

      const ids=await readQueue();

      let processed=0;

      let unconfirmed=0;

      for(const deliveryId of ids){

        try{

          const result=await worker.deliver({

            authorized:true,

            deliveryId,

            workerId
          });

          if(result?.success===true){

            processed++;

          } else {

            unconfirmed++;
          }

        } catch {

          unconfirmed++;
        }
      }

      return {

        success:unconfirmed===0,

        status:unconfirmed===0
          ?"EMAIL_POLLING_COMPLETED"
          :"EMAIL_POLLING_PARTIALLY_UNCONFIRMED",

        scanned:ids.length,

        processed,

        unconfirmed
      };

    } catch {

      reportError();

      return {

        success:false,

        status:"EMAIL_POLLING_UNCONFIRMED"
      };

    } finally {

      running=false;
    }
  }

  function start(){

    if(
      pollingEnabled!==true ||
      timer!==null
    ){

      return false;
    }

    timer=setInterval(()=>{

      void runOnce().catch(reportError);

    },INTERVAL_MS);

    timer.unref?.();

    return true;
  }

  function stop(){

    if(timer===null){

      return false;
    }

    clearInterval(timer);

    timer=null;

    // An already-started batch is not forcibly
    // interrupted after claiming a delivery.

    return true;
  }

  return Object.freeze({

    enabled:true,

    handle,

    start,

    stop,

    runOnce
  });
}

module.exports=Object.freeze({

  createOwnerEmailManagementRuntime,

  INTERVAL_MS,

  BATCH_SIZE
});