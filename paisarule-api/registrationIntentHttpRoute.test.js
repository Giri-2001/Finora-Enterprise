"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

const {
  createRegistrationIntentHttpRoute
} = require("./registrationIntentHttpRoute");

function fixture() {
  const state = { calls: 0, last: null };

  const adapter = {
    async submit(request) {
      state.calls++;
      state.last = request;

      return {
        statusCode: 201,
        body: {
          success: true,
          status: "CREATED",
          registrationIntentId:
            "123e4567-e89b-42d3-a456-426614174000",
          email: request.body.email,
          bearerToken: "a".repeat(64),
          expiresInSeconds: 900
        }
      };
    }
  };

  return { adapter, state };
}

async function request(handler, {
  path = "/registration/intents",
  method = "POST",
  body = { email: "owner@gmail.com" },
  contentType = "application/json",
  headers = {}
} = {}) {
  const server = http.createServer((req, res) => {
    handler(req, res).catch(() => {
      res.statusCode = 503;
      res.end();
    });
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  try {
    const payload = JSON.stringify(body);

    return await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: "127.0.0.1",
        port: server.address().port,
        path,
        method,
        headers: {
          "Content-Type": contentType,
          ...headers
        },
        timeout: 3000
      }, res => {
        let text = "";

        res.on("data", chunk => {
          text += chunk.toString("utf8");
        });

        res.on("end", () => {
          try {
            resolve({
              status: res.statusCode,
              headers: res.headers,
              body: JSON.parse(text)
            });
          } catch (error) {
            reject(error);
          }
        });
      });

      req.on("error", reject);
      req.on("timeout", () => {
        req.destroy(new Error("HTTP_TIMEOUT"));
      });

      req.end(payload);
    });
  } finally {
    await new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
  }
}

test("01 valid HTTP request reaches adapter", async () => {
  const { adapter, state } = fixture();
  const route = createRegistrationIntentHttpRoute({ adapter });

  const result = await request(route.handle);

  assert.equal(result.status, 201);
  assert.equal(state.calls, 1);
  assert.equal(state.last.trustedIp, "127.0.0.1");
  assert.equal(state.last.body.email, "owner@gmail.com");
});

test("02 no-store headers on success", async () => {
  const { adapter } = fixture();
  const route = createRegistrationIntentHttpRoute({ adapter });
  const result = await request(route.handle);

  assert.match(result.headers["cache-control"], /no-store/);
  assert.equal(
    result.headers["x-content-type-options"],
    "nosniff"
  );
});

test("03 modified route denied", async () => {
  const { adapter, state } = fixture();
  const route = createRegistrationIntentHttpRoute({ adapter });

  const result = await request(route.handle, {
    path: "/registration/intents?admin=true"
  });

  assert.equal(result.status, 404);
  assert.equal(state.calls, 0);
});

test("04 wrong method denied", async () => {
  const { adapter, state } = fixture();
  const route = createRegistrationIntentHttpRoute({ adapter });

  const result = await request(route.handle, {
    method: "PUT"
  });

  assert.equal(result.status, 405);
  assert.equal(state.calls, 0);
});

test("05 oversized body denied", async () => {
  const { adapter, state } = fixture();
  const route = createRegistrationIntentHttpRoute({ adapter });

  const result = await request(route.handle, {
    body: {
      email: "owner@gmail.com",
      padding: "x".repeat(1100)
    }
  });

  assert.equal(result.status, 413);
  assert.equal(state.calls, 0);
});

test("06 invalid JSON content type denied", async () => {
  const { adapter, state } = fixture();
  const route = createRegistrationIntentHttpRoute({ adapter });

  const result = await request(route.handle, {
    contentType: "text/plain"
  });

  assert.equal(result.status, 400);
  assert.equal(state.calls, 0);
});

test("07 spoofed forwarded IP ignored", async () => {
  const { adapter, state } = fixture();
  const route = createRegistrationIntentHttpRoute({ adapter });

  const result = await request(route.handle, {
    headers: {
      "X-Forwarded-For": "8.8.8.8"
    }
  });

  assert.equal(result.status, 201);
  assert.equal(state.last.trustedIp, "127.0.0.1");
});

test("08 no adapter fails construction", () => {
  assert.throws(
    () => createRegistrationIntentHttpRoute({}),
    /INTENT_ADAPTER_REQUIRED/
  );
});

test("09 error response sanitized and no-store", async () => {
  const route = createRegistrationIntentHttpRoute({
    adapter: {
      async submit() {
        throw new Error("INTERNAL_DB_SECRET");
      }
    }
  });

  const result = await request(route.handle);

  assert.equal(result.status, 503);
  assert.equal(
    JSON.stringify(result.body).includes("INTERNAL_DB_SECRET"),
    false
  );
  assert.match(result.headers["cache-control"], /no-store/);
});