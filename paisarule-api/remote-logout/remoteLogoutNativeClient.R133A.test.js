"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  randomUUID,
  randomBytes
} = require("node:crypto");

const {
  createNativeOwnerHttpsClient
} = require(
  "../../paisarule-native/client/nativeOwnerHttpsClient.R133A.cjs"
);

function fixture(options = {}) {

  const calls = [];

  const sessionToken =
    randomBytes(32).toString("hex");

  const recoveryToken =
    randomBytes(32).toString("hex");

  const ownerId = randomUUID();
  const businessId = randomUUID();
  const branchId = randomUUID();
  const sessionId = randomUUID();

  const intentId = randomUUID();
  const challengeId = randomUUID();

  const start = Date.now();

  const time = offset =>
    new Date(start + offset).toISOString();

  let sent = false;
  let consumed = false;

  const client = createNativeOwnerHttpsClient({

    enabled: true,
    testOnly: true,

    async fetchImpl(input, init) {

      const url = new URL(input);

      assert.equal(
        url.origin,
        "https://native-api.paisarule.com"
      );

      const route = url.pathname.replace(
        "/native/v1",
        ""
      );

      calls.push(route);

      const data = init.body
        ? JSON.parse(init.body)
        : null;

      if (route === "/owner/auth/login") {

        return Response.json({

          success: false,
          status: "ALREADY_LOGGED_IN",
          recoveryAvailable: true,

          intentId,
          recoveryToken,

          maskedEmail: "durxxx171@gmail.com",

          recoveryExpiresAt: time(600000),

          device: {
            deviceName: "Test Laptop",
            platform: "WINDOWS_EXE"
          }

        }, { status: 409 });
      }

      if (
        route ===
          "/owner/auth/remote-logout/send"
      ) {

        assert.deepEqual(data, {
          intentId,
          recoveryToken
        });

        sent = true;

        return Response.json({

          success: true,
          status: "OTP_SENT",
          challengeId,

          expiresAt: time(300000),
          resendAfter: time(60000),

          email: "private@gmail.com",
          code: "012345"
        });
      }

      if (
        route ===
          "/owner/auth/remote-logout/verify"
      ) {

        assert.deepEqual(
          Object.keys(data).sort(),
          [
            "challengeId",
            "code",
            "intentId",
            "recoveryToken"
          ]
        );

        assert.equal(data.intentId, intentId);

        assert.equal(
          data.recoveryToken,
          recoveryToken
        );

        assert.equal(
          data.challengeId,
          challengeId
        );

        if (
          !sent ||
          consumed ||
          data.code !== "012345"
        ) {

          return Response.json({

            success: false,
            status: "OTP_INVALID"

          }, { status: 409 });
        }

        consumed = true;

        return Response.json({

          success: true,
          status: "OWNER_LOGGED_IN",
          role: "OWNER",

          previousSessionRevoked: true,

          ownerId,
          businessId,
          branchId,
          sessionId,

          sessionToken,
          username: "testowner",

          expiresAt: time(3600000),

          ...options.replacement
        });
      }

      if (route === "/owner/auth/session") {

        assert.equal(

          new Headers(init.headers)
            .get("authorization"),

          "Bearer " + sessionToken
        );

        return Response.json({

          success: true,
          status: "OWNER_SESSION_VALID",
          role: "OWNER",

          ownerId,
          businessId,
          branchId,

          username: "testowner",
          ownerName: "Test Owner",
          businessName: "Test Business",
          branchName: "Test Branch",

          loginAt: time(-1000),
          databaseNow: time(0),
          expiresAt: time(3600000),

          ...options.session
        });
      }

      if (
        route === "/owner/auth/session/logout"
      ) {

        assert.equal(

          new Headers(init.headers)
            .get("authorization"),

          "Bearer " + sessionToken
        );

        return Response.json({

          success: true,
          status: "OWNER_LOGGED_OUT"
        });
      }

      throw Error("UNEXPECTED_TEST_ROUTE");
    }
  });

  const login = () => client.login({

    username: "testowner",
    password: "synthetic-password"
  });

  function assertPrivate(result) {

    const json = JSON.stringify(result);

    assert.equal(
      json.includes(sessionToken),
      false
    );

    assert.equal(
      json.includes(recoveryToken),
      false
    );
  }

  return {
    client,
    login,
    calls,
    assertPrivate
  };
}

