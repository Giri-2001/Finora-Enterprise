"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const page = fs.readFileSync(
  path.join(
    root, "app/renderer/v2/pages/auth",
    "PaisaruleOwnerPasswordSetup.tsx"
  ), "utf8"
);

const css = fs.readFileSync(
  path.join(
    root, "app/renderer/v2/pages/auth",
    "PaisaruleOwnerPasswordSetup.css"
  ), "utf8"
);

test("01 setup page provides password fields", () => {
  assert.match(page, /New Password/);
  assert.match(page, /Confirm Password/);
  assert.match(page, /autoComplete="new-password"/);
});

test("02 setup disabled by default", () => {
  assert.match(page, /enabled = false/);
  assert.match(page, /!enabled/);
});

test("03 exact backend endpoint contract", () => {
  assert.match(
    page,
    /\/registration\/owner\/setup-password/
  );
  assert.match(page, /method: "POST"/);
});

test("04 token format checked", () => {
  assert.match(
    page,
    /\^\[A-Za-z0-9_-\]\{43\}\$/
  );
});

test("05 password confirmation required", () => {
  assert.match(
    page,
    /password !== confirmPassword/
  );
});

test("06 password length protected", () => {
  assert.match(page, /value\.length >= 12/);
  assert.match(page, /value\.length <= 128/);
});

test("07 sensitive requests do not use URL query", () => {
  assert.match(page, /body: JSON\.stringify/);
  assert.doesNotMatch(page, /localStorage|sessionStorage/);
});

test("08 no cache and no referrer", () => {
  assert.match(page, /cache: "no-store"/);
  assert.match(page, /referrerPolicy: "no-referrer"/);
});

test("09 success requires backend confirmation", () => {
  assert.match(page, /PASSWORD_SETUP_COMPLETE/);
  assert.match(page, /response\.ok/);
});

test("10 never auto-login or bypass reception", () => {
  assert.doesNotMatch(
    page,
    /ReceptionPage|setAuthenticated|OWNER_SESSION_ACTIVE/
  );
});

test("11 all five existing themes", () => {
  for (const theme of [
    "imperial-gold",
    "royal-navy",
    "amethyst",
    "emerald",
    "obsidian"
  ]) {
    assert.match(page, new RegExp(theme));
  }
});

test("12 responsive mobile layout", () => {
  assert.match(css, /@media \(max-width: 480px\)/);
  assert.match(css, /width: min\(100%, 480px\)/);
});