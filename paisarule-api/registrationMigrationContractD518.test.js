"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function read(name) {
  return fs.readFileSync(path.join(__dirname, name), "utf8");
}

const base = read("registrationIsolatedMigrationBundle.sql");
const profile = read("registrationApplicationProfilesMigrationD518.sql");
const username = read("registrationUsernameReservationSchemaDraft.sql");
const business = read("registrationBusinessBranchMigrationD518.sql");

test("R48-01 parent registration tables exist", () => {
  assert.match(base, /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?paisarule_registration_intents\b/i);
  assert.match(base, /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?paisarule_registration_applications\b/i);
});

test("R48-02 profile references parent application", () => {
  assert.match(profile, /CREATE\s+TABLE\s+(?:public\.)?paisarule_registration_application_profiles\b/i);
  assert.match(profile, /FOREIGN\s+KEY\s*\(\s*registration_intent_id\s*\)/i);
  assert.match(profile, /REFERENCES\s+(?:public\.)?paisarule_registration_applications\s*\(\s*registration_intent_id\s*\)/i);
});

test("R48-03 profile requires five fields", () => {
  for (const column of [
    "business_name", "branch_area", "owner_name",
    "whatsapp", "username"
  ]) {
    assert.match(
      profile,
      new RegExp("\\b" + column + "\\s+TEXT\\s+NOT\\s+NULL\\b", "i")
    );
  }
});

test("R48-04 username registry has unique authority", () => {
  assert.match(username, /CREATE\s+TABLE\s+(?:public\.)?paisarule_owner_username_reservations\b/i);
  assert.match(username, /username\s+TEXT\s+PRIMARY\s+KEY/i);
  assert.match(username, /registration_intent_id\s+UUID\s+NOT\s+NULL\s+UNIQUE/i);
  assert.match(username, /'PENDING'/);
});

test("R48-05 business and branch remain locked", () => {
  assert.match(business, /CREATE\s+TABLE\s+public\.paisarule_businesses\b/i);
  assert.match(business, /CREATE\s+TABLE\s+public\.paisarule_branches\b/i);

  const locked = business.match(/DEFAULT\s+'LOCKED'/g) || [];
  assert.equal(locked.length, 2);

  assert.match(business, /FOREIGN\s+KEY\s*\(\s*business_id\s*,\s*registration_intent_id\s*\)/i);
  assert.match(business, /UNIQUE\s*\(\s*business_id\s*,\s*registration_intent_id\s*\)/i);
});

test("R48-06 SQL candidate does not drop existing tables", () => {
  const candidates = [profile, username, business];

  for (const sql of candidates) {
    const withoutComments = sql.replace(/--[^\r\n]*/g, "");

    assert.doesNotMatch(withoutComments, /\bDROP\s+TABLE\b/i);
    assert.doesNotMatch(withoutComments, /\bTRUNCATE\b/i);
    assert.doesNotMatch(withoutComments, /\bDELETE\s+FROM\b/i);
  }
});

test("R48-07 release hold is preserved", () => {
  assert.match(username, /DO NOT EXECUTE ON TEST POSTGRESQL YET/i);
  assert.match(business, /NOT PRODUCTION APPROVED/i);
  assert.match(profile, /NOT PRODUCTION APPROVED/i);
});