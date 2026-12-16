import test from "node:test";
import assert from "node:assert/strict";

import worker from "./worker.production.mjs";

const host =
  "https://native-api.paisarule.com";

const base = "/native/v1";

const secret = "a".repeat(64);

const configured = {
  PAISARULE_NATIVE_ENABLED: "1",
  PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX:
    secret
};

function request(
  path,
  method = "GET",
  headers = {}
) {

  return new Request(host + path, {
    method,
    headers
  });
}

test("Permanent Worker disabled by default", async () => {

  const response =
    await worker.fetch(
      request(base + "/health")
    );

  assert.equal(response.status, 503);

  const data = await response.json();

  assert.equal(data.success, false);

  assert.equal(
    data.authenticationConfigured,
    false
  );
});

test("Disabled Worker cannot authenticate", async () => {

  const response =
    await worker.fetch(
      request(
        base + "/owner/auth/login",
        "POST"
      )
    );

  assert.equal(response.status, 503);
});

test("Activation without signing secret denied", async () => {

  const response =
    await worker.fetch(
      request(base + "/health"),
      {
        PAISARULE_NATIVE_ENABLED: "1"
      }
    );

  assert.equal(response.status, 503);
});

test("Malformed signing secret denied", async () => {

  const response =
    await worker.fetch(
      request(base + "/health"),
      {
        PAISARULE_NATIVE_ENABLED: "1",

        PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX:
          "invalid"
      }
    );

  assert.equal(response.status, 503);
});

test("Explicit string activation required", async () => {

  const response =
    await worker.fetch(
      request(base + "/health"),
      {
        ...configured,
        PAISARULE_NATIVE_ENABLED: true
      }
    );

  assert.equal(response.status, 503);
});

test("Configured health does not fake upstream readiness", async () => {

  const response =
    await worker.fetch(
      request(base + "/health"),
      configured
    );

  assert.equal(response.status, 200);

  const data = await response.json();

  assert.equal(
    data.authenticationConfigured,
    true
  );

  assert.equal(
    data.upstreamVerified,
    false
  );

  assert.equal(
    JSON.stringify(data).includes(secret),
    false
  );

  assert.equal(
    response.headers.get("cache-control"),
    "no-store"
  );
});

test("Configured Worker still requires trusted edge ingress", async () => {

  const response =
    await worker.fetch(
      request(
        base + "/owner/auth/login",
        "POST"
      ),
      configured
    );

  assert.equal(response.status, 403);

  assert.equal(
    (await response.json()).status,
    "UNVERIFIED_INGRESS"
  );
});

test("Website domain never accepted", async () => {

  const response =
    await worker.fetch(
      new Request(
        "https://paisarule.com" +
        base + "/health"
      ),
      configured
    );

  assert.equal(response.status, 404);
});

test("Unknown routes denied", async () => {

  const response =
    await worker.fetch(
      request(base + "/admin"),
      configured
    );

  assert.equal(response.status, 404);
});

test("Registration remains inaccessible", async () => {

  const response =
    await worker.fetch(
      request(
        base + "/registration/intents",
        "POST"
      ),
      configured
    );

  assert.equal(response.status, 404);
});

test("Customer writes remain inaccessible", async () => {

  const response =
    await worker.fetch(
      request(
        base + "/owner/storage/customers/save",
        "POST"
      ),
      configured
    );

  assert.equal(response.status, 404);
});

test("Wrong method denied", async () => {

  const response =
    await worker.fetch(
      request(
        base + "/owner/auth/login"
      ),
      configured
    );

  assert.equal(response.status, 405);
});

test("Browser cookie denied", async () => {

  const response =
    await worker.fetch(
      request(
        base + "/owner/auth/session",
        "GET",
        { Cookie: "example=value" }
      ),
      configured
    );

  assert.equal(response.status, 403);
});

test("Unverified caller IP cannot authenticate", async () => {

  const response =
    await worker.fetch(
      request(
        base + "/owner/auth/login",
        "POST",
        {
          "CF-Connecting-IP": "192.0.2.1"
        }
      ),
      configured
    );

  assert.equal(response.status, 403);
});

test("Query parameters denied", async () => {

  const response =
    await worker.fetch(
      request(
        base + "/owner/auth/session?ownerId=other"
      ),
      configured
    );

  assert.equal(response.status, 404);
});