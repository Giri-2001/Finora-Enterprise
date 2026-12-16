import test from "node:test";
import assert from "node:assert/strict";

import {
  createNativeVerifiedSession
} from "./nativeVerifiedSession.mjs";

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

const login = {
  ...scope,
  status: "OWNER_LOGGED_IN",
  sessionToken: token
};

const verified = {
  ...scope,
  status: "OWNER_SESSION_VALID"
};

function authority(options = {}) {
  return createNativeVerifiedSession({
    enabled: true,
    testOnly: true,

    verifySession: async () => verified,
    revokeIssuedSession: async () => true,

    ...options
  });
}

test("Session verification disabled by default", async () => {
  const result =
    await createNativeVerifiedSession().confirm(login);

  assert.equal(
    result.status,
    "NATIVE_SESSION_DISABLED"
  );
});

test("Production activation denied", () => {
  assert.throws(() =>
    createNativeVerifiedSession({
      enabled: true
    })
  );
});

test("Server verification dependency required", () => {
  assert.throws(() =>
    createNativeVerifiedSession({
      enabled: true,
      testOnly: true
    })
  );
});

test("Valid session scope confirmed", async () => {
  const result = await authority().confirm(login);

  assert.equal(result.success, true);
  assert.equal(result.ownerId, scope.ownerId);
  assert.equal(result.businessId, scope.businessId);
  assert.equal(result.branchId, scope.branchId);

  assert.equal(
    result.status,
    "NATIVE_SESSION_TEST_VERIFIED"
  );
});

test("Token never returned to caller", async () => {
  const result = await authority().confirm(login);

  assert.equal("sessionToken" in result, false);
  assert.equal("token" in result, false);

  assert.equal(
    JSON.stringify(result).includes(token),
    false
  );

  assert.match(result.binding, /^[a-f0-9]{64}$/);
});

test("Invalid session token rejected", async () => {
  const result = await authority().confirm({
    ...login,
    sessionToken: "invalid"
  });

  assert.equal(result.success, false);
});

test("Exact issued token sent for verification", async () => {
  let called = false;

  const auth = authority({
    verifySession: async value => {
      called = true;
      assert.equal(value, token);
      return verified;
    }
  });

  const result = await auth.confirm(login);

  assert.equal(called, true);
  assert.equal(result.success, true);
});

for (const field of [
  "ownerId",
  "businessId",
  "branchId"
]) {
  test("Different " + field + " rejected", async () => {
    let revoked = false;

    const auth = authority({
      verifySession: async () => ({
        ...verified,
        [field]:
          "44444444-4444-4444-8444-444444444444"
      }),

      revokeIssuedSession: async value => {
        assert.equal(value, token);
        revoked = true;
        return true;
      }
    });

    const result = await auth.confirm(login);

    assert.equal(result.success, false);
    assert.equal(revoked, true);

    assert.equal(
      result.status,
      "SESSION_VERIFICATION_FAILED"
    );
  });
}

test("Expired server session rejected", async () => {
  const auth = authority({
    verifySession: async () => ({
      ...verified,
      expiresAt: scope.databaseNow
    })
  });

  assert.equal(
    (await auth.confirm(login)).success,
    false
  );
});

test("Non-owner session rejected", async () => {
  const auth = authority({
    verifySession: async () => ({
      ...verified,
      role: "ADMIN"
    })
  });

  assert.equal(
    (await auth.confirm(login)).success,
    false
  );
});

test("Stale verification time rejected", async () => {
  const auth = authority({
    verifySession: async () => ({
      ...verified,
      databaseNow: "2026-01-01T09:00:00.000Z"
    })
  });

  assert.equal(
    (await auth.confirm(login)).success,
    false
  );
});

test("Verification failure revokes issued session", async () => {
  let revoked = false;

  const auth = authority({
    verifySession: async () => {
      throw Error("MOCK_NETWORK_FAILURE");
    },

    revokeIssuedSession: async () => {
      revoked = true;
      return true;
    }
  });

  const result = await auth.confirm(login);

  assert.equal(revoked, true);

  assert.equal(
    result.status,
    "SESSION_VERIFICATION_FAILED"
  );
});

test("Unconfirmed cleanup reported explicitly", async () => {
  const auth = authority({
    verifySession: async () => null,
    revokeIssuedSession: async () => false
  });

  const result = await auth.confirm(login);

  assert.equal(
    result.status,
    "SESSION_CLEANUP_REQUIRED"
  );
});

test("Cleanup exception handled safely", async () => {
  const auth = authority({
    verifySession: async () => null,

    revokeIssuedSession: async () => {
      throw Error("private-server-detail");
    }
  });

  const result = await auth.confirm(login);

  assert.equal(
    result.status,
    "SESSION_CLEANUP_REQUIRED"
  );

  assert.equal(
    JSON.stringify(result)
      .includes("private-server-detail"),
    false
  );
});

test("Invalid issued owner scope triggers cleanup", async () => {
  let revoked = false;

  const auth = authority({
    revokeIssuedSession: async () => {
      revoked = true;
      return true;
    }
  });

  const result = await auth.confirm({
    ...login,
    ownerId: "invalid"
  });

  assert.equal(result.success, false);
  assert.equal(revoked, true);
});

test("Valid session does not trigger cleanup", async () => {
  let revoked = false;

  const auth = authority({
    revokeIssuedSession: async () => {
      revoked = true;
      return true;
    }
  });

  const result = await auth.confirm(login);

  assert.equal(result.success, true);
  assert.equal(revoked, false);
});