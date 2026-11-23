"use strict";

// PAISARULE C5-T2-R13-H1
// Execute real Cloud IPC source with mocked Electron.
// No real Electron, HTTP, database or production access.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const REVIEW_CHANNEL =
  "finora:control-center:review-registration-application";

const READ_CHANNEL =
  "finora:control-center:get-pending-registration-applications";

const HISTORY_CHANNEL =
  "finora:control-center:get-registration-review-history";

const ID = "123e4567-e89b-42d3-a456-426614174000";

const sourceFile =
  path.join(__dirname, "paisaruleCloudOnlyIpc.ts");

const source =
  fs.readFileSync(sourceFile, "utf8");

const compiled =
  ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    },
    reportDiagnostics: true
  });

assert.equal(
  (compiled.diagnostics || []).filter(
    (item) => item.category === ts.DiagnosticCategory.Error
  ).length,
  0
);

function harness(options = {}) {
  const handlers = new Map();
  let networkCalls = 0;
  let lastReviewRequest = null;

  const app = {
    isPackaged: options.packaged === true,
    getName: () => options.appName ||
      "PAISARULE Developer Control Center"
  };

  const ipcMain = {
    handle(channel, handler) {
      if (handlers.has(channel)) {
        throw new Error("DUPLICATE_IPC_HANDLER");
      }
      handlers.set(channel, handler);
    }
  };

  const env = {
    PAISARULE_DEV_CONTROL_DIRECT_ENTRY:
      options.directEntry === false ? "0" : "1",
    PAISARULE_REGISTRATION_ADMIN_LOCAL_TOKEN:
      "A".repeat(48)
  };

  if (options.railway) {
    env.RAILWAY_PROJECT_ID = "test-railway";
  }

  if (options.reviewEnabled) {
    env.PAISARULE_DEV_REVIEW_IPC_ENABLED = "1";
    env.PAISARULE_REGISTRATION_ADMIN_REVIEW_ENABLED = "1";
  }

  if (options.ipcFlagOnly) {
    env.PAISARULE_DEV_REVIEW_IPC_ENABLED = "1";
  }

  if (options.invalidToken) {
    env.PAISARULE_REGISTRATION_ADMIN_LOCAL_TOKEN = "weak";
  }

  const exports = {};

  vm.runInNewContext(compiled.outputText, {
    exports,
    require(name) {
      if (name !== "electron") {
        throw new Error("UNEXPECTED_IMPORT");
      }

      return { app, ipcMain };
    },
    process: { env, platform: options.platform || "win32" },
    URL,
    AbortSignal,
    fetch: async (url, init) => {
      networkCalls += 1;

      if (
        String(url) ===
        "http://127.0.0.1:55440/registration/admin/applications/review"
      ) {
        lastReviewRequest = { url: String(url), init };

        if (options.reviewHttpFailure) {
          return { ok: false, status: 503 };
        }

        const input = JSON.parse(init.body);

        const body = options.invalidReviewResponse
          ? { success: true, status: "WRONG" }
          : {
              success: true,
              registrationIntentId: input.registrationIntentId,
              status: input.decision,
              reviewedAt: "2026-11-20T10:00:00.000Z",
              reviewedBy: "PAISARULE_LOCAL_ADMIN"
            };

        return {
          ok: true,
          headers: {
            get: () => options.badReviewContentType
              ? "text/html"
              : "application/json"
          },
          text: async () => JSON.stringify(body)
        };
      }

      if (String(url).includes("/applications/history?")) {
        const parsedUrl = new URL(String(url));
        const status = parsedUrl.searchParams.get("status");

        return {
          ok: true,
          headers: {
            get: () => "application/json"
          },
          text: async () => JSON.stringify({
            success: true,
            status,
            count: 1,
            applications: [{
              registrationIntentId: ID,
              businessName: "Test Business 1",
              branchName: "Test Branch 1",
              approvalStatus: "PENDING",
              submittedAt: "2026-11-20T08:49:27.559Z",
              reviewDueAt: "2026-11-21T08:49:27.559Z",
              reviewedAt: null,
              reviewedBy: null,
              declineReason: null
            }]
          })
        };
      }

      return {
        ok: true,
        headers: {
          get: () => "application/json"
        },
        text: async () => JSON.stringify({
          success: true,
          applications: [{
            registrationIntentId: ID,
            businessName: "Test Business 1",
            branchName: "Test Branch 1",
            approvalStatus: "PENDING",
            remainingSeconds: 3600
          }]
        })
      };
    }
  }, { timeout: 2000 });

  function register() {
    exports.registerPaisaruleCloudOnlyHandlers();
  }

  function event(url = "http://127.0.0.1:5173/control-center.html") {
    const frame = { url };

    return {
      senderFrame: frame,
      sender: { mainFrame: frame }
    };
  }

  async function review(
    input = { registrationIntentId: ID, decision: "APPROVED" },
    evt = event()
  ) {
    const handler = handlers.get(REVIEW_CHANNEL);

    assert.equal(typeof handler, "function");
    return handler(evt, input);
  }

  return {
    register,
    review,
    event,
    handlers,
    get networkCalls() { return networkCalls; },
    get lastReviewRequest() { return lastReviewRequest; }
  };
}

