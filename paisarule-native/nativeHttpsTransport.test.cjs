"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createNativeHttpsTransport
} = require("./nativeHttpsTransport.cjs");

function response(data, status = 200) {
  return new Response(
    JSON.stringify(data),
    {
      status,
      headers: {
        "Content-Type": "application/json"
      }
    }
  );
}

test("Valid HTTPS response accepted", async () => {
  const transport = createNativeHttpsTransport({
    fetchImpl: async () => response({ ok: true })
  });

  const result = await transport.checkDatabaseHealth();

  assert.equal(result.success, true);
  assert.equal(
    result.status,
    "HEALTH_ENDPOINT_REACHABLE"
  );
});

test("Exact Cloud endpoint enforced", async () => {
  const transport = createNativeHttpsTransport({
    fetchImpl: async (url, options) => {
      assert.equal(
        url,
        "https://api.paisarule.com/db-health"
      );

      assert.equal(options.method, "GET");
      assert.equal(options.redirect, "error");
      assert.equal(options.credentials, "omit");
      assert.equal("Origin" in options.headers, false);
      assert.equal(
        "Authorization" in options.headers,
        false
      );

      return response({ ok: true });
    }
  });

  const result = await transport.checkDatabaseHealth();

  assert.equal(result.success, true);
});

test("HTTP 403 rejected", async () => {
  const transport = createNativeHttpsTransport({
    fetchImpl: async () => response({}, 403)
  });

  const result = await transport.checkDatabaseHealth();

  assert.equal(result.success, false);
  assert.equal(result.httpStatus, 403);
});

test("HTTP 503 rejected", async () => {
  const transport = createNativeHttpsTransport({
    fetchImpl: async () => response({}, 503)
  });

  const result = await transport.checkDatabaseHealth();

  assert.equal(result.success, false);
});

test("HTML response rejected", async () => {
  const transport = createNativeHttpsTransport({
    fetchImpl: async () => new Response(
      "<html>Error</html>",
      {
        headers: {
          "Content-Type": "text/html"
        }
      }
    )
  });

  const result = await transport.checkDatabaseHealth();

  assert.equal(result.success, false);
});

test("Invalid JSON rejected", async () => {
  const transport = createNativeHttpsTransport({
    fetchImpl: async () => new Response(
      "INVALID",
      {
        headers: {
          "Content-Type": "application/json"
        }
      }
    )
  });

  const result = await transport.checkDatabaseHealth();

  assert.equal(result.success, false);
});

test("Network failure handled", async () => {
  const transport = createNativeHttpsTransport({
    fetchImpl: async () => {
      throw Error("NETWORK_FAILURE");
    }
  });

  const result = await transport.checkDatabaseHealth();

  assert.equal(
    result.status,
    "CONNECTION_UNAVAILABLE"
  );
});

test("Connection timeout enforced", async () => {
  const transport = createNativeHttpsTransport({
    timeoutMs: 100,

    fetchImpl: async (_url, options) =>
      new Promise((resolve, reject) => {
        options.signal.addEventListener(
          "abort",
          () => reject(Error("ABORTED")),
          { once: true }
        );
      })
  });

  const result = await transport.checkDatabaseHealth();

  assert.equal(
    result.status,
    "CONNECTION_TIMEOUT"
  );
});

test("Oversized response rejected", async () => {
  const transport = createNativeHttpsTransport({
    fetchImpl: async () =>
      response({ data: "a".repeat(70000) })
  });

  const result = await transport.checkDatabaseHealth();

  assert.equal(result.success, false);
});

test("No fake LIVE status", async () => {
  const transport = createNativeHttpsTransport({
    fetchImpl: async () => response({
      ok: false
    })
  });

  const result = await transport.checkDatabaseHealth();

  assert.notEqual(result.status, "LIVE");
});

test("Invalid configuration rejected", () => {
  assert.throws(() =>
    createNativeHttpsTransport({
      timeoutMs: -1
    })
  );
});