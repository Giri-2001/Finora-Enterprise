"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createProductionTrustedIpResolver } =
  require("./registrationProductionTrustedIp");

function configured() {
  return createProductionTrustedIpResolver({
    trustedProxyIps: ["10.10.10.10"],
    proxyHeaderVerified: true
  });
}

function request(peer, forwarded) {
  return { socket: { remoteAddress: peer },
    headers: { "x-forwarded-for": forwarded } };
}

test("01 disabled without verified proxy", () => {
  assert.throws(() => createProductionTrustedIpResolver(),
    /TRUSTED_PROXY_NOT_VERIFIED/);
});

test("02 missing proxy IP rejected", () => {
  assert.throws(() => createProductionTrustedIpResolver({
    proxyHeaderVerified: true, trustedProxyIps: []
  }), /TRUSTED_PROXY_NOT_VERIFIED/);
});

test("03 untrusted peer rejected", () => {
  assert.equal(configured()(request("8.8.8.8",
    "203.0.113.10")), null);
});

test("04 trusted peer single IP accepted", () => {
  assert.equal(configured()(request("10.10.10.10",
    "203.0.113.10")), "203.0.113.10");
});

test("05 forwarded IP chain rejected", () => {
  assert.equal(configured()(request("10.10.10.10",
    "1.1.1.1, 2.2.2.2")), null);
});

test("06 malformed IP rejected", () => {
  assert.equal(configured()(request("10.10.10.10",
    "unknown")), null);
});

test("07 missing header rejected", () => {
  assert.equal(configured()(request("10.10.10.10",
    undefined)), null);
});

test("08 IPv6 client accepted", () => {
  assert.equal(configured()(request("10.10.10.10",
    "2001:db8::1")), "2001:db8::1");
});

test("09 invalid proxy configuration rejected", () => {
  assert.throws(() => createProductionTrustedIpResolver({
    proxyHeaderVerified: true,
    trustedProxyIps: ["not-an-ip"]
  }), /TRUSTED_PROXY_NOT_VERIFIED/);
});
