"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createBrandedResendTransport
} = require("./registrationBrandedResendTransport");

const {
  createBrandedOwnerEmail
} = require("./registrationBrandedOwnerEmail");

const {
  createOwnerSetupToken,
  buildOwnerSetupUrl
} = require("./registrationOwnerSetupToken");

const KEY = "re_" + "a".repeat(32);

const ID = "11111111-1111-4111-8111-111111111111";

function sample(decision) {
  const input = {
    decision,
    ownerName: "Test Owner",
    businessName: "Test Finance",
    branchName: "Main Branch",
    username: "testowner1"
  };

  if (decision === "APPROVED") {
    input.setupUrl = buildOwnerSetupUrl(
      createOwnerSetupToken().token
    );
  }

  return {
    ...createBrandedOwnerEmail(input),
    to: "owner@gmail.com"
  };
}

function transport(fetchImpl) {
  return createBrandedResendTransport({
    apiKey: KEY,
    fetchImpl
  });
}

test("R2-01 Approved HTML, CID and Reply-To", async () => {
  let calls = 0;

  const result = await transport(async (url, options) => {
    calls += 1;

    assert.equal(url, "https://api.resend.com/emails");

    const body = JSON.parse(options.body);

    assert.equal(
      body.from,
      "PAISARULE <noreply@paisarule.com>"
    );
    assert.deepEqual(body.to, ["owner@gmail.com"]);
    assert.equal(body.reply_to, "girish@paisarule.com");
    assert.match(body.html, /Create My Password/);
    assert.match(
      body.html,
      /cid:paisarule-official-brand/
    );
    assert.equal(body.attachments.length, 1);
    assert.equal(
      body.attachments[0].content_id,
      "paisarule-official-brand"
    );

    return {
      status: 201,
      json: async () => ({ id: ID })
    };
  }).sendMail(sample("APPROVED"));

  assert.equal(result.accepted, true);
  assert.equal(calls, 1);
});

test("R2-02 Rejected does not contain setup button", async () => {
  const result = await transport(async (_, options) => {
    const body = JSON.parse(options.body);

    assert.doesNotMatch(body.html, /Create My Password/);
    assert.equal(body.reply_to, "girish@paisarule.com");

    return {
      status: 201,
      json: async () => ({ id: ID })
    };
  }).sendMail(sample("REJECTED"));

  assert.equal(result.accepted, true);
});

test("R2-03 Invalid Reply-To prevents sending", async () => {
  let calls = 0;

  const mail = sample("APPROVED");
  mail.reply_to = "wrong@example.com";

  const result = await transport(async () => {
    calls += 1;
    throw new Error("SHOULD_NOT_SEND");
  }).sendMail(mail);

  assert.equal(result.status, "INVALID_MESSAGE");
  assert.equal(calls, 0);
});

test("R2-04 Changed brand attachment rejected", async () => {
  let calls = 0;

  const mail = sample("REJECTED");

  mail.attachments = [{
    ...mail.attachments[0],
    content: Buffer.from("other logo").toString("base64")
  }];

  const result = await transport(async () => {
    calls += 1;
    throw new Error("SHOULD_NOT_SEND");
  }).sendMail(mail);

  assert.equal(
    result.status,
    "INVALID_BRAND_ATTACHMENT"
  );
  assert.equal(calls, 0);
});

test("R2-05 Explicit provider rejection", async () => {
  const result = await transport(
    async () => ({ status: 422 })
  ).sendMail(sample("REJECTED"));

  assert.equal(result.status, "PROVIDER_REJECTED");
  assert.equal(result.accepted, false);
});

test("R2-06 Server failure uncertain, no retry", async () => {
  let calls = 0;

  const result = await transport(async () => {
    calls += 1;
    return { status: 503 };
  }).sendMail(sample("APPROVED"));

  assert.equal(result.uncertain, true);
  assert.equal(calls, 1);
});

test("R2-07 Network failure uncertain", async () => {
  const result = await transport(async () => {
    throw new Error("NETWORK_FAILURE");
  }).sendMail(sample("REJECTED"));

  assert.equal(result.uncertain, true);
});

test("R2-08 Malformed provider receipt uncertain", async () => {
  const result = await transport(async () => ({
    status: 201,
    json: async () => ({ id: "invalid" })
  })).sendMail(sample("APPROVED"));

  assert.equal(result.uncertain, true);
});

test("R2-09 API key required", () => {
  assert.throws(
    () => createBrandedResendTransport({
      apiKey: "invalid"
    }),
    /RESEND_API_KEY_REQUIRED/
  );
});