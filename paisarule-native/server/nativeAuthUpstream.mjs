"use strict";

// PAISARULE R50E-R6
// SERVER ONLY.
// Test transport required explicitly.
// Never package into EXE or APK.
// Production session issuance remains disabled.

const ENDPOINT =
  "https://api.paisarule.com/owner/auth/login";

const MAX_RESPONSE = 8192;

async function readBounded(response) {
  const type =
    response.headers.get("content-type") || "";

  if (!/^application\/json\b/i.test(type)) {
    throw Error("INVALID_CONTENT_TYPE");
  }

  if (!response.body) {
    throw Error("EMPTY_RESPONSE");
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
  } finally {
    reader.releaseLock();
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
}

function failure(status) {
  return Object.freeze({
    success: false,
    status
  });
}

export function createNativeAuthUpstream({
  enabled = false,
  signingAdapter,
  upstreamFetch,
  timeoutMs = 25000
} = {}) {

  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 100 ||
    timeoutMs > 30000
  ) {
    throw Error("INVALID_TIMEOUT");
  }

  if (
    enabled &&
    (
      typeof signingAdapter?.prepareLogin !== "function" ||
      typeof upstreamFetch !== "function"
    )
  ) {
    throw Error("SERVER_DEPENDENCIES_REQUIRED");
  }

  async function authenticate(input) {

    if (!enabled) {
      return failure("NATIVE_AUTH_DISABLED");
    }

    const controller = new AbortController();

    const timer = setTimeout(
      () => controller.abort(),
      timeoutMs
    );

    let signed;

    try {
      signed = await signingAdapter.prepareLogin(input);

      if (
        signed?.path !== "/owner/auth/login" ||
        signed.method !== "POST" ||
        !(signed.body instanceof Uint8Array) ||
        signed.body.byteLength === 0 ||
        signed.body.byteLength > 1024
      ) {
        return failure("INVALID_SIGNED_REQUEST");
      }

      if (controller.signal.aborted) {
        return failure("OWNER_AUTH_UNAVAILABLE");
      }

      const response = await upstreamFetch(
        ENDPOINT,
        {
          method: "POST",
          headers: signed.headers,
          body: signed.body,
          redirect: "error",
          signal: controller.signal
        }
      );

      if (
        response.redirected ||
        (
          response.status >= 300 &&
          response.status < 400
        )
      ) {
        return failure("OWNER_AUTH_UNAVAILABLE");
      }

      const data = await readBounded(response);

      if (
        response.status === 409 &&
        data?.success === false &&
        data.status === "ALREADY_LOGGED_IN"
      ) {
        return failure("ALREADY_LOGGED_IN");
      }

      if (
        response.status === 401 &&
        data?.success === false &&
        data.status === "INVALID_CREDENTIALS"
      ) {
        return failure("INVALID_CREDENTIALS");
      }

      if (
        response.status === 429 &&
        data?.success === false &&
        data.status === "RATE_LIMITED"
      ) {
        return failure("RATE_LIMITED");
      }

      if (
        response.status === 200 &&
        data?.success === true &&
        data.status === "OWNER_LOGGED_IN"
      ) {
        // Do not release tokens until the complete
        // session validation and delivery contract
        // is implemented.

        return failure(
          "NATIVE_SESSION_ISSUANCE_DISABLED"
        );
      }

      return failure("OWNER_AUTH_UNAVAILABLE");

    } catch {
      return failure("OWNER_AUTH_UNAVAILABLE");

    } finally {
      clearTimeout(timer);

      if (signed?.body instanceof Uint8Array) {
        signed.body.fill(0);
      }
    }
  }

  return Object.freeze({
    authenticate
  });
}