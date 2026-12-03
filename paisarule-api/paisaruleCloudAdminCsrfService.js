"use strict";

/*
 * PAISARULE D116
 * Cloud Admin CSRF service.
 *
 * Not connected to server.js.
 * Disabled by default.
 * Secret must be supplied by the trusted server.
 */

const crypto = require("node:crypto");

const HOST = "durgiri-admin.paisarule.com";
const ORIGIN = "https://" + HOST;

const COOKIE = "__Host-pr_admin_csrf";
const SESSION_COOKIE = "__Host-pr_admin_session";

const TTL_SECONDS = 600;

const HEX64 = /^[a-f0-9]{64}$/;
const TOKEN = /^([0-9]{10})\.([a-f0-9]{64})$/;

function readCookie(req, name) {
  const raw = req.headers?.cookie;

  if (typeof raw !== "string" || raw.length > 4096) {
    return null;
  }

  let result = null;

  for (const part of raw.split(";")) {
    const pos = part.indexOf("=");

    if (pos < 0) continue;

    const key = part.slice(0, pos).trim();
    const value = part.slice(pos + 1).trim();

    if (key !== name) continue;

    if (result !== null || !HEX64.test(value)) {
      return null;
    }

    result = value;
  }

  return result;
}

function validOrigin(req, forIssue) {
  return (
    req?.headers?.host === HOST &&
    (
      forIssue
        ? (
            req.headers.origin === undefined ||
            req.headers.origin === ORIGIN
          )
        : req.headers.origin === ORIGIN
    ) &&
    req.headers["sec-fetch-site"] === "same-origin" &&
    req.method === (forIssue ? "GET" : "POST")
  );
}

function createCloudAdminCsrfService(options = {}) {
  if (options.enabled !== true) {
    return Object.freeze({
      async issue() {
        return { success: false, error: "CSRF_DISABLED" };
      },
      async verifyCsrf() {
        return false;
      }
    });
  }

  const secret = options.secret;
  const verifyAccess = options.verifyAccess;
  const sessionService = options.sessionService;

  if (
    !Buffer.isBuffer(secret) ||
    secret.length < 32 ||
    typeof verifyAccess !== "function" ||
    !sessionService ||
    typeof sessionService.verifySession !== "function"
  ) {
    throw Error("CSRF_DEPENDENCIES_REQUIRED");
  }

  function binding(sessionToken) {
    if (!sessionToken) return "ANONYMOUS";

    return crypto.createHash("sha256")
      .update(sessionToken)
      .digest("hex");
  }

  function signature(nonce, expiry, sessionToken) {
    return crypto.createHmac("sha256", secret)
      .update("PAISARULE_ADMIN_CSRF_V1")
      .update(":")
      .update(nonce)
      .update(":")
      .update(String(expiry))
      .update(":")
      .update(binding(sessionToken))
      .digest("hex");
  }

  async function activeSession(req) {
    const token = readCookie(req, SESSION_COOKIE);

    if (!token) {
      return { present: false, valid: true, token: null };
    }

    try {
      const principal =
        await sessionService.verifySession(token);

      const valid = Boolean(
        principal &&
        principal.role === "MASTER_ADMIN" &&
        principal.adminId === "paisarule-master-admin" &&
        principal.active === true &&
        principal.stepUpVerified === true
      );

      return {
        present: true,
        valid,
        token: valid ? token : null
      };
    } catch {
      return { present: true, valid: false, token: null };
    }
  }

  async function issue(req, res) {
    if (!validOrigin(req, true)) {
      return { success: false, error: "CSRF_ORIGIN_DENIED" };
    }

    let allowed = false;

    try {
      allowed = await verifyAccess(req) === true;
    } catch {
      allowed = false;
    }

    if (!allowed) {
      return { success: false, error: "ACCESS_REQUIRED" };
    }

    const session = await activeSession(req);

    if (!session.valid) {
      return { success: false, error: "SESSION_INVALID" };
    }

    if (
      !res ||
      typeof res.setHeader !== "function" ||
      res.headersSent === true
    ) {
      return { success: false, error: "RESPONSE_UNAVAILABLE" };
    }

    const nonce = crypto.randomBytes(32).toString("hex");

    const expiry =
      Math.floor(Date.now() / 1000) + TTL_SECONDS;

    const mac = signature(nonce, expiry, session.token);

    res.setHeader(
      "Set-Cookie",
      COOKIE + "=" + nonce +
      "; Path=/; Secure; HttpOnly; SameSite=Strict; " +
      "Max-Age=" + TTL_SECONDS
    );

    res.setHeader("Cache-Control", "no-store");

    return {
      success: true,
      csrfToken: expiry + "." + mac,
      expiresAt: expiry
    };
  }

  async function verifyCsrf(input) {
    const req = input?.req || input;

    if (!validOrigin(req, false)) return false;

    const nonce = readCookie(req, COOKIE);

    const header = req.headers?.["x-pr-admin-csrf"];

    if (!nonce || typeof header !== "string") {
      return false;
    }

    const match = TOKEN.exec(header);

    if (!match) return false;

    const expiry = Number(match[1]);
    const now = Math.floor(Date.now() / 1000);

    if (
      !Number.isSafeInteger(expiry) ||
      expiry < now ||
      expiry > now + TTL_SECONDS
    ) {
      return false;
    }

    const session = await activeSession(req);

    if (!session.valid) return false;

    const expected = Buffer.from(
      signature(nonce, expiry, session.token),
      "hex"
    );

    const received = Buffer.from(match[2], "hex");

    return (
      expected.length === received.length &&
      crypto.timingSafeEqual(expected, received)
    );
  }

  return Object.freeze({ issue, verifyCsrf });
}

module.exports = Object.freeze({
  createCloudAdminCsrfService
});