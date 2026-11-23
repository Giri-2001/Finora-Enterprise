"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRegistrationPremiumOtpMailAdapter
} = require("./registrationPremiumOtpMailAdapter");

const {
  createBrandedResendTransport
} = require("./registrationBrandedResendTransport");

const ID = "11111111-1111-4111-8111-111111111111";

function adapter(sendMail) {
  return createRegistrationPremiumOtpMailAdapter({
    fromAddress: "noreply@paisarule.com",
    sendMail
  });
}

test("D474-01 Premium OTP payload preserves brand and expiry", async () => {
  let calls = 0;

  const result = await adapter(async message => {
    calls++;

    assert.equal(
      message.from,
      "PAISARULE <noreply@paisarule.com>"
    );
    assert.equal(message.to, "testowner@gmail.com");
    assert.equal(message.reply_to, "girish@paisarule.com");
    assert.match(message.html, /123456/);
    assert.match(message.html, /10 minutes/);
    assert.match(message.html, /font-size:38px/);
    assert.match(message.html, /cid:paisarule-official-brand/);
    assert.equal(message.attachments.length, 1);

    return { accepted: true, messageId: ID };
  }).deliver({
    email: "testowner@gmail.com",
    otpCode: "123456"
  });

  assert.equal(result.status, "PROVIDER_ACCEPTED");
  assert.equal(result.providerMessageId, ID);
  assert.equal(calls, 1);
});

test("D474-02 Invalid OTP never sends", async () => {
  let calls = 0;

  const result = await adapter(async () => {
    calls++;
    return { accepted: true, messageId: ID };
  }).deliver({
    email: "testowner@gmail.com",
    otpCode: "12"
  });

  assert.equal(result.status, "INVALID_DELIVERY_INPUT");
  assert.equal(calls, 0);
});

test("D474-03 Invalid recipient never sends", async () => {
  let calls = 0;

  const result = await adapter(async () => {
    calls++;
    return { accepted: true, messageId: ID };
  }).deliver({
    email: "invalid@example.com",
    otpCode: "123456"
  });

  assert.equal(result.status, "INVALID_DELIVERY_INPUT");
  assert.equal(calls, 0);
});

test("D474-04 Network exception remains uncertain", async () => {
  const result = await adapter(async () => {
    throw new Error("NETWORK_FAILURE");
  }).deliver({
    email: "testowner@gmail.com",
    otpCode: "123456"
  });

  assert.equal(result.status, "DELIVERY_UNCERTAIN");
});

test("D474-05 Explicit uncertain receipt preserved", async () => {
  const result = await adapter(async () => ({
    accepted: false,
    uncertain: true
  })).deliver({
    email: "testowner@gmail.com",
    otpCode: "123456"
  });

  assert.equal(result.status, "DELIVERY_UNCERTAIN");
});

test("D474-06 Provider rejection remains failure", async () => {
  const result = await adapter(async () => ({
    accepted: false
  })).deliver({
    email: "testowner@gmail.com",
    otpCode: "123456"
  });

  assert.equal(result.status, "DELIVERY_FAILED");
});

test("D474-07 Expiry and sender contract protected", () => {
  assert.throws(() =>
    createRegistrationPremiumOtpMailAdapter({
      fromAddress: "noreply@paisarule.com",
      sendMail: async () => ({}),
      expiresInMinutes: 15
    }),
    /REGISTRATION_OTP_EXPIRY_MISMATCH/
  );

  assert.throws(() =>
    createRegistrationPremiumOtpMailAdapter({
      fromAddress: "other@example.com",
      sendMail: async () => ({})
    }),
    /TRUSTED_PREMIUM_MAIL_TRANSPORT_REQUIRED/
  );
});

test("D474-08 Real transport payload mapping in mock mode", async () => {
  let requests = 0;

  const transport = createBrandedResendTransport({
    apiKey: "re_" + "a".repeat(32),
    fetchImpl: async (_, options) => {
      requests++;
      const body = JSON.parse(options.body);

      assert.equal(body.reply_to, "girish@paisarule.com");
      assert.deepEqual(body.to, ["testowner@gmail.com"]);
      assert.match(body.html, /123456/);
      assert.match(body.html, /PAISARULE/);
      assert.equal(
        body.attachments[0].content_id,
        "paisarule-official-brand"
      );

      return {
        status: 201,
        json: async () => ({ id: ID })
      };
    }
  });

  const result = await adapter(
    transport.sendMail
  ).deliver({
    email: "testowner@gmail.com",
    otpCode: "123456"
  });

  assert.equal(result.status, "PROVIDER_ACCEPTED");
  assert.equal(requests, 1);
});