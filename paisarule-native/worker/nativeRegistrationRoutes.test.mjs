import test from "node:test";
import assert from "node:assert/strict";

import {
  resolveNativeRegistrationRoute,
  listRegistrationRoutes
} from "./nativeRegistrationRoutes.mjs";

const origin =
  "https://native-api.paisarule.com";

const prefix = "/native/v1";

function request(path, method = "GET", headers = {}) {
  return new Request(origin + prefix + path, {
    method,
    headers
  });
}

test("Nine registration routes defined", () => {
  assert.equal(
    listRegistrationRoutes().length,
    9
  );
});

for (const route of listRegistrationRoutes()) {

  test("Route contract: " + route.operation, () => {

    const query =
      route.operation === "USERNAME_AVAILABILITY"
        ? "?username=testowner"
        : "";

    const result =
      resolveNativeRegistrationRoute(
        request(
          route.path + query,
          route.method
        )
      );

    assert.equal(result.success, true);
    assert.equal(result.operation, route.operation);
    assert.equal(result.existingPath, route.path);
    assert.equal(result.method, route.method);
  });
}

test("Username must use existing 4-24 character policy", () => {

  const result =
    resolveNativeRegistrationRoute(
      request(
        "/registration/username-availability?username=ab"
      )
    );

  assert.equal(result.success, false);
});

test("Username must start with a letter", () => {

  const result =
    resolveNativeRegistrationRoute(
      request(
        "/registration/username-availability?username=1owner"
      )
    );

  assert.equal(result.success, false);
});

test("Duplicate username parameter denied", () => {

  const result =
    resolveNativeRegistrationRoute(
      request(
        "/registration/username-availability?username=testowner&username=anotherowner"
      )
    );

  assert.equal(result.success, false);
});

test("Caller owner identity query denied", () => {

  const result =
    resolveNativeRegistrationRoute(
      request(
        "/registration/intents?ownerId=test",
        "POST"
      )
    );

  assert.equal(result.success, false);
});

test("Local automatic registration route denied", () => {

  const result =
    resolveNativeRegistrationRoute(
      request(
        "/registration/automatic/submit",
        "POST"
      )
    );

  assert.equal(
    result.status,
    "ROUTE_NOT_FOUND"
  );
});

test("Admin registration route denied", () => {

  const result =
    resolveNativeRegistrationRoute(
      request(
        "/registration/admin/applications/pending"
      )
    );

  assert.equal(result.success, false);
});

test("Existing Website host not accepted", () => {

  const result =
    resolveNativeRegistrationRoute(
      new Request(
        "https://paisarule.com/native/v1/registration/intents",
        { method: "POST" }
      )
    );

  assert.equal(result.status, "HOST_DENIED");
});

test("Wrong HTTP method denied", () => {

  const result =
    resolveNativeRegistrationRoute(
      request("/registration/otp/send")
    );

  assert.equal(
    result.status,
    "METHOD_NOT_ALLOWED"
  );
});

test("Browser cookie denied", () => {

  const result =
    resolveNativeRegistrationRoute(
      request(
        "/registration/intents",
        "POST",
        { Cookie: "test=value" }
      )
    );

  assert.equal(result.success, false);
});

test("Caller supplied Origin denied", () => {

  const result =
    resolveNativeRegistrationRoute(
      request(
        "/registration/intents",
        "POST",
        { Origin: "https://paisarule.com" }
      )
    );

  assert.equal(result.success, false);
});

test("Route manifest immutable", () => {

  const routes = listRegistrationRoutes();

  assert.equal(Object.isFrozen(routes), true);
  assert.equal(Object.isFrozen(routes[0]), true);
});