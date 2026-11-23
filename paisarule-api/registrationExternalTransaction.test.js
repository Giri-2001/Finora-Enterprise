"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");

const ID = "123e4567-e89b-42d3-a456-426614174000";
const CHALLENGE = "223e4567-e89b-42d3-a456-426614174000";
const REQUEST = "323e4567-e89b-42d3-a456-426614174000";
const BUSINESS = "423e4567-e89b-42d3-a456-426614174000";
const BRANCH = "523e4567-e89b-42d3-a456-426614174000";

function fixture(mode = "READY") {
  const queries = [];
  let uuidIndex = 0;
  const ids = [BUSINESS, BRANCH];

  const dependencies = {
    "node:crypto": {
      randomUUID() {
        return ids[uuidIndex++];
      }
    },
    "./registrationOtpVerification": {
      normalizeGmail(email) {
        return email.toLowerCase();
      }
    },
    "./registrationOtpGmailLock": {
      async lockGmailOtpSecurity() {
        return { status: mode };
      }
    },
    "./registrationIntentAuth": {
      async authorizeRegistrationIntent() {
        return { status: "AUTHORIZED" };
      }
    },
    "./registrationFinalSaveGate": {
      async inspectVerifiedOtpForFinalSave() {
        return { status: "READY", requestId: REQUEST };
      }
    },
    "./registrationBusinessProfileContract": {
      validateRegistrationBusinessProfile(profile) {
        return { ok: true, value: profile };
      }
    },
    "./registrationBusinessProfileAtomicInsert": {
      async insertRegistrationBusinessProfile() {
        return {
          status: "INSERTED",
          registrationIntentId: ID
        };
      }
    },
    "./registrationUsernameAvailability": {
      validateUsername(username) {
        return { valid: true, username };
      }
    },
    "./registrationBusinessBranchProvisioning": {
      async provisionRegistrationBusinessAndBranch({
        client,
        registration
      }) {
        assert.ok(client);
        assert.equal(typeof client.query, "function");

        assert.equal(
          registration.registrationIntentId,
          ID
        );
        assert.equal(registration.businessId, BUSINESS);
        assert.equal(registration.branchId, BRANCH);

        return {
          status: "BUSINESS_BRANCH_PROVISIONED"
        };
      }
    },
    "./registrationUsernameReservationAtomicInsert": {
      async insertRegistrationUsernameReservation() {
        return {
          status: "RESERVED",
          registrationIntentId: ID
        };
      }
    }
  };

  const filename = path.join(
    __dirname, "registrationFinalSaveAtomic.js"
  );

  const moduleObject = { exports: {} };

  const factory = new Function(
    "require",
    "module",
    "exports",
    fs.readFileSync(filename, "utf8")
  );

  factory((name) => {
    if (!Object.hasOwn(dependencies, name)) {
      throw new Error("UNEXPECTED_DEPENDENCY:" + name);
    }
    return dependencies[name];
  }, moduleObject, moduleObject.exports);

  const client = {
    async query(sql, values) {
      queries.push(sql);

      if (sql.includes("INSERT INTO paisarule_registration_applications")) {
        return {
          rowCount: 1,
          rows: [{
            registration_intent_id: ID,
            business_id: BUSINESS,
            branch_id: BRANCH,
            approval_status: "PENDING"
          }]
        };
      }

      if (sql.includes("UPDATE paisarule_registration_otp")) {
        return {
          rowCount: 1,
          rows: [{ challenge_id: CHALLENGE }]
        };
      }

      if (sql.includes("UPDATE paisarule_registration_intents")) {
        return {
          rowCount: 1,
          rows: [{ registration_intent_id: ID }]
        };
      }

      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) {
        return { rowCount: null, rows: [] };
      }

      throw new Error("UNEXPECTED_SQL");
    }
  };

  const args = {
    client,
    registrationIntentId: ID,
    email: "example@gmail.com",
    challengeId: CHALLENGE,
    bearerToken: "a".repeat(64),
    tokenSecret: "t".repeat(40),
    rateSecret: "r".repeat(40),
    profile: { username: "testowner" }
  };

  return {
    queries,
    args,
    execute:
      moduleObject.exports.submitRegistrationApplicationAtomic
  };
}

test("external abort throws and does not own rollback", async () => {
  const f = fixture("LOCKED");

  await assert.rejects(
    f.execute({ ...f.args, externalTransaction: true }),
    /REGISTRATION_EXTERNAL_TRANSACTION_ABORT/
  );

  assert.deepEqual(f.queries, []);
});

test("legacy abort still rolls back", async () => {
  const f = fixture("LOCKED");

  const result = await f.execute(f.args);

  assert.equal(result.status, "LOCKED");
  assert.deepEqual(f.queries, ["BEGIN", "ROLLBACK"]);
});

test("external successful save does not commit", async () => {
  const f = fixture();

  const result = await f.execute({
    ...f.args,
    externalTransaction: true
  });

  assert.equal(result.status, "PENDING");

  for (const boundary of ["BEGIN", "COMMIT", "ROLLBACK"]) {
    assert.equal(f.queries.includes(boundary), false);
  }

  assert.equal(f.queries.length, 3);
});

test("legacy successful save still commits", async () => {
  const f = fixture();

  const result = await f.execute(f.args);

  assert.equal(result.status, "PENDING");
  assert.equal(f.queries[0], "BEGIN");
  assert.equal(f.queries.at(-1), "COMMIT");
});