test("01 registered channels are only Cloud Read and Review", () => {
  const h = harness();
  h.register();

  assert.deepEqual(
    [...h.handlers.keys()].sort(),
    [READ_CHANNEL, REVIEW_CHANNEL, HISTORY_CHANNEL].sort()
  );
});

test("02 valid approval is blocked before network", async () => {
  const h = harness();
  h.register();

  const result = await h.review();

  assert.equal(result.success, false);
  assert.equal(result.error, "REVIEW_WRITE_DISABLED");
  assert.equal(h.networkCalls, 0);
});

test("03 valid rejection is also blocked", async () => {
  const h = harness();
  h.register();

  const result = await h.review({
    registrationIntentId: ID,
    decision: "REJECTED",
    reason: "Insufficient business information"
  });

  assert.equal(result.error, "REVIEW_WRITE_DISABLED");
  assert.equal(h.networkCalls, 0);
});

test("04 invalid registration ID rejected", async () => {
  const h = harness();
  h.register();

  const result = await h.review({
    registrationIntentId: "not-a-uuid",
    decision: "APPROVED"
  });

  assert.equal(result.error, "INVALID_REVIEW_REQUEST");
  assert.equal(h.networkCalls, 0);
});

test("05 rejection requires reason", async () => {
  const h = harness();
  h.register();

  const result = await h.review({
    registrationIntentId: ID,
    decision: "REJECTED",
    reason: "short"
  });

  assert.equal(result.error, "INVALID_REVIEW_REQUEST");
  assert.equal(h.networkCalls, 0);
});

test("06 untrusted window origin rejected", async () => {
  const h = harness();
  h.register();

  const result = await h.review(
    { registrationIntentId: ID, decision: "APPROVED" },
    h.event("http://localhost:5174/control-center.html")
  );

  assert.equal(
    result.error,
    "UNTRUSTED_CONTROL_CENTER_ORIGIN"
  );
  assert.equal(h.networkCalls, 0);
});

test("07 subframe invocation rejected", async () => {
  const h = harness();
  h.register();

  const evt = h.event();
  evt.senderFrame = {
    url: "http://127.0.0.1:5173/control-center.html"
  };

  const result = await h.review(
    { registrationIntentId: ID, decision: "APPROVED" },
    evt
  );

  assert.equal(
    result.error,
    "UNTRUSTED_CONTROL_CENTER_FRAME"
  );
  assert.equal(h.networkCalls, 0);
});

test("08 packaged build cannot register Cloud handlers", () => {
  const h = harness({ packaged: true });

  assert.throws(
    () => h.register(),
    /PAISARULE_CLOUD_DEV_MODE_REQUIRED/
  );
});

test("09 Railway environment cannot register handlers", () => {
  const h = harness({ railway: true });

  assert.throws(
    () => h.register(),
    /PAISARULE_CLOUD_DEV_MODE_REQUIRED/
  );
});

test("10 development flag is mandatory", () => {
  const h = harness({ directEntry: false });

  assert.throws(
    () => h.register(),
    /PAISARULE_CLOUD_DEV_MODE_REQUIRED/
  );
});

test("11 existing Pending Read still returns application", async () => {
  const h = harness();
  h.register();

  const read = h.handlers.get(READ_CHANNEL);
  const result = await read(h.event());

  assert.equal(result.success, true);
  assert.equal(result.data.applications.length, 1);
  assert.equal(
    result.data.applications[0].businessName,
    "Test Business 1"
  );
  assert.equal(h.networkCalls, 1);
});

// PAISARULE_C5_T2_R13_I5

test("12 History IPC reads authorized filtered records", async () => {
  const h = harness();
  h.register();

  const history = h.handlers.get(HISTORY_CHANNEL);

  assert.equal(typeof history, "function");

  const result = await history(h.event(), {
    status: "ALL",
    limit: 100
  });

  assert.equal(result.success, true);
  assert.equal(result.data.count, 1);
  assert.equal(result.data.status, "ALL");
  assert.equal(
    result.data.applications[0].businessName,
    "Test Business 1"
  );
  assert.equal(h.networkCalls, 1);
});

test("13 invalid History filter never reaches network", async () => {
  const h = harness();
  h.register();

  const result = await h.handlers.get(HISTORY_CHANNEL)(
    h.event(),
    { status: "INVALID", limit: 100 }
  );

  assert.equal(result.error, "INVALID_HISTORY_REQUEST");
  assert.equal(h.networkCalls, 0);
});

test("14 History IPC rejects untrusted origin", async () => {
  const h = harness();
  h.register();

  const result = await h.handlers.get(HISTORY_CHANNEL)(
    h.event("http://localhost:5174/control-center.html"),
    { status: "ALL", limit: 100 }
  );

  assert.equal(
    result.error,
    "UNTRUSTED_CONTROL_CENTER_ORIGIN"
  );
  assert.equal(h.networkCalls, 0);
});

