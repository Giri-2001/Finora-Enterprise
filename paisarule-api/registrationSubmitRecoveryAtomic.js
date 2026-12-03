"use strict";

const {
  validateRegistrationSubmit
} = require("./registrationSubmitHttpContract");

const {
  lockGmailOtpSecurity
} = require("./registrationOtpGmailLock");

const {
  authorizeConsumedIntentRecovery
} = require("./registrationSubmitRecoveryAuth");

const {
  inspectRegistrationRecoveryEvidence
} = require("./registrationSubmitRecoveryEvidence");

const DENIED = Object.freeze({
  status: "RECOVERY_DENIED"
});

/*
 * INTERNAL RECOVERY TRANSACTION ONLY.
 *
 * Must receive a dedicated checked-out client.
 * Must not run inside another transaction.
 *
 * No application creation.
 * No OTP consumption.
 * No approval changes.
 * No new Owner or Branch creation.
 *
 * Gmail lock helper can initialize its security row.
 * This transaction always rolls back, including
 * successful recovery, so no mutation persists.
 *
 * No public route integration here.
 */

async function recoverRegistrationApplicationAtomic({
  client,
  registrationIntentId,
  email,
  challengeId,
  bearerToken,
  profile,
  tokenSecret,
  rateSecret
} = {}) {
  if (
    !client ||
    typeof client.query !== "function"
  ) {
    throw new Error("INVALID_DB_CLIENT");
  }

  if (
    typeof tokenSecret !== "string" ||
    Buffer.byteLength(tokenSecret, "utf8") < 32 ||
    typeof rateSecret !== "string" ||
    Buffer.byteLength(rateSecret, "utf8") < 32 ||
    tokenSecret === rateSecret
  ) {
    throw new Error(
      "DISTINCT_STRONG_SECRETS_REQUIRED"
    );
  }

  const checked = validateRegistrationSubmit({
    registrationIntentId,
    email,
    challengeId,
    bearerToken,
    profile
  });

  if (!checked.ok) {
    return DENIED;
  }

  const input = checked.value;

  let transactionStarted = false;
  let result = DENIED;

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    const security = await lockGmailOtpSecurity({
      client,
      email: input.email,
      rateSecret
    });

    if (
      !security ||
      security.status !== "READY"
    ) {
      return DENIED;
    }

    const authorization =
      await authorizeConsumedIntentRecovery({
        client,
        registrationIntentId:
          input.registrationIntentId,
        email: input.email,
        bearerToken: input.bearerToken,
        tokenSecret
      });

    if (
      authorization.status !==
        "RECOVERY_AUTHORIZED"
    ) {
      return DENIED;
    }

    const evidence =
      await inspectRegistrationRecoveryEvidence({
        client,
        authorization,
        challengeId: input.challengeId,
        submittedProfile: input.profile
      });

    if (
      evidence.status !==
        "RECOVERY_EVIDENCE_MATCHED"
    ) {
      return DENIED;
    }

    if (
      evidence.registrationIntentId !==
        input.registrationIntentId
    ) {
      throw new Error(
        "RECOVERY_IDENTITY_MISMATCH"
      );
    }

    result = Object.freeze({
      status: "PENDING",
      registrationIntentId:
        evidence.registrationIntentId,
      businessId: evidence.businessId,
      branchId: evidence.branchId
    });

    return result;
  }
  finally {
    if (transactionStarted) {
      // Await successful rollback before releasing
      // any recovery result to the caller.
      // A rollback failure overrides success.
      await client.query("ROLLBACK");
    }
  }
}

module.exports = Object.freeze({
  recoverRegistrationApplicationAtomic
});