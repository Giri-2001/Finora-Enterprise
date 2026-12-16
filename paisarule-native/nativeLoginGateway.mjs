"use strict";

// PAISARULE R50E-R4
// Local gateway contract prototype.
// Not registered or deployed to any public endpoint.
// Authentication must be supplied by trusted server code.

const LOGIN_PATH = "/native/v1/owner/auth/login";

const MAX_BODY = 1024;

function reply(httpStatus, status) {
  return new Response(
    JSON.stringify({
      success: false,
      status
    }),
    {
      status: httpStatus,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"
      }
    }
  );
}

async function readBody(request) {
  if (!request.body) {
    throw Error("EMPTY_BODY");
  }

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;

  try {
    while (true) {
      const item = await reader.read();

      if (item.done) break;

      total += item.value.byteLength;

      if (total > MAX_BODY) {
        void reader.cancel().catch(() => {});
        throw Error("BODY_TOO_LARGE");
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

function validCredentials(data) {
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data)
  ) {
    return false;
  }

  const keys = Object.keys(data).sort();

  return (
    keys.length === 2 &&
    keys[0] === "password" &&
    keys[1] === "username" &&
    typeof data.username === "string" &&
    /^[a-z0-9._]{3,64}$/.test(data.username) &&
    typeof data.password === "string" &&
    data.password.length >= 12 &&
    data.password.length <= 128 &&
    new TextEncoder().encode(data.password).length <= 256 &&
    !/[\u0000-\u001f\u007f]/.test(data.password)
  );
}

export function createNativeLoginGateway({
  enabled = false,
  authenticate
} = {}) {

  if (
    enabled &&
    typeof authenticate !== "function"
  ) {
    throw Error("SERVER_AUTHORITY_REQUIRED");
  }

  return async function handle(request) {
    const url = new URL(request.url);

    if (url.pathname !== LOGIN_PATH) {
      return null;
    }

    if (!enabled) {
      return reply(
        503,
        "NATIVE_AUTH_DISABLED"
      );
    }

    if (
      url.search ||
      url.href.includes("?")
    ) {
      return reply(400, "INVALID_REQUEST");
    }

    if (request.method !== "POST") {
      return reply(
        405,
        "METHOD_NOT_ALLOWED"
      );
    }

    if (
      request.headers.has("authorization") ||
      request.headers.has("cookie") ||
      request.headers.has("content-encoding")
    ) {
      return reply(400, "INVALID_REQUEST");
    }

    const type =
      request.headers.get("content-type") || "";

    if (
      !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(type)
    ) {
      return reply(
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
        Number(length) > MAX_BODY
      )
    ) {
      return reply(413, "REQUEST_TOO_LARGE");
    }

    let data;

    try {
      data = await readBody(request);
    } catch (error) {
      return reply(
        error.message === "BODY_TOO_LARGE"
          ? 413
          : 400,
        "INVALID_REQUEST_BODY"
      );
    }

    if (!validCredentials(data)) {
      return reply(400, "INVALID_CREDENTIALS");
    }

    try {
      const result = await authenticate({
        username: data.username,
        password: data.password
      });

      if (
        result?.success === false &&
        result.status === "ALREADY_LOGGED_IN"
      ) {
        return reply(409, "ALREADY_LOGGED_IN");
      }

      if (
        result?.success === false &&
        result.status === "INVALID_CREDENTIALS"
      ) {
        return reply(401, "INVALID_CREDENTIALS");
      }

      if (
        result?.success === false &&
        result.status === "RATE_LIMITED"
      ) {
        return reply(429, "RATE_LIMITED");
      }

      // Successful authentication deliberately
      // remains disabled until trusted ingress,
      // signing, token delivery and verification
      // are integrated and tested.

      return reply(
        503,
        "NATIVE_SESSION_ISSUANCE_DISABLED"
      );

    } catch {
      return reply(
        503,
        "OWNER_AUTH_UNAVAILABLE"
      );
    } finally {
      data.password = "";
    }
  };
}