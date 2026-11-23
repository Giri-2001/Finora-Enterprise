"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRegistrationOtpResendTransport
} = require("./registrationOtpResendTransport");

const key = "re_" + "a".repeat(32);

const receipt =
  "123e4567-e89b-42d3-a456-426614174000";

const message = {
  from: "PAISARULE <noreply@paisarule.com>",
  to: "owner@gmail.com",
  subject: "PAISARULE - Email Verification Code",
  text: "Your verification code is 123456"
};

function fixture(reply = {
  status: 200,
  async json() { return { id: receipt }; }
}) {
  const state = { calls: 0, url: null, options: null };

  const transport = createRegistrationOtpResendTransport({
    apiKey: key,
    fetchImpl: async (url, options) => {
      state.calls++;
      state.url = url;
      state.options = options;
      return reply;
    }
  });

  return { transport, state };
}

test("01 provider acceptance returns message ID", async () => {
  const { transport } = fixture();
  const result = await transport.sendMail(message);

  assert.deepEqual(result, {
    accepted: true,
    messageId: receipt
  });
});

test("02 correct Resend endpoint and HTTPS POST", async () => {
  const { transport, state } = fixture();

  await transport.sendMail(message);

  assert.equal(state.url, "https://api.resend.com/emails");
  assert.equal(state.options.method, "POST");
  assert.equal(state.options.redirect, "error");
  assert.equal(
    state.options.headers.Authorization,
    "Bearer " + key
  );
});

test("03 correct sender and recipient payload", async () => {
  const { transport, state } = fixture();

  await transport.sendMail(message);

  const data = JSON.parse(state.options.body);

  assert.equal(
    data.from,
    "PAISARULE <noreply@paisarule.com>"
  );
  assert.deepEqual(data.to, ["owner@gmail.com"]);
  assert.equal(data.subject, message.subject);
  assert.equal(data.text, message.text);
});

test("04 provider HTTP failure rejected", async () => {
  const { transport } = fixture({
    status: 403,
    async json() {
      return { error: "PRIVATE_PROVIDER_ERROR" };
    }
  });

  const result = await transport.sendMail(message);

  assert.deepEqual(result, { accepted: false });
});

test("05 missing receipt is uncertain", async () => {
  const { transport } = fixture({
    status: 200,
    async json() { return { id: null }; }
  });

  assert.deepEqual(
    await transport.sendMail(message),
    { accepted: false, uncertain: true }
  );
});

test("06 invalid sender blocked before fetch", async () => {
  const { transport, state } = fixture();

  const result = await transport.sendMail({
    ...message,
    from: "another@example.com"
  });

  assert.deepEqual(result, { accepted: false });
  assert.equal(state.calls, 0);
});

test("07 invalid recipient blocked before fetch", async () => {
  const { transport, state } = fixture();

  const result = await transport.sendMail({
    ...message,
    to: "attacker@example.com"
  });

  assert.deepEqual(result, { accepted: false });
  assert.equal(state.calls, 0);
});

test("08 network exception stays uncertain", async () => {
  const transport = createRegistrationOtpResendTransport({
    apiKey: key,
    fetchImpl: async () => {
      throw new Error("PRIVATE_RESEND_API_KEY");
    }
  });

  const result = await transport.sendMail(message);

  assert.deepEqual(result, {
    accepted: false,
    uncertain: true
  });
  assert.equal(
    JSON.stringify(result).includes("PRIVATE_RESEND_API_KEY"),
    false
  );
});

test("09 invalid credentials fail construction", () => {
  assert.throws(
    () => createRegistrationOtpResendTransport({
      apiKey: "",
      fetchImpl: async () => {}
    }),
    /RESEND_API_KEY_REQUIRED/
  );
});

test("10 malformed success receipt is uncertain", async () => {
  const { transport } = fixture({
    status: 201,
    async json() {
      return { id: "invalid-provider-receipt" };
    }
  });

  assert.deepEqual(
    await transport.sendMail(message),
    { accepted: false, uncertain: true }
  );
});
test("11 Resend 500 is uncertain", async () => {
  const { transport } = fixture({
    status: 500,
    async json() {
      return { error: "temporary failure" };
    }
  });

  assert.deepEqual(
    await transport.sendMail(message),
    { accepted: false, uncertain: true }
  );
});

test("12 explicit 429 is rejected, not accepted", async () => {
  const { transport } = fixture({
    status: 429,
    async json() {
      return { error: "rate limited" };
    }
  });

  assert.deepEqual(
    await transport.sendMail(message),
    { accepted: false }
  );
});