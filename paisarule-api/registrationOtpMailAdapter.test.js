"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRegistrationOtpMailAdapter
} = require("./registrationOtpMailAdapter");

function fixture(transport) {
  return createRegistrationOtpMailAdapter({
    fromAddress: "verification@paisarule.com",
    sendMail: transport
  });
}

const input = {
  email: "owner@gmail.com",
  otpCode: "123456"
};

test("01 provider acceptance returns receipt", async () => {
  const mail = fixture(async () => ({
    accepted: true,
    messageId: "provider-message-123"
  }));

  const result = await mail.deliver(input);

  assert.equal(result.status, "PROVIDER_ACCEPTED");
  assert.equal(
    result.providerMessageId,
    "provider-message-123"
  );
});

test("02 correct email body and expiry", async () => {
  let sent = null;

  const mail = fixture(async message => {
    sent = message;

    return {
      accepted: true,
      messageId: "provider-001"
    };
  });

  await mail.deliver(input);

  assert.equal(sent.to, "owner@gmail.com");
  assert.match(sent.subject, /PAISARULE/);
  assert.match(sent.text, /123456/);
  assert.match(sent.text, /10 minutes/);
});

test("03 malformed Gmail rejected", async () => {
  let calls = 0;

  const mail = fixture(async () => {
    calls++;
    return { accepted: true, messageId: "x" };
  });

  const result = await mail.deliver({
    email: "owner@example.com",
    otpCode: "123456"
  });

  assert.equal(result.status, "INVALID_DELIVERY_INPUT");
  assert.equal(calls, 0);
});

test("04 invalid OTP rejected before send", async () => {
  let calls = 0;

  const mail = fixture(async () => {
    calls++;
    return { accepted: true, messageId: "x" };
  });

  for (const code of [
    "",
    "12345",
    "1234567",
    "12AB56",
    "123456\n"
  ]) {
    const result = await mail.deliver({
      email: "owner@gmail.com",
      otpCode: code
    });

    assert.equal(
      result.status,
      "INVALID_DELIVERY_INPUT"
    );
  }

  assert.equal(calls, 0);
});

test("05 transport rejection fails closed", async () => {
  const mail = fixture(async () => ({
    accepted: false,
    messageId: "provider-001"
  }));

  const result = await mail.deliver(input);
  assert.equal(result.status, "DELIVERY_FAILED");
});

test("06 missing receipt fails closed", async () => {
  const mail = fixture(async () => ({
    accepted: true
  }));

  const result = await mail.deliver(input);
  assert.equal(result.status, "DELIVERY_FAILED");
});

test("07 provider exception is uncertain and sanitized", async () => {
  const mail = fixture(async () => {
    throw new Error("PRIVATE_PROVIDER_CREDENTIAL");
  });

  const result = await mail.deliver(input);

  assert.equal(result.status, "DELIVERY_UNCERTAIN");
  assert.equal(
    JSON.stringify(result).includes(
      "PRIVATE_PROVIDER_CREDENTIAL"
    ),
    false
  );
});

test("08 missing transport rejected", () => {
  assert.throws(
    () => createRegistrationOtpMailAdapter({
      fromAddress: "verification@paisarule.com"
    }),
    /TRUSTED_MAIL_TRANSPORT_REQUIRED/
  );
});

test("09 invalid sender rejected", () => {
  assert.throws(
    () => createRegistrationOtpMailAdapter({
      fromAddress: "invalid\nsender",
      sendMail: async () => ({})
    }),
    /VALID_SENDER_REQUIRED/
  );
});

test("10 response excludes OTP and recipient", async () => {
  const mail = fixture(async () => ({
    accepted: true,
    messageId: "provider-001"
  }));

  const result = await mail.deliver(input);

  assert.equal(Object.isFrozen(result), true);
  assert.equal(
    JSON.stringify(result).includes("123456"),
    false
  );
  assert.equal(
    JSON.stringify(result).includes("owner@gmail.com"),
    false
  );
});
test("11 transport uncertainty propagates", async () => {
  const mail = fixture(async () => ({
    accepted: false,
    uncertain: true
  }));

  const result = await mail.deliver(input);

  assert.deepEqual(result, {
    status: "DELIVERY_UNCERTAIN"
  });
});

test("12 uncertain acceptance cannot claim sent", async () => {
  const mail = fixture(async () => ({
    accepted: true,
    uncertain: true,
    messageId: "provider-uncertain-001"
  }));

  const result = await mail.deliver(input);

  assert.equal(result.status, "DELIVERY_UNCERTAIN");
  assert.equal(
    Object.prototype.hasOwnProperty.call(
      result,
      "providerMessageId"
    ),
    false
  );
});

test("13 explicit provider rejection remains failed", async () => {
  const mail = fixture(async () => ({
    accepted: false,
    uncertain: false
  }));

  const result = await mail.deliver(input);

  assert.equal(result.status, "DELIVERY_FAILED");
  assert.equal(Object.isFrozen(result), true);
});