"use strict";

// PAISARULE FAST-TRACK R10
//
// Manual-only, dependency-injected confirmation send route.
//
// No DB connection, no API key, no provider request,
// no automatic registration approval or email delivery.
//
// Disabled by default.
// Never accept recipient email from the request.
// Authorization must be verified by the trusted caller.

const ROUTE =
  "/registration/admin/applications/approval-confirmation/send";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function respond(res, statusCode, body) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(body));
}

function createApprovalConfirmationHttpRoute({
  enabled = false,
  authenticateAdmin,
  deliver
} = {}) {
  if (
    typeof authenticateAdmin !== "function" ||
    typeof deliver !== "function"
  ) {
    throw new Error("TRUSTED_ROUTE_DEPENDENCIES_REQUIRED");
  }

  return async function handle(req, res) {
    if (req.url !== ROUTE) {
      respond(res, 404, {
        success: false,
        error: "NOT_FOUND"
      });
      return;
    }

    if (req.method !== "POST") {
      respond(res, 405, {
        success: false,
        error: "METHOD_NOT_ALLOWED"
      });
      return;
    }

    if (enabled !== true) {
      respond(res, 503, {
        success: false,
        error: "CONFIRMATION_DELIVERY_DISABLED"
      });
      return;
    }

    let principal;

    try {
      principal = await authenticateAdmin(req);
    } catch {
      principal = null;
    }

    if (
      !principal ||
      principal.authenticated !== true ||
      principal.role !== "PAISARULE_ADMIN" ||
      principal.canSendApprovalConfirmations !== true
    ) {
      respond(res, 403, {
        success: false,
        error: "ADMIN_AUTHORIZATION_REQUIRED"
      });
      return;
    }

    let body;

    try {
      let length = 0;
      const chunks = [];

      for await (const chunk of req) {
        length += chunk.length;

        if (length > 2048) {
          throw new Error("BODY_TOO_LARGE");
        }

        chunks.push(chunk);
      }

      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch (error) {
      const tooLarge =
        error instanceof Error &&
        error.message === "BODY_TOO_LARGE";

      respond(res, tooLarge ? 413 : 400, {
        success: false,
        error: tooLarge ? "BODY_TOO_LARGE" : "INVALID_JSON"
      });
      return;
    }

    if (
      !body ||
      Array.isArray(body) ||
      typeof body !== "object" ||
      Object.keys(body).length !== 1 ||
      typeof body.registrationIntentId !== "string" ||
      !UUID.test(body.registrationIntentId)
    ) {
      respond(res, 400, {
        success: false,
        error: "INVALID_CONFIRMATION_REQUEST"
      });
      return;
    }

    try {
      const result = await deliver({
        authorized: true,
        registrationIntentId: body.registrationIntentId
      });

      if (
        !result ||
        typeof result.status !== "string" ||
        typeof result.success !== "boolean"
      ) {
        throw new Error("INVALID_DELIVERY_RESULT");
      }

      if (
        result.success === true &&
        result.status === "PROVIDER_ACCEPTED"
      ) {
        respond(res, 200, {
          success: true,
          status: "PROVIDER_ACCEPTED"
        });
        return;
      }

      const conflictStatuses = new Set([
        "DELIVERY_ALREADY_CLAIMED_OR_UNCONFIRMED",
        "APPROVED_RECIPIENT_NOT_VERIFIED",
        "INVALID_APPROVED_OWNER_PROFILE"
      ]);

      respond(res, conflictStatuses.has(result.status) ? 409 : 503, {
        success: false,
        error: conflictStatuses.has(result.status)
          ? result.status
          : "CONFIRMATION_DELIVERY_UNAVAILABLE"
      });
    } catch {
      // Never leak SQL, provider, token or credential details.
      respond(res, 503, {
        success: false,
        error: "CONFIRMATION_DELIVERY_UNAVAILABLE"
      });
    }
  };
}

module.exports = Object.freeze({
  ROUTE,
  createApprovalConfirmationHttpRoute
});