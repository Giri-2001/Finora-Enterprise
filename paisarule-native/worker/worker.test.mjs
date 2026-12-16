import test from "node:test";
import assert from "node:assert/strict";

import worker from "./worker.mjs";

const origin =
  "https://native-api.paisarule.com";

test("Native health scaffold", async () => {

  const response = await worker.fetch(
    new Request(origin + "/native/v1/health"),
    {}
  );

  const result = await response.json();

  assert.equal(response.status, 200);

  assert.equal(
    result.status,
    "NATIVE_GATEWAY_SCAFFOLD"
  );

  assert.equal(
    result.authenticationEnabled,
    false
  );
});

test("Existing Website host denied", async () => {

  const response = await worker.fetch(
    new Request(
      "https://paisarule.com/native/v1/health"
    ),
    {}
  );

  assert.equal(response.status, 403);
});

test("Authentication disabled", async () => {

  const response = await worker.fetch(
    new Request(
      origin + "/native/v1/owner/auth/login",
      { method: "POST" }
    ),
    {}
  );

  assert.equal(response.status, 503);
});

test("Environment flag cannot enable login", async () => {

  const response = await worker.fetch(
    new Request(
      origin + "/native/v1/owner/auth/login",
      { method: "POST" }
    ),
    {
      PAISARULE_NATIVE_ENABLED: "1"
    }
  );

  assert.equal(response.status, 503);
});

test("Unexpected query rejected", async () => {

  const response = await worker.fetch(
    new Request(
      origin + "/native/v1/health?ownerId=test"
    ),
    {}
  );

  assert.equal(response.status, 400);
});

test("No permissive CORS", async () => {

  const response = await worker.fetch(
    new Request(origin + "/native/v1/health"),
    {}
  );

  assert.equal(
    response.headers.has(
      "Access-Control-Allow-Origin"
    ),
    false
  );
});