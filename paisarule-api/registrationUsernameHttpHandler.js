"use strict";

const {
  createUsernameAvailabilityService
} = require("./registrationUsernameAvailability");

const ROUTE =
  "/registration/username-availability";

function send(res, status, payload) {
  const body = JSON.stringify(payload);

  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });

  res.end(body);
}

function createUsernameHttpHandler(options) {
  // Production must inject a PostgreSQL-backed
  // repository. Never use an in-memory username list
  // to return authoritative availability.
  const service =
    createUsernameAvailabilityService(options);

  return async function handleUsernameRequest(req, res) {
    if (req.method !== "GET") {
      send(res, 405, {
        success: false,
        verified: false,
        error: "METHOD_NOT_ALLOWED"
      });
      return;
    }

    if (
      typeof req.url !== "string" ||
      req.url.length > 512
    ) {
      send(res, 400, {
        success: false,
        verified: false,
        error: "INVALID_REQUEST"
      });
      return;
    }

    let url;

    try {
      url = new URL(req.url, "http://localhost");
    } catch {
      send(res, 400, {
        success: false,
        verified: false,
        error: "INVALID_REQUEST"
      });
      return;
    }

    if (url.pathname !== ROUTE) {
      send(res, 404, {
        success: false,
        verified: false,
        error: "NOT_FOUND"
      });
      return;
    }

    const values = url.searchParams.getAll("username");

    if (
      values.length !== 1 ||
      url.searchParams.size !== 1 ||
      values[0].length > 256
    ) {
      send(res, 400, {
        success: false,
        verified: false,
        error: "INVALID_REQUEST"
      });
      return;
    }

    const result = await service.checkAvailability(
      values[0]
    );

    if (result.reason === "AVAILABILITY_CHECK_UNAVAILABLE") {
      send(res, 503, {
        success: false,
        verified: false,
        available: false,
        error: "AVAILABILITY_CHECK_UNAVAILABLE"
      });
      return;
    }

    if (
      result.reason === "INVALID_USERNAME_FORMAT" ||
      result.reason === "RESERVED_USERNAME"
    ) {
      send(res, 400, {
        success: false,
        verified: false,
        available: false,
        error: result.reason
      });
      return;
    }

    // verified=true means the trusted repository
    // completed the existence lookup successfully.
    // It does NOT reserve the username.
    send(res, 200, {
      success: true,
      verified: true,
      username: result.username,
      available: result.available
    });
  };
}

module.exports = {
  ROUTE,
  createUsernameHttpHandler
};