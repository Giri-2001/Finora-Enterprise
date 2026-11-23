"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { PassThrough } = require("node:stream");

const {
  createOwnerPasswordSetupLocalGateway
} = require("./ownerPasswordSetupLocalGateway");

const TOKEN = "A".repeat(43);
const PASSWORD = "Owner#Secure2026";
const PATH = "/registration/owner/setup-password";

function fixture(options = {}) {
  let activations = 0;

  const gateway = createOwnerPasswordSetupLocalGateway({
    enabled: options.enabled === true,
    activationReady: options.ready === true,
    now: () => 1000,

    pool: {
      async connect() {
        throw new Error("MOCK_DATABASE_ONLY");
      }
    },

    async activate() {
      activations += 1;
      return {
        success: true,
        status: "OWNER_ACTIVATED"
      };
    }
  });

  return {
    gateway,
    activations: () => activations
  };
}

async function request(state, options = {}) {
  const req = new PassThrough();

  req.url = options.path || PATH;
  req.method = options.method || "POST";

  req.socket = {
    remoteAddress:
      options.peer || "127.0.0.1"
  };

  req.headers = {
    host:
      options.host || "127.0.0.1:55439",
    origin:
      options.origin || "http://localhost:5173",
    "content-type": "application/json",
    "access-control-request-method":
      options.preflightMethod || "POST",
    "access-control-request-headers":
      options.preflightHeaders || "content-type"
  };

  const result = {
    status: null,
    headers: {},
    body: null
  };

  const res = {
    setHeader(name, value) {
      result.headers[name] = value;
    },

    writeHead(status, headers = {}) {
      result.status = status;
      Object.assign(result.headers, headers);
    },

    end(body) {
      if (body) {
        result.body = JSON.parse(body);
      }
    }
  };

  req.end(JSON.stringify({
    token: TOKEN,
    password: PASSWORD,
    confirmPassword: PASSWORD
  }));

  await state.gateway(req, res);

  return result;
}

test("01 disabled by default", async () => {
  const state = fixture();
  const result = await request(state);

  assert.equal(result.status, 503);
  assert.equal(state.activations(), 0);
});

test("02 activation readiness mandatory", async () => {
  const state = fixture({ enabled: true });
  const result = await request(state);

  assert.equal(result.status, 503);
  assert.equal(state.activations(), 0);
});

test("03 localhost POST reaches mock activation", async () => {
  const state = fixture({
    enabled: true,
    ready: true
  });

  const result = await request(state);

  assert.equal(result.status, 200);
  assert.equal(state.activations(), 1);
  assert.equal(
    result.headers["Access-Control-Allow-Origin"],
    "http://localhost:5173"
  );
});

test("04 numeric localhost origin supported", async () => {
  const state = fixture({
    enabled: true,
    ready: true
  });

  const result = await request(state, {
    origin: "http://127.0.0.1:5173"
  });

  assert.equal(result.status, 200);
  assert.equal(state.activations(), 1);
});

test("05 valid CORS preflight returns 204", async () => {
  const state = fixture({
    enabled: true,
    ready: true
  });

  const result = await request(state, {
    method: "OPTIONS"
  });

  assert.equal(result.status, 204);
  assert.equal(state.activations(), 0);
  assert.equal(
    result.headers["Access-Control-Allow-Headers"],
    "content-type"
  );
});

test("06 invalid preflight header rejected", async () => {
  const state = fixture({
    enabled: true,
    ready: true
  });

  const result = await request(state, {
    method: "OPTIONS",
    preflightHeaders: "authorization"
  });

  assert.equal(result.status, 403);
  assert.equal(state.activations(), 0);
});

test("07 malicious origin rejected", async () => {
  const state = fixture({
    enabled: true,
    ready: true
  });

  const result = await request(state, {
    origin: "https://attacker.example"
  });

  assert.equal(result.status, 403);
  assert.equal(state.activations(), 0);
});

test("08 non-loopback peer rejected", async () => {
  const state = fixture({
    enabled: true,
    ready: true
  });

  const result = await request(state, {
    peer: "192.168.1.10"
  });

  assert.equal(result.status, 403);
  assert.equal(state.activations(), 0);
});

test("09 wrong API Host rejected", async () => {
  const state = fixture({
    enabled: true,
    ready: true
  });

  const result = await request(state, {
    host: "127.0.0.1:55440"
  });

  assert.equal(result.status, 403);
  assert.equal(state.activations(), 0);
});

test("10 token in URL query rejected", async () => {
  const state = fixture({
    enabled: true,
    ready: true
  });

  const result = await request(state, {
    path: PATH + "?token=" + TOKEN
  });

  assert.equal(result.status, 404);
  assert.equal(state.activations(), 0);
});

test("11 five POST attempts only", async () => {
  const state = fixture({
    enabled: true,
    ready: true
  });

  for (let i = 0; i < 5; i++) {
    const result = await request(state);
    assert.equal(result.status, 200);
  }

  const sixth = await request(state);

  assert.equal(sixth.status, 429);
  assert.equal(state.activations(), 5);
});

test("12 preflight does not consume attempt budget", async () => {
  const state = fixture({
    enabled: true,
    ready: true
  });

  for (let i = 0; i < 10; i++) {
    const result = await request(state, {
      method: "OPTIONS"
    });
    assert.equal(result.status, 204);
  }

  const post = await request(state);

  assert.equal(post.status, 200);
  assert.equal(state.activations(), 1);
});