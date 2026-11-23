"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRegistrationOtpResendIntegration
} = require("./registrationOtpResendIntegration");

const ID = "123e4567-e89b-42d3-a456-426614174000";
const REQUEST = "123e4567-e89b-42d3-a456-426614174001";
const CHALLENGE = "123e4567-e89b-42d3-a456-426614174002";
const PROVIDER_ID = "123e4567-e89b-42d3-a456-426614174003";
const TOKEN = "a".repeat(64);

const env = Object.freeze({
  PAISARULE_RESEND_API_KEY: "re_" + "k".repeat(32),
  PAISARULE_REGISTRATION_OTP_SECRET: "O".repeat(40),
  PAISARULE_REGISTRATION_RATE_SECRET: "R".repeat(40),
  PAISARULE_REGISTRATION_INTENT_TOKEN_SECRET: "T".repeat(40)
});

const input = {
  registrationIntentId: ID,
  email: "owner@gmail.com",
  bearerToken: TOKEN,
  trustedIp: "127.0.0.1"
};

function fixture(options = {}) {
  const state = {
    events: [],
    checkout: 0,
    release: 0,
    fetchCalls: 0,
    request: null,
    mail: null,
    evidence: null
  };

  const pool = {
    async connect() {
      state.checkout++;
      state.events.push("CONNECT");

      return {
        async query() {
          throw new Error("REAL_DB_FORBIDDEN");
        },
        release() {
          state.release++;
          state.events.push("RELEASE");
        }
      };
    }
  };

  const issueOtp = async () => {
    state.events.push("ISSUE");

    if (options.issueDenied) {
      return { status: "UNAUTHORIZED" };
    }

    return {
      status: "ISSUED",
      registrationIntentId: ID,
      requestId: REQUEST,
      challengeId: CHALLENGE,
      otpCode: "123456"
    };
  };

  const fetchImpl = async (url, args) => {
    state.fetchCalls++;
    state.events.push("RESEND");
    state.request = { url, args };
    state.mail = JSON.parse(args.body);

    if (options.networkError) {
      throw new Error("PRIVATE_NETWORK_ERROR");
    }

    return {
      status: options.httpStatus || 200,
      async json() {
        return {
          id: options.badReceipt
            ? "invalid-receipt"
            : PROVIDER_ID
        };
      }
    };
  };

  const finalizeDelivery = async args => {
    state.events.push("FINALIZE");
    state.evidence = args;

    if (options.finalizeError) {
      throw new Error("PRIVATE_DATABASE_ERROR");
    }

    return {
      status: "FINALIZED",
      deliveryStatus: args.outcome
    };
  };

  const service = createRegistrationOtpResendIntegration({
    pool,
    env: { ...env, ...(options.env || {}) },
    fetchImpl,
    issueOtp,
    finalizeDelivery,
    premiumEmail: options.premiumEmail === true
  });

  return { service, state };
}

test("01 mocked Resend acceptance succeeds", async () => {
  const { service, state } = fixture();
  const result = await service.send(input);

  assert.equal(result.status, "OTP_SENT");
  assert.equal(result.challengeId, CHALLENGE);
  assert.equal(state.fetchCalls, 1);
  assert.equal(state.evidence.outcome, "SENT");
});

test("02 sender matches both adapters", async () => {
  const { service, state } = fixture();
  await service.send(input);

  assert.equal(
    state.mail.from,
    "noreply@paisarule.com"
  );

  assert.deepEqual(state.mail.to, ["owner@gmail.com"]);
  assert.match(state.mail.subject, /PAISARULE/);
  assert.match(state.mail.text, /123456/);
  assert.match(state.mail.text, /10 minutes/);
});

test("03 provider receipt bound to challenge", async () => {
  const { service, state } = fixture();
  await service.send(input);

  assert.equal(
    state.request.url,
    "https://api.resend.com/emails"
  );

  assert.equal(
    state.evidence.providerMessageId,
    PROVIDER_ID
  );

  assert.equal(state.evidence.registrationIntentId, ID);
  assert.equal(state.evidence.requestId, REQUEST);
  assert.equal(state.evidence.challengeId, CHALLENGE);
});

test("04 DB connection released during mail", async () => {
  const { service, state } = fixture();
  await service.send(input);

  assert.deepEqual(state.events, [
    "CONNECT", "ISSUE", "RELEASE",
    "RESEND",
    "CONNECT", "FINALIZE", "RELEASE"
  ]);

  assert.equal(state.checkout, 2);
  assert.equal(state.release, 2);
});

test("05 issuance denial prevents sending", async () => {
  const { service, state } = fixture({
    issueDenied: true
  });

  const result = await service.send(input);

  assert.equal(
    result.status,
    "OTP_REQUEST_NOT_ACCEPTED"
  );
  assert.equal(state.fetchCalls, 0);
  assert.equal(state.evidence, null);
});

