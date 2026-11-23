"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRegistrationAutomaticSubmitHttpRoute
} = require("./registrationAutomaticSubmitHttpRoute");

const ROUTE = "/registration/automatic/submit";

function request({
  method = "POST",
  url = ROUTE,
  body = "{}",
  headers
} = {}) {
  const bytes = Buffer.from(body);

  const rawHeaders = headers || [
    "Content-Type", "application/json",
    "Content-Length", String(bytes.length)
  ];

  const reqHeaders = {};

  for (let i = 0; i < rawHeaders.length; i += 2) {
    reqHeaders[rawHeaders[i].toLowerCase()] =
      rawHeaders[i + 1];
  }

  return {
    method,
    url,
    rawHeaders,
    headers: reqHeaders,
    async *[Symbol.asyncIterator]() {
      yield bytes;
    }
  };
}

function response() {
  const res = {
    headersSent: false,
    writableEnded: false,
    headers: {},
    statusCode: null,
    body: null,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    writeHead(status, headers) {
      this.statusCode = status;
      this.headers = { ...this.headers, ...headers };
      this.headersSent = true;
    },
    end(data) {
      this.writableEnded = true;
      if (data !== undefined) {
        this.body = JSON.parse(data);
      }
    }
  };

  return res;
}

function fixture(adapter = {
  async submit() {
    return {
      statusCode: 201,
      body: {
        success: true,
        status: "SELF_REGISTERED",
        registrationIntentId:
          "123e4567-e89b-42d3-a456-426614174000",
        accessStatus: "LOCKED"
      }
    };
  }
}) {
  return createRegistrationAutomaticSubmitHttpRoute({
    adapter
  });
}

async function run(options, adapter) {
  const req = request(options);
  const res = response();
  const handled = await fixture(adapter).handle(req, res);
  return { handled, res };
}

test("requires secure adapter", () => {
  assert.throws(
    () => createRegistrationAutomaticSubmitHttpRoute(),
    /SECURE_AUTOMATIC_ADAPTER_REQUIRED/
  );
});

test("ignores unrelated routes", async () => {
  const { handled } = await run({
    url: "/unrelated"
  });
  assert.equal(handled, false);
});

test("rejects GET before calling adapter", async () => {
  let called = false;
  const result = await run(
    { method: "GET" },
    { async submit() { called = true; } }
  );
  assert.equal(result.res.statusCode, 405);
  assert.equal(called, false);
});

test("rejects query strings", async () => {
  const { res } = await run({
    url: ROUTE + "?x=1"
  });
  assert.equal(res.statusCode, 400);
});

test("rejects duplicate content-length", async () => {
  const { res } = await run({
    headers: [
      "Content-Type", "application/json",
      "Content-Length", "2",
      "content-length", "2"
    ]
  });
  assert.equal(res.statusCode, 400);
});

test("rejects content-length and transfer-encoding", async () => {
  const { res } = await run({
    headers: [
      "Content-Type", "application/json",
      "Content-Length", "2",
      "Transfer-Encoding", "chunked"
    ]
  });
  assert.equal(res.statusCode, 400);
});

test("rejects oversized body without adapter call", async () => {
  let called = false;
  const { res } = await run(
    { body: JSON.stringify({ data: "x".repeat(9000) }) },
    { async submit() { called = true; } }
  );
  assert.equal(res.statusCode, 413);
  assert.equal(called, false);
});

test("rejects malformed JSON", async () => {
  const { res } = await run({
    body: "{invalid"
  });
  assert.equal(res.statusCode, 400);
});

test("rejects non-object JSON", async () => {
  const { res } = await run({
    body: "[]"
  });
  assert.equal(res.statusCode, 400);
});

test("rejects invalid content-type", async () => {
  const { res } = await run({
    headers: [
      "Content-Type", "text/plain",
      "Content-Length", "2"
    ]
  });
  assert.equal(res.statusCode, 400);
});

test("rejects mismatched content length", async () => {
  const { res } = await run({
    headers: [
      "Content-Type", "application/json",
      "Content-Length", "10"
    ]
  });
  assert.equal(res.statusCode, 400);
});

test("valid JSON reaches adapter once", async () => {
  let calls = 0;

  const { res, handled } = await run(
    { body: '{"test":true}' },
    {
      async submit(requestData) {
        calls++;
        assert.deepEqual(requestData.body, {
          test: true
        });
        return {
          statusCode: 201,
          body: {
            success: true,
            status: "SELF_REGISTERED",
            registrationIntentId:
              "123e4567-e89b-42d3-a456-426614174000",
            accessStatus: "LOCKED",
            password: "MUST_NOT_LEAK"
          }
        };
      }
    }
  );

  assert.equal(handled, true);
  assert.equal(calls, 1);
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.password, undefined);
});

test("rejects invalid success response", async () => {
  const { res } = await run({}, {
    async submit() {
      return {
        statusCode: 201,
        body: {
          success: true,
          status: "PENDING"
        }
      };
    }
  });

  assert.equal(res.statusCode, 503);
});

test("hides thrown adapter errors", async () => {
  const { res } = await run({}, {
    async submit() {
      throw new Error("SENSITIVE_DATABASE_ERROR");
    }
  });

  assert.equal(res.statusCode, 503);
  assert.equal(
    JSON.stringify(res.body).includes("SENSITIVE_DATABASE_ERROR"),
    false
  );
});