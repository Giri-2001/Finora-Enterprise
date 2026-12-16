"use strict";

// PAISARULE R50E-R23
// Server-only local integration.
// Never package into EXE or APK.
// Production activation prohibited.

import {
  createRegistrationWorker
} from "../../paisarule-registration-worker/registration-original.mjs";

import {
  resolveNativeRegistrationRoute
} from "./nativeRegistrationRoutes.mjs";

const WEBSITE = "https://paisarule.com";

const OPERATIONS = new Set([
  "USERNAME_AVAILABILITY",
  "REGISTRATION_INTENT",
  "OTP_SEND",
  "OTP_VERIFY",
  "REGISTRATION_SUBMIT"
]);

const TOKEN = /^Bearer [a-f0-9]{64}$/;

const MAX_BODY = 65536;

function deny(httpStatus, error) {

  return new Response(
    JSON.stringify({
      success: false,
      error
    }),
    {
      status: httpStatus,
      headers: {
        "Content-Type":
          "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"
      }
    }
  );
}

export function createNativeRegistrationGateway({
  enabled = false,
  testOnly = false,
  secretHex,
  upstreamFetch,
  resolveTrustedIngress
} = {}) {

  if (enabled && testOnly !== true) {
    throw Error("LOCAL_TEST_MODE_REQUIRED");
  }

  if (
    enabled &&
    (
      !/^[a-f0-9]{64}$/.test(secretHex || "") ||
      typeof upstreamFetch !== "function" ||
      typeof resolveTrustedIngress !== "function"
    )
  ) {
    throw Error("TRUSTED_DEPENDENCIES_REQUIRED");
  }

  const existing = enabled
    ? createRegistrationWorker(upstreamFetch)
    : null;

  async function handle(request) {

    if (!enabled) {
      return deny(
        503,
        "NATIVE_REGISTRATION_DISABLED"
      );
    }

    try {

      const route =
        resolveNativeRegistrationRoute(request);

      if (!route.success) {
        return deny(400, route.status);
      }

      if (!OPERATIONS.has(route.operation)) {
        return deny(404, "ROUTE_NOT_CONNECTED");
      }

      if (
        request.headers.has("cf-worker") ||
        request.headers.has("content-encoding") ||
        request.headers.has("transfer-encoding")
      ) {
        return deny(403, "REQUEST_DENIED");
      }

      const ingress =
        await resolveTrustedIngress(request);

      if (
        ingress?.verified !== true ||
        typeof ingress.clientIp !== "string" ||
        !ingress.clientIp ||
        ingress.clientIp === "2a06:98c0:3600::103"
      ) {
        return deny(
          403,
          "TRUSTED_INGRESS_REQUIRED"
        );
      }

      // Internal server request only.
      // Client-supplied forwarding/signature headers
      // are never copied.

      const headers = new Headers({
        Accept: "application/json",
        "cf-connecting-ip": ingress.clientIp,
        Origin: WEBSITE
      });

      let target = WEBSITE + route.existingPath;

      if (
        route.operation ===
        "USERNAME_AVAILABILITY"
      ) {

        target += "?username=" + route.username;

        return await existing.fetch(
          new Request(target, {
            method: "GET",
            headers
          }),
          {
            PAISARULE_REGISTRATION_GATEWAY_SECRET_HEX:
              secretHex
          }
        );
      }

      const type =
        request.headers.get("content-type") || "";

      if (
        !/^application\/json(?:\s*;\s*charset=utf-8)?$/i
          .test(type)
      ) {
        return deny(415, "JSON_REQUIRED");
      }

      const authorization =
        request.headers.get("authorization") || "";

      const otpOperation =
        route.operation === "OTP_SEND" ||
        route.operation === "OTP_VERIFY";

      if (otpOperation && !TOKEN.test(authorization)) {
        return deny(
          401,
          "REGISTRATION_AUTH_REQUIRED"
        );
      }

      if (!otpOperation && authorization !== "") {
        return deny(400, "INVALID_AUTHORIZATION");
      }

      if (!request.body) {
        return deny(400, "INVALID_BODY_SIZE");
      }

      const length =
        request.headers.get("content-length");

      if (
        length !== null &&
        (
          !/^[1-9][0-9]*$/.test(length) ||
          Number(length) > MAX_BODY
        )
      ) {
        return deny(413, "INVALID_BODY_SIZE");
      }

      headers.set(
        "Content-Type",
        "application/json"
      );

      if (authorization) {
        headers.set(
          "Authorization",
          authorization
        );
      }

      if (length !== null) {
        headers.set("Content-Length", length);
      }

      // Existing gateway retains its own body limit,
      // body deadline, HMAC signing, response limit
      // and upstream deadline.

      const internal = new Request(target, {
        method: "POST",
        headers,
        body: request.body,
        duplex: "half"
      });

      return await existing.fetch(
        internal,
        {
          PAISARULE_REGISTRATION_GATEWAY_SECRET_HEX:
            secretHex
        }
      );

    } catch {

      return deny(
        503,
        "NATIVE_REGISTRATION_UNAVAILABLE"
      );
    }
  }

  return Object.freeze({ handle });
}