"use strict";

import {
    recoveryConflict
} from "../../paisarule-api/remote-logout/remoteLogoutClientContract.R122.mjs";


// PAISARULE R50E-R19
// SERVER ONLY.
// No production secrets embedded.
// No client-side signing.
// Not yet connected to the public Worker entry.

import {
  createOwnerAuthCloudflareSigner
} from "../../paisarule-registration-worker/ownerAuthCloudflareSigner.D521.mjs";

import {
  createOwnerSessionGateway
} from "../../paisarule-registration-worker/ownerSessionGateway.D521.mjs";

const API = "https://api.paisarule.com";

const ORIGIN = "https://paisarule.com";

const LOGIN_PATH = "/owner/auth/login";

const uuid = value =>
  typeof value === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);

const validToken = value =>
  typeof value === "string" &&
  /^[a-f0-9]{64}$/.test(value);

const validTime = value =>
  typeof value === "string" &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value;

function failure(status) {
  return Object.freeze({
    success: false,
    status
  });
}

async function readJson(response, signal) {

  if (
    response.redirected ||
    !response.body ||
    !/^application\/json\b/i.test(
      response.headers.get("content-type") || ""
    )
  ) {
    throw Error("INVALID_RESPONSE");
  }

  const reader = response.body.getReader();
  const chunks = [];

  let total = 0;

  try {

    while (true) {

      if (signal.aborted) {
        throw Error("REQUEST_TIMEOUT");
      }

      const item = await reader.read();

      if (item.done) break;

      total += item.value.byteLength;

      if (total > 8192) {
        void reader.cancel().catch(() => {});
        throw Error("RESPONSE_TOO_LARGE");
      }

      chunks.push(item.value);
    }

    const bytes = new Uint8Array(total);

    let offset = 0;

    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }

    try {
      return JSON.parse(
        new TextDecoder("utf-8", {
          fatal: true
        }).decode(bytes)
      );
    } finally {
      bytes.fill(0);
    }

  } finally {
    for (const chunk of chunks) {
      chunk.fill(0);
    }

    reader.releaseLock();
  }
}

function validCredentials(value) {

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return false;
  }

  const keys = Object.keys(value).sort();

  return (
    keys.length === 2 &&
    keys[0] === "password" &&
    keys[1] === "username" &&

    typeof value.username === "string" &&
    /^[a-z0-9._]{3,64}$/.test(value.username) &&

    typeof value.password === "string" &&
    value.password.length >= 12 &&
    value.password.length <= 128 &&

    new TextEncoder()
      .encode(value.password).length <= 256 &&

    !/[\u0000-\u001f\u007f]/.test(value.password)
  );
}

