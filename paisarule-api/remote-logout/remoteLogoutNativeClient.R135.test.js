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
  "../../paisarule-native/client/nativeOwnerHttpsClient.R134.cjs"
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

        if (options.authority === "INVALID") {

          return Response.json({

            success: false,
            status: "SESSION_INVALID",
            error: "SESSION_INVALID"

          }, { status: 401 });
        }

        if (options.authority === "UNAVAILABLE") {

          return Response.json({

            success: false,
            status: "SESSION_UNAVAILABLE"

          }, { status: 503 });
        }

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

const eventDelay = ms =>
  new Promise(resolve => setTimeout(resolve, ms));

async function eventUntil(predicate) {

  const deadline = Date.now() + 3000;

  while (!predicate()) {

    if (Date.now() >= deadline) {

      throw Error("INTEGRATION_EVENT_TIMEOUT");
    }

    await eventDelay(5);
  }
}

function eventFixture(options = {}) {

  const originalFetch = globalThis.fetch;

  let controller = null;

  let connections = 0;

  let receivedAuthorization = false;

  const revoked = [];

  const unavailable = [];

  const f = fixture(options);

  globalThis.fetch = async (input, init) => {

    assert.equal(

      String(input),

      "https://native-api.paisarule.com/native/v1/owner/auth/session/events"
    );

    assert.equal(init.method, "GET");

    assert.equal(init.redirect, "error");

    assert.equal(

      new Headers(init.headers)
        .get("accept"),

      "text/event-stream"
    );

    assert.match(

      new Headers(init.headers)
        .get("authorization") || "",

      /^Bearer [a-f0-9]{64}$/
    );

    receivedAuthorization = true;

    connections++;

    return new Response(

      new ReadableStream({

        start(output) {

          controller = output;

          init.signal.addEventListener(

            "abort",

            () => {

              try {
                output.close();
              } catch {}

            },

            { once: true }
          );

          output.enqueue(

            new TextEncoder().encode(

              "event: session-ready\n" +

              '{"unused":false}\n'.replace(
                '{"unused":false}',
                'data: {"type":"SESSION_STREAM_READY"}'
              ) +

              "\n"
            )
          );
        }
      }),

      {

        headers: {

          "Content-Type": "text/event-stream"
        }
      }
    );
  };

  async function establish() {

    const conflict = await f.login();

    assert.equal(
      conflict.recoveryAvailable,
      true
    );

    const sent =
      await f.client.sendRemoteLogoutOtp();

    assert.equal(sent.success, true);

    const result =
      await f.client.verifyRemoteLogoutOtp(
        "012345"
      );

    assert.equal(
      result.success,
      true,
      result.status
    );

    f.assertPrivate(result);

    return result;
  }

  function start() {

    return f.client.startSessionEvents({

      onRevoked(event) {

        revoked.push(event);
      },

      onUnavailable(event) {

        unavailable.push(event);
      }
    });
  }

  function emitRevocation() {

    controller.enqueue(

      new TextEncoder().encode(

        "event: session-revoked\n" +

        'data: {"type":"SESSION_REVOKED","reason":"VERIFIED_REMOTE_LOGOUT"}\n\n'
      )
    );
  }

  function cleanup() {

    f.client.stopSessionEvents();

    globalThis.fetch = originalFetch;
  }

  return {

    ...f,

    establish,

    start,

    emitRevocation,

    cleanup,

    revoked,

    unavailable,

    connections: () => connections,

    authorized: () =>
      receivedAuthorization,

    disconnect() {
      controller.close();
    },

    heartbeat() {

      controller.enqueue(

        new TextEncoder().encode(
          ": heartbeat\n\n"
        )
      );
    }
  };
}

test("No private session means no authenticated SSE", async () => {

  const f = eventFixture();

  try {

    const result = f.start();

    assert.equal(result.success, false);

    assert.equal(f.connections(), 0);

  } finally {

    f.cleanup();
  }
});

