import test from "node:test";
import assert from "node:assert/strict";

import {
  createNativeAuthSigningAdapter
} from "./nativeAuthSigningAdapter.mjs";

// Synthetic test values only.
// Never use production credentials or secrets.

const options = {
  enabled: true,
  secretHex: "ab".repeat(32)
};

const input = {
  credentials: {
    username: "testowner",
    password: "MockPassword123!"
  },
  trustedIngress: {
    verified: true,
    clientIp: "192.0.2.10"
  }
};

test("Signing disabled by default", async () => {
  const adapter = createNativeAuthSigningAdapter();

  await assert.rejects(
    adapter.prepareLogin(input),
    /NATIVE_SIGNING_DISABLED/
  );
});

test("Missing server signing key rejected", () => {
  assert.throws(() =>
    createNativeAuthSigningAdapter({
      enabled: true
    })
  );
});

test("Malformed signing key rejected", () => {
  assert.throws(() =>
    createNativeAuthSigningAdapter({
      enabled: true,
      secretHex: "invalid"
    })
  );
});

test("Unverified ingress rejected", async () => {
  const adapter =
    createNativeAuthSigningAdapter(options);

  await assert.rejects(
    adapter.prepareLogin({
      ...input,
      trustedIngress: {
        verified: false,
        clientIp: "192.0.2.10"
      }
    }),
    /TRUSTED_INGRESS_REQUIRED/
  );
});

test("Missing ingress rejected", async () => {
  const adapter =
    createNativeAuthSigningAdapter(options);

  await assert.rejects(
    adapter.prepareLogin({
      credentials: input.credentials
    })
  );
});

test("Caller supplied owner identity rejected", async () => {
  const adapter =
    createNativeAuthSigningAdapter(options);

  await assert.rejects(
    adapter.prepareLogin({
      ...input,
      credentials: {
        ...input.credentials,
        ownerId: "invalid"
      }
    }),
    /INVALID_CREDENTIALS/
  );
});

test("Caller supplied IP in credentials rejected", async () => {
  const adapter =
    createNativeAuthSigningAdapter(options);

  await assert.rejects(
    adapter.prepareLogin({
      ...input,
      credentials: {
        ...input.credentials,
        clientIp: "192.0.2.50"
      }
    }),
    /INVALID_CREDENTIALS/
  );
});

test("Existing server signing contract reused", async () => {
  const adapter =
    createNativeAuthSigningAdapter(options);

  const signed = await adapter.prepareLogin(input);

  assert.equal(signed.method, "POST");
  assert.equal(signed.path, "/owner/auth/login");

  assert.match(
    signed.headers["x-paisarule-owner-auth-signature"],
    /^[a-f0-9]{64}$/
  );

  assert.deepEqual(
    JSON.parse(new TextDecoder().decode(signed.body)),
    input.credentials
  );

  signed.body.fill(0);
});

test("Unique server nonce per request", async () => {
  const adapter =
    createNativeAuthSigningAdapter(options);

  const first = await adapter.prepareLogin(input);
  const second = await adapter.prepareLogin(input);

  assert.notEqual(
    first.headers["x-paisarule-owner-auth-nonce"],
    second.headers["x-paisarule-owner-auth-nonce"]
  );

  first.body.fill(0);
  second.body.fill(0);
});

test("Malformed ingress IP rejected", async () => {
  const adapter =
    createNativeAuthSigningAdapter(options);

  await assert.rejects(
    adapter.prepareLogin({
      ...input,
      trustedIngress: {
        verified: true,
        clientIp: "invalid-ip"
      }
    })
  );
});