import test from "node:test";
import assert from "node:assert/strict";

import worker from "./worker.mjs";

import {
  listNativeRoutes
} from "./nativeUnifiedDispatcher.mjs";

const BASE =
  "https://native-api.paisarule.com";

test("Actual Worker entry connects unified dispatcher", async () => {

  const response = await worker.fetch(
    new Request(BASE + "/native/v1/health"),
    {}
  );

  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.configuredRoutes, 14);
  assert.equal(data.dispatcherConnected, true);
  assert.equal(data.authenticationEnabled, false);
  assert.equal(data.productionEnabled, false);
});

test("All thirteen protected routes remain disabled", async () => {

  for (const route of listNativeRoutes()) {

    if (route.operation === "HEALTH") {
      continue;
    }

    const query =
      route.operation === "USERNAME_AVAILABILITY"
        ? "?username=testowner"
        : "";

    const response = await worker.fetch(
      new Request(
        BASE + route.path + query,
        { method: route.method }
      ),
      { PAISARULE_NATIVE_ENABLED: "1" }
    );

    assert.equal(response.status, 503);

    assert.equal(
      (await response.json()).status,
      "NATIVE_SERVICE_DISABLED"
    );
  }
});

test("Unknown and administrator routes remain inaccessible", async () => {

  for (const path of [
    "/native/v1/arbitrary",
    "/native/v1/registration/admin/applications/pending"
  ]) {

    const response = await worker.fetch(
      new Request(BASE + path),
      {}
    );

    assert.equal(response.status, 404);
  }
});

test("Worker rejects wrong methods", async () => {

  const response = await worker.fetch(
    new Request(
      BASE + "/native/v1/owner/auth/login"
    ),
    {}
  );

  assert.equal(response.status, 405);
});

test("Worker rejects browser cookie", async () => {

  const response = await worker.fetch(
    new Request(
      BASE + "/native/v1/health",
      {
        headers: {
          Cookie: "test=value"
        }
      }
    ),
    {}
  );

  assert.equal(response.status, 403);
});

test("Health remains non-cacheable", async () => {

  const response = await worker.fetch(
    new Request(BASE + "/native/v1/health"),
    {}
  );

  assert.equal(
    response.headers.get("cache-control"),
    "no-store"
  );

  assert.equal(
    response.headers.has(
      "access-control-allow-origin"
    ),
    false
  );
});