"use strict";

const {
  createVerifiedClaimedProfileWrapper
}=require("./ownerVerifiedClaimedProfileWrapper.D521");

const {
  createOwnerEmailManagementRuntime
}=require("./ownerEmailManagementRuntime.D521");

const {
  createBrandedOwnerEmail,
  createBrandedActivatedConfirmation
}=require("./registrationBrandedOwnerEmail.R15");

const {
  createBrandedResendTransport
}=require("./registrationBrandedResendTransport");

const tokenService=
  require("./registrationOwnerSetupToken");

const cryptoService=
  require("./ownerWelcomeOutboxCrypto");

const {
  createRegistrationReviewRuntime
}=require("./registrationReviewRuntime.R22");

const {
  createOwnerEmailPollingRuntime
}=require("./ownerEmailPollingRuntime.R23");

const {
  createOwnerEmailDeliveryWorker
}=require("./ownerEmailDeliveryWorker.R19");

const {
  createStaleDeliveryRecovery
}=require("./ownerDeliveryRecovery.R20");

const {
  createClaimedOwnerProfileLoader
}=require("./ownerClaimedProfileRepository.R17R1");

const {
  claimOwnerWelcomeOutbox,
  finalizeOwnerWelcomeOutbox
}=require("./ownerWelcomeOutboxDeliveryRepository");

const {
  createRejectionOutboxRepository
}=require("./ownerRejectionOutboxRepository.R16");

const {
  createIdempotentBrandedResendTransport
}=require("./registrationBrandedResendTransport.R19");

async function assertDatabaseIdentity(client){

  const result=await client.query(`
    SELECT current_database() AS db,
           current_user AS role,
           r.rolsuper,
           r.rolbypassrls
    FROM pg_roles r
    WHERE r.rolname=current_user
  `);

  const row=result.rows[0];

  if(
    result.rowCount!==1 ||
    row.db!=="railway" ||
    row.role!=="paisarule_api_login" ||
    row.rolsuper!==false ||
    row.rolbypassrls!==false
  ){
    throw Error("PRODUCTION_DATABASE_IDENTITY_DENIED");
  }
}

