import test from "node:test";
import assert from "node:assert/strict";

import {
  createAccountGateway
} from "./account/nativeAccountGateway.mjs";

const URL =
  "https://native-api.paisarule.com/native/v1/owner/auth/recovery/reset";

const env = Object.freeze({
  PAISARULE_NATIVE_ENABLED: "1",
  PAISARULE_NATIVE_ACCOUNT_RELEASE_APPROVED: "1",

  // Synthetic test-only signing material.
  PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX:
    "a".repeat(64)
});

function request(method = "POST", trusted = true) {

  const req = new Request(URL, {
    method,
    headers: {
      "content-type": "application/json",
      "cf-connecting-ip": "192.0.2.10"
    },
    ...(method === "POST" ? { body: "{}" } : {})
  });

  if (trusted) {
    Object.defineProperty(req, "cf", {
      value: { colo: "BOM" }
    });
  }

  return req;
}

function fixture() {

  const calls = [];

  const gateway = createAccountGateway({

    upstreamFetch: async (url, options) => {

      calls.push({ url, options });

      return new Response(
        JSON.stringify({ status: "INVALID" }),
        {
          status: 200,
          headers: {
            "content-type":
              "application/json; charset=utf-8",
            "cache-control": "no-store"
          }
        }
      );
    }
  });

  return { gateway, calls };
}

test("Trusted ingress preserves exact INVALID contract", async () => {

  const { gateway, calls } = fixture();

  const response = await gateway.handle(
    request(),
    env
  );

  assert.equal(response.status, 200);

  assert.deepEqual(
    await response.json(),
    { status: "INVALID" }
  );

  assert.equal(
    response.headers.get("cache-control"),
    "no-store"
  );

  assert.equal(calls.length, 1);

  assert.equal(
    calls[0].url,
    "https://api.paisarule.com/owner/auth/recovery/reset"
  );

  assert.match(
    new Headers(calls[0].options.headers).get(
      "x-paisarule-owner-auth-signature"
    ),
    /^[a-f0-9]{64}$/
  );
});

test("Wrong method remains denied before upstream", async () => {

  const { gateway, calls } = fixture();

  const response = await gateway.handle(
    request("GET"),
    env
  );

  assert.equal(response.status, 405);

  assert.equal(
    (await response.json()).status,
    "METHOD_NOT_ALLOWED"
  );

  assert.equal(calls.length, 0);
});

test("Untrusted ingress remains denied", async () => {

  const { gateway, calls } = fixture();

  const response = await gateway.handle(
    request("POST", false),
    env
  );

  assert.equal(response.status, 403);

  assert.equal(
    (await response.json()).status,
    "UNVERIFIED_INGRESS"
  );

  assert.equal(calls.length, 0);
});

test("Disabled account gateway remains closed", async () => {

  const { gateway, calls } = fixture();

  const response = await gateway.handle(
    request(),
    {
      ...env,
      PAISARULE_NATIVE_ACCOUNT_RELEASE_APPROVED: "0"
    }
  );

  assert.equal(response.status, 503);
  assert.equal(calls.length, 0);
});