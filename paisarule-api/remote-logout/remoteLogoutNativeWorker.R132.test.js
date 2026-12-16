"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  randomUUID,
  randomBytes
} = require("node:crypto");

const BASE =
  "https://native-api.paisarule.com/native/v1";

const LOGIN = "/owner/auth/login";
const SESSION = "/owner/auth/session";
const SEND = "/owner/auth/remote-logout/send";
const VERIFY = "/owner/auth/remote-logout/verify";
const EVENTS = "/owner/auth/session/events";

const token = () =>
  randomBytes(32).toString("hex");

const ownerId = randomUUID();
const businessId = randomUUID();
const branchId = randomUUID();
const sessionId = randomUUID();

const recoveryToken = token();
const replacementToken = token();

const intentId = randomUUID();
const challengeId = randomUUID();

const intent = {
  intentId,
  recoveryToken
};

const env = {
  PAISARULE_NATIVE_ENABLED: "1",

  PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX:
    token(),

  PAISARULE_REMOTE_LOGOUT_GATEWAY_SECRET_HEX:
    token(),

  PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED:
    "1"
};

const future = ms =>
  new Date(Date.now() + ms).toISOString();

let calls = [];
let mode = "CONFLICT";

const originalFetch = globalThis.fetch;

globalThis.fetch = async (input, init) => {

  const url = new URL(input);

  assert.equal(
    url.origin,
    "https://api.paisarule.com"
  );

  const route = url.pathname;

  calls.push(route);

  const headers = new Headers(init.headers);

  assert.equal(headers.has("cookie"), false);

  if (route === LOGIN) {

    if (mode === "NORMAL_LOGIN") {

      return Response.json({

        success: true,
        status: "OWNER_LOGGED_IN",
        role: "OWNER",

        ownerId,
        businessId,
        branchId,
        sessionId,

        username: "testowner",
        sessionToken: replacementToken,

        expiresAt: future(3600000)
      });
    }

    return Response.json({

      success: false,
      status: "ALREADY_LOGGED_IN",
      recoveryAvailable: true,

      ...intent,

      maskedEmail: "durxxx171@gmail.com",

      recoveryExpiresAt: future(600000),

      email: "private@gmail.com",

      device: {
        deviceName: "Test Laptop",
        platform: "WINDOWS_EXE"
      }

    }, { status: 409 });
  }

  if (route === SESSION) {

    assert.equal(
      headers.get("authorization"),
      "Bearer " + replacementToken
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

      loginAt: future(-1000),
      databaseNow: future(0),
      expiresAt: future(3600000)
    });
  }

  if (route === EVENTS) {

    assert.equal(init.method, "GET");

    assert.equal(
      headers.get("authorization"),
      "Bearer " + replacementToken
    );

    assert.equal(
      headers.get("accept"),
      "text/event-stream"
    );

    return new Response(

      "event: session-ready\n" +
      'data: {"type":"SESSION_STREAM_READY"}\n\n',

      {
        headers: {
          "Content-Type": "text/event-stream"
        }
      }
    );
  }

  const data = JSON.parse(
    new TextDecoder().decode(init.body)
  );

  assert.equal(data.intentId, intentId);
  assert.equal(data.recoveryToken, recoveryToken);

  if (route === SEND) {

    return Response.json({

      success: true,
      status: "OTP_SENT",

      challengeId,

      expiresAt: future(300000),
      resendAfter: future(60000),

      email: "private@gmail.com",
      code: "012345"
    });
  }

  if (route === VERIFY) {

    assert.equal(data.challengeId, challengeId);

    if (data.code !== "012345") {

      return Response.json({

        success: false,
        status: "OTP_INVALID"

      }, { status: 409 });
    }

    return Response.json({

      success: true,
      status: "OWNER_LOGGED_IN",
      previousSessionRevoked: true,
      role: "OWNER",

      ownerId,
      businessId,
      branchId,
      sessionId,

      username: "testowner",

      sessionToken: replacementToken,

      expiresAt: future(3600000)
    });
  }

  throw Error("UNEXPECTED_TEST_ROUTE");
};

let worker;

test.before(async () => {

  worker = (

    await import(
      "../../paisarule-native/worker/worker.production.R132.mjs"
    )

  ).default;
});

test.after(() => {

  globalThis.fetch = originalFetch;
});

function reset() {

  calls = [];
  mode = "CONFLICT";
}

function request(
  path,
  {
    method = "POST",
    data,
    headers = {},
    trusted = true,
    environment = env
  } = {}
) {

  const req = new Request(BASE + path, {

    method,

    headers: {

      "CF-Connecting-IP": "192.0.2.132",

      ...(data === undefined
        ? {}
        : {
            "Content-Type": "application/json"
          }),

      ...headers
    },

    body: data === undefined
      ? undefined
      : JSON.stringify(data)
  });

  if (trusted) {

    Object.defineProperty(req, "cf", {

      value: { colo: "BOM" }
    });
  }

  return worker.fetch(req, environment);
}

function login(environment = env) {

  return request(LOGIN, {

    data: {
      username: "testowner",
      password: "synthetic-password"
    },

    environment
  });
}

test("Native Worker forwards registered Gmail conflict", async () => {

  reset();

  const response = await login();

  assert.equal(response.status, 409);

  const data = await response.json();

  assert.equal(data.recoveryAvailable, true);

  assert.equal(
    data.maskedEmail,
    "durxxx171@gmail.com"
  );

  assert.equal(
    data.recoveryToken,
    recoveryToken
  );

  assert.equal(
    Object.hasOwn(data, "email"),
    false
  );
});

