import test from "node:test";
import assert from "node:assert/strict";

import {
  createProductionAuthGateway,
  inspectProductionAuthRequest
} from "./nativeProductionAuthGateway.mjs";

const host =
  "https://native-api.paisarule.com";

const loginPath =
  "/native/v1/owner/auth/login";

function request(
  path = loginPath,
  method = "POST",
  headers = {}
) {

  return new Request(host + path, {
    method,
    headers
  });
}

test("Production gateway disabled by default", async () => {

  const gateway =
    createProductionAuthGateway();

  const response =
    await gateway.handle(request());

  assert.equal(response.status, 503);

  assert.equal(
    (await response.json()).status,
    "NATIVE_AUTH_DISABLED"
  );
});

test("Production gateway requires server secret", () => {

  assert.throws(() =>
    createProductionAuthGateway({
      enabled: true
    }),

    /SERVER_SIGNING_SECRET_REQUIRED/
  );
});

test("Malformed production secret denied", () => {

  assert.throws(() =>
    createProductionAuthGateway({
      enabled: true,
      secretHex: "invalid"
    }),

    /SERVER_SIGNING_SECRET_REQUIRED/
  );
});

test("Invalid activation value denied", () => {

  assert.throws(() =>
    createProductionAuthGateway({
      enabled: "true"
    }),

    /INVALID_PRODUCTION_MODE/
  );
});

test("Website host is not accepted", () => {

  const result =
    inspectProductionAuthRequest(
      new Request(
        "https://paisarule.com" + loginPath,
        { method: "POST" }
      )
    );

  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 404);
});

test("Administrator route inaccessible", () => {

  const result =
    inspectProductionAuthRequest(
      request("/native/v1/admin")
    );

  assert.equal(result.httpStatus, 404);
});

test("Registration not enabled in auth gateway", () => {

  const result =
    inspectProductionAuthRequest(
      request("/native/v1/registration/intents")
    );

  assert.equal(result.httpStatus, 404);
});

test("Customer writes not enabled", () => {

  const result =
    inspectProductionAuthRequest(
      request("/native/v1/owner/storage/customers/save")
    );

  assert.equal(result.httpStatus, 404);
});

test("Caller query parameters denied", () => {

  const result =
    inspectProductionAuthRequest(
      request(loginPath + "?ownerId=other")
    );

  assert.equal(result.httpStatus, 404);
});

test("Wrong HTTP method denied", () => {

  const result =
    inspectProductionAuthRequest(
      request(loginPath, "GET")
    );

  assert.equal(result.httpStatus, 405);
});

test("Browser cookies denied", () => {

  const result =
    inspectProductionAuthRequest(
      request(loginPath, "POST", {
        Cookie: "example=value"
      })
    );

  assert.equal(result.httpStatus, 403);
});

test("Browser origin denied", () => {

  const result =
    inspectProductionAuthRequest(
      request(loginPath, "POST", {
        Origin: "https://paisarule.com"
      })
    );

  assert.equal(result.httpStatus, 403);
});

test("Worker subrequest marker denied", () => {

  const result =
    inspectProductionAuthRequest(
      request(loginPath, "POST", {
        "CF-Worker": "example.com"
      })
    );

  assert.equal(result.httpStatus, 403);
});

test("Caller IP alone is not trusted ingress", () => {

  const result =
    inspectProductionAuthRequest(
      request(loginPath, "POST", {
        "CF-Connecting-IP": "192.0.2.1"
      })
    );

  assert.equal(result.allowed, false);
  assert.equal(result.status, "UNVERIFIED_INGRESS");
});

test("Enabled gateway rejects unverified ingress before auth", async () => {

  const gateway =
    createProductionAuthGateway({
      enabled: true,
      secretHex: "a".repeat(64)
    });

  const response =
    await gateway.handle(request());

  assert.equal(response.status, 403);

  assert.equal(
    (await response.json()).status,
    "UNVERIFIED_INGRESS"
  );
});