"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  ROUTE,
  createRegistrationAdminReviewHistoryHttpRoute
} = require("./registrationAdminReviewHistoryHttpRoute");

function fixture(options = {}) {
  const calls = [];
  let authenticated = 0;

  const pool = {
    async connect() {
      throw new Error("REAL_DATABASE_ACCESS_FORBIDDEN");
    }
  };

  const handler = createRegistrationAdminReviewHistoryHttpRoute({
    pool,
    authenticateAdmin: async () => {
      authenticated += 1;

      if (options.authThrows) {
        throw new Error("SENSITIVE_AUTH_ERROR");
      }

      return options.authorized === false
        ? null
        : {
            authenticated: true,
            role: "PAISARULE_ADMIN",
            canReviewRegistrations: true
          };
    },
    list: async (input) => {
      calls.push(input);

      if (options.listThrows) {
        throw new Error("SENSITIVE_SQL_ERROR");
      }

      return {
        applications: options.applications || [],
        count: (options.applications || []).length,
        status: input.status
      };
    }
  });

  async function request({
    method = "GET",
    url = ROUTE
  } = {}) {
    const req = { method, url, headers: {} };

    const result = {
      status: null,
      headers: null,
      body: null
    };

    const res = {
      writeHead(status, headers) {
        result.status = status;
        result.headers = headers;
      },
      end(body) {
        result.body = JSON.parse(body);
      }
    };

    await handler(req, res);
    return result;
  }

  return {
    calls,
    request,
    get authenticated() {
      return authenticated;
    }
  };
}

test("01 authorized ALL history returns HTTP 200", async () => {
  const f = fixture();
  const r = await f.request();

  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  assert.equal(r.body.status, "ALL");
  assert.equal(r.body.count, 0);
  assert.equal(r.headers["Cache-Control"], "no-store");
  assert.equal(f.calls.length, 1);
});

test("02 unauthenticated caller cannot query history", async () => {
  const f = fixture({ authorized: false });
  const r = await f.request();

  assert.equal(r.status, 403);
  assert.equal(f.calls.length, 0);
});

test("03 authentication errors are sanitized", async () => {
  const f = fixture({ authThrows: true });
  const r = await f.request();

  assert.equal(r.status, 403);
  assert.doesNotMatch(
    JSON.stringify(r.body),
    /SENSITIVE_AUTH_ERROR/
  );
  assert.equal(f.calls.length, 0);
});

test("04 APPROVED status and limit are forwarded", async () => {
  const f = fixture();
  const r = await f.request({
    url: ROUTE + "?status=APPROVED&limit=20"
  });

  assert.equal(r.status, 200);
  assert.equal(f.calls[0].status, "APPROVED");
  assert.equal(f.calls[0].limit, 20);
  assert.equal(f.calls[0].authorized, true);
});

test("05 all supported statuses accepted", async () => {
  for (const status of [
    "ALL",
    "PENDING",
    "APPROVED",
    "REJECTED"
  ]) {
    const f = fixture();
    const r = await f.request({
      url: ROUTE + "?status=" + status
    });

    assert.equal(r.status, 200);
    assert.equal(f.calls[0].status, status);
  }
});

test("06 POST cannot read or modify history", async () => {
  const f = fixture();
  const r = await f.request({ method: "POST" });

  assert.equal(r.status, 405);
  assert.equal(f.calls.length, 0);
  assert.equal(f.authenticated, 0);
});

test("07 invalid or duplicate query rejected", async () => {
  const urls = [
    ROUTE + "?status=BAD",
    ROUTE + "?limit=101",
    ROUTE + "?limit=0",
    ROUTE + "?limit=1.5",
    ROUTE + "?status=ALL&status=REJECTED",
    ROUTE + "?unknown=1",
    ROUTE + "?status=ALL&limit=20&extra=1"
  ];

  for (const url of urls) {
    const f = fixture();
    const r = await f.request({ url });

    assert.equal(r.status, 400, url);
    assert.equal(f.calls.length, 0);
  }
});

test("08 other paths and fragments are rejected", async () => {
  const f = fixture();

  assert.equal(
    (await f.request({ url: ROUTE + "/other" })).status,
    404
  );

  assert.equal(
    (await f.request({ url: ROUTE + "#fragment" })).status,
    404
  );

  assert.equal(f.calls.length, 0);
});

test("09 database failures do not leak SQL details", async () => {
  const f = fixture({ listThrows: true });
  const r = await f.request();

  assert.equal(r.status, 503);
  assert.equal(
    r.body.error,
    "HISTORY_SERVICE_UNAVAILABLE"
  );

  assert.doesNotMatch(
    JSON.stringify(r.body),
    /SENSITIVE_SQL_ERROR/
  );
});

test("10 history records are returned without mutation", async () => {
  const item = {
    registrationIntentId:
      "123e4567-e89b-42d3-a456-426614174000",
    businessName: "Test Business 1",
    branchName: "Test Branch 1",
    approvalStatus: "PENDING",
    reviewedAt: null,
    reviewedBy: null,
    declineReason: null
  };

  const f = fixture({ applications: [item] });
  const r = await f.request({
    url: ROUTE + "?status=PENDING"
  });

  assert.equal(r.status, 200);
  assert.equal(r.body.count, 1);
  assert.deepEqual(r.body.applications[0], item);
});

test("11 constructor requires authenticator and pool", () => {
  assert.throws(
    () => createRegistrationAdminReviewHistoryHttpRoute({
      pool: {},
      authenticateAdmin: async () => null
    }),
    /DATABASE_POOL_REQUIRED/
  );

  assert.throws(
    () => createRegistrationAdminReviewHistoryHttpRoute({
      pool: { connect() {} }
    }),
    /ADMIN_AUTHENTICATOR_REQUIRED/
  );
});

test("12 invalid repository result is denied", async () => {
  const f = fixture();
  f.calls.length = 0;

  const pool = { connect() {} };

  const handler = createRegistrationAdminReviewHistoryHttpRoute({
    pool,
    authenticateAdmin: async () => ({
      authenticated: true,
      role: "PAISARULE_ADMIN",
      canReviewRegistrations: true
    }),
    list: async () => ({
      applications: [],
      count: 999,
      status: "ALL"
    })
  });

  const result = { status: null };

  await handler({
    url: ROUTE,
    method: "GET"
  }, {
    writeHead(status) {
      result.status = status;
    },
    end() {}
  });

  assert.equal(result.status, 503);
});