"use strict";

// PAISARULE R50E-R25
// Server-only local integration.
// Never package into EXE or APK.
// Production activation prohibited.

import {
  createPasswordSetupGateway
} from "../../paisarule-registration-worker/ownerPasswordSetupGateway.D521.mjs";

import {
  createOwnerLoginGateway as createRecoveryRequest
} from "../../paisarule-registration-worker/ownerRecoveryForwarder0.D521.mjs";

import {
  createOwnerLoginGateway as createRecoveryVerify
} from "../../paisarule-registration-worker/ownerRecoveryForwarder1.D521.mjs";

import {
  createOwnerLoginGateway as createRecoveryReset
} from "../../paisarule-registration-worker/ownerRecoveryForwarder2.D521.mjs";

import {
  resolveNativeRegistrationRoute
} from "./nativeRegistrationRoutes.mjs";

const WEBSITE = "https://paisarule.com";

const MAX_BODY = 1024;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TOKEN = /^[0-9a-f]{64}$/i;
const SETUP_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const USERNAME = /^[a-z][a-z0-9._]{3,23}$/;

const GMAIL =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@gmail\.com$/i;

function deny(httpStatus, status) {

  return new Response(
    JSON.stringify({
      success: false,
      status
    }),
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

function validPassword(value) {

  return (
    typeof value === "string" &&
    value.length >= 12 &&
    value.length <= 128 &&
    new TextEncoder().encode(value).length <= 256 &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

function exactKeys(data, expected) {

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data)
  ) {
    return false;
  }

  const actual = Object.keys(data).sort();
  const required = [...expected].sort();

  return (
    actual.length === required.length &&
    actual.every(
      (key, index) => key === required[index]
    ) &&
    actual.every(
      key => typeof data[key] === "string"
    )
  );
}

function validIdentity(data) {

  return (
    USERNAME.test(data.username) &&
    data.email.length <= 254 &&
    GMAIL.test(data.email)
  );
}

function validPayload(operation, data) {

  switch (operation) {

    case "PASSWORD_SETUP":

      return (
        exactKeys(data, [
          "token",
          "password",
          "confirmPassword"
        ]) &&
        SETUP_TOKEN.test(data.token) &&
        validPassword(data.password) &&
        data.password === data.confirmPassword
      );

    case "RECOVERY_REQUEST":

      return (
        exactKeys(data, [
          "username",
          "email"
        ]) &&
        validIdentity(data)
      );

    case "RECOVERY_VERIFY":

      return (
        exactKeys(data, [
          "username",
          "email",
          "challengeId",
          "code"
        ]) &&
        validIdentity(data) &&
        UUID.test(data.challengeId) &&
        /^\d{6}$/.test(data.code)
      );

    case "RECOVERY_RESET":

      return (
        exactKeys(data, [
          "username",
          "email",
          "challengeId",
          "authorizationId",
          "authorizationToken",
          "newPassword",
          "confirmPassword"
        ]) &&
        validIdentity(data) &&
        UUID.test(data.challengeId) &&
        UUID.test(data.authorizationId) &&
        TOKEN.test(data.authorizationToken) &&
        validPassword(data.newPassword) &&
        data.newPassword === data.confirmPassword
      );

    default:

      return false;
  }
}

async function readBody(request) {

  if (!request.body) {
    throw Error("INVALID_BODY");
  }

  const reader = request.body.getReader();
  const buffer = new Uint8Array(MAX_BODY);

  let offset = 0;
  let timer;

  const deadline = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(Error("BODY_TIMEOUT")),
      5000
    );
  });

  try {

    while (true) {

      const item = await Promise.race([
        reader.read(),
        deadline
      ]);

      if (item.done) break;

      if (
        offset + item.value.byteLength >
        buffer.byteLength
      ) {
        throw Error("BODY_TOO_LARGE");
      }

      buffer.set(item.value, offset);
      offset += item.value.byteLength;
    }

    if (offset === 0) {
      throw Error("INVALID_BODY");
    }

    return JSON.parse(
      new TextDecoder("utf-8", {
        fatal: true
      }).decode(buffer.subarray(0, offset))
    );

  } finally {

    clearTimeout(timer);
    buffer.fill(0);

    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function createNativePasswordGateway({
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
      !/^[a-f0-9]{64}$/i.test(secretHex || "") ||
      typeof upstreamFetch !== "function" ||
      typeof resolveTrustedIngress !== "function"
    )
  ) {
    throw Error("TRUSTED_DEPENDENCIES_REQUIRED");
  }

  const handlers = enabled
    ? new Map([

        [
          "PASSWORD_SETUP",
          createPasswordSetupGateway({
            upstreamFetch
          })
        ],

        [
          "RECOVERY_REQUEST",
          createRecoveryRequest({
            upstreamFetch
          })
        ],

        [
          "RECOVERY_VERIFY",
          createRecoveryVerify({
            upstreamFetch
          })
        ],

        [
          "RECOVERY_RESET",
          createRecoveryReset({
            upstreamFetch
          })
        ]

      ])
    : new Map();

  async function handle(request) {

    if (!enabled) {
      return deny(
        503,
        "NATIVE_PASSWORD_DISABLED"
      );
    }

    let bytes;

    try {

      const route =
        resolveNativeRegistrationRoute(request);

      if (!route.success) {
        return deny(400, route.status);
      }

      const gateway =
        handlers.get(route.operation);

      if (!gateway) {
        return deny(404, "ROUTE_NOT_CONNECTED");
      }

      for (const name of [
        "authorization",
        "cookie",
        "cf-worker",
        "content-encoding",
        "transfer-encoding"
      ]) {

        if (request.headers.has(name)) {
          return deny(403, "REQUEST_DENIED");
        }
      }

      const type =
        request.headers.get("content-type") || "";

      if (
        !/^application\/json(?:\s*;\s*charset=utf-8)?$/i
          .test(type)
      ) {
        return deny(415, "JSON_REQUIRED");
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
        return deny(413, "REQUEST_TOO_LARGE");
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

      let payload;

      try {

        payload = await readBody(request);

      } catch (error) {

        return deny(
          error.message === "BODY_TOO_LARGE"
            ? 413
            : error.message === "BODY_TIMEOUT"
              ? 408
              : 400,

          "INVALID_REQUEST_BODY"
        );
      }

      if (!validPayload(route.operation, payload)) {
        return deny(400, "INVALID_REQUEST_BODY");
      }

      bytes = new TextEncoder().encode(
        JSON.stringify(payload)
      );

      if (bytes.byteLength > MAX_BODY) {
        return deny(413, "REQUEST_TOO_LARGE");
      }

      // Internal server request only.
      // No caller-controlled origin, IP or signature
      // is forwarded.

      const internal = new Request(
        WEBSITE + route.existingPath,
        {
          method: "POST",

          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            Origin: WEBSITE,
            "cf-connecting-ip": ingress.clientIp
          },

          body: bytes
        }
      );

      const response = await gateway(
        internal,
        {
          PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX:
            secretHex
        }
      );

      if (!(response instanceof Response)) {
        return deny(
          503,
          "NATIVE_PASSWORD_UNAVAILABLE"
        );
      }

      return response;

    } catch {

      return deny(
        503,
        "NATIVE_PASSWORD_UNAVAILABLE"
      );

    } finally {

      if (bytes instanceof Uint8Array) {
        bytes.fill(0);
      }
    }
  }

  return Object.freeze({ handle });
}