function createProductionReviewRuntime({
  pool,
  registrationAuth,
  env=process.env
}={}){

  const deploymentVerified=
    env.RAILWAY_PROJECT_ID===
      "f8882895-93dd-41c1-abda-e3a72b66ec75" &&
    env.RAILWAY_ENVIRONMENT_ID===
      "f321e654-92cc-437a-9781-241e4a994b45" &&
    env.RAILWAY_SERVICE_ID===
      "02f67f89-0d21-42aa-a24f-c54495ba32b2";

  const enabled=
    deploymentVerified &&
    env.PAISARULE_CLOUD_ADMIN_REVIEW_RELEASE_APPROVED==="1" &&
    env.PAISARULE_OWNER_HANDOVER_RELEASE_APPROVED==="1";

  if(!enabled){

    const disabled=createRegistrationReviewRuntime({
      enabled:false
    });

    return Object.freeze({
      enabled:false,
      handle:disabled.handle,
      start:()=>false,
      stop:()=>false
    });
  }

  if(
    !pool ||
    typeof pool.connect!=="function" ||
    !registrationAuth ||
    typeof registrationAuth.authenticateWrite!=="function"
  ){
    throw Error("PRODUCTION_REVIEW_DEPENDENCIES_MISSING");
  }

  const rawKey=
    env.PAISARULE_OWNER_EMAIL_ENCRYPTION_KEY_HEX;

  if(
    typeof rawKey!=="string" ||
    !/^[a-fA-F0-9]{64}$/.test(rawKey)
  ){
    throw Error("PERSISTENT_EMAIL_ENCRYPTION_KEY_REQUIRED");
  }

  const encryptionKey=Buffer.from(rawKey,"hex");

  const keyId=env.PAISARULE_OWNER_EMAIL_ENCRYPTION_KEY_ID;

  if(
    typeof keyId!=="string" ||
    !/^[A-Za-z0-9_-]{1,32}$/.test(keyId)
  ){
    throw Error("EMAIL_ENCRYPTION_KEY_ID_REQUIRED");
  }

  const apiKey=env.PAISARULE_RESEND_API_KEY;

  if(
    typeof apiKey!=="string" ||
    apiKey.length<16
  ){
    throw Error("OWNER_EMAIL_PROVIDER_KEY_REQUIRED");
  }

  if(env.PAISARULE_OWNER_EMAIL_POLLING_ENABLED!=="1"){
    throw Error("OWNER_EMAIL_POLLING_RELEASE_REQUIRED");
  }

  const onError=()=>{
    console.error("PAISARULE_OWNER_RUNTIME_ERROR");
  };

  const review=createRegistrationReviewRuntime({

    enabled:true,

    automaticEnabled:
      env.PAISARULE_OWNER_AUTO_APPROVAL_ENABLED==="1",

    pool,
    registrationAuth,
    assertDatabaseIdentity,
    encryptionKey,
    keyId,
    onError
  });

  const welcome=Object.freeze({

    claim:input=>claimOwnerWelcomeOutbox({
      ...input,
      pool,
      isolationGuard:assertDatabaseIdentity
    }),

    finalize:input=>finalizeOwnerWelcomeOutbox({
      ...input,
      pool,
      isolationGuard:assertDatabaseIdentity
    })
  });

  const rejection=createRejectionOutboxRepository({
    pool,
    assertDatabaseIdentity
  });

  const loadOriginalClaimedProfile=
    createClaimedOwnerProfileLoader({
      pool,
      assertDatabaseIdentity
    });

  const loadClaimedProfile=
    createVerifiedClaimedProfileWrapper({
      pool,
      assertDatabaseIdentity,
      loadOriginalClaimedProfile
    });

  const transport=createIdempotentBrandedResendTransport({
    apiKey,
    fetchImpl:globalThis.fetch
  });

  const deliveryWorker=createOwnerEmailDeliveryWorker({
    welcome,
    rejection,
    loadClaimedProfile,
    transport,
    encryptionKey,
    keyId
  });

  const recoveryWorker=createStaleDeliveryRecovery({
    pool,
    assertDatabaseIdentity,
    welcome,
    rejection
  });

  const polling=createOwnerEmailPollingRuntime({
    enabled:true,
    pool,
    assertDatabaseIdentity,
    deliveryWorker,
    recoveryWorker,
    intervalMs:30000,
    batchSize:25,
    onError
  });

  // Independent management and V2 polling gates.
  // Both are OFF unless explicitly authorized.

  const emailManagementEnabled=
    env.PAISARULE_OWNER_EMAIL_MANAGEMENT_RELEASE_APPROVED==="1";

  const emailManagementPollingEnabled=
    env.PAISARULE_OWNER_EMAIL_V2_POLLING_ENABLED==="1";

  const emailManagement=createOwnerEmailManagementRuntime({

    enabled:emailManagementEnabled,

    pollingEnabled:emailManagementPollingEnabled,

    pool,

    assertDatabaseIdentity,

    registrationAuth,

    tokenService,

    cryptoService,

    encryptionKey,

    keyId,

    apiKey,

    providerVerificationApiKey:
      env.PAISARULE_RESEND_PROVIDER_VERIFICATION_API_KEY,

    createBaseTransport:createBrandedResendTransport,

    composeBrandedEmail:createBrandedOwnerEmail,

    composeActivatedConfirmation:
      createBrandedActivatedConfirmation,

    fetchImpl:globalThis.fetch,

    onError
  });

  async function handle(req,res){

    if(await emailManagement.handle(req,res)){

      return true;
    }

    return review.handle(req,res);
  }

  let started=false;

  function start(){

    if(started)return false;

    polling.start();

    try{
      emailManagement.start();
      review.startAutomatic();
    }catch(error){
      emailManagement.stop();
      polling.stop();
      throw error;
    }

    started=true;

    console.log("OWNER_EMAIL_POLLING=STARTED");

    console.log(
      "OWNER_AUTO_APPROVAL="+
      (
        review.automaticEnabled
          ?"ENABLED"
          :"DISABLED"
      )
    );

    return true;
  }

  function stop(){

    review.stopAutomatic();
    emailManagement.stop();
    polling.stop();

    started=false;

    return true;
  }

  return Object.freeze({
    enabled:true,
    handle,
    start,
    stop
  });
}

module.exports=Object.freeze({
  assertDatabaseIdentity,
  createProductionReviewRuntime
});