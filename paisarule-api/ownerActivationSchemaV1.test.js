"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const sql = fs.readFileSync(
  path.join(
    __dirname,
    "migrations",
    "ownerActivationSchemaV1.sql"
  ),
  "utf8"
);

test("01 migration is transactional", () => {
  assert.match(sql, /\bBEGIN;/);
  assert.match(sql, /\bCOMMIT;/);
});

test("02 owner setup invitation table exists", () => {
  assert.match(
    sql,
    /CREATE TABLE public\.paisarule_owner_setup_invitations/
  );
});

test("03 owner credentials table exists", () => {
  assert.match(
    sql,
    /CREATE TABLE public\.paisarule_owner_credentials/
  );
});

test("04 both tables reference registration applications", () => {
  const matches = sql.match(
    /REFERENCES public\.paisarule_registration_applications/g
  ) || [];

  assert.equal(matches.length, 2);
});

test("05 setup token uses unique hash", () => {
  assert.match(
    sql,
    /token_hash CHAR\(64\) NOT NULL UNIQUE/
  );
  assert.match(
    sql,
    /pr_owner_setup_token_hash_format/
  );
});

test("06 expiry and single-use fields exist", () => {
  for (const field of [
    "issued_at",
    "expires_at",
    "consumed_at",
    "revoked_at"
  ]) {
    assert.match(sql, new RegExp("\\b" + field + "\\b"));
  }
});

test("07 email delivery uncertainty tracked", () => {
  assert.match(sql, /DELIVERY_UNCERTAIN/);
  assert.match(sql, /PROVIDER_ACCEPTED/);
  assert.match(sql, /NOT_SENT/);
});

test("08 password hash only schema", () => {
  assert.match(
    sql,
    /password_hash TEXT NOT NULL/
  );

  assert.doesNotMatch(
    sql,
    /^\s*(?:plaintext_password|raw_token)\s+/mi
  );
});

test("09 no destructive schema commands", () => {
  assert.doesNotMatch(
    sql,
    /\b(DROP|TRUNCATE|DELETE|UPDATE|ALTER)\b\s+(?:TABLE|FROM|public\.)/i
  );
});

test("10 no existing registration table changes", () => {
  assert.doesNotMatch(
    sql,
    /ALTER TABLE\s+public\.paisarule_registration/i
  );
});

test("11 no owner wallet or subscription changes", () => {
  assert.doesNotMatch(
    sql,
    /\bCREATE TABLE\b[^;]*\b(wallet|subscription)\b/i
  );
});

test("12 no silent migration reuse", () => {
  assert.doesNotMatch(
    sql,
    /CREATE TABLE IF NOT EXISTS/i
  );
});