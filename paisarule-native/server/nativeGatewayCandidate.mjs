"use strict";

// PAISARULE R50E-R17
// SERVER ONLY - PREDEPLOYMENT CANDIDATE.
// Never include in EXE, APK or renderer.
// No production activation in this step.

import {
  createNativeAuthSigningAdapter
} from "./nativeAuthSigningAdapter.mjs";

import {
  createNativeSessionLifecycle
} from "./nativeSessionLifecycle.mjs";

const LOGIN_URL =
  "https://api.paisarule.com/owner/auth/login";

const MAX_RESPONSE = 8192;

const uuid = value =>
  typeof value === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);

const tokenValid = value =>
  typeof value === "string" &&
  /^[a-f0-9]{64}$/.test(value);

const timeValid = value =>
  typeof value === "string" &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value;

function fail(status) {
  return Object.freeze({
    success: false,
    status
  });
}

async function limitedJson(response) {

  if (
    response.redirected ||
    !/^application\/json\b/i.test(
      response.headers.get("content-type") || ""
    ) ||
    !response.body
  ) {
    throw Error("INVALID_RESPONSE");
  }

  const reader = response.body.getReader();

  const chunks = [];
  let total = 0;

  try {

    while (true) {

      const item = await reader.read();

      if (item.done) break;

      total += item.value.byteLength;

      if (total > MAX_RESPONSE) {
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
    reader.releaseLock();
  }
}

function sameScope(a, b) {
  return (
    a.ownerId === b.ownerId &&
    a.businessId === b.businessId &&
    a.branchId === b.branchId
  );
}

export function createNativeGatewayCandidate({
  enabled = false,
  testOnly = false,
  upstreamFetch
} = {}) {

  if (enabled && testOnly !== true) {
    throw Error("PREDEPLOYMENT_TEST_REQUIRED");
  }

  if (enabled && typeof upstreamFetch !== "function") {
    throw Error("UPSTREAM_REQUIRED");
  }

  const signer = createNativeAuthSigningAdapter({
    enabled,
    secretHex: enabled
      ? "ab".repeat(32)
      : undefined
  });

  const lifecycle = createNativeSessionLifecycle({
    enabled,
    testOnly,
    upstreamFetch
  });

  async function login(credentials) {

    if (!enabled) {
      return fail("NATIVE_AUTH_DISABLED");
    }

    // Synthetic credentials only.
    // Production credentials are deliberately blocked.

    if (
      credentials?.username !== "testowner" ||
      credentials?.password !== "MockPassword123!"
    ) {
      return fail("SYNTHETIC_CREDENTIALS_REQUIRED");
    }

    let signed;
    let issuedToken = null;

    const controller = new AbortController();

    const timer = setTimeout(
      () => controller.abort(),
      25000
    );

    async function cleanup() {

      if (!issuedToken) {
        return fail("OWNER_AUTH_UNAVAILABLE");
      }

      const revoked =
        await lifecycle.revokeIssuedSession(issuedToken);

      issuedToken = null;

      return fail(
        revoked
          ? "SESSION_VERIFICATION_FAILED"
          : "SESSION_CLEANUP_REQUIRED"
      );
    }

    try {

      signed = await signer.prepareLogin({

        credentials,

        trustedIngress: {
          verified: true,
          clientIp: "192.0.2.10"
        }
      });

      const response = await upstreamFetch(
        LOGIN_URL,
        {
          method: "POST",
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
        return fail("OWNER_AUTH_UNAVAILABLE");
      }

      const data = await limitedJson(response);

      if (
        response.status === 409 &&
        data?.status === "ALREADY_LOGGED_IN"
      ) {
        return fail("ALREADY_LOGGED_IN");
      }

      if (
        response.status === 401 &&
        data?.status === "INVALID_CREDENTIALS"
      ) {
        return fail("INVALID_CREDENTIALS");
      }

      if (response.status === 429) {
        return fail("RATE_LIMITED");
      }

      if (
        response.status !== 200 ||
        data?.success !== true ||
        data.status !== "OWNER_LOGGED_IN" ||
        !tokenValid(data.sessionToken)
      ) {
        return fail("OWNER_AUTH_UNAVAILABLE");
      }

      issuedToken = data.sessionToken;

      if (
        data.role !== "OWNER" ||
        !uuid(data.ownerId) ||
        !uuid(data.businessId) ||
        !uuid(data.branchId) ||
        !uuid(data.sessionId) ||
        data.username !== credentials.username ||
        !timeValid(data.expiresAt)
      ) {
        return await cleanup();
      }

      const verified =
        await lifecycle.verifySession(issuedToken);

      if (
        verified?.success !== true ||
        verified.status !== "OWNER_SESSION_VALID" ||
        verified.role !== "OWNER" ||
        !sameScope(data, verified) ||
        verified.username !== data.username ||
        !timeValid(verified.databaseNow) ||
        !timeValid(verified.expiresAt) ||
        Date.parse(verified.expiresAt) <=
          Date.parse(verified.databaseNow)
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

      if (
        !timeValid(verified.loginAt) ||
        Date.parse(verified.loginAt) >
          Date.parse(verified.databaseNow) ||
        controller.signal.aborted
      ) {
        return await cleanup();
      }

      // Trusted native-process response contract.
      // Token must never enter the renderer.

      return Object.freeze({
        success: true,
        status: "OWNER_LOGGED_IN",
        role: "OWNER",

        ownerId: verified.ownerId,
        businessId: verified.businessId,
        branchId: verified.branchId,

        username: verified.username,
        ownerName: verified.ownerName,
        businessName: verified.businessName,
        branchName: verified.branchName,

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

      if (signed?.body instanceof Uint8Array) {
        signed.body.fill(0);
      }
    }
  }

  return Object.freeze({
    login,
    verifySession: lifecycle.verifySession,
    renewSession: lifecycle.renewSession,
    logout: lifecycle.revokeIssuedSession
  });
}