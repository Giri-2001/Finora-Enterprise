"use strict";

// PAISARULE R50E-R20
// Server-only HTTP routing candidate.
// Public Worker activation is not included.
// No client-side signing or production secrets.

const ORIGIN =
  "https://native-api.paisarule.com";

const PREFIX = "/native/v1/owner/auth";

const ROUTES = new Map([
  [PREFIX + "/login", "POST"],
  [PREFIX + "/session", "GET"],
  [PREFIX + "/session/touch", "POST"],
  [PREFIX + "/session/logout", "POST"]
]);

const uuid = value =>
  typeof value === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);

const validToken = value =>
  typeof value === "string" &&
  /^[a-f0-9]{64}$/.test(value);

const timeValid = value =>
  typeof value === "string" &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value;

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

function mapFailure(result) {

  const statuses = new Map([
    ["INVALID_CREDENTIALS", 401],
    ["ALREADY_LOGGED_IN", 409],
    ["RATE_LIMITED", 429],
    ["SESSION_REQUIRED", 401],
    ["SESSION_INVALID", 401],
    ["TRUSTED_INGRESS_REQUIRED", 403],
    ["SESSION_CLEANUP_REQUIRED", 503],
    ["SESSION_VERIFICATION_FAILED", 503],
    ["LOGIN_OUTCOME_UNCONFIRMED", 503]
  ]);

  if (statuses.has(result?.status)) {
    return deny(
      statuses.get(result.status),
      result.status
    );
  }

  return deny(
    503,
    "NATIVE_SERVICE_UNAVAILABLE"
  );
}

