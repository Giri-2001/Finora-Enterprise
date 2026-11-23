"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(
  path.join(__dirname, "registrationFinalSaveAtomic.js"),
  "utf8"
);

const {
  validateRegistrationBusinessProfile
} = require("./registrationBusinessProfileContract");

const ID = "123e4567-e89b-42d3-a456-426614174000";
const CHALLENGE = "123e4567-e89b-42d3-a456-426614174001";
const EMAIL = "sample@gmail.com";
const TOKEN = "a".repeat(64);

function profile() {
  return {
    businessName: "Sri Lakshmi Finance",
    branchArea: "Piler Branch",
    ownerName: "Test Owner",
    whatsapp: "9876543210",
    username: "testbranch1"
  };
}

function harness(options = {}) {
  const events = [];

  const client = {
    async query(sql, params) {
      const command = String(sql);
      if (command === "BEGIN" ||
          command === "COMMIT" ||
          command === "ROLLBACK") {
        events.push(command);
        return { rowCount: 0, rows: [] };
      }

      if (command.includes(
        "INSERT INTO paisarule_registration_applications"
      )) {
        events.push("PARENT_INSERT");

        return {
          rowCount: 1,
          rows: [{
            registration_intent_id: params[0],
            business_id: params[2],
            branch_id: params[3],
            approval_status: "PENDING"
          }]
        };
      }

      if (command.includes(
        "UPDATE paisarule_registration_otp"
      )) {
        events.push("OTP_CONSUME");

        if (options.otpFailure) {
          return { rowCount: 0, rows: [] };
        }

        return {
          rowCount: 1,
          rows: [{ challenge_id: CHALLENGE }]
        };
      }

      if (command.includes(
        "UPDATE paisarule_registration_intents"
      )) {
        events.push("INTENT_CONSUME");

        return {
          rowCount: 1,
          rows: [{ registration_intent_id: ID }]
        };
      }

      throw new Error("UNEXPECTED_DB_QUERY");
    }
  };

  const fakes = {
    "./registrationOtpVerification": {
      normalizeGmail: email =>
        email === EMAIL ? EMAIL : null
    },
    "./registrationOtpGmailLock": {
      lockGmailOtpSecurity: async () => {
        events.push("SECURITY_CHECK");
        return { status: "READY" };
      }
    },
    "./registrationIntentAuth": {
      authorizeRegistrationIntent: async () => {
        events.push("AUTHORIZE_INTENT");
        return { status: "AUTHORIZED" };
      }
    },
    "./registrationFinalSaveGate": {
      inspectVerifiedOtpForFinalSave: async () => {
        events.push("VERIFY_OTP");
        return {
          status: "READY",
          requestId: "test-request"
        };
      }
    },
    "./registrationBusinessBranchProvisioning": {
      async provisionRegistrationBusinessAndBranch({
        client: suppliedClient,
        registration
      }) {
        assert.equal(suppliedClient, client);
        assert.equal(registration.registrationIntentId, ID);
        events.push("BUSINESS_BRANCH_PROVISION");
        return {
          status: "BUSINESS_BRANCH_PROVISIONED"
        };
      }
    },    "./registrationBusinessProfileContract": {
      validateRegistrationBusinessProfile
    },
    "./registrationBusinessProfileAtomicInsert": {
      insertRegistrationBusinessProfile: async ({
        client: suppliedClient,
        registrationIntentId,
        profile: suppliedProfile
      }) => {
        assert.equal(suppliedClient, client);
        assert.equal(registrationIntentId, ID);
        assert.equal(suppliedProfile.username, "testbranch1");

        events.push("PROFILE_INSERT");

        if (options.profileFailure) {
          throw Object.assign(
            new Error("DUPLICATE_USERNAME"),
            { code: "23505" }
          );
        }

        return {
          status: "INSERTED",
          registrationIntentId: ID
        };
      }
    }
  };

  const sandbox = {
    module: { exports: {} },
    exports: {},
    Buffer,
    require(name) {
      if (name === "./registrationUsernameAvailability") {
        return require("./registrationUsernameAvailability");
      }

      if (name === "./registrationUsernameReservationAtomicInsert") {
        return {
          async insertRegistrationUsernameReservation({
            registrationIntentId, username
          }) {
            assert.equal(username, "testbranch1");
            events.push("USERNAME_RESERVE");
            return {
              status: "RESERVED",
              registrationIntentId
            };
          }
        };
      }
      if (name === "node:crypto") {
        return require(name);
      }

      if (Object.prototype.hasOwnProperty.call(fakes, name)) {
        return fakes[name];
      }

      throw new Error("UNMOCKED_REQUIRE " + name);
    }
  };

  vm.runInNewContext(source, sandbox, {
    filename: "registrationFinalSaveAtomic.js",
    timeout: 3000
  });

  const submit =
    sandbox.module.exports.submitRegistrationApplicationAtomic;

  const args = {
    client,
    registrationIntentId: ID,
    email: EMAIL,
    challengeId: CHALLENGE,
    bearerToken: TOKEN,
    tokenSecret: "T".repeat(40),
    rateSecret: "R".repeat(40),
    profile: profile()
  };

  return { submit, args, events };
}

test("01 valid profile commits pending application", async () => {
  const { submit, args, events } = harness();
  const result = await submit(args);

  assert.equal(result.status, "PENDING");
  assert.equal(events[0], "BEGIN");
  assert.equal(events[events.length - 1], "COMMIT");

  assert.ok(
    events.indexOf("PARENT_INSERT") <
    events.indexOf("PROFILE_INSERT")
  );

  assert.ok(
    events.indexOf("PROFILE_INSERT") <
    events.indexOf("OTP_CONSUME")
  );
});

test("02 missing profile causes zero DB calls", async () => {
  const { submit, args, events } = harness();
  delete args.profile;

  const result = await submit(args);

  assert.equal(result.status, "INVALID_BUSINESS_PROFILE");
  assert.equal(events.length, 0);
});

test("03 profile SQL failure rolls back parent", async () => {
  const { submit, args, events } = harness({
    profileFailure: true
  });

  await assert.rejects(
    submit(args),
    error => error.code === "23505"
  );

  assert.ok(events.includes("PARENT_INSERT"));
  assert.ok(events.includes("PROFILE_INSERT"));
  assert.ok(events.includes("ROLLBACK"));
  assert.equal(events.includes("OTP_CONSUME"), false);
  assert.equal(events.includes("COMMIT"), false);
});

test("04 OTP failure rolls back profile and parent", async () => {
  const { submit, args, events } = harness({
    otpFailure: true
  });

  await assert.rejects(
    submit(args),
    /OTP_CONSUMPTION_CONFLICT/
  );

  assert.ok(events.includes("PROFILE_INSERT"));
  assert.ok(events.includes("OTP_CONSUME"));
  assert.ok(events.includes("ROLLBACK"));
  assert.equal(events.includes("COMMIT"), false);
});

test("05 invalid WhatsApp rejects before BEGIN", async () => {
  const { submit, args, events } = harness();
  args.profile.whatsapp = "1234567890";

  const result = await submit(args);

  assert.equal(result.status, "INVALID_BUSINESS_PROFILE");
  assert.equal(events.length, 0);
});