test("Login conflict keeps recovery token private", async () => {

  const f = fixture();

  const result = await f.login();

  assert.equal(
    result.recoveryAvailable,
    true
  );

  assert.equal(
    result.maskedEmail,
    "durxxx171@gmail.com"
  );

  f.assertPrivate(result);

  assert.deepEqual(
    f.calls,
    ["/owner/auth/login"]
  );
});

test("OTP send exposes no email or challenge credentials", async () => {

  const f = fixture();

  await f.login();

  const result =
    await f.client.sendRemoteLogoutOtp();

  assert.equal(result.success, true);
  assert.equal(result.status, "OTP_SENT");

  assert.equal(
    Object.hasOwn(result, "email"),
    false
  );

  assert.equal(
    Object.hasOwn(result, "challengeId"),
    false
  );

  f.assertPrivate(result);
});

test("Wrong OTP cannot establish private session", async () => {

  const f = fixture();

  await f.login();
  await f.client.sendRemoteLogoutOtp();

  const result =
    await f.client.verifyRemoteLogoutOtp(
      "999999"
    );

  assert.equal(result.success, false);
  assert.equal(result.status, "OTP_INVALID");

  f.assertPrivate(result);

  assert.equal(

    f.calls.includes("/owner/auth/session"),

    false
  );
});

test("Correct OTP establishes authoritative private vault", async () => {

  const f = fixture();

  await f.login();
  await f.client.sendRemoteLogoutOtp();

  const result =
    await f.client.verifyRemoteLogoutOtp(
      "012345"
    );

  assert.equal(
    result.success,
    true,
    result.status
  );

  assert.equal(
    result.previousSessionRevoked,
    true
  );

  assert.equal(
    result.ownerName,
    "Test Owner"
  );

  assert.equal(
    result.businessName,
    "Test Business"
  );

  assert.match(
    result.binding,
    /^[a-f0-9]{64}$/
  );

  f.assertPrivate(result);

  assert.deepEqual(f.calls, [

    "/owner/auth/login",
    "/owner/auth/remote-logout/send",
    "/owner/auth/remote-logout/verify",
    "/owner/auth/session"
  ]);

  const session =
    await f.client.verifySession();

  assert.equal(session.success, true);

  f.assertPrivate(session);
});

test("Mismatched branch rejects replacement session", async () => {

  const f = fixture({

    session: {
      branchId: randomUUID()
    }
  });

  await f.login();
  await f.client.sendRemoteLogoutOtp();

  const result =
    await f.client.verifyRemoteLogoutOtp(
      "012345"
    );

  assert.equal(result.success, false);

  assert.equal(
    result.status,
    "SESSION_VERIFICATION_FAILED"
  );

  assert.ok(

    f.calls.includes(
      "/owner/auth/session/logout"
    )
  );

  f.assertPrivate(result);
});

test("Unconfirmed revocation never establishes vault", async () => {

  const f = fixture({

    replacement: {
      previousSessionRevoked: false
    }
  });

  await f.login();
  await f.client.sendRemoteLogoutOtp();

  const result =
    await f.client.verifyRemoteLogoutOtp(
      "012345"
    );

  assert.equal(result.success, false);

  assert.equal(
    f.calls.includes("/owner/auth/session"),
    false
  );

  f.assertPrivate(result);
});

test("Recovery cancellation removes private intent", async () => {

  const f = fixture();

  await f.login();

  const cancelled =
    f.client.cancelRemoteLogout();

  assert.equal(cancelled.success, true);

  const result =
    await f.client.sendRemoteLogoutOtp();

  assert.equal(result.success, false);

  assert.deepEqual(
    f.calls,
    ["/owner/auth/login"]
  );
});

test("Malformed OTP rejected without network request", async () => {

  const f = fixture();

  await f.login();
  await f.client.sendRemoteLogoutOtp();

  const count = f.calls.length;

  for (const code of [
    123456,
    "12345",
    "1234567",
    "abc123"
  ]) {

    const result =
      await f.client.verifyRemoteLogoutOtp(code);

    assert.equal(
      result.status,
      "INVALID_OTP_FORMAT"
    );
  }

  assert.equal(f.calls.length, count);
});