async function readCredentials(request) {

  if (!request.body) {
    throw Error("INVALID_REQUEST_BODY");
  }

  const reader = request.body.getReader();
  const buffer = new Uint8Array(1024);

  let offset = 0;
  let timer;

  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(Error("BODY_TIMEOUT")),
      5000
    );
  });

  try {

    while (true) {

      const item = await Promise.race([
        reader.read(),
        timeout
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

    const data = JSON.parse(
      new TextDecoder("utf-8", {
        fatal: true
      }).decode(buffer.subarray(0, offset))
    );

    if (
      !data ||
      typeof data !== "object" ||
      Array.isArray(data)
    ) {
      throw Error("INVALID_REQUEST_BODY");
    }

    const keys = Object.keys(data).sort();

    if (
      keys.length !== 2 ||
      keys[0] !== "password" ||
      keys[1] !== "username" ||
      typeof data.username !== "string" ||
      typeof data.password !== "string"
    ) {
      throw Error("INVALID_REQUEST_BODY");
    }

    return {
      username: data.username,
      password: data.password
    };

  } finally {

    clearTimeout(timer);
    buffer.fill(0);

    void reader.cancel().catch(() => {});

    reader.releaseLock();
  }
}

function sessionMetadata(data) {

  if (
    data?.success !== true ||
    data.role !== "OWNER" ||
    !uuid(data.ownerId) ||
    !uuid(data.businessId) ||
    !uuid(data.branchId) ||
    !timeValid(data.databaseNow) ||
    !timeValid(data.expiresAt) ||
    !timeValid(data.loginAt) ||
    Date.parse(data.expiresAt) <=
      Date.parse(data.databaseNow) ||
    Date.parse(data.loginAt) >
      Date.parse(data.databaseNow)
  ) {
    throw Error("INVALID_SESSION_RESPONSE");
  }

  for (const field of [
    "username",
    "ownerName",
    "businessName",
    "branchName"
  ]) {

    if (
      typeof data[field] !== "string" ||
      !data[field].trim() ||
      data[field].length > 512
    ) {
      throw Error("INVALID_SESSION_RESPONSE");
    }
  }

  return {
    success: true,
    status: "OWNER_SESSION_VALID",
    role: "OWNER",

    ownerId: data.ownerId,
    businessId: data.businessId,
    branchId: data.branchId,

    username: data.username,
    ownerName: data.ownerName,
    businessName: data.businessName,
    branchName: data.branchName,

    loginAt: data.loginAt,
    databaseNow: data.databaseNow,
    expiresAt: data.expiresAt
  };
}

export function createNativeHttpRouter({
  enabled = false,
  testOnly = false,
  production = false,
  auth
} = {}) {

  // PAISARULE R50E-R50
  // Production requires an explicitly selected mode.
  // Existing authentication dependency remains mandatory.

  if (
    typeof enabled !== "boolean" ||
    typeof testOnly !== "boolean" ||
    typeof production !== "boolean"
  ) {
    throw Error("INVALID_ROUTER_MODE");
  }

  if (production && testOnly) {
    throw Error("CONFLICTING_ROUTER_MODES");
  }

  if (enabled && !testOnly && !production) {
    throw Error("LOCAL_TEST_MODE_REQUIRED");
  }

  if (
    enabled &&
    (
      typeof auth?.login !== "function" ||
      typeof auth?.verifySession !== "function" ||
      typeof auth?.touch !== "function" ||
      typeof auth?.logout !== "function"
    )
  ) {
    throw Error("AUTH_DEPENDENCIES_REQUIRED");
  }

  async function handle(request) {

    let issuedToken = null;

    try {

      const url = new URL(request.url);

      if (url.origin !== ORIGIN) {
        return deny(403, "HOST_DENIED");
      }

      if (url.search || url.href.includes("?")) {
        return deny(400, "INVALID_REQUEST");
      }

      if (
        url.pathname === "/native/v1/health" &&
        request.method === "GET"
      ) {
        return reply(200, {
          success: true,
          status: production
            ? "NATIVE_AUTH_ROUTER_CONFIGURED"
            : "NATIVE_ROUTER_LOCAL_TEST",
          productionEnabled: false
        });
      }

      const method = ROUTES.get(url.pathname);

      if (!method) {
        return deny(404, "ROUTE_NOT_FOUND");
      }

      if (request.method !== method) {
        return deny(405, "METHOD_NOT_ALLOWED");
      }

      if (!enabled) {
        return deny(503, "NATIVE_AUTH_DISABLED");
      }

      // Native privileged-process requests only.
      // These checks are not proof of device identity.

      if (
        request.headers.has("cookie") ||
        request.headers.has("origin") ||
        request.headers.has("sec-fetch-site") ||
        request.headers.has("content-encoding") ||
        request.headers.has("transfer-encoding")
      ) {
        return deny(403, "REQUEST_NOT_AUTHORIZED");
      }

      if (url.pathname.endsWith("/login")) {

        if (request.headers.has("authorization")) {
          return deny(400, "INVALID_REQUEST");
        }

        if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
          request.headers.get("content-type") || ""
        )) {
          return deny(
            415,
            "UNSUPPORTED_CONTENT_TYPE"
          );
        }

        const length =
          request.headers.get("content-length");

        if (
          length !== null &&
          (
            !/^\d+$/.test(length) ||
            Number(length) > 1024
          )
        ) {
          return deny(413, "BODY_TOO_LARGE");
        }

        let credentials;

        try {
          credentials =
            await readCredentials(request);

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

        const result =
          await auth.login(credentials, request);

        if (result?.success !== true) {

          const restriction =
            projectTask2OwnerRestriction(result);

          if (restriction) {
            return reply(403,restriction);
          }

          return mapFailure(result);
        }

        if (validToken(result.sessionToken)) {
          issuedToken = result.sessionToken;
        }

        if (
          result.status !== "OWNER_LOGGED_IN" ||
          !issuedToken ||
          !uuid(result.sessionId) ||
          result.username !== credentials.username
        ) {
          throw Error("INVALID_LOGIN_RESPONSE");
        }

        const metadata = sessionMetadata(result);

        const response = reply(200, {
          ...metadata,
          status: "OWNER_LOGGED_IN",
          sessionId: result.sessionId,
          sessionToken: issuedToken
        });

        // Intended for privileged native HTTPS
        // transport, not the application renderer.

        issuedToken = null;

        return response;
      }

      // PAISARULE R66:
      // Cloudflare may expose a zero-byte POST
      // as a non-null ReadableStream.
      // Accept only a genuinely empty body.

      if (
        request.headers.has("content-length") &&
        request.headers.get("content-length") !== "0"
      ) {
        return deny(400, "INVALID_REQUEST_BODY");
      }

      if (request.body !== null) {

        if (request.method !== "POST") {
          return deny(400, "INVALID_REQUEST_BODY");
        }

        const reader = request.body.getReader();

        let timer;
        let empty = false;

        try {

          const deadline = new Promise((_, reject) => {

            timer = setTimeout(
              () => reject(Error("BODY_TIMEOUT")),
              3000
            );
          });

          while (true) {

            const item = await Promise.race([
              reader.read(),
              deadline
            ]);

            if (item.done) {
              empty = true;
              break;
            }

            if (
              !(item.value instanceof Uint8Array) ||
              item.value.byteLength !== 0
            ) {
              break;
            }
          }

        } catch {

          empty = false;

        } finally {

          clearTimeout(timer);

          if (!empty) {

            try {
              reader.cancel().catch(() => {});
            } catch {}
          }

          try {
            reader.releaseLock();
          } catch {}
        }

        if (!empty) {
          return deny(400, "INVALID_REQUEST_BODY");
        }
      }

      const authorization =
        request.headers.get("authorization") || "";

      const match =
        /^Bearer ([a-f0-9]{64})$/.exec(
          authorization
        );

      if (!match) {
        return deny(401, "SESSION_REQUIRED");
      }

      const token = match[1];

      if (url.pathname.endsWith("/logout")) {

        const result = await auth.logout(token);

        if (
          result?.success !== true ||
          result.status !== "OWNER_LOGGED_OUT"
        ) {
          return mapFailure(result);
        }

        return reply(200, {
          success: true,
          status: "OWNER_LOGGED_OUT"
        });
      }

      if (url.pathname.endsWith("/touch")) {

        // Verify complete identity before renewal.

        const before =
          await auth.verifySession(token);

        if (before?.success !== true) {
          return mapFailure(before);
        }

        if (before.status !== "OWNER_SESSION_VALID") {
          return deny(
            503,
            "SESSION_REVALIDATION_FAILED"
          );
        }

        const original = sessionMetadata(before);

        const renewed = await auth.touch(token);

        if (renewed?.success !== true) {
          return mapFailure(renewed);
        }

        const after =
          await auth.verifySession(token);

        if (after?.success !== true) {
          return mapFailure(after);
        }

        const metadata = sessionMetadata(after);

        if (
          renewed.status !== "OWNER_SESSION_RENEWED" ||
          after.status !== "OWNER_SESSION_VALID" ||

          renewed.ownerId !== original.ownerId ||
          renewed.branchId !== original.branchId ||

          metadata.ownerId !== original.ownerId ||
          metadata.businessId !== original.businessId ||
          metadata.branchId !== original.branchId ||
          metadata.username !== original.username ||

          !timeValid(renewed.databaseNow) ||
          !timeValid(renewed.expiresAt) ||

          Date.parse(renewed.expiresAt) <=
            Date.parse(renewed.databaseNow) ||

          Date.parse(metadata.databaseNow) <
            Date.parse(renewed.databaseNow) ||

          Date.parse(metadata.expiresAt) <
            Date.parse(renewed.expiresAt)
        ) {
          return deny(
            503,
            "SESSION_REVALIDATION_FAILED"
          );
        }

        return reply(200, {
          ...metadata,
          status: "OWNER_SESSION_RENEWED"
        });
      }

      const result =
        await auth.verifySession(token);

      if (result?.success !== true) {
        return mapFailure(result);
      }

      if (result.status !== "OWNER_SESSION_VALID") {
        return deny(
          503,
          "NATIVE_SERVICE_UNAVAILABLE"
        );
      }

      return reply(
        200,
        sessionMetadata(result)
      );

    } catch {

      if (issuedToken) {

        try {

          const cleanup =
            await auth.logout(issuedToken);

          if (
            cleanup?.success === true &&
            cleanup.status === "OWNER_LOGGED_OUT"
          ) {
            return deny(
              503,
              "SESSION_VERIFICATION_FAILED"
            );
          }

        } catch {}

        return deny(
          503,
          "SESSION_CLEANUP_REQUIRED"
        );
      }

      return deny(
        503,
        "NATIVE_SERVICE_UNAVAILABLE"
      );
    }
  }

  return Object.freeze({ handle });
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