export function createNativeWorkerAuth({
  enabled = false,
  secretHex,
  upstreamFetch,
  resolveTrustedIngress,
  remoteLogoutEnabled = false
} = {}) {

  if (
    enabled &&
    (
      !/^[a-f0-9]{64}$/i.test(secretHex || "") ||
      typeof upstreamFetch !== "function" ||
      typeof resolveTrustedIngress !== "function"
    )
  ) {
    throw Error("TRUSTED_SERVER_CONFIGURATION_REQUIRED");
  }

  const sessionGateway = enabled
    ? createOwnerSessionGateway({
        upstreamFetch
      })
    : null;

  async function sessionRequest(operation, token) {

    if (!enabled || !validToken(token)) {
      return failure("SESSION_REQUIRED");
    }

    const routes = {
      verify: "/owner/auth/session",
      logout: "/owner/auth/session/logout",
      touch: "/owner/auth/session/touch"
    };

    if (!Object.hasOwn(routes, operation)) {
      return failure("INVALID_OPERATION");
    }

    try {

      const response = await sessionGateway(
        new Request(
          ORIGIN + routes[operation],
          {
            method: operation === "verify"
              ? "GET"
              : "POST",

            headers: {
              Accept: "application/json",
              Authorization: "Bearer " + token,
              Origin: ORIGIN
            }
          }
        )
      );

      const data = await response.json();

      if (
        response.status !== 200 ||
        data?.success !== true
      ) {
        return failure(
          response.status === 401
            ? "SESSION_INVALID"
            : "SESSION_SERVICE_UNAVAILABLE"
        );
      }

      return Object.freeze(data);

    } catch {
      return failure("SESSION_SERVICE_UNAVAILABLE");
    }
  }

  async function login(credentials, request) {

    if (!enabled) {
      return failure("NATIVE_AUTH_DISABLED");
    }

    if (!validCredentials(credentials)) {
      return failure("INVALID_CREDENTIALS");
    }

    let signed;
    let body;
    let issuedToken = null;

    const controller = new AbortController();

    const timer = setTimeout(
      () => controller.abort(),
      25000
    );

    async function cleanup() {

      if (!issuedToken) {
        return failure("LOGIN_OUTCOME_UNCONFIRMED");
      }

      const result = await sessionRequest(
        "logout",
        issuedToken
      );

      issuedToken = null;

      return failure(
        result.success === true &&
        result.status === "OWNER_LOGGED_OUT"
          ? "SESSION_VERIFICATION_FAILED"
          : "SESSION_CLEANUP_REQUIRED"
      );
    }

    try {

      // The resolver must be bound to trusted
      // deployment infrastructure.
      // Never derive this from credential JSON.

      const ingress =
        await resolveTrustedIngress(request);

      if (
        ingress?.verified !== true ||
        typeof ingress.clientIp !== "string" ||
        !ingress.clientIp
      ) {
        return failure("TRUSTED_INGRESS_REQUIRED");
      }

      body = new TextEncoder().encode(
        JSON.stringify({
          username: credentials.username,
          password: credentials.password
        })
      );

      if (body.byteLength > 1024) {
        return failure("INVALID_CREDENTIALS");
      }

      const signer =
        await createOwnerAuthCloudflareSigner({
          secretHex
        });

      signed = await signer.sign({
        path: LOGIN_PATH,
        verifiedClientIp: ingress.clientIp,
        body
      });

      if (controller.signal.aborted) {
        return failure("OWNER_AUTH_UNAVAILABLE");
      }

      const response = await upstreamFetch(
        API + LOGIN_PATH,
        {
          method: signed.method,
          headers: signed.headers,
          body: signed.body,
          redirect: "manual",
          signal: controller.signal
        }
      );

      if (
        response.status >= 300 &&
        response.status < 400
      ) {
        return failure("LOGIN_OUTCOME_UNCONFIRMED");
      }

      const data = await readJson(
        response,
        controller.signal
      );

      if (response.status === 403) {

        const restriction =
          projectTask2OwnerRestriction(data);

        if (restriction) {
          return restriction;
        }
      }

      if (
        response.status === 409 &&
        data?.success === false &&
        data.status === "ALREADY_LOGGED_IN"
      ) {
        if (remoteLogoutEnabled === true) {

          const recovery = recoveryConflict(data);

          if (recovery.recoveryAvailable === true) {

            const remaining =
              Date.parse(recovery.recoveryExpiresAt) -
              Date.now();

            if (remaining > 0 && remaining <= 660000) {

              return Object.freeze(recovery);
            }
          }
        }

        return failure("ALREADY_LOGGED_IN");
      }

      if (
        response.status === 401 &&
        data?.success === false &&
        /* PAISARULE_R198B_ERROR_CONTRACT */
        (
          (
            data.status === "INVALID_CREDENTIALS" &&
            (
              !Object.prototype.hasOwnProperty.call(data, "error") ||
              data.error === "INVALID_CREDENTIALS"
            )
          ) ||
          (
            !Object.prototype.hasOwnProperty.call(data, "status") &&
            data.error === "INVALID_CREDENTIALS"
          )
        )
      ) {
        return failure("INVALID_CREDENTIALS");
      }

      if (response.status === 429) {
        return failure("RATE_LIMITED");
      }

      if (
        response.status !== 200 ||
        data?.success !== true ||
        data.status !== "OWNER_LOGGED_IN" ||
        !validToken(data.sessionToken)
      ) {
        return failure("LOGIN_OUTCOME_UNCONFIRMED");
      }

      issuedToken = data.sessionToken;

      if (
        data.role !== "OWNER" ||
        !uuid(data.ownerId) ||
        !uuid(data.businessId) ||
        !uuid(data.branchId) ||
        !uuid(data.sessionId) ||
        data.username !== credentials.username ||
        !validTime(data.expiresAt)
      ) {
        return await cleanup();
      }

      const verified = await sessionRequest(
        "verify",
        issuedToken
      );

      if (
        verified.success !== true ||
        verified.status !== "OWNER_SESSION_VALID" ||
        verified.role !== "OWNER" ||

        verified.ownerId !== data.ownerId ||
        verified.businessId !== data.businessId ||
        verified.branchId !== data.branchId ||
        verified.username !== data.username ||

        !validTime(verified.databaseNow) ||
        !validTime(verified.expiresAt) ||

        Date.parse(verified.expiresAt) <=
          Date.parse(verified.databaseNow) ||

        !validTime(verified.loginAt) ||

        Date.parse(verified.loginAt) >
          Date.parse(verified.databaseNow) ||

        controller.signal.aborted
      ) {
        return await cleanup();
      }

      for (const field of [
        "ownerName",
        "businessName",
        "branchName"
      ]) {

        if (
          typeof verified[field] !== "string" ||
          !verified[field].trim()
        ) {
          return await cleanup();
        }
      }

      // Private native-process delivery only.
      // HTTP routing is not enabled in R19.

      return Object.freeze({
        success: true,
        status: "OWNER_LOGGED_IN",
        role: "OWNER",

        ownerId: verified.ownerId,
        businessId: verified.businessId,
        branchId: verified.branchId,

        ownerName: verified.ownerName,
        businessName: verified.businessName,
        branchName: verified.branchName,
        username: verified.username,

        loginAt: verified.loginAt,
        databaseNow: verified.databaseNow,
        expiresAt: verified.expiresAt,

        sessionId: data.sessionId,
        sessionToken: issuedToken
      });

    } catch {
      return await cleanup();

    } finally {

      clearTimeout(timer);

      if (body instanceof Uint8Array) {
        body.fill(0);
      }

      if (signed?.body instanceof Uint8Array) {
        signed.body.fill(0);
      }
    }
  }

  return Object.freeze({
    login,
    verifySession: token =>
      sessionRequest("verify", token),

    logout: token =>
      sessionRequest("logout", token),

    touch: token =>
      sessionRequest("touch", token)
  });
}
// TASK2_RESTRICTION_PROJECTION_BEGIN

function projectTask2OwnerRestriction(data) {

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    data.success !== false ||
    ![
      "OWNER_ACCESS_BLOCKED",
      "OWNER_ACCESS_MAINTENANCE"
    ].includes(data.status)
  ) {
    return null;
  }

  for (const key of ["startsAt","endsAt"]) {

    const value=data[key];

    if (
      typeof value !== "string" ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString() !== value
    ) {
      return null;
    }
  }

  if (
    Date.parse(data.endsAt) <=
    Date.parse(data.startsAt)
  ) {
    return null;
  }

  for (const key of [
    "sessionToken",
    "bearerToken",
    "recoveryToken",
    "authorization",
    "binding",
    "flowBinding",
    "intentId",
    "challengeId"
  ]) {

    if (key in data) {
      return null;
    }
  }

  return Object.freeze({
    success:false,
    status:data.status,
    startsAt:data.startsAt,
    endsAt:data.endsAt
  });
}

// TASK2_RESTRICTION_PROJECTION_END