test("Concurrent OTP verification cannot duplicate handoff", async () => {

  const f = fixture();

  await f.login();
  await f.client.sendRemoteLogoutOtp();

  const results = await Promise.all([

    f.client.verifyRemoteLogoutOtp("012345"),

    f.client.verifyRemoteLogoutOtp("012345")
  ]);

  assert.equal(

    results.filter(
      result => result.success === true
    ).length,

    1
  );

  assert.equal(

    results.filter(
      result =>
        result.status === "REQUEST_IN_PROGRESS"
    ).length,

    1
  );

  assert.equal(

    f.calls.filter(
      route =>
        route ===
          "/owner/auth/remote-logout/verify"
    ).length,

    1
  );
});

test("Existing active private session blocks new recovery", async () => {

  const f = fixture();

  await f.login();
  await f.client.sendRemoteLogoutOtp();

  const result =
    await f.client.verifyRemoteLogoutOtp(
      "012345"
    );

  assert.equal(
    result.success,
    true,
    result.status
  );

  const count = f.calls.length;

  const recovery =
    await f.client.sendRemoteLogoutOtp();

  assert.equal(recovery.success, false);

  assert.equal(f.calls.length, count);
});

test("Consumed local recovery cannot replay OTP", async () => {

  const f = fixture();

  await f.login();
  await f.client.sendRemoteLogoutOtp();

  const result =
    await f.client.verifyRemoteLogoutOtp(
      "012345"
    );

  assert.equal(
    result.success,
    true,
    result.status
  );

  const count = f.calls.length;

  const replay =
    await f.client.verifyRemoteLogoutOtp(
      "012345"
    );

  assert.equal(replay.success, false);
  assert.equal(f.calls.length, count);
});

test("Replacement session supports explicit logout", async () => {

  const f = fixture();

  await f.login();
  await f.client.sendRemoteLogoutOtp();

  const result =
    await f.client.verifyRemoteLogoutOtp(
      "012345"
    );

  assert.equal(
    result.success,
    true,
    result.status
  );

  const logout =
    await f.client.logout();

  assert.equal(logout.success, true);

  assert.equal(
    logout.status,
    "OWNER_LOGGED_OUT"
  );

  const session =
    await f.client.verifySession();

  assert.equal(
    session.status,
    "SESSION_REQUIRED"
  );
});

test("Expired authoritative session cannot enter vault", async () => {

  const f = fixture({

    session: {

      expiresAt:
        new Date(Date.now()-60000)
          .toISOString()
    }
  });

  await f.login();
  await f.client.sendRemoteLogoutOtp();

  const result =
    await f.client.verifyRemoteLogoutOtp("012345");

  assert.equal(result.success,false);

  assert.equal(
    result.status,
    "SESSION_VERIFICATION_FAILED"
  );

  assert.ok(
    f.calls.includes("/owner/auth/session/logout")
  );

  f.assertPrivate(result);
});

test("Future authoritative login time cannot enter vault", async () => {

  const f = fixture({

    session: {

      loginAt:
        new Date(Date.now()+60000)
          .toISOString()
    }
  });

  await f.login();
  await f.client.sendRemoteLogoutOtp();

  const result =
    await f.client.verifyRemoteLogoutOtp("012345");

  assert.equal(result.success,false);

  assert.equal(
    result.status,
    "SESSION_VERIFICATION_FAILED"
  );

  f.assertPrivate(result);
});

test("Missing database clock cannot authorize replacement", async () => {

  const f = fixture({

    session: {
      databaseNow: undefined
    }
  });

  await f.login();
  await f.client.sendRemoteLogoutOtp();

  const result =
    await f.client.verifyRemoteLogoutOtp("012345");

  assert.equal(result.success,false);

  assert.equal(
    result.status,
    "SESSION_VERIFICATION_FAILED"
  );

  f.assertPrivate(result);
});

test("Extended replacement expiry cannot enter vault", async () => {

  const f = fixture({

    session: {

      expiresAt:
        new Date(Date.now()+7200000)
          .toISOString()
    }
  });

  await f.login();
  await f.client.sendRemoteLogoutOtp();

  const result =
    await f.client.verifyRemoteLogoutOtp("012345");

  assert.equal(result.success,false);

  assert.equal(
    result.status,
    "SESSION_VERIFICATION_FAILED"
  );

  f.assertPrivate(result);
});