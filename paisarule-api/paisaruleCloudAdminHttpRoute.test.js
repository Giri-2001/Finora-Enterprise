"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createCloudAdminHttpRoute
} = require("./paisaruleCloudAdminHttpRoute");

function response() {
  return {
    status: 0,
    body: null,
    writeHead(status) {
      this.status = status;
    },
    end(body) {
      this.body = JSON.parse(body);
    }
  };
}

function request(path, method = "GET") {
  return {
    url: path,
    method,
    headers: {}
  };
}

test("Admin HTTP disabled by default", async () => {
  const handler = createCloudAdminHttpRoute();
  const res = response();

  assert.equal(await handler(
    request("/admin/v1/applications/pending"),
    res,
    "/admin/v1/applications/pending"
  ), true);

  assert.equal(res.status, 503);
  assert.equal(res.body.error, "CLOUD_ADMIN_NOT_ACTIVATED");
});

test("Existing Owner API not intercepted", async () => {
  const handler = createCloudAdminHttpRoute();
  const res = response();

  assert.equal(await handler(
    request("/registration/username"),
    res,
    "/registration/username"
  ), false);

  assert.equal(res.status, 0);
});

test("Activation requires Admin service", () => {
  assert.throws(() => {
    createCloudAdminHttpRoute({ enabled: true });
  });
});

test("Read dispatch is delegated to service", async () => {
  let calls = 0;

  const handler = createCloudAdminHttpRoute({
    enabled: true,
    service: {
      dispatch: async () => {
        calls++;
        return {
          status: 200,
          body: {
            success: true,
            applications: [],
            count: 0
          }
        };
      }
    }
  });

  const res = response();

  await handler(
    request("/admin/v1/applications/pending"),
    res,
    "/admin/v1/applications/pending"
  );

  assert.equal(res.status, 200);
  assert.equal(calls, 1);
});

test("Approve and Reject stay disabled", async () => {
  let calls = 0;

  const handler = createCloudAdminHttpRoute({
    enabled: true,
    service: {
      dispatch: async () => {
        calls++;
        return { status: 200, body: {} };
      }
    }
  });

  const res = response();

  await handler(
    request("/admin/v1/applications/review", "POST"),
    res,
    "/admin/v1/applications/review"
  );

  assert.equal(res.status, 503);
  assert.equal(calls, 0);
});

test("Service failure cannot expose data", async () => {
  const handler = createCloudAdminHttpRoute({
    enabled: true,
    service: {
      dispatch: async () => {
        throw new Error("TEST_DB_FAILURE");
      }
    }
  });

  const res = response();

  await handler(
    request("/admin/v1/applications/history"),
    res,
    "/admin/v1/applications/history"
  );

  assert.equal(res.status, 503);
});

test("POST cannot access read endpoints", async () => {
  const handler = createCloudAdminHttpRoute({
    enabled: true,
    service: {
      dispatch: async () => {
        throw new Error("SHOULD_NOT_BE_CALLED");
      }
    }
  });

  const res = response();

  await handler(
    request("/admin/v1/applications/pending", "POST"),
    res,
    "/admin/v1/applications/pending"
  );

  assert.equal(res.status, 405);
});