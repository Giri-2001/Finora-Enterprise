"use strict";

// PAISARULE_C_ADMIN_R3
// Device-independent Master Admin API foundation.
// All real authorization and persistence are server-side.
// No Electron, USB, localhost or device-bound database.

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const PREFIX = "/admin/v1";

function reply(status, body) {
  return { status, body };
}

function fail(status, error) {
  return reply(status, {
    success: false,
    error
  });
}

function validDependencies(deps) {
  return Boolean(
    deps &&
    typeof deps.verifySession === "function" &&
    typeof deps.listPending === "function" &&
    typeof deps.listHistory === "function" &&
    typeof deps.reviewApplication === "function"
  );
}

async function dispatchCloudAdmin(request, deps) {
  if (!validDependencies(deps)) {
    return fail(503, "CLOUD_ADMIN_NOT_CONFIGURED");
  }

  const req = request || {};
  const method = req.method;
  const path = req.path;

  const pendingPath = PREFIX + "/applications/pending";
  const historyPath = PREFIX + "/applications/history";
  const reviewPath = PREFIX + "/applications/review";

  if (![pendingPath, historyPath, reviewPath].includes(path)) {
    return fail(404, "ADMIN_ROUTE_NOT_FOUND");
  }

  if (!["GET", "POST"].includes(method)) {
    return fail(405, "METHOD_NOT_ALLOWED");
  }

  const auth =
    (req.headers || {}).authorization ||
    (req.headers || {}).Authorization ||
    "";

  if (
    typeof auth !== "string" ||
    !/^Bearer [A-Za-z0-9._~-]{20,4096}$/.test(auth)
  ) {
    return fail(401, "ADMIN_SESSION_REQUIRED");
  }

  let admin;

  try {
    admin = await deps.verifySession(auth.slice(7));
  } catch {
    return fail(401, "ADMIN_SESSION_INVALID");
  }

  if (
    !admin ||
    admin.role !== "MASTER_ADMIN" ||
    admin.active !== true ||
    typeof admin.adminId !== "string" ||
    !admin.adminId.trim() ||
    typeof admin.sessionId !== "string" ||
    !admin.sessionId.trim()
  ) {
    return fail(403, "MASTER_ADMIN_ACCESS_DENIED");
  }

  try {
    if (path === pendingPath) {
      if (method !== "GET") {
        return fail(405, "METHOD_NOT_ALLOWED");
      }

      const rows = await deps.listPending({
        adminId: admin.adminId,
        limit: 100
      });

      if (!Array.isArray(rows) || rows.length > 100) {
        return fail(502, "INVALID_PENDING_RESPONSE");
      }

      return reply(200, {
        success: true,
        applications: rows,
        count: rows.length
      });
    }

    if (path === historyPath) {
      if (method !== "GET") {
        return fail(405, "METHOD_NOT_ALLOWED");
      }

      const allowed = [
        "ALL",
        "PENDING",
        "APPROVED",
        "REJECTED"
      ];

      const status = req.query?.status || "ALL";

      if (!allowed.includes(status)) {
        return fail(400, "INVALID_HISTORY_FILTER");
      }

      const rows = await deps.listHistory({
        adminId: admin.adminId,
        status,
        limit: 100
      });

      if (!Array.isArray(rows) || rows.length > 100) {
        return fail(502, "INVALID_HISTORY_RESPONSE");
      }

      return reply(200, {
        success: true,
        applications: rows,
        count: rows.length,
        status
      });
    }

    if (method !== "POST") {
      return fail(405, "METHOD_NOT_ALLOWED");
    }

    // Approve / Reject is a privileged write operation.
    if (admin.stepUpVerified !== true) {
      return fail(403, "ADMIN_STEP_UP_REQUIRED");
    }

    const body = req.body;

    if (!body || typeof body !== "object" ||
        Array.isArray(body)) {
      return fail(400, "INVALID_REVIEW_REQUEST");
    }

    const id = body.registrationIntentId;
    const decision = body.decision;

    if (
      typeof id !== "string" ||
      !UUID.test(id) ||
      !["APPROVED", "REJECTED"].includes(decision)
    ) {
      return fail(400, "INVALID_REVIEW_REQUEST");
    }

    if (
      decision === "REJECTED" &&
      (
        typeof body.reason !== "string" ||
        body.reason.trim().length < 10 ||
        body.reason.trim().length > 500
      )
    ) {
      return fail(400, "REJECTION_REASON_REQUIRED");
    }

    if (
      decision === "APPROVED" &&
      body.reason !== undefined
    ) {
      return fail(400, "UNEXPECTED_REVIEW_REASON");
    }

    // Adapter must enforce an atomic, idempotent review transition.
    const result = await deps.reviewApplication({
      adminId: admin.adminId,
      sessionId: admin.sessionId,
      registrationIntentId: id,
      decision,
      reason:
        decision === "REJECTED"
          ? body.reason.trim()
          : null
    });

    if (
      !result ||
      result.registrationIntentId !== id ||
      result.status !== decision
    ) {
      return fail(409, "REVIEW_OUTCOME_NOT_CONFIRMED");
    }

    return reply(200, {
      success: true,
      data: result
    });
  } catch {
    return fail(503, "CLOUD_ADMIN_OPERATION_UNAVAILABLE");
  }
}

module.exports = {
  dispatchCloudAdmin
};