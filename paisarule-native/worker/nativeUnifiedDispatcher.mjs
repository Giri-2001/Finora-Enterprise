"use strict";

// PAISARULE R50E-R26
// Unified local server integration.
// Not the deployed Worker entry.
// No production activation.

import {
  createNativeWorkerAuth
} from "./nativeWorkerAuth.mjs";

import {
  createNativeHttpRouter
} from "./nativeHttpRouter.mjs";

import {
  createNativeRegistrationGateway
} from "./nativeRegistrationGateway.mjs";

import {
  createNativePasswordGateway
} from "./nativePasswordGateway.mjs";

import {
  listRegistrationRoutes
} from "./nativeRegistrationRoutes.mjs";

const ORIGIN =
  "https://native-api.paisarule.com";

const PREFIX = "/native/v1";

const AUTH_ROUTES = [
  ["HEALTH", "GET", PREFIX + "/health"],
  ["LOGIN", "POST", PREFIX + "/owner/auth/login"],
  ["SESSION", "GET", PREFIX + "/owner/auth/session"],
  ["TOUCH", "POST", PREFIX + "/owner/auth/session/touch"],
  ["LOGOUT", "POST", PREFIX + "/owner/auth/session/logout"]
];

const PASSWORD_OPERATIONS = new Set([
  "PASSWORD_SETUP",
  "RECOVERY_REQUEST",
  "RECOVERY_VERIFY",
  "RECOVERY_RESET"
]);

const ROUTES = Object.freeze([

  ...AUTH_ROUTES.map(([operation, method, path]) =>
    Object.freeze({
      operation,
      method,
      path,
      group: "AUTH"
    })
  ),

  ...listRegistrationRoutes().map(route =>
    Object.freeze({
      operation: route.operation,
      method: route.method,
      path: route.nativePath,

      group: PASSWORD_OPERATIONS.has(route.operation)
        ? "PASSWORD"
        : "REGISTRATION"
    })
  )

]);

function reply(httpStatus, data) {

  return new Response(
    JSON.stringify(data),
    {
      status: httpStatus,
      headers: {
        "Content-Type":
          "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer"
      }
    }
  );
}

function deny(httpStatus, status) {
  return reply(httpStatus, {
    success: false,
    status
  });
}

export function listNativeRoutes() {
  return ROUTES;
}

export function createUnifiedNativeDispatcher({
  enabled = false,
  testOnly = false,
  ownerAuthSecretHex,
  registrationSecretHex,
  upstreamFetch,
  resolveTrustedIngress
} = {}) {

  if (enabled && testOnly !== true) {
    throw Error("LOCAL_TEST_MODE_REQUIRED");
  }

  if (
    enabled &&
    (
      !/^[a-f0-9]{64}$/i.test(
        ownerAuthSecretHex || ""
      ) ||
      !/^[a-f0-9]{64}$/.test(
        registrationSecretHex || ""
      ) ||
      typeof upstreamFetch !== "function" ||
      typeof resolveTrustedIngress !== "function"
    )
  ) {
    throw Error("TRUSTED_DEPENDENCIES_REQUIRED");
  }

  const allowedUpstream = new Map(

    ROUTES
      .filter(route => route.operation !== "HEALTH")
      .map(route => [
        route.path.slice(PREFIX.length),
        route.method
      ])

  );

  // Exact upstream host and route allowlist.
  // No arbitrary URL forwarding.

  async function restrictedFetch(input, options = {}) {

    const url = new URL(input);

    if (
      url.origin !== "https://api.paisarule.com" ||
      url.username ||
      url.password ||
      url.hash ||
      allowedUpstream.get(url.pathname) !==
        options.method
    ) {
      throw Error("UPSTREAM_ROUTE_DENIED");
    }

    if (
      url.pathname ===
        "/registration/username-availability"
    ) {

      const entries =
        Array.from(url.searchParams);

      if (
        entries.length !== 1 ||
        entries[0][0] !== "username" ||
        !/^[a-z][a-z0-9._]{3,23}$/
          .test(entries[0][1])
      ) {
        throw Error("UPSTREAM_QUERY_DENIED");
      }

    } else if (
      url.search ||
      url.href.includes("?")
    ) {
      throw Error("UPSTREAM_QUERY_DENIED");
    }

    return upstreamFetch(url.href, {
      ...options,
      redirect: "manual"
    });
  }

  const auth = enabled
    ? createNativeWorkerAuth({
        enabled: true,
        secretHex: ownerAuthSecretHex,
        upstreamFetch: restrictedFetch,
        resolveTrustedIngress
      })
    : null;

  const authRouter = enabled
    ? createNativeHttpRouter({
        enabled: true,
        testOnly: true,
        auth
      })
    : null;

  const registration = enabled
    ? createNativeRegistrationGateway({
        enabled: true,
        testOnly: true,
        secretHex: registrationSecretHex,
        upstreamFetch: restrictedFetch,
        resolveTrustedIngress
      })
    : null;

  const password = enabled
    ? createNativePasswordGateway({
        enabled: true,
        testOnly: true,
        secretHex: ownerAuthSecretHex,
        upstreamFetch: restrictedFetch,
        resolveTrustedIngress
      })
    : null;

  async function handle(request) {

    try {

      const url = new URL(request.url);

      if (
        url.origin !== ORIGIN ||
        url.username ||
        url.password ||
        url.hash
      ) {
        return deny(403, "HOST_DENIED");
      }

      const route = ROUTES.find(
        item => item.path === url.pathname
      );

      if (!route) {
        return deny(404, "ROUTE_NOT_FOUND");
      }

      if (request.method !== route.method) {
        return deny(405, "METHOD_NOT_ALLOWED");
      }

      if (
        route.operation !== "USERNAME_AVAILABILITY" &&
        (url.search || url.href.includes("?"))
      ) {
        return deny(400, "INVALID_QUERY");
      }

      if (
        request.headers.has("cookie") ||
        request.headers.has("origin") ||
        request.headers.has("sec-fetch-site") ||
        request.headers.has("cf-worker") ||
        request.headers.has("content-encoding") ||
        request.headers.has("transfer-encoding")
      ) {
        return deny(403, "REQUEST_DENIED");
      }

      if (route.operation === "HEALTH") {

        return reply(200, {
          success: true,
          status: "NATIVE_DISPATCHER_LOCAL_TEST",
          configuredRoutes: ROUTES.length,
          productionEnabled: false
        });
      }

      if (!enabled) {
        return deny(503, "NATIVE_SERVICE_DISABLED");
      }

      if (route.group === "AUTH") {
        return await authRouter.handle(request);
      }

      if (route.group === "REGISTRATION") {
        return await registration.handle(request);
      }

      if (route.group === "PASSWORD") {
        return await password.handle(request);
      }

      return deny(404, "ROUTE_NOT_FOUND");

    } catch {

      return deny(
        503,
        "NATIVE_SERVICE_UNAVAILABLE"
      );
    }
  }

  return Object.freeze({ handle });
}