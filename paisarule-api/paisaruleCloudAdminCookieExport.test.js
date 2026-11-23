"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { readSessionCookie } =
  require("./paisaruleCloudAdminCloudSessionHttp");

const NAME = "__Host-pr_admin_session";
const TOKEN = "a".repeat(64);

function req(cookie) {
  return { headers: { cookie } };
}

test("01 parser exported", () => {
  assert.equal(typeof readSessionCookie, "function");
});

test("02 valid session token accepted", () => {
  assert.equal(readSessionCookie(req(
    NAME + "=" + TOKEN)), TOKEN);
});

test("03 unrelated cookie ignored", () => {
  assert.equal(readSessionCookie(req(
    "other=123; " + NAME + "=" + TOKEN)), TOKEN);
});

test("04 missing session cookie denied", () => {
  assert.equal(readSessionCookie(req("other=123")), null);
});

test("05 duplicate session cookies denied", () => {
  const raw = NAME + "=" + TOKEN + "; " +
    NAME + "=" + TOKEN;
  assert.equal(readSessionCookie(req(raw)), null);
});

test("06 uppercase hex token denied", () => {
  assert.equal(readSessionCookie(req(
    NAME + "=" + "A".repeat(64))), null);
});

test("07 incorrect token length denied", () => {
  assert.equal(readSessionCookie(req(
    NAME + "=" + "a".repeat(63))), null);
});

test("08 oversized cookie header denied", () => {
  const raw = "other=" + "x".repeat(4100) +
    "; " + NAME + "=" + TOKEN;
  assert.equal(readSessionCookie(req(raw)), null);
});

test("09 missing cookie header denied", () => {
  assert.equal(readSessionCookie({ headers: {} }), null);
});
