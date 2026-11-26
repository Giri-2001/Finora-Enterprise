"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(
  path.join(__dirname, "server.js"),
  "utf8"
);

function boot(settings = {}) {
  const state = {
    listener: null,
    host: null,
    limiterCalls: 0,
    adapterCalls: 0,
    routeCalls: 0,
    routeHandles: 0
  };

  const env = {
    PORT: "4100",
    ...settings
  };

  const pool = {
    on() {},
    async connect() {
      throw new Error("REAL_DB_ACCESS_FORBIDDEN");
    },
    async query() {
      throw new Error("REAL_DB_ACCESS_FORBIDDEN");
    }
  };

  const modules = {
    "pg": {
      Pool: class {
        constructor() {
          return pool;
        }
      }
    },
    "./registrationPublicSecurityGate": {
    createRegistrationPublicSecurityGate() {
      return {
        async handle(req, res) {
          res.writeHead(503, {
            "Content-Type": "application/json",
            "Cache-Control": "no-store"
          });
          res.end(JSON.stringify({
            success: false,
            error: "REGISTRATION_SERVICE_NOT_READY"
          }));
          return true;
        }
      };
    }
  },
  "./paisaruleCloudAdminHttpRoute": {
    createCloudAdminHttpRoute() {
      return async () => false;
    }
  },
  "./paisaruleCloudAdminAuthHttp": {
    createCloudAdminAuthHttp() {
      return async () => false;
    }
  },
  "./paisaruleCloudAdminAuthenticationGateway": {
    createCloudAdminAuthenticationGateway() {
      return async () => false;
    }
  },
  "./registrationUsernameHttpHandler": {
      ROUTE: "/registration/username-availability",
      createUsernameHttpHandler() {
        return async () => {};
      }
    },
    "./registrationUsernamePgRepository": {
      createUsernamePgRepository() {
        return { existsByUsername: async () => false };
      }
    },
    "./registrationUsernameCors": {
      createUsernameCors() {
        return { handle: () => false };
      }
    },
    "./registrationUsernameRateLimiter": {
      createUsernameRateLimiter() {
        return {
          check: () => ({ allowed: true })
        };
      },
      sendUsernameRateLimit() {}
    },
    "./registrationSubmitHttpRoute": {
      createRegistrationSubmitHttpRoute() {
        return { handle: async () => {} };
      }
    },
    "./registrationSubmitAdapter": {
      createRegistrationSubmitAdapter() {
        return { submit: async () => ({}) };
      }
    },
    "./registrationIntentRateLimitPg": {
      createRegistrationIntentRateLimiter(options) {
        state.limiterCalls++;
        assert.equal(options.pool, pool);
        return {
          reserveRateLimit: async () => ({
            status: "ALLOWED"
          })
        };
      }
    },
    "./registrationIntentAdapter": {
      createRegistrationIntentAdapter(options) {
        state.adapterCalls++;
        assert.equal(options.pool, pool);
        assert.equal(
          typeof options.reserveRateLimit,
          "function"
        );
        return { submit: async () => ({}) };
      }
    },
    "./registrationIntentHttpRoute": {
      createRegistrationIntentHttpRoute(options) {
        state.routeCalls++;
        assert.equal(
          typeof options.adapter.submit,
          "function"
        );

        return {
          async handle(req, res) {
            state.routeHandles++;
            res.writeHead(201, {
              "Content-Type": "application/json",
              "Cache-Control": "no-store"
            });
            res.end(JSON.stringify({
              success: true,
              status: "CREATED"
            }));
          }
        };
      }
    }
  };

  const fakeHttp = {
    createServer(listener) {
      state.listener = listener;
      return {
        listen(port, host, callback) {
          state.host = host;
          if (callback) callback();
        },
        close(callback) {
          if (callback) callback();
        }
      };
    }
  };

  const fakeProcess = {
    env,
    on() {},
    exit() {}
  };

  vm.runInNewContext(source, {
    require(name) {
      if (name === "node:http") return fakeHttp;
      // PAISARULE C5-T2-R10-C3
      // Crypto is the genuine Node built-in implementation.
      if (name === "node:crypto") {
        return require("node:crypto");
      }

      // This suite verifies Intent wiring, not OTP or Admin operations.
      // Import permitted; any unexpected function call must fail.
      const isolatedModules = new Set([
        "./registrationOtpLocalSecurityGate",
        "./registrationOtpSendHttpRoute",
        "./registrationOtpVerifyHttpRoute",
        "./registrationOtpResendIntegration",
        "./registrationOtpVerifyAdapter",
        "./registrationAdminPendingHttpRoute",
        "./registrationAdminReviewHttpRoute"
      ]);

      if (isolatedModules.has(name)) {
        return new Proxy(Object.create(null), {
          get(_target, exportedName) {
            if (typeof exportedName !== "string") {
              throw new Error("INVALID_MOCK_EXPORT");
            }

            return function unexpectedMockInvocation() {
              throw new Error(
                "UNEXPECTED_MODULE_EXECUTION " +
                name + "." + exportedName
              );
            };
          }
        });
      }


      if (Object.prototype.hasOwnProperty.call(
        modules, name
      )) {
        return modules[name];
      }

      if (
  name.startsWith("./") &&
  source.includes('require("' + name + '")')
) {
  return new Proxy(Object.create(null), {
    get(_target, exportedName) {
      return function unexpectedModuleExecution() {
        throw new Error(
          "UNEXPECTED_MODULE_EXECUTION " +
          name + "." + String(exportedName)
        );
      };
    }
  });
}
throw new Error("UNMOCKED_REQUIRE " + name);
    },
    process: fakeProcess,
    Buffer,
    console: { log() {}, error() {} }
  }, {
    filename: "server.js",
    timeout: 3000
  });

  async function call(url, method = "POST") {
    const result = {
      status: null,
      headers: {},
      body: null
    };

    const res = {
      writeHead(status, headers) {
        result.status = status;
        result.headers = headers;
      },
      end(text) {
        result.body = JSON.parse(text);
      }
    };

    // PAISARULE C5-T2-R10-C3
    // Model actual Node IncomingMessage properties used by
    // the existing local-only security and CORS guards.
    await state.listener({
      url,
      method,
      headers: {},
      socket: {
        remoteAddress: "127.0.0.1"
      }
    }, res);

    return result;
  }

  return { state, call };
}

