"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { PassThrough } = require("node:stream");

const {
  createOwnerPasswordSetupHttpRoute
} = require("./ownerPasswordSetupHttpRoute");

const {
  isAllowedOwnerSetupLocalOrigin
} = require("./ownerPasswordSetupLocalOrigin");

const {
  createOwnerPasswordSetupTokenRateLimiter
} = require("./ownerPasswordSetupTokenRateLimiter");

const TOKEN = "A".repeat(43);
const PASSWORD = "Owner#Secure2026";
const ORIGIN = "http://localhost:5173";

function factory(options = {}) {
  const calls = [];

  const allowToken =
    createOwnerPasswordSetupTokenRateLimiter({
      now: () => 1000
    });

  const handle = createOwnerPasswordSetupHttpRoute({
    enabled: true,
    activationReady: true,
    localDevelopment: true,
    allowedOrigin: ORIGIN,

    pool: {
      async connect() {
        throw new Error("MOCK_POOL_ONLY");
      }
    },

    async rateLimit(req) {
      calls.push("ip");

      if (!isAllowedOwnerSetupLocalOrigin(req)) {
        return false;
      }

      return true;
    },

    async tokenRateLimit(token) {
      calls.push("token");
      return allowToken(token);
    },

    async activate() {
      calls.push("activate");

      return {
        success: true,
        status: "OWNER_ACTIVATED"
      };
    }
  });

  return { handle, calls };
}

async function send(state, options = {}) {
  const req = new PassThrough();

  req.method = "POST";
  req.url = "/registration/owner/setup-password";

  req.socket = {
    remoteAddress: "127.0.0.1"
  };

  req.headers = {
    origin: options.origin === undefined
      ? ORIGIN
      : options.origin,
    host: "127.0.0.1:55439",
    "content-type": "application/json"
  };

  const result = {};

  const res = {
    writeHead(status, headers) {
      result.status = status;
      result.headers = headers;
    },
    end(body) {
      result.body = JSON.parse(body);
    }
  };

  req.end(JSON.stringify({
    token: options.token || TOKEN,
    password: PASSWORD,
    confirmPassword: PASSWORD
  }));

  await state.handle(req, res);
  return result;
}

test("01 localhost origin and token accepted", async () => {
  const state = factory();
  const result = await send(state);

  assert.equal(result.status, 200);

  assert.deepEqual(
    state.calls,
    ["ip", "token", "activate"]
  );
});

test("02 sixth token attempt blocked", async () => {
  const state = factory();

  for (let i = 0; i < 5; i++) {
    assert.equal(
      (await send(state)).status,
      200
    );
  }

  const sixth = await send(state);

  assert.equal(sixth.status, 429);
  assert.equal(
    state.calls.filter(x => x === "activate").length,
    5
  );
});

test("03 wrong origin prevents activation", async () => {
  const state = factory();

  const result = await send(state, {
    origin: "https://other.example"
  });

  assert.equal(result.status, 403);
  assert.deepEqual(state.calls, []);
});

test("04 local mode requires token limiter", () => {
  assert.throws(
    () => createOwnerPasswordSetupHttpRoute({
      enabled: true,
      activationReady: true,
      localDevelopment: true,
      allowedOrigin: ORIGIN,
      pool: { connect() {} },
      rateLimit: async () => true
    }),
    /OWNER_SETUP_ORIGIN_OR_LIMITER_INVALID/
  );
});

test("05 HTTPS mode rejects HTTP origin", () => {
  assert.throws(
    () => createOwnerPasswordSetupHttpRoute({
      enabled: false,
      activationReady: false,
      allowedOrigin: ORIGIN,
      pool: { connect() {} },
      rateLimit: async () => false
    }),
    /OWNER_SETUP_ORIGIN_OR_LIMITER_INVALID/
  );
});

test("06 local mode rejects external origin", () => {
  assert.throws(
    () => createOwnerPasswordSetupHttpRoute({
      enabled: true,
      activationReady: true,
      localDevelopment: true,
      allowedOrigin: "https://other.example",
      pool: { connect() {} },
      rateLimit: async () => true,
      tokenRateLimit: async () => true
    }),
    /OWNER_SETUP_ORIGIN_OR_LIMITER_INVALID/
  );
});