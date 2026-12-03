"use strict";

/*
 * PAISARULE D98
 *
 * Trusted server-side cookie issuance component.
 * NOT an HTTP route.
 * NOT connected to production.
 * Server must call issue() only with a session token
 * obtained from the successful trusted OTP login flow.
 */

const HOST = "durgiri-admin.paisarule.com";
const ORIGIN = "https://" + HOST;
const COOKIE = "__Host-pr_admin_session";

const TOKEN = /^[a-f0-9]{64}$/;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validPrincipal(p) {
  return Boolean(
    p &&
    p.role === "MASTER_ADMIN" &&
    p.adminId === "paisarule-master-admin" &&
    p.active === true &&
    p.stepUpVerified === true &&
    typeof p.sessionId === "string" &&
    UUID.test(p.sessionId)
  );
}

function createCloudAdminCookieIssuer(options = {}) {
  if (options.enabled !== true) {
    return Object.freeze({
      async issue() {
        return {
          success: false,
          error: "CLOUD_COOKIE_ISSUANCE_DISABLED"
        };
      }
    });
  }

  const service = options.sessionService;
  const verifyAccess = options.verifyAccess;

  if (
    !service ||
    typeof service.verifySession !== "function" ||
    typeof verifyAccess !== "function"
  ) {
    throw new Error("CLOUD_COOKIE_DEPENDENCIES_REQUIRED");
  }

  async function issue(req, res, trustedSessionToken) {
    /*
     * A real server integration MUST ensure:
     * - OTP authentication succeeded.
     * - The token comes from that server-side result.
     * - The token was never accepted from request JSON.
     * - Access identity is cryptographically verified.
     */

    if (
      !req ||
      !res ||
      req.method !== "POST" ||
      req.headers?.host !== HOST ||
      req.headers?.origin !== ORIGIN ||
      req.headers?.["sec-fetch-site"] !== "same-origin"
    ) {
      return {
        success: false,
        error: "CLOUD_REQUEST_DENIED"
      };
    }

    if (
      typeof trustedSessionToken !== "string" ||
      !TOKEN.test(trustedSessionToken)
    ) {
      return {
        success: false,
        error: "SESSION_TOKEN_INVALID"
      };
    }

    let accessVerified = false;

    try {
      accessVerified =
        await verifyAccess(req) === true;
    } catch {
      accessVerified = false;
    }

    if (!accessVerified) {
      return {
        success: false,
        error: "CLOUDFLARE_ACCESS_REQUIRED"
      };
    }

    let principal = null;

    try {
      principal = await service.verifySession(
        trustedSessionToken
      );
    } catch {
      return {
        success: false,
        error: "SESSION_VERIFICATION_UNAVAILABLE"
      };
    }

    if (!validPrincipal(principal)) {
      return {
        success: false,
        error: "VERIFIED_MASTER_ADMIN_REQUIRED"
      };
    }

    const cookie =
      COOKIE + "=" + trustedSessionToken +
      "; Path=/; Secure; HttpOnly; SameSite=Strict";

    /*
     * Cookie has no Domain attribute.
     * __Host- requires Secure and Path=/.
     * Session expiration remains server-authoritative.
     */

    if (
      typeof res.setHeader !== "function" ||
      res.headersSent === true
    ) {
      return {
        success: false,
        error: "RESPONSE_NOT_WRITABLE"
      };
    }

    res.setHeader("Set-Cookie", cookie);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Pragma", "no-cache");

    return {
      success: true,
      authenticated: true,
      role: "MASTER_ADMIN"
    };
  }

  return Object.freeze({ issue });
}

module.exports = Object.freeze({
  createCloudAdminCookieIssuer
});