test("Actual private client establishes authenticated SSE", async () => {

  const f = eventFixture();

  try {

    await f.establish();

    const result = f.start();

    assert.equal(result.success, true);

    await eventUntil(
      () => f.connections() === 1
    );

    assert.equal(f.authorized(), true);

    f.assertPrivate(result);

  } finally {

    f.cleanup();
  }
});

test("Confirmed revocation clears actual private client vault", async () => {

  const options = {};

  const f = eventFixture(options);

  try {

    const session = await f.establish();

    f.start();

    await eventUntil(
      () => f.connections() === 1
    );

    options.authority = "INVALID";

    const started = Date.now();

    f.emitRevocation();

    await eventUntil(
      () => f.revoked.length === 1
    );

    const elapsed = Date.now() - started;

    assert.equal(

      f.revoked[0].status,

      "SESSION_REVOKED"
    );

    assert.equal(

      f.revoked[0].binding,

      session.binding
    );

    f.assertPrivate(f.revoked[0]);

    const count = f.calls.length;

    const result =
      await f.client.verifySession();

    assert.equal(result.success, false);

    assert.equal(

      result.status,

      "SESSION_REQUIRED"
    );

    assert.equal(f.calls.length, count);

    console.log(

      "LOCAL_SIMULATED_CLIENT_REVOCATION_MS=" +
      elapsed
    );

  } finally {

    f.cleanup();
  }
});

test("False SSE hint cannot remove valid private session", async () => {

  const f = eventFixture();

  try {

    await f.establish();

    f.start();

    await eventUntil(
      () => f.connections() === 1
    );

    const count = f.calls.length;

    f.emitRevocation();

    await eventUntil(
      () => f.calls.length > count
    );

    await eventDelay(30);

    assert.equal(f.revoked.length, 0);

    const result =
      await f.client.verifySession();

    assert.equal(result.success, true);

    f.assertPrivate(result);

  } finally {

    f.cleanup();
  }
});

test("Unavailable authority cannot falsely confirm logout", async () => {

  const options = {};

  const f = eventFixture(options);

  try {

    await f.establish();

    f.start();

    await eventUntil(
      () => f.connections() === 1
    );

    options.authority = "UNAVAILABLE";

    f.emitRevocation();

    await eventUntil(
      () => f.unavailable.length >= 1
    );

    assert.equal(f.revoked.length, 0);

    assert.equal(

      f.unavailable[0].status,

      "SESSION_REVALIDATION_REQUIRED"
    );

    f.assertPrivate(f.unavailable[0]);

  } finally {

    f.cleanup();
  }
});

test("Actual client discovers missed revocation on reconnect", async () => {

  const options = {};

  const f = eventFixture(options);

  try {

    await f.establish();

    f.start();

    await eventUntil(
      () => f.connections() === 1
    );

    options.authority = "INVALID";

    f.disconnect();

    await eventUntil(
      () => f.revoked.length === 1
    );

    const result =
      await f.client.verifySession();

    assert.equal(

      result.status,

      "SESSION_REQUIRED"
    );

  } finally {

    f.cleanup();
  }
});

test("Actual client heartbeat never renews owner session", async () => {

  const f = eventFixture();

  try {

    await f.establish();

    f.start();

    await eventUntil(
      () => f.connections() === 1
    );

    const count = f.calls.length;

    for (let index = 0; index < 5; index++) {

      f.heartbeat();
    }

    await eventDelay(50);

    assert.equal(f.calls.length, count);

    assert.equal(f.revoked.length, 0);

  } finally {

    f.cleanup();
  }
});

test("Explicit logout stops actual private SSE client", async () => {

  const f = eventFixture();

  try {

    await f.establish();

    f.start();

    await eventUntil(
      () => f.connections() === 1
    );

    const result =
      await f.client.logout();

    assert.equal(result.success, true);

    await eventDelay(1200);

    assert.equal(f.connections(), 1);

    assert.equal(f.revoked.length, 0);

    const session =
      await f.client.verifySession();

    assert.equal(

      session.status,

      "SESSION_REQUIRED"
    );

  } finally {

    f.cleanup();
  }
});
