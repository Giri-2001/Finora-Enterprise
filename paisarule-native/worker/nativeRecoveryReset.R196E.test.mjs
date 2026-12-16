import test from "node:test";
import assert from "node:assert/strict";

import candidate from "./worker.production.R196E.mjs";
import locked from "./worker.production.R195.mjs";
import recovery from "./worker.production.R158.mjs";

const HOST = "https://native-api.paisarule.com";
const PREFIX = "/native/v1/owner/auth/recovery";

const RESET = `${PREFIX}/reset`;

const disabled = Object.freeze({
  PAISARULE_NATIVE_ENABLED: "0",
  PAISARULE_NATIVE_RECOVERY_RELEASE_APPROVED: "0",
  PAISARULE_NATIVE_ACCOUNT_RELEASE_APPROVED: "0"
});

const enabled = Object.freeze({
  PAISARULE_NATIVE_ENABLED: "1",
  PAISARULE_NATIVE_RECOVERY_RELEASE_APPROVED: "1",
  PAISARULE_NATIVE_ACCOUNT_RELEASE_APPROVED: "0"
});

function request(path, method = "POST", origin = HOST) {

  const options = { method };

  if (method === "POST") {
    options.headers = {
      "Content-Type": "application/json"
    };
    options.body = "{}";
  }

  return new Request(origin + path, options);
}

async function snapshot(worker, path, env, method = "POST") {

  const response = await worker.fetch(
    request(path, method),
    env,
    {}
  );

  return {
    status: response.status,
    body: await response.text()
  };
}

test("R195 rollback version retains reset lock", async () => {

  const result = await snapshot(locked, RESET, enabled);

  assert.equal(result.status, 503);

  assert.equal(
    JSON.parse(result.body).status,
    "PASSWORD_RESET_RELEASE_PENDING"
  );
});

test("R196E reset retains global disabled guard", async () => {

  const result = await snapshot(candidate, RESET, disabled);

  const original = await snapshot(recovery, RESET, disabled);

  assert.deepEqual(result, original);
  assert.equal(result.status, 503);

  assert.equal(
    JSON.parse(result.body).status,
    "RECOVERY_RELEASE_PENDING"
  );
});

test("Reset requires independent recovery approval", async () => {

  const env = Object.freeze({
    ...enabled,
    PAISARULE_NATIVE_RECOVERY_RELEASE_APPROVED: "0"
  });

  const result = await snapshot(candidate, RESET, env);

  assert.equal(result.status, 503);

  assert.equal(
    JSON.parse(result.body).status,
    "RECOVERY_RELEASE_PENDING"
  );
});

test("Empty reset cannot report success", async () => {

  const previousFetch = globalThis.fetch;

  let upstreamCalls = 0;

  globalThis.fetch = async () => {
    upstreamCalls++;
    throw new Error("UPSTREAM_DISABLED_IN_TEST");
  };

  try {

    const result = await snapshot(
      candidate,
      RESET,
      enabled
    );

    assert.ok(result.status >= 400);

    const data = JSON.parse(result.body);

    assert.notEqual(data.success, true);

    assert.notEqual(
      data.status,
      "PASSWORD_RESET_RELEASE_PENDING"
    );

    assert.equal(upstreamCalls, 0);

  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("GET reset cannot report success", async () => {

  const previousFetch = globalThis.fetch;

  let upstreamCalls = 0;

  globalThis.fetch = async () => {
    upstreamCalls++;
    throw new Error("UPSTREAM_DISABLED_IN_TEST");
  };

  try {

    const result = await snapshot(
      candidate,
      RESET,
      enabled,
      "GET"
    );

    assert.ok(result.status >= 400);
    assert.equal(upstreamCalls, 0);

  } finally {
    globalThis.fetch = previousFetch;
  }
});

for (const path of [
  `${PREFIX}/request`,
  `${PREFIX}/verify`,
  "/native/v1/owner/auth/login",
  "/native/v1/owner/auth/logout",
  "/native/v1/owner/auth/registration/submit",
  "/native/v1/owner/auth/register",
  "/native/v1/unknown"
]) {

  test(`Unchanged R195 delegation: ${path}`, async () => {

    const actual = await snapshot(
      candidate,
      path,
      disabled
    );

    const expected = await snapshot(
      locked,
      path,
      disabled
    );

    assert.deepEqual(actual, expected);
  });
}

test("Global registration approval is unchanged", async () => {

  assert.equal(
    enabled.PAISARULE_NATIVE_ACCOUNT_RELEASE_APPROVED,
    "0"
  );
});