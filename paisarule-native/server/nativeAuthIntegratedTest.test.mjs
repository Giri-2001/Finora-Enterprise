import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

import {
  createIntegratedNativeAuthTest
} from "./nativeAuthIntegratedTest.mjs";

const require = createRequire(import.meta.url);

const {
  createNativePrivateSessionVault
} = require("../client/nativePrivateSessionVault.cjs");

const input = {
  origin: "https://native-test.invalid",
  path: "/native/v1/owner/auth/login",

  credentials: {
    username: "testowner",
    password: "MockPassword123!"
  }
};

const token = "a".repeat(64);

const scope = {
  success: true,
  role: "OWNER",
  ownerId: "11111111-1111-4111-8111-111111111111",
  businessId: "22222222-2222-4222-8222-222222222222",
  branchId: "33333333-3333-4333-8333-333333333333",
  databaseNow: "2026-01-01T10:00:00.000Z",
  expiresAt: "2026-01-01T11:00:00.000Z"
};

const issued = {
  ...scope,
  status: "OWNER_LOGGED_IN",
  sessionToken: token
};

const verified = {
  ...scope,
  status: "OWNER_SESSION_VALID"
};

function fixture(options = {}) {

  return createIntegratedNativeAuthTest({
    testOnly: true,
    mockAuthority: async () => issued,
    mockVerify: async () => verified,
    mockRevoke: async () => true,
    ...options
  });
}

test("Production activation rejected", () => {
  assert.throws(() =>
    createIntegratedNativeAuthTest()
  );
});

test("Wrong route rejected", async () => {

  const result = await fixture().authenticate({
    ...input,
    path: "/owner/auth/login"
  });

  assert.equal(
    result.status,
    "INVALID_TEST_ROUTE"
  );
});

test("Non-synthetic credentials rejected", async () => {

  const result = await fixture().authenticate({
    ...input,
    credentials: {
      username: "anotherowner",
      password: "AnotherPassword123!"
    }
  });

  assert.equal(
    result.status,
    "SYNTHETIC_CREDENTIALS_REQUIRED"
  );
});

test("Signed login reaches mock authority", async () => {

  let called = false;

  const auth = fixture({

    mockAuthority: async request => {

      called = true;

      assert.equal(request.method, "POST");
      assert.equal(
        request.path,
        "/owner/auth/login"
      );

      assert.match(
        request.headers[
          "x-paisarule-owner-auth-signature"
        ],
        /^[a-f0-9]{64}$/
      );

      assert.deepEqual(
        JSON.parse(
          new TextDecoder().decode(request.body)
        ),
        input.credentials
      );

      return issued;
    }
  });

  const result = await auth.authenticate(input);

  assert.equal(called, true);
  assert.equal(result.success, true);
});

test("Complete verified login reaches private vault", async () => {

  const result =
    await fixture().authenticate(input);

  const vault =
    createNativePrivateSessionVault({
      monotonicNow: () => 1000
    });

  const session =
    vault.establish(result, verified);

  assert.equal(
    vault.hasActiveSession(),
    true
  );

  assert.equal(
    session.ownerId,
    scope.ownerId
  );

  assert.equal(
    session.businessId,
    scope.businessId
  );

  assert.equal(
    session.branchId,
    scope.branchId
  );

  assert.equal(
    "sessionToken" in session,
    false
  );

  vault.clear();
});

test("Active session conflict preserved", async () => {

  const auth = fixture({
    mockAuthority: async () => ({
      success: false,
      status: "ALREADY_LOGGED_IN"
    })
  });

  assert.equal(
    (await auth.authenticate(input)).status,
    "ALREADY_LOGGED_IN"
  );
});

test("Invalid credentials preserved", async () => {

  const auth = fixture({
    mockAuthority: async () => ({
      success: false,
      status: "INVALID_CREDENTIALS"
    })
  });

  assert.equal(
    (await auth.authenticate(input)).status,
    "INVALID_CREDENTIALS"
  );
});

test("Rate limiting preserved", async () => {

  const auth = fixture({
    mockAuthority: async () => ({
      success: false,
      status: "RATE_LIMITED"
    })
  });

  assert.equal(
    (await auth.authenticate(input)).status,
    "RATE_LIMITED"
  );
});

test("Failed verification revokes issued session", async () => {

  let revoked = false;

  const auth = fixture({

    mockVerify: async () => null,

    mockRevoke: async value => {
      assert.equal(value, token);
      revoked = true;
      return true;
    }
  });

  const result = await auth.authenticate(input);

  assert.equal(revoked, true);
  assert.equal(result.success, false);
  assert.equal("sessionToken" in result, false);
});

test("Different business scope rejected", async () => {

  const auth = fixture({
    mockVerify: async () => ({
      ...verified,
      businessId: scope.branchId
    })
  });

  const result = await auth.authenticate(input);

  assert.equal(result.success, false);
  assert.equal("sessionToken" in result, false);
});

test("Concurrent login rejected", async () => {

  let release;

  const gate = new Promise(resolve => {
    release = resolve;
  });

  const auth = fixture({

    mockAuthority: async () => {
      await gate;
      return issued;
    }
  });

  const first = auth.authenticate(input);

  const second = await auth.authenticate(input);

  assert.equal(
    second.status,
    "LOGIN_IN_PROGRESS"
  );

  release();

  assert.equal(
    (await first).success,
    true
  );
});

test("Credential byte buffer cleared", async () => {

  let buffer;

  const auth = fixture({

    mockAuthority: async request => {
      buffer = request.body;

      return {
        success: false,
        status: "INVALID_CREDENTIALS"
      };
    }
  });

  await auth.authenticate(input);

  assert.ok(buffer instanceof Uint8Array);
  assert.ok(buffer.every(value => value === 0));
});

test("Internal error sanitized", async () => {

  const auth = fixture({

    mockAuthority: async () => {
      throw Error("private-server-detail");
    }
  });

  const result = await auth.authenticate(input);

  assert.equal(
    result.status,
    "OWNER_AUTH_UNAVAILABLE"
  );

  assert.equal(
    JSON.stringify(result)
      .includes("private-server-detail"),
    false
  );
});