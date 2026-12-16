import test from "node:test";
import assert from "node:assert/strict";

import {
  createNativeLoginGateway
} from "./nativeLoginGateway.mjs";

const endpoint =
  "https://native-test.invalid/native/v1/owner/auth/login";

const valid = {
  username: "testowner",
  password: "MockPassword123!"
};

function request(data = valid, options = {}) {
  return new Request(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(data),
    ...options
  });
}

function gateway(result) {
  return createNativeLoginGateway({
    enabled: true,
    authenticate: async () => result
  });
}

test("Gateway disabled by default", async () => {
  const handle = createNativeLoginGateway();

  assert.equal(
    (await handle(request())).status,
    503
  );
});

test("Trusted authentication dependency required", () => {
  assert.throws(() =>
    createNativeLoginGateway({
      enabled: true
    })
  );
});

test("Unrelated route ignored", async () => {
  const handle = createNativeLoginGateway();

  assert.equal(
    await handle(
      new Request("https://native-test.invalid/")
    ),
    null
  );
});

test("GET rejected", async () => {
  const handle = gateway({});

  assert.equal(
    (await handle(new Request(endpoint))).status,
    405
  );
});

test("Invalid username rejected", async () => {
  const handle = gateway({});

  assert.equal(
    (await handle(request({
      ...valid,
      username: "?"
    }))).status,
    400
  );
});

test("Short password rejected", async () => {
  const handle = gateway({});

  assert.equal(
    (await handle(request({
      ...valid,
      password: "short"
    }))).status,
    400
  );
});

test("Caller supplied owner scope rejected", async () => {
  const handle = gateway({});

  assert.equal(
    (await handle(request({
      ...valid,
      ownerId: "fake-owner"
    }))).status,
    400
  );
});

test("Browser cookie rejected", async () => {
  const handle = gateway({});

  const response = await handle(request(valid, {
    headers: {
      "Content-Type": "application/json",
      Cookie: "test=invalid"
    }
  }));

  assert.equal(response.status, 400);
});

test("Wrong content type rejected", async () => {
  const handle = gateway({});

  const response = await handle(request(valid, {
    headers: {
      "Content-Type": "text/plain"
    }
  }));

  assert.equal(response.status, 415);
});

test("Oversized body rejected", async () => {
  const handle = gateway({});

  const response = await handle(request({
    ...valid,
    password: "a".repeat(2000)
  }));

  assert.equal(response.status, 413);
});

test("Existing active session preserved", async () => {
  const handle = gateway({
    success: false,
    status: "ALREADY_LOGGED_IN"
  });

  const response = await handle(request());

  assert.equal(response.status, 409);

  assert.equal(
    (await response.json()).status,
    "ALREADY_LOGGED_IN"
  );
});

test("Invalid credentials mapped safely", async () => {
  const handle = gateway({
    success: false,
    status: "INVALID_CREDENTIALS"
  });

  assert.equal(
    (await handle(request())).status,
    401
  );
});

test("Rate limiting preserved", async () => {
  const handle = gateway({
    success: false,
    status: "RATE_LIMITED"
  });

  assert.equal(
    (await handle(request())).status,
    429
  );
});

test("Session issuance remains disabled", async () => {
  const handle = gateway({
    success: true,
    status: "OWNER_LOGGED_IN",
    sessionToken: "a".repeat(64)
  });

  const response = await handle(request());
  const body = await response.json();

  assert.equal(response.status, 503);

  assert.equal(
    body.status,
    "NATIVE_SESSION_ISSUANCE_DISABLED"
  );

  assert.equal("sessionToken" in body, false);
});

test("Server exception does not expose details", async () => {
  const handle = createNativeLoginGateway({
    enabled: true,
    authenticate: async () => {
      throw Error("private-server-detail");
    }
  });

  const response = await handle(request());
  const body = await response.text();

  assert.equal(response.status, 503);
  assert.equal(body.includes("private-server-detail"), false);
});

test("Authentication input passed without extra scope", async () => {
  let called = false;

  const handle = createNativeLoginGateway({
    enabled: true,
    authenticate: async data => {
      called = true;
      assert.deepEqual(data, valid);

      return {
        success: false,
        status: "INVALID_CREDENTIALS"
      };
    }
  });

  await handle(request());

  assert.equal(called, true);
});