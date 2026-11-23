"use strict";

const SEND = "/registration/otp/send";
const VERIFY = "/registration/otp/verify";

/*
 * INTERNAL LOCALHOST GATE.
 *
 * This gate must be the only server.js entry point
 * to both standalone OTP routes.
 *
 * It creates no listener, connections or mail.
 * Not suitable as a public reverse-proxy policy.
 */

function isLoopback(address) {
  return address === "127.0.0.1" ||
    address === "::1";
}

function matchesRoute(target, path) {
  return target === path ||
    target.startsWith(path + "?");
}

function deny(res) {
  res.writeHead(403, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });

  res.end(JSON.stringify({
    success: false,
    status: "OTP_LOCAL_ACCESS_ONLY"
  }));
}

function createRegistrationOtpLocalSecurityGate({
  sendRoute,
  verifyRoute,
  host,
  railwayProjectId
} = {}) {
  if (!sendRoute ||
      typeof sendRoute.handle !== "function" ||
      !verifyRoute ||
      typeof verifyRoute.handle !== "function") {
    throw new TypeError("BOTH_OTP_ROUTES_REQUIRED");
  }

  // Explicitly fail closed for other binding hosts
  // and for any Railway project environment.
  if (host !== "127.0.0.1" ||
      typeof railwayProjectId === "string" &&
        railwayProjectId.length > 0) {
    throw new TypeError("LOCALHOST_ONLY_CONFIGURATION");
  }

  async function handle(req, res) {
    const target = req && req.url;

    if (typeof target !== "string") {
      return false;
    }

    const route = matchesRoute(target, SEND)
      ? sendRoute
      : matchesRoute(target, VERIFY)
        ? verifyRoute
        : null;

    if (!route) {
      return false;
    }

    const socket = req && req.socket;

    if (!socket ||
        !isLoopback(socket.remoteAddress) ||
        !isLoopback(socket.localAddress)) {
      deny(res);
      return true;
    }

    try {
      const handled = await route.handle(req, res);

      if (handled !== true && !res.writableEnded) {
        res.writeHead(503, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store"
        });
        res.end(JSON.stringify({
          success: false,
          status: "OTP_ROUTE_UNAVAILABLE"
        }));
      }
    } catch {
      if (!res.writableEnded) {
        res.writeHead(503, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store"
        });
        res.end(JSON.stringify({
          success: false,
          status: "OTP_ROUTE_UNAVAILABLE"
        }));
      }
    }

    return true;
  }

  return Object.freeze({ handle });
}

module.exports = Object.freeze({
  createRegistrationOtpLocalSecurityGate
});