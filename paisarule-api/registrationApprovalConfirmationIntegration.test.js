"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Readable } = require("node:stream");

const {
  createApprovalConfirmationIntegration
} = require("./registrationApprovalConfirmationIntegration");

const {
  ROUTE
} = require("./registrationApprovalConfirmationHttpRoute");

const id =
  "b530e5fd-68ec-4776-bff8-4c62b706c896";

const messageId =
  "11111111-2222-4333-8444-555555555555";

function fixture({
  enabled = true,
  approvalStatus = "APPROVED",
  principal = {
    authenticated: true,
    role: "PAISARULE_ADMIN",
    canSendApprovalConfirmations: true
  },
  receipt = { accepted: true, messageId }
} = {}) {
  const calls = {
    select: 0,
    insert: 0,
    update: 0,
    send: 0
  };

  const ledger = new Map();
  let sent = null;

  const pool = {
    async query(sql, params) {
      if (
        sql.includes("SELECT") &&
        sql.includes("ownerEmail") === false &&
        sql.includes('"email"')
      ) {
        calls.select++;

        if (approvalStatus !== "APPROVED") {
          return { rows: [] };
        }

        return {
          rows: [{
            registrationIntentId: params[0],
            approvalStatus,
            email: "synthetic.test@gmail.com",
            businessName: "Test Business",
            ownerName: "Test Owner"
          }]
        };
      }

      if (sql.includes("INSERT INTO")) {
        calls.insert++;

        if (
          approvalStatus !== "APPROVED" ||
          ledger.has(params[0])
        ) {
          return { rowCount: 0 };
        }

        ledger.set(params[0], {
          status: "SENDING",
          messageId: null
        });

        return { rowCount: 1 };
      }

      if (sql.includes("UPDATE")) {
        calls.update++;

        const record = ledger.get(params[0]);

        if (!record || record.status !== "SENDING") {
          return { rowCount: 0 };
        }

        record.status = params[1];
        record.messageId = params[2];

        return { rowCount: 1 };
      }

      throw new Error("UNEXPECTED_SQL");
    }
  };

  const integration = createApprovalConfirmationIntegration({
    enabled,
    pool,
    sender: "noreply@paisarule.com",

    async authenticateAdmin() {
      return principal;
    },

    async transportSendMail(message) {
      calls.send++;
      sent = message;
      return receipt;
    }
  });

  async function request(
    body = { registrationIntentId: id }
  ) {
    const req = Readable.from([
      Buffer.from(JSON.stringify(body))
    ]);

    req.method = "POST";
    req.url = ROUTE;

    const result = {};

    const res = {
      writeHead(statusCode) {
        result.statusCode = statusCode;
      },
      end(data) {
        result.body = JSON.parse(data);
      }
    };

    await integration.handler(req, res);

    return result;
  }

  return {
    calls,
    ledger,
    request,
    get sent() { return sent; }
  };
}

test("Disabled pipeline cannot send", async () => {
  const f = fixture({ enabled: false });
  const r = await f.request();

  assert.equal(r.statusCode, 503);
  assert.equal(f.calls.send, 0);
  assert.equal(f.calls.insert, 0);
});

test("Unauthorized request does not touch DB", async () => {
  const f = fixture({ principal: null });
  const r = await f.request();

  assert.equal(r.statusCode, 403);
  assert.equal(f.calls.select, 0);
  assert.equal(f.calls.send, 0);
});

test("Pending application cannot send", async () => {
  const f = fixture({ approvalStatus: "PENDING" });
  const r = await f.request();

  assert.equal(r.statusCode, 409);
  assert.equal(f.calls.insert, 0);
  assert.equal(f.calls.send, 0);
});

test("Approved Owner receives confirmation", async () => {
  const f = fixture();
  const r = await f.request();

  assert.equal(r.statusCode, 200);
  assert.equal(r.body.status, "PROVIDER_ACCEPTED");

  assert.equal(f.calls.send, 1);

  assert.equal(
    f.sent.from,
    "noreply@paisarule.com"
  );

  assert.equal(
    f.sent.to,
    "synthetic.test@gmail.com"
  );

  assert.match(f.sent.text, /APPROVED/);

  assert.doesNotMatch(
    f.sent.text,
    /setup-password|token=/i
  );

  assert.equal(
    f.ledger.get(id).status,
    "PROVIDER_ACCEPTED"
  );

  assert.equal(
    f.ledger.get(id).messageId,
    messageId
  );
});

test("Second request never sends again", async () => {
  const f = fixture();

  const first = await f.request();
  const second = await f.request();

  assert.equal(first.statusCode, 200);
  assert.equal(second.statusCode, 409);
  assert.equal(f.calls.send, 1);
});

test("Concurrent requests send exactly once", async () => {
  const f = fixture();

  const results = await Promise.all([
    f.request(),
    f.request()
  ]);

  assert.equal(
    results.filter(r => r.statusCode === 200).length,
    1
  );

  assert.equal(f.calls.send, 1);
});

test("Uncertain delivery is never retried", async () => {
  const f = fixture({
    receipt: {
      accepted: false,
      uncertain: true
    }
  });

  const first = await f.request();
  const second = await f.request();

  assert.equal(first.statusCode, 503);
  assert.equal(second.statusCode, 409);

  assert.equal(f.calls.send, 1);

  assert.equal(
    f.ledger.get(id).status,
    "DELIVERY_UNCERTAIN"
  );
});

test("Recipient override is rejected", async () => {
  const f = fixture();

  const r = await f.request({
    registrationIntentId: id,
    email: "other@gmail.com"
  });

  assert.equal(r.statusCode, 400);
  assert.equal(f.calls.send, 0);
});

test("Missing trusted dependencies fail closed", () => {
  assert.throws(
    () => createApprovalConfirmationIntegration({
      enabled: true
    }),
    /TRUSTED_INTEGRATION_DEPENDENCIES_REQUIRED/
  );
});