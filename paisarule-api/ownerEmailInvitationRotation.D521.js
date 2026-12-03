"use strict";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const GMAIL =
  /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/i;

function createInvitationRotation({
  tokenService,
  cryptoService,
  encryptionKey,
  keyId
}={}) {

  if(
    !tokenService ||
    typeof tokenService.createOwnerSetupToken!=="function" ||
    typeof tokenService.hashOwnerSetupToken!=="function" ||
    typeof tokenService.buildOwnerSetupUrl!=="function" ||
    !cryptoService ||
    typeof cryptoService.encryptWelcomePayload!=="function" ||
    !Buffer.isBuffer(encryptionKey) ||
    encryptionKey.length!==32 ||
    typeof keyId!=="string" ||
    !/^[A-Za-z0-9_-]{1,32}$/.test(keyId)
  ) {

    throw Error("ROTATION_DEPENDENCIES_INVALID");
  }

  function prepare({
    registrationIntentId,
    recipientEmail,
    decision,
    templateKind,
    activated,
    databaseNow,
    previousTokenHash
  }={}) {

    if(
      typeof registrationIntentId!=="string" ||
      !UUID.test(registrationIntentId) ||
      typeof recipientEmail!=="string" ||
      recipientEmail.length>254 ||
      !GMAIL.test(recipientEmail) ||
      typeof activated!=="boolean"
    ) {

      throw Error("ROTATION_INPUT_INVALID");
    }

    if(decision==="REJECTED") {

      if(
        activated ||
        templateKind!=="REJECTION_NOTICE"
      ) {

        throw Error("REJECTED_SETUP_FORBIDDEN");
      }

      return Object.freeze({
        success:true,
        templateKind,
        rotateInvitation:false
      });
    }

    if(decision!=="APPROVED") {

      throw Error("APPROVAL_REQUIRED");
    }

    if(activated) {

      if(
        templateKind!==
          "APPROVAL_CONFIRMATION"
      ) {

        throw Error("ACTIVATED_SETUP_FORBIDDEN");
      }

      return Object.freeze({
        success:true,
        templateKind,
        rotateInvitation:false
      });
    }

    if(templateKind!=="OWNER_SETUP") {

      throw Error("OWNER_SETUP_TEMPLATE_REQUIRED");
    }

    if(
      !(databaseNow instanceof Date) ||
      !Number.isFinite(databaseNow.getTime())
    ) {

      throw Error("DATABASE_CLOCK_REQUIRED");
    }

    if(
      typeof previousTokenHash!=="string" ||
      !/^[0-9a-f]{64}$/.test(previousTokenHash)
    ) {

      throw Error("CURRENT_INVITATION_HASH_REQUIRED");
    }

    const issuedAt=databaseNow.toISOString();

    const expiresAt=new Date(
      databaseNow.getTime()+24*60*60*1000
    ).toISOString();

    const generated=
      tokenService.createOwnerSetupToken({
        now:databaseNow.getTime()
      });

    if(
      !generated ||
      typeof generated.token!=="string" ||
      typeof generated.tokenHash!=="string" ||
      !/^[0-9a-f]{64}$/.test(generated.tokenHash) ||
      generated.tokenHash===previousTokenHash ||
      tokenService.hashOwnerSetupToken(
        generated.token
      )!==generated.tokenHash
    ) {

      throw Error("NEW_INVITATION_TOKEN_INVALID");
    }

    const setupUrl=
      tokenService.buildOwnerSetupUrl(
        generated.token
      );

    const url=new URL(setupUrl);

    if(
      url.origin!=="https://paisarule.com" ||
      url.pathname!=="/setup-password" ||
      url.username!=="" ||
      url.password!=="" ||
      url.hash!=="" ||
      [...url.searchParams.keys()].length!==1 ||
      url.searchParams.get("token")!==generated.token
    ) {

      throw Error("SETUP_URL_INVALID");
    }

    const encryptedPayload=
      cryptoService.encryptWelcomePayload({
        key:encryptionKey,
        keyId,
        payload:{
          registrationIntentId:
            registrationIntentId.toLowerCase(),
          recipientEmail,
          setupUrl,
          expiresAt
        }
      });

    if(
      !encryptedPayload ||
      encryptedPayload.version!==1 ||
      encryptedPayload.keyId!==keyId
    ) {

      throw Error("ENCRYPTED_PAYLOAD_INVALID");
    }

    // Trusted internal result only.
    // Never expose this object through HTTP.
    // No raw token or setup URL is returned.

    return Object.freeze({
      success:true,
      templateKind,
      rotateInvitation:true,
      previousTokenHash,
      tokenHash:generated.tokenHash,
      issuedAt,
      expiresAt,
      encryptedPayload
    });
  }

  return Object.freeze({prepare});
}

module.exports=Object.freeze({
  createInvitationRotation
});