test("Disabled recovery keeps legacy conflict", async () => {

  reset();

  const response = await login({

    ...env,

    PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED:
      "0"
  });

  assert.equal(response.status, 409);

  assert.equal(

    Object.hasOwn(
      await response.json(),
      "recoveryToken"
    ),

    false
  );
});

test("Normal Native Login remains compatible", async () => {

  reset();

  mode = "NORMAL_LOGIN";

  const response = await login();

  assert.equal(response.status, 200);

  const data = await response.json();

  assert.equal(data.success, true);

  assert.equal(
    data.sessionToken,
    replacementToken
  );

  assert.equal(data.ownerName, "Test Owner");

  assert.deepEqual(
    calls,
    [LOGIN, SESSION]
  );
});

test("Native OTP send excludes private Gmail and code", async () => {

  reset();

  const response = await request(SEND, {
    data: intent
  });

  assert.equal(response.status, 200);

  const data = await response.json();

  assert.equal(data.status, "OTP_SENT");

  assert.equal(
    Object.hasOwn(data, "email"),
    false
  );

  assert.equal(
    Object.hasOwn(data, "code"),
    false
  );
});

test("Native wrong OTP exposes no token", async () => {

  reset();

  const response = await request(VERIFY, {

    data: {
      ...intent,
      challengeId,
      code: "999999"
    }
  });

  assert.equal(response.status, 409);

  const data = await response.json();

  assert.equal(data.status, "OTP_INVALID");

  assert.equal(
    Object.hasOwn(data, "sessionToken"),
    false
  );
});

test("Native Verify returns privileged replacement", async () => {

  reset();

  const response = await request(VERIFY, {

    data: {
      ...intent,
      challengeId,
      code: "012345"
    }
  });

  assert.equal(response.status, 200);

  const data = await response.json();

  assert.equal(
    data.previousSessionRevoked,
    true
  );

  assert.equal(
    data.sessionToken,
    replacementToken
  );

  assert.equal(data.ownerId, ownerId);
  assert.equal(data.businessId, businessId);
  assert.equal(data.branchId, branchId);

  assert.equal(
    response.headers.get("set-cookie"),
    null
  );

  assert.equal(
    response.headers.get("cache-control"),
    "no-store"
  );
});

test("Native SSE forwards authenticated stream", async () => {

  reset();

  const response = await request(EVENTS, {

    method: "GET",

    headers: {

      Accept: "text/event-stream",

      Authorization:
        "Bearer " + replacementToken
    }
  });

  assert.equal(response.status, 200);

  assert.equal(
    response.headers.get("content-type"),
    "text/event-stream"
  );

  assert.ok(

    (await response.text()).includes(
      "SESSION_STREAM_READY"
    )
  );
});

test("Disabled recovery blocks all new routes", async () => {

  reset();

  for (const path of [SEND, VERIFY, EVENTS]) {

    const response = await request(path, {

      method: path === EVENTS
        ? "GET"
        : "POST",

      environment: {

        ...env,

        PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED:
          "0"
      }
    });

    assert.equal(response.status, 404);
  }

  assert.equal(calls.length, 0);
});

test("Missing recovery secret disables new routes", async () => {

  reset();

  const response = await request(SEND, {

    data: intent,

    environment: {

      ...env,

      PAISARULE_REMOTE_LOGOUT_GATEWAY_SECRET_HEX:
        undefined
    }
  });

  assert.equal(response.status, 404);
  assert.equal(calls.length, 0);
});

test("Identical signing secrets disable recovery", async () => {

  reset();

  const response = await request(SEND, {

    data: intent,

    environment: {

      ...env,

      PAISARULE_REMOTE_LOGOUT_GATEWAY_SECRET_HEX:
        env.PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX
    }
  });

  assert.equal(response.status, 404);
  assert.equal(calls.length, 0);
});

test("Untrusted edge cannot reach recovery", async () => {

  reset();

  const response = await request(SEND, {

    data: intent,
    trusted: false
  });

  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test("Browser origin cannot use native recovery", async () => {

  reset();

  const response = await request(SEND, {

    data: intent,

    headers: {

      Origin: "https://paisarule.com"
    }
  });

  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test("Caller supplied recipient is blocked", async () => {

  reset();

  const response = await request(SEND, {

    data: {

      ...intent,

      email: "another@gmail.com"
    }
  });

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("Oversized recovery body is blocked", async () => {

  reset();

  const response = await request(SEND, {

    data: {

      ...intent,

      extra: "x".repeat(2048)
    }
  });

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("OTP route rejects caller bearer", async () => {

  reset();

  const response = await request(SEND, {

    data: intent,

    headers: {

      Authorization:
        "Bearer " + replacementToken
    }
  });

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("SSE without bearer is denied", async () => {

  reset();

  const response = await request(EVENTS, {

    method: "GET",

    headers: {

      Accept: "text/event-stream"
    }
  });

  assert.equal(response.status, 401);
  assert.equal(calls.length, 0);
});

test("Recovery route rejects wrong method", async () => {

  reset();

  const response = await request(SEND, {

    method: "GET"
  });

  assert.equal(response.status, 405);
  assert.equal(calls.length, 0);
});

test("Existing health endpoint remains compatible", async () => {

  reset();

  const response = await request("/health", {

    method: "GET"
  });

  assert.equal(response.status, 200);

  const data = await response.json();

  assert.equal(
    data.authenticationConfigured,
    true
  );

  assert.equal(data.upstreamVerified, false);
  assert.equal(calls.length, 0);
});