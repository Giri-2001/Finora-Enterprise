"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createUsernameCors,
  validateOrigin
} = require("./registrationUsernameCors");

const WEB = "https://app.example.com";

function mockResponse() {
  const headers = {};

  return {
    headers,
    status: null,
    body: null,
    setHeader(key, value) {
      headers[key] = value;
    },
    writeHead(status, values) {
      this.status = status;
      Object.assign(headers, values);
    },
    end(body) {
      this.body = body;
    }
  };
}

function request(method, origin, extra = {}) {
  const headers = { ...extra };

  if (origin !== undefined) {
    headers.origin = origin;
  }

  return { method, headers };
}

test("01 approved HTTPS origin passes", () => {
  const cors = createUsernameCors({ origins: [WEB] });
  const res = mockResponse();

  assert.equal(cors.handle(request("GET", WEB), res), false);
  assert.equal(res.headers["Access-Control-Allow-Origin"], WEB);
  assert.equal(res.status, null);
});

test("02 unknown origin fails closed", () => {
  const cors = createUsernameCors({ origins: [WEB] });
  const res = mockResponse();

  assert.equal(
    cors.handle(request("GET", "https://evil.example"), res),
    true
  );
  assert.equal(res.status, 403);
  assert.equal(
    res.headers["Access-Control-Allow-Origin"],
    undefined
  );
  assert.equal(JSON.parse(res.body).verified, false);
});

test("03 wildcard and null origins rejected", () => {
  assert.throws(
    () => validateOrigin("*"),
    /INVALID_CORS_ORIGIN/
  );
  assert.throws(
    () => validateOrigin("null"),
    /INVALID_CORS_ORIGIN/
  );
});

test("04 HTTP public origin rejected", () => {
  assert.throws(
    () => validateOrigin("http://app.example.com"),
    /INVALID_CORS_ORIGIN/
  );
});

test("05 local HTTP development permitted", () => {
  const cors = createUsernameCors({
    origins: ["http://localhost:5173"]
  });

  const res = mockResponse();

  assert.equal(
    cors.handle(
      request("GET", "http://localhost:5173"),
      res
    ),
    false
  );
});

test("06 valid preflight returns 204", () => {
  const cors = createUsernameCors({ origins: [WEB] });
  const res = mockResponse();

  assert.equal(
    cors.handle(
      request("OPTIONS", WEB, {
        "access-control-request-method": "GET"
      }),
      res
    ),
    true
  );

  assert.equal(res.status, 204);
  assert.equal(res.headers["Access-Control-Allow-Origin"], WEB);
  assert.equal(res.headers["Access-Control-Max-Age"], "300");
});

test("07 POST preflight rejected", () => {
  const cors = createUsernameCors({ origins: [WEB] });
  const res = mockResponse();

  cors.handle(
    request("OPTIONS", WEB, {
      "access-control-request-method": "POST"
    }),
    res
  );

  assert.equal(res.status, 400);
});

test("08 custom-header preflight rejected", () => {
  const cors = createUsernameCors({ origins: [WEB] });
  const res = mockResponse();

  cors.handle(
    request("OPTIONS", WEB, {
      "access-control-request-method": "GET",
      "access-control-request-headers": "authorization"
    }),
    res
  );

  assert.equal(res.status, 400);
});

test("09 native request without Origin passes", () => {
  const cors = createUsernameCors({ origins: [WEB] });
  const res = mockResponse();

  assert.equal(
    cors.handle(request("GET", undefined), res),
    false
  );
  assert.equal(res.headers["Access-Control-Allow-Origin"], undefined);
});

test("10 duplicate origins rejected", () => {
  assert.throws(
    () => createUsernameCors({
      origins: [WEB, WEB]
    }),
    /DUPLICATE_CORS_ORIGIN/
  );
});

test("11 empty allowlist rejects browser origins", () => {
  const cors = createUsernameCors({ origins: [] });
  const res = mockResponse();

  cors.handle(request("GET", WEB), res);

  assert.equal(res.status, 403);
});

test("12 URL path and credentials rejected", () => {
  for (const origin of [
    "https://app.example.com/path",
    "https://user:pass@app.example.com",
    "https://app.example.com/"
  ]) {
    assert.throws(
      () => validateOrigin(origin),
      /INVALID_CORS_ORIGIN/
    );
  }
});

test("13 preflight without Origin rejected", () => {
  const cors = createUsernameCors({ origins: [WEB] });
  const res = mockResponse();

  cors.handle(
    request("OPTIONS", undefined, {
      "access-control-request-method": "GET"
    }),
    res
  );

  assert.equal(res.status, 400);
});

test("14 invalid allowlist configuration rejected", () => {
  assert.throws(
    () => createUsernameCors({ origins: "*" }),
    /INVALID_CORS_ALLOWLIST/
  );
});