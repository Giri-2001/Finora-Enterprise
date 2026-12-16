"use strict";

// PAISARULE R50E-R28
// Privileged native-process client.
// Local integration only.
// Never expose directly through preload.

const {
  createNativePrivateSessionVault
} = require("./nativePrivateSessionVault.cjs");

const BASE =
  "https://native-api.paisarule.com/native/v1";

const TOKEN = /^[a-f0-9]{64}$/;

const ROUTES = Object.freeze({
  login: "/owner/auth/login",
  verify: "/owner/auth/session",
  touch: "/owner/auth/session/touch",
  logout: "/owner/auth/session/logout"
});

function fail(status) {
  return Object.freeze({
    success: false,
    status
  });
}

function sameScope(a, b) {
  return Boolean(
    a && b &&
    a.ownerId === b.ownerId &&
    a.businessId === b.businessId &&
    a.branchId === b.branchId
  );
}

async function readBoundedJson(response, signal) {

  if (
    response.redirected ||
    response.status >= 300 &&
    response.status < 400 ||
    !response.body ||
    !/^application\/json\b/i.test(
      response.headers.get("content-type") || ""
    )
  ) {
    throw Error("INVALID_RESPONSE");
  }

  const reader = response.body.getReader();
  const buffer = new Uint8Array(16384);

  let offset = 0;
  let abortHandler;

  const aborted = new Promise((_, reject) => {

    abortHandler = () =>
      reject(Error("REQUEST_TIMEOUT"));

    if (signal.aborted) {
      abortHandler();
    } else {
      signal.addEventListener(
        "abort", abortHandler, { once: true }
      );
    }
  });

  try {

    while (true) {

      const item = await Promise.race([
        reader.read(),
        aborted
      ]);

      if (item.done) break;

      if (
        offset + item.value.byteLength >
        buffer.byteLength
      ) {
        throw Error("RESPONSE_TOO_LARGE");
      }

      buffer.set(item.value, offset);
      offset += item.value.byteLength;
    }

    return JSON.parse(
      new TextDecoder("utf-8", {
        fatal: true
      }).decode(buffer.subarray(0, offset))
    );

  } finally {

    signal.removeEventListener(
      "abort", abortHandler
    );

    buffer.fill(0);

    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function validCredentials(data) {

  return Boolean(
    data &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    Object.keys(data).sort().join(",") ===
      "password,username" &&

    typeof data.username === "string" &&
    /^[a-z0-9._]{3,64}$/.test(data.username) &&

    typeof data.password === "string" &&
    data.password.length >= 12 &&
    data.password.length <= 128 &&

    new TextEncoder()
      .encode(data.password).length <= 256 &&

    !/[\u0000-\u001f\u007f]/.test(data.password)
  );
}

function publicSession(data, scope) {

  const {
    createSessionUiMetadata
  } = require("./nativeSessionUiMetadata.cjs");

  return createSessionUiMetadata(data, scope);
}

function validIdentity(data) {

  return (
    data?.role === "OWNER" &&
    ["username", "ownerName",
     "businessName", "branchName"]
      .every(field =>
        typeof data[field] === "string" &&
        data[field].trim().length > 0 &&
        data[field].length <= 512
      )
  );
}

function createNativeOwnerHttpsClient({
  enabled = false,
  testOnly = false,
  production = false,
  fetchImpl,
  timeoutMs = 30000,
  monotonicNow = () => performance.now()
} = {}) {

  // PAISARULE R50E-R49
  // Explicit, mutually exclusive operating modes.

  if (
    typeof enabled !== "boolean" ||
    typeof testOnly !== "boolean" ||
    typeof production !== "boolean"
  ) {
    throw Error("INVALID_CLIENT_MODE");
  }

  if (production && testOnly) {
    throw Error("CONFLICTING_CLIENT_MODES");
  }

  if (
    production &&
    fetchImpl !== undefined
  ) {
    throw Error("PRODUCTION_TRANSPORT_OVERRIDE_DENIED");
  }

  if (enabled && !production && !testOnly) {
    throw Error("LOCAL_TEST_MODE_REQUIRED");
  }

  if (production) {

    if (typeof globalThis.fetch !== "function") {
      throw Error("PRODUCTION_HTTPS_UNAVAILABLE");
    }

    const httpsFetch =
      globalThis.fetch.bind(globalThis);

    const permitted = new Map([
      ["/native/v1/owner/auth/login", "POST"],
      ["/native/v1/owner/auth/session", "GET"],
      ["/native/v1/owner/auth/session/touch", "POST"],
      ["/native/v1/owner/auth/session/logout", "POST"]
    ]);

    fetchImpl = async (input, options = {}) => {

      const url = new URL(input);

      if (
        url.origin !==
          "https://native-api.paisarule.com" ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        !permitted.has(url.pathname) ||
        permitted.get(url.pathname) !== options.method
      ) {
        throw Error("PRODUCTION_ROUTE_DENIED");
      }

      const headers = new Headers(options.headers);

      for (const name of [
        "cookie",
        "origin",
        "referer",
        "x-forwarded-for",
        "cf-connecting-ip"
      ]) {

        if (headers.has(name)) {
          throw Error("PRODUCTION_HEADER_DENIED");
        }
      }

      return httpsFetch(url.href, {
        ...options,
        headers,
        redirect: "error",
        credentials: "omit",
        cache: "no-store"
      });
    };
  }

  if (
    enabled &&
    typeof fetchImpl !== "function"
  ) {
    throw Error("TRUSTED_TRANSPORT_REQUIRED");
  }

  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 50 ||
    timeoutMs > 60000
  ) {
    throw Error("INVALID_TIMEOUT");
  }

  const vault = createNativePrivateSessionVault({
    monotonicNow
  });

  let token = null;
  let pending = false;
  let identity = null;

  async function send(operation, bearer, body) {

    if (!Object.hasOwn(ROUTES, operation)) {
      throw Error("INVALID_OPERATION");
    }

    const controller = new AbortController();

    const timer = setTimeout(
      () => controller.abort(),
      timeoutMs
    );

    let abortHandler;

    const timeout = new Promise((_, reject) => {

      abortHandler = () =>
        reject(Error("REQUEST_TIMEOUT"));

      controller.signal.addEventListener(
        "abort", abortHandler, { once: true }
      );
    });

    try {

      const headers = {
        Accept: "application/json"
      };

      if (bearer) {
        headers.Authorization =
          "Bearer " + bearer;
      }

      if (body !== undefined) {
        headers["Content-Type"] =
          "application/json";
      }

      const response = await Promise.race([

        fetchImpl(
          BASE + ROUTES[operation],
          {
            method: operation === "verify"
              ? "GET"
              : "POST",

            headers,
            credentials: "omit",
            redirect: "error",
            cache: "no-store",
            signal: controller.signal,

            ...(body !== undefined
              ? { body: JSON.stringify(body) }
              : {})
          }
        ),

        timeout
      ]);

      const data = await Promise.race([
        readBoundedJson(
          response, controller.signal
        ),
        timeout
      ]);

      return {
        httpStatus: response.status,
        data
      };

    } finally {

      clearTimeout(timer);

      controller.signal.removeEventListener(
        "abort", abortHandler
      );
    }
  }

  function clear() {
    token = null;
    identity = null;
    vault.clear();
  }

  async function revoke(value) {

    try {

      const response =
        await send("logout", value);

      return (
        response.httpStatus === 200 &&
        response.data?.success === true &&
        response.data.status ===
          "OWNER_LOGGED_OUT"
      );

    } catch {
      return false;
    }
  }

  async function login(credentials) {

    if (!enabled) {
      return fail("NATIVE_CLIENT_DISABLED");
    }

    if (pending) {
      return fail("REQUEST_IN_PROGRESS");
    }

    // Do not silently discard a potentially
    // active server session and log in again.

    if (token) {
      return fail("SESSION_ALREADY_PRESENT");
    }

    if (!validCredentials(credentials)) {
      return fail("INVALID_CREDENTIALS");
    }

    pending = true;

    let issued = null;

    try {

      const response =
        await send("login", null, credentials);

      const data = response.data;

      if (
        response.httpStatus === 409 &&
        data?.status === "ALREADY_LOGGED_IN"
      ) {
        return fail("ALREADY_LOGGED_IN");
      }

      if (
        response.httpStatus === 401 &&
        data?.status === "INVALID_CREDENTIALS"
      ) {
        return fail("INVALID_CREDENTIALS");
      }

      if (response.httpStatus === 429) {
        return fail("RATE_LIMITED");
      }

      if (
        response.httpStatus !== 200 ||
        data?.success !== true ||
        data.status !== "OWNER_LOGGED_IN" ||
        typeof data.sessionToken !== "string" ||
        !TOKEN.test(data.sessionToken)
      ) {
        return fail("LOGIN_OUTCOME_UNCONFIRMED");
      }

      issued = data.sessionToken;

      const verification =
        await send("verify", issued);

      const verified = verification.data;

      if (
        verification.httpStatus !== 200 ||
        verified?.success !== true ||
        verified.status !== "OWNER_SESSION_VALID" ||
        !validIdentity(verified) ||
        !sameScope(data, verified) ||
        data.username !== credentials.username ||
        verified.username !== credentials.username
      ) {
        throw Error("VERIFICATION_FAILED");
      }

      vault.establish(data, verified);

      const scope = vault.snapshot();

      if (!scope) {
        throw Error("PRIVATE_VAULT_REJECTED");
      }

      token = issued;

      identity = publicSession(
        verified, scope
      );

      issued = null;

      return identity;

    } catch {

      if (issued) {

        const cleaned = await revoke(issued);

        clear();

        // Retain an unconfirmed token privately
        // so explicit logout can be retried.

        if (!cleaned) {
          token = issued;
          return fail("SESSION_CLEANUP_REQUIRED");
        }

        return fail("SESSION_VERIFICATION_FAILED");
      }

      clear();

      return fail("LOGIN_OUTCOME_UNCONFIRMED");

    } finally {
      pending = false;
    }
  }

  async function verifySession() {

    if (!enabled) {
      return fail("NATIVE_CLIENT_DISABLED");
    }

    if (pending) {
      return fail("REQUEST_IN_PROGRESS");
    }

    if (!token || !identity) {
      return fail("SESSION_REQUIRED");
    }

    pending = true;

    try {

      const original = vault.snapshot();

      if (!original) {
        identity = null;
        return fail("SESSION_EXPIRED");
      }

      const response =
        await send("verify", token);

      if (
        response.httpStatus === 401 &&
        response.data?.status === "SESSION_INVALID"
      ) {

        clear();
        return fail("SESSION_INVALID");
      }

      const data = response.data;

      if (
        response.httpStatus !== 200 ||
        data?.success !== true ||
        data.status !== "OWNER_SESSION_VALID"
      ) {
        return fail("SESSION_UNAVAILABLE");
      }

      if (
        !sameScope(original, data) ||
        !validIdentity(data) ||
        data.username !== identity.username
      ) {

        vault.clear();
        identity = null;

        return fail("SESSION_SCOPE_MISMATCH");
      }

      vault.validateServerResponse(data);

      const scope = vault.snapshot();

      if (!scope) {
        identity = null;
        return fail("SESSION_INVALID");
      }

      identity = publicSession(data, scope);

      return identity;

    } catch {

      return fail("SESSION_UNAVAILABLE");

    } finally {
      pending = false;
    }
  }


  async function touchSession() {

    if (!enabled) {
      return fail("NATIVE_CLIENT_DISABLED");
    }

    if (pending) {
      return fail("REQUEST_IN_PROGRESS");
    }

    if (!token || !identity) {
      return fail("SESSION_REQUIRED");
    }

    const original = vault.snapshot();

    if (!original) {
      identity = null;
      return fail("SESSION_EXPIRED");
    }

    pending = true;

    try {

      const response =
        await send("touch", token);

      if (
        response.httpStatus === 401 &&
        response.data?.status === "SESSION_INVALID"
      ) {
        clear();
        return fail("SESSION_INVALID");
      }

      const data = response.data;

      if (
        response.httpStatus !== 200 ||
        data?.success !== true ||
        data.status !== "OWNER_SESSION_RENEWED"
      ) {
        return fail("SESSION_UNAVAILABLE");
      }

      if (
        !sameScope(original, data) ||
        !validIdentity(data) ||
        data.username !== identity.username ||
        data.loginAt !== identity.loginAt
      ) {
        vault.clear();
        identity = null;
        return fail("SESSION_SCOPE_MISMATCH");
      }

      vault.renewFromServer(data);

      const scope = vault.snapshot();

      if (!scope) {
        identity = null;
        return fail("SESSION_INVALID");
      }

      identity = publicSession({
        ...data,
        status: "OWNER_SESSION_VALID"
      }, scope);

      return Object.freeze({
        ...identity,
        status: "OWNER_SESSION_RENEWED"
      });

    } catch {

      return fail("SESSION_UNAVAILABLE");

    } finally {

      pending = false;
    }
  }

  async function logout() {

    if (!enabled) {
      return fail("NATIVE_CLIENT_DISABLED");
    }

    if (pending) {
      return fail("REQUEST_IN_PROGRESS");
    }

    if (!token) {
      return fail("SESSION_REQUIRED");
    }

    pending = true;

    try {

      if (!await revoke(token)) {
        return fail("LOGOUT_UNCONFIRMED");
      }

      clear();

      return Object.freeze({
        success: true,
        status: "OWNER_LOGGED_OUT"
      });

    } finally {
      pending = false;
    }
  }

  return Object.freeze({
    login,
    verifySession,
    touchSession,
    logout
  });
}

module.exports = Object.freeze({
  createNativeOwnerHttpsClient
});