test("15 History IPC rejects unsafe limits", async () => {
  const h = harness();
  h.register();

  for (const limit of [0, 101, -1, 1.5]) {
    const result = await h.handlers.get(HISTORY_CHANNEL)(
      h.event(),
      { status: "PENDING", limit }
    );

    assert.equal(result.error, "INVALID_HISTORY_REQUEST");
  }

  assert.equal(h.networkCalls, 0);
});

test("16 History IPC accepts no write requests", async () => {
  const h = harness();
  h.register();

  const history = h.handlers.get(HISTORY_CHANNEL);

  const result = await history(h.event(), {
    status: "REJECTED",
    limit: 20
  });

  assert.equal(result.success, true);
  assert.equal(h.networkCalls, 1);

  const review = await h.review();

  assert.equal(review.error, "REVIEW_WRITE_DISABLED");
  assert.equal(h.networkCalls, 1);
});

test("J5-C2-17 approved review uses authenticated local POST", async () => {
  const h = harness({ reviewEnabled: true });
  h.register();

  const result = await h.review();

  assert.equal(result.success, true);
  assert.equal(result.data.status, "APPROVED");
  assert.equal(result.data.registrationIntentId, ID);
  assert.equal(h.networkCalls, 1);

  const sent = h.lastReviewRequest;
  assert.equal(sent.init.method, "POST");
  assert.equal(sent.init.redirect, "error");
  assert.equal(sent.init.cache, "no-store");
  assert.equal(
    sent.init.headers.Authorization,
    "Bearer " + "A".repeat(48)
  );
  assert.equal(
    sent.init.headers["Content-Type"],
    "application/json"
  );

  const payload = JSON.parse(sent.init.body);
  assert.equal(payload.registrationIntentId, ID);
  assert.equal(payload.decision, "APPROVED");
  assert.equal(Object.hasOwn(payload, "reason"), false);
});

test("J5-C2-18 rejection includes validated reason", async () => {
  const h = harness({ reviewEnabled: true });
  h.register();

  const result = await h.review({
    registrationIntentId: ID,
    decision: "REJECTED",
    reason: "  Business documents are incomplete  "
  });

  assert.equal(result.success, true);
  assert.equal(result.data.status, "REJECTED");
  assert.equal(h.networkCalls, 1);

  const payload = JSON.parse(h.lastReviewRequest.init.body);
  assert.equal(
    payload.reason,
    "Business documents are incomplete"
  );
});

test("J5-C2-19 IPC flag alone cannot send review POST", async () => {
  const h = harness({ ipcFlagOnly: true });
  h.register();

  const result = await h.review();

  assert.equal(result.error, "REVIEW_WRITE_DISABLED");
  assert.equal(h.networkCalls, 0);
});

test("J5-C2-20 non-Windows review transport denied", async () => {
  const h = harness({
    reviewEnabled: true,
    platform: "linux"
  });
  h.register();

  const result = await h.review();

  assert.equal(result.error, "REVIEW_WRITE_DISABLED");
  assert.equal(h.networkCalls, 0);
});

test("J5-C2-21 weak token prevents network access", async () => {
  const h = harness({
    reviewEnabled: true,
    invalidToken: true
  });
  h.register();

  const result = await h.review();

  assert.equal(result.error, "LOCAL_ADMIN_TOKEN_REQUIRED");
  assert.equal(h.networkCalls, 0);
});

test("J5-C2-22 failed Review HTTP cannot report approval", async () => {
  const h = harness({
    reviewEnabled: true,
    reviewHttpFailure: true
  });
  h.register();

  const result = await h.review();

  assert.equal(result.success, false);
  assert.equal(result.error, "LOCAL_REVIEW_API_UNAVAILABLE");
  assert.equal(h.networkCalls, 1);
});

test("J5-C2-23 malformed success response denied", async () => {
  const h = harness({
    reviewEnabled: true,
    invalidReviewResponse: true
  });
  h.register();

  const result = await h.review();

  assert.equal(result.success, false);
  assert.equal(result.error, "INVALID_REVIEW_RESPONSE");
});

test("J5-C2-24 invalid content type denied", async () => {
  const h = harness({
    reviewEnabled: true,
    badReviewContentType: true
  });
  h.register();

  const result = await h.review();

  assert.equal(result.success, false);
  assert.equal(result.error, "INVALID_REVIEW_RESPONSE");
});

test("J5-C2-25 invalid registration never sends POST", async () => {
  const h = harness({ reviewEnabled: true });
  h.register();

  const result = await h.review({
    registrationIntentId: "invalid",
    decision: "APPROVED"
  });

  assert.equal(result.error, "INVALID_REVIEW_REQUEST");
  assert.equal(h.networkCalls, 0);
});

test("J5-C2-26 untrusted origin never sends POST", async () => {
  const h = harness({ reviewEnabled: true });
  h.register();

  const result = await h.review(
    { registrationIntentId: ID, decision: "APPROVED" },
    h.event("http://localhost:5174/control-center.html")
  );

  assert.equal(
    result.error,
    "UNTRUSTED_CONTROL_CENTER_ORIGIN"
  );
  assert.equal(h.networkCalls, 0);
});