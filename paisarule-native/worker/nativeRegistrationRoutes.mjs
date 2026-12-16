"use strict";

// PAISARULE R50E-R22
// Registration route contract only.
// No network dispatch or production activation.

const ORIGIN =
  "https://native-api.paisarule.com";

const USERNAME =
  /^[a-z][a-z0-9._]{3,23}$/;

const ROUTES = Object.freeze([

  ["USERNAME_AVAILABILITY",
    "GET",
    "/registration/username-availability"],

  ["REGISTRATION_INTENT",
    "POST",
    "/registration/intents"],

  ["OTP_SEND",
    "POST",
    "/registration/otp/send"],

  ["OTP_VERIFY",
    "POST",
    "/registration/otp/verify"],

  ["REGISTRATION_SUBMIT",
    "POST",
    "/registration/applications/submit"],

  ["PASSWORD_SETUP",
    "POST",
    "/registration/owner/setup-password"],

  ["RECOVERY_REQUEST",
    "POST",
    "/owner/auth/recovery/request"],

  ["RECOVERY_VERIFY",
    "POST",
    "/owner/auth/recovery/verify"],

  ["RECOVERY_RESET",
    "POST",
    "/owner/auth/recovery/reset"]

].map(([operation, method, path]) =>
  Object.freeze({
    operation,
    method,
    path,
    nativePath: "/native/v1" + path
  })
));

function denied(status) {
  return Object.freeze({
    success: false,
    status
  });
}

export function resolveNativeRegistrationRoute(
  request
) {

  try {

    const url = new URL(request.url);

    if (
      url.origin !== ORIGIN ||
      url.username ||
      url.password ||
      url.hash
    ) {
      return denied("HOST_DENIED");
    }

    const route = ROUTES.find(item =>
      item.nativePath === url.pathname
    );

    if (!route) {
      return denied("ROUTE_NOT_FOUND");
    }

    if (route.method !== request.method) {
      return denied("METHOD_NOT_ALLOWED");
    }

    if (
      request.headers.has("cookie") ||
      request.headers.has("origin") ||
      request.headers.has("sec-fetch-site")
    ) {
      return denied("REQUEST_NOT_AUTHORIZED");
    }

    let username;

    if (
      route.operation ===
        "USERNAME_AVAILABILITY"
    ) {

      const entries =
        Array.from(url.searchParams);

      if (
        entries.length !== 1 ||
        entries[0][0] !== "username" ||
        !USERNAME.test(entries[0][1])
      ) {
        return denied("INVALID_USERNAME_QUERY");
      }

      username = entries[0][1];

      if (
        request.body !== null ||
        request.headers.has("authorization")
      ) {
        return denied("INVALID_REQUEST");
      }

    } else if (
      url.search ||
      url.href.includes("?")
    ) {
      return denied("INVALID_QUERY");
    }

    return Object.freeze({
      success: true,
      status: "ROUTE_CONTRACT_MATCHED",

      operation: route.operation,
      method: route.method,
      existingPath: route.path,

      ...(username !== undefined
        ? { username }
        : {})
    });

  } catch {
    return denied("INVALID_REQUEST");
  }
}

export function listRegistrationRoutes() {
  return ROUTES;
}