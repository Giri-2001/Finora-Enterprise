"use strict";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const GMAIL =
  /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/;

function validId(value) {

  return typeof value==="string" &&
    UUID.test(value);
}

function time(value) {

  if(
    typeof value!=="string" &&
    !(value instanceof Date)
  ) {
    return NaN;
  }

  return new Date(value).getTime();
}

function createV2MessagePreparation({
  tokenService,
  cryptoService,
  encryptionKey,
  keyId,
  composeBrandedEmail,
  composeActivatedConfirmation
}={}) {

  if(
    !tokenService ||
    typeof tokenService.hashOwnerSetupToken!=="function" ||
    !cryptoService ||
    typeof cryptoService.decryptWelcomePayload!=="function" ||
    !Buffer.isBuffer(encryptionKey) ||
    encryptionKey.length!==32 ||
    typeof keyId!=="string" ||
    !/^[A-Za-z0-9_-]{1,32}$/.test(keyId) ||
    typeof composeBrandedEmail!=="function" ||
    typeof composeActivatedConfirmation!=="function"
  ) {

    throw Error(
      "MESSAGE_PREPARATION_DEPENDENCIES_REQUIRED"
    );
  }

  // All input objects must come from a trusted
  // server-side claimed-delivery database loader.
  // Never call this directly with browser JSON.

  function prepare({
    claim,
    delivery,
    profile,
    payload,
    invitation,
    activated,
    databaseNow
  }={}) {

    if(
      !claim ||
      claim.success!==true ||
      claim.status!=="CLAIMED" ||
      !validId(claim.deliveryId) ||
      !validId(claim.claimId) ||
      !validId(claim.registrationIntentId) ||
      !delivery ||
      delivery.deliveryId!==claim.deliveryId ||
      delivery.claimId!==claim.claimId ||
      delivery.registrationIntentId!==
        claim.registrationIntentId ||
      delivery.deliveryStatus!=="SENDING" ||
      delivery.templateKind!==claim.templateKind ||
      delivery.decision!==claim.decision ||
      typeof activated!=="boolean" ||
      !Number.isFinite(time(databaseNow))
    ) {

      throw Error(
        "CLAIMED_DELIVERY_CONTEXT_REQUIRED"
      );
    }

    const id=claim.registrationIntentId;

    const expectedKey=
      "paisarule/owner-email/v2/"+
      claim.deliveryId;

    if(
      claim.providerIdempotencyKey!==expectedKey
    ) {

      throw Error(
        "DELIVERY_IDEMPOTENCY_KEY_MISMATCH"
      );
    }

    if(
      !profile ||
      profile.verified!==true ||
      profile.registrationIntentId!==id ||
      profile.approvalStatus!==claim.decision ||
      typeof profile.email!=="string" ||
      !GMAIL.test(profile.email) ||
      profile.email.length>254 ||
      profile.email!==delivery.recipientEmail
    ) {

      throw Error(
        "VERIFIED_RECIPIENT_MISMATCH"
      );
    }

    if(
      !payload ||
      payload.deliveryId!==claim.deliveryId ||
      payload.registrationIntentId!==id ||
      payload.templateKind!==claim.templateKind
    ) {

      throw Error(
        "EMAIL_PAYLOAD_CONTEXT_MISMATCH"
      );
    }

    const common={
      ownerName:profile.ownerName,
      businessName:profile.businessName,
      branchName:profile.branchName,
      username:profile.username
    };

    let mail;
    let setupUrl=null;

    if(claim.templateKind==="OWNER_SETUP") {

      if(
        claim.decision!=="APPROVED" ||
        activated ||
        !invitation ||
        invitation.registrationIntentId!==id ||
        invitation.consumedAt!==null ||
        invitation.revokedAt!==null ||
        invitation.deliveryStatus!=="NOT_SENT" ||
        typeof invitation.tokenHash!=="string" ||
        !/^[0-9a-f]{64}$/.test(
          invitation.tokenHash
        ) ||
        invitation.tokenHash!==
          payload.invitationTokenHash ||
        !Number.isFinite(time(invitation.expiresAt)) ||
        time(invitation.expiresAt)<=
          time(databaseNow) ||
        time(invitation.expiresAt)!==
          time(payload.invitationExpiresAt) ||
        !payload.encryptedPayload
      ) {

        throw Error(
          "SETUP_INVITATION_NOT_ELIGIBLE"
        );
      }

      const decrypted=
        cryptoService.decryptWelcomePayload({
          key:encryptionKey,
          registrationIntentId:id,
          envelope:payload.encryptedPayload,
          expectedKeyId:keyId,
          now:new Date(time(databaseNow))
        });

      if(
        !decrypted ||
        decrypted.registrationIntentId!==id ||
        decrypted.recipientEmail!==profile.email ||
        time(decrypted.expiresAt)!==
          time(invitation.expiresAt)
      ) {

        throw Error(
          "DECRYPTED_PAYLOAD_CONTEXT_MISMATCH"
        );
      }

      const url=new URL(decrypted.setupUrl);

      const token=url.searchParams.get("token");

      if(
        url.origin!=="https://paisarule.com" ||
        url.pathname!=="/setup-password" ||
        url.username!=="" ||
        url.password!=="" ||
        url.hash!=="" ||
        [...url.searchParams.keys()].length!==1 ||
        typeof token!=="string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(token) ||
        tokenService.hashOwnerSetupToken(token)!==
          invitation.tokenHash
      ) {

        throw Error(
          "SETUP_LINK_INTEGRITY_FAILED"
        );
      }

      setupUrl=decrypted.setupUrl;

      mail=composeBrandedEmail({
        ...common,
        decision:"APPROVED",
        setupUrl
      });

    } else {

      if(
        payload.encryptedPayload!==null ||
        payload.invitationTokenHash!==null ||
        payload.invitationExpiresAt!==null
      ) {

        throw Error(
          "UNEXPECTED_PRIVATE_SETUP_PAYLOAD"
        );
      }

      if(
        claim.templateKind===
          "APPROVAL_CONFIRMATION"
      ) {

        if(
          claim.decision!=="APPROVED" ||
          !activated ||
          !invitation ||
          invitation.registrationIntentId!==id ||
          invitation.consumedAt===null ||
          !Number.isFinite(
            time(invitation.consumedAt)
          )
        ) {

          throw Error(
            "ACTIVATED_OWNER_REQUIRED"
          );
        }

        mail=composeActivatedConfirmation(
          common
        );

      } else if(
        claim.templateKind===
          "REJECTION_NOTICE"
      ) {

        if(
          claim.decision!=="REJECTED" ||
          activated ||
          invitation!==null ||
          typeof profile.declineReason!=="string" ||
          profile.declineReason.trim().length<10 ||
          profile.declineReason.length>500
        ) {

          throw Error(
            "REJECTION_CONTEXT_INVALID"
          );
        }

        mail=composeBrandedEmail({
          ...common,
          decision:"REJECTED",
          declineReason:profile.declineReason
        });

      } else {

        throw Error(
          "UNKNOWN_EMAIL_TEMPLATE"
        );
      }
    }

    if(
      !mail ||
      typeof mail.subject!=="string" ||
      !mail.subject.trim() ||
      typeof mail.text!=="string" ||
      typeof mail.html!=="string" ||
      !Array.isArray(mail.attachments)
    ) {

      throw Error(
        "EMAIL_COMPOSITION_INVALID"
      );
    }

    if(
      setupUrl===null &&
      /\/setup-password|Create My Password/i
        .test(mail.text+"\n"+mail.html)
    ) {

      throw Error(
        "UNEXPECTED_PASSWORD_SETUP_LINK"
      );
    }

    if(
      setupUrl!==null &&
      !mail.text.includes(setupUrl)
    ) {

      throw Error(
        "EXPECTED_SETUP_LINK_MISSING"
      );
    }

    // Private transport message only.
    // Never return to Admin API or log.

    return Object.freeze({
      ...mail,
      to:profile.email,
      idempotencyKey:expectedKey
    });
  }

  return Object.freeze({prepare});
}

module.exports=Object.freeze({
  createV2MessagePreparation
});