const secrets = {
  DATABASE_URL: "postgres://mock-only.invalid/db",
  PAISARULE_REGISTRATION_INTENT_ENABLED: "1",
  PAISARULE_REGISTRATION_INTENT_TOKEN_SECRET:
    "T".repeat(40),
  PAISARULE_REGISTRATION_RATE_SECRET:
    "R".repeat(40)
};

test("01 endpoint disabled by default", async () => {
  const app = boot();
  const result = await app.call("/registration/intents");

  assert.equal(result.status, 503);
  assert.equal(
    result.body.error,
    "REGISTRATION_INTENT_DISABLED"
  );
  assert.equal(app.state.routeCalls, 0);
});

test("02 localhost configured can wire", async () => {
  const app = boot(secrets);
  const result = await app.call("/registration/intents");

  assert.equal(app.state.host, "127.0.0.1");
  assert.equal(app.state.limiterCalls, 1);
  assert.equal(app.state.adapterCalls, 1);
  assert.equal(app.state.routeCalls, 1);
  assert.equal(app.state.routeHandles, 1);
  assert.equal(result.status, 201);
});

test("03 Railway environment cannot enable", async () => {
  const app = boot({
    ...secrets,
    RAILWAY_PROJECT_ID: "railway-mock",
    HOST: "127.0.0.1"
  });

  const result = await app.call("/registration/intents");

  assert.equal(result.status, 503);
  assert.equal(app.state.routeCalls, 0);
});

test("04 public bind cannot enable", async () => {
  const app = boot({
    ...secrets,
    HOST: "0.0.0.0"
  });

  const result = await app.call("/registration/intents");

  assert.equal(result.status, 503);
  assert.equal(app.state.routeCalls, 0);
});

test("05 missing and weak secrets deny", async () => {
  for (const changes of [
    {
      PAISARULE_REGISTRATION_RATE_SECRET: ""
    },
    {
      PAISARULE_REGISTRATION_INTENT_TOKEN_SECRET:
        "weak"
    },
    {
      PAISARULE_REGISTRATION_RATE_SECRET:
        "T".repeat(40)
    }
  ]) {
    const app = boot({ ...secrets, ...changes });
    const result = await app.call("/registration/intents");

    assert.equal(result.status, 503);
    assert.equal(app.state.routeCalls, 0);
  }
});

test("06 missing DB pool denies", async () => {
  const app = boot({
    ...secrets,
    DATABASE_URL: ""
  });

  const result = await app.call("/registration/intents");

  assert.equal(result.status, 503);
  assert.equal(app.state.routeCalls, 0);
});

test("07 existing health route preserved", async () => {
  const app = boot();
  const result = await app.call("/health", "GET");

  assert.equal(result.status, 200);
  assert.equal(result.body.status, "LIVE");
});

test("08 existing submit gate preserved", async () => {
  const app = boot();
  const result = await app.call(
    "/registration/applications/submit"
  );

  assert.equal(result.status, 503);
  assert.equal(
    result.body.error,
    "REGISTRATION_SUBMIT_DISABLED"
  );
});

test("09 disabled response no-store", async () => {
  const app = boot();
  const result = await app.call("/registration/intents");

  assert.equal(
    result.headers["Cache-Control"],
    "no-store"
  );
});