test("06 invalid bearer token prevents IO", async () => {
  const { service, state } = fixture();

  const result = await service.send({
    ...input,
    bearerToken: "invalid"
  });

  assert.equal(result.status, "INVALID_REQUEST");
  assert.equal(state.checkout, 0);
  assert.equal(state.fetchCalls, 0);
});

test("07 Resend rejection cannot claim SENT", async () => {
  const { service, state } = fixture({
    httpStatus: 403
  });

  const result = await service.send(input);

  assert.notEqual(result.status, "OTP_SENT");
  assert.equal(state.evidence.outcome, "FAILED");
});

test("08 DB evidence failure stays pending", async () => {
  const { service } = fixture({
    finalizeError: true
  });

  const result = await service.send(input);

  assert.equal(
    result.status,
    "DELIVERY_CONFIRMATION_PENDING"
  );
});

test("09 missing weak duplicate secrets blocked", () => {
  for (const changes of [
    { PAISARULE_RESEND_API_KEY: "" },
    { PAISARULE_REGISTRATION_OTP_SECRET: "weak" },
    {
      PAISARULE_REGISTRATION_RATE_SECRET:
        "O".repeat(40)
    }
  ]) {
    assert.throws(() => fixture({ env: changes }));
  }
});

test("10 no secrets or OTP in response", async () => {
  const { service } = fixture();
  const result = await service.send(input);
  const output = JSON.stringify(result);

  assert.equal(output.includes("123456"), false);
  assert.equal(output.includes(TOKEN), false);
  assert.equal(output.includes("owner@gmail.com"), false);
  assert.equal(
    output.includes(env.PAISARULE_RESEND_API_KEY),
    false
  );
  assert.equal(Object.isFrozen(result), true);
});

test("D477-R2-01 Premium ON branded Resend payload", async () => {
  const { service, state } = fixture({ premiumEmail: true });

  const result = await service.send(input);

  assert.equal(result.status, "OTP_SENT");
  assert.equal(state.fetchCalls, 1);
  assert.equal(state.evidence.outcome, "SENT");

  assert.equal(
    state.mail.from,
    "PAISARULE <noreply@paisarule.com>"
  );
  assert.equal(state.mail.reply_to, "girish@paisarule.com");
  assert.deepEqual(state.mail.to, ["owner@gmail.com"]);

  assert.match(state.mail.html, /123456/);
  assert.match(state.mail.html, /10 minutes/);
  assert.match(state.mail.html, /font-size:38px/);
  assert.match(
    state.mail.html,
    /cid:paisarule-official-brand/
  );

  assert.equal(state.mail.attachments.length, 1);
  assert.equal(
    state.mail.attachments[0].content_id,
    "paisarule-official-brand"
  );
  assert.equal(state.evidence.challengeId, CHALLENGE);
});

test("D477-R2-02 Premium OFF legacy preserved", async () => {
  const { service, state } = fixture({ premiumEmail: false });

  const result = await service.send(input);

  assert.equal(result.status, "OTP_SENT");
  assert.equal(state.mail.from, "noreply@paisarule.com");
  assert.equal(state.mail.html, undefined);
  assert.equal(state.mail.attachments, undefined);
  assert.equal(state.evidence.outcome, "SENT");
});

test("D477-R2-03 Provider rejection never marks SENT", async () => {
  const { service, state } = fixture({
    premiumEmail: true,
    httpStatus: 422
  });

  const result = await service.send(input);

  assert.notEqual(result.status, "OTP_SENT");
  assert.equal(state.fetchCalls, 1);

  if (state.evidence !== null) {
    assert.notEqual(state.evidence.outcome, "SENT");
  }
});

test("D477-R2-04 Network failure fails closed", async () => {
  const { service, state } = fixture({
    premiumEmail: true,
    networkError: true
  });

  const result = await service.send(input);

  assert.notEqual(result.status, "OTP_SENT");
  assert.equal(state.fetchCalls, 1);

  // Some fail-closed paths return before finalization.
  // Never mistake missing evidence for SENT.
  if (state.evidence === null) {
    assert.equal(state.events.includes("FINALIZE"), false);
  } else {
    assert.notEqual(state.evidence.outcome, "SENT");
  }

  // No automatic duplicate provider request.
  assert.equal(
    state.events.filter(event => event === "RESEND").length,
    1
  );
});

test("D477-R2-05 Issuance denial blocks sending", async () => {
  const { service, state } = fixture({
    premiumEmail: true,
    issueDenied: true
  });

  const result = await service.send(input);

  assert.notEqual(result.status, "OTP_SENT");
  assert.equal(state.fetchCalls, 0);
});