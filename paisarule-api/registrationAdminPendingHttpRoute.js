"use strict";

// PAISARULE C5-T2-R5
// Admin-only pending application HTTP handler.
// NOT wired to server.js.
// Never trust browser-supplied admin flags or role fields.

const {
  listPendingRegistrationApplications
} = require("./registrationAdminPendingRepository");

function reply(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}

function createRegistrationAdminPendingHttpRoute({
  authenticateAdmin,
  pool
}) {
  if (typeof authenticateAdmin !== "function") {
    throw new Error("ADMIN_AUTHENTICATOR_REQUIRED");
  }

  if (!pool || typeof pool.connect !== "function") {
    throw new Error("DATABASE_POOL_REQUIRED");
  }

  return async function handle(req, res) {
    if (!req || !res) {
      throw new Error("HTTP_OBJECTS_REQUIRED");
    }

    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      reply(res, 405, {
        success: false,
        error: "METHOD_NOT_ALLOWED"
      });
      return;
    }

    let principal;

    try {
      // Must be bound to a server-verified administrator session.
      // No access token is logged or returned.
      principal = await authenticateAdmin(req);
    } catch (_) {
      reply(res, 401, {
        success: false,
        error: "ADMIN_AUTHENTICATION_REQUIRED"
      });
      return;
    }

    if (!principal || principal.authenticated !== true) {
      reply(res, 401, {
        success: false,
        error: "ADMIN_AUTHENTICATION_REQUIRED"
      });
      return;
    }

    if (
      principal.role !== "PAISARULE_ADMIN" ||
      principal.canReviewRegistrations !== true
    ) {
      reply(res, 403, {
        success: false,
        error: "ADMIN_PERMISSION_DENIED"
      });
      return;
    }

    let client;

    try {
      client = await pool.connect();

      const applications = await listPendingRegistrationApplications({
        client,
        authorized: true,
        limit: 100
      });

      reply(res, 200, {
        success: true,
        status: "READY",
        applications
      });
    } catch (_) {
      if (!res.writableEnded) {
        reply(res, 503, {
          success: false,
          error: "ADMIN_PENDING_SERVICE_UNAVAILABLE"
        });
      }
    } finally {
      if (client && typeof client.release === "function") {
        client.release();
      }
    }
  };
}

module.exports = {
  createRegistrationAdminPendingHttpRoute
};