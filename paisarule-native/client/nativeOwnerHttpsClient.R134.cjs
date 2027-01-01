"use strict";

const {
  createNativeSessionEvents
} = require("./nativeSessionEvents.R134.cjs");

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
  logout: "/owner/auth/session/logout",
  recoverySend: "/owner/auth/remote-logout/send",
  recoveryVerify: "/owner/auth/remote-logout/verify"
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
  resumeStore = null,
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
      ["/native/v1/owner/auth/session/logout", "POST"],
      ["/native/v1/owner/auth/remote-logout/send", "POST"],
      ["/native/v1/owner/auth/remote-logout/verify", "POST"]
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

  const {
    createNativeSettingsHttps
  } = require("./nativeSettingsHttps.R199.cjs");

  const settingsTransport = createNativeSettingsHttps({
    enabled:enabled && production,
    fetchImpl:production
      ? globalThis.fetch.bind(globalThis)
      : async () => {
          throw Error("SETTINGS_NETWORK_DISABLED");
        }
  });

  // TASK3 R11: separate, fixed read-only operation.
  const {createNativeCustomerReadHttps} = require("./nativeCustomerReadHttps.T3R11.cjs");
  const customerReadTransport = createNativeCustomerReadHttps({
    enabled: enabled && production,
    fetchImpl: production ? globalThis.fetch.bind(globalThis) : async () => {
      throw Error("CUSTOMER_NETWORK_DISABLED");
    }
  });

  const {createNativeCustomerPhotoHttps} = require("./nativeCustomerPhotoHttps.T3R19.cjs");

  const customerPhotoTransport = createNativeCustomerPhotoHttps({
    enabled: enabled && production,
    fetchImpl: production ? globalThis.fetch.bind(globalThis) : async () => {
      throw Error("CUSTOMER_PHOTO_NETWORK_DISABLED");
    }
  });

  // TASK3 R37F - privileged write transport.
  const {
    createNativeCustomerWriteHttps
  } = require("./nativeCustomerWriteHttps.T3R37F.cjs");

  const customerWriteTransport = createNativeCustomerWriteHttps({
    enabled: enabled && production,
    fetchImpl: production
      ? globalThis.fetch.bind(globalThis)
      : async () => {
          throw Error("CUSTOMER_WRITE_NETWORK_DISABLED");
        }
  });

  const {
    createNativeLoanHttps
  } = require("./nativeLoanHttps.T4R4A2.cjs");

  const loanTransport = createNativeLoanHttps({
    enabled: enabled && production,
    fetchImpl: production
      ? require("./nativeLoanDirectHttps.T4R11F.cjs").nativeDirectLoanFetch
      : async () => {
          throw Error("CUSTOMER_WRITE_NETWORK_DISABLED");
        }
  });

  let token = null;
  let pending = false;

  // R171: Exclusive local account operation.
  // Never exposed through the renderer.
  let accountLease = null;
  let identity = null;

  let sessionEvents = null;

  // Private recovery state. Never persist these
  // credentials in renderer or device storage.

  let recovery = null;
  let challenge = null;

  const recoveryContract = () => import(
    "../../paisarule-api/remote-logout/remoteLogoutClientContract.R122.mjs"
  );

  function clearRecovery() {
    recovery = null;
    challenge = null;
  }

  async function send(operation, bearer, body) {

    if (production) {

      console.log(
        "[PAISARULE_AUTH] REQUEST=" +
        operation
      );
    }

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

      if (production) {

        const safeStatus =
          typeof data?.status === "string" &&
          /^[A-Z0-9_]{1,80}$/.test(data.status)
            ? data.status
            : "UNRECOGNIZED";

        console.log(

          "[PAISARULE_AUTH] RESPONSE=" +

          operation +

          " HTTP=" + response.status +

          " STATUS=" + safeStatus
        );
      }

      return {
        httpStatus: response.status,
        data
      };

    } catch (error) {

      if (production) {

        const candidateCode =
          error?.cause?.code ||
          error?.code ||
          error?.name;

        const safeCode =
          typeof candidateCode === "string" &&
          /^[A-Za-z0-9_]{1,80}$/.test(candidateCode)
            ? candidateCode
            : "UNKNOWN";

        console.log(

          "[PAISARULE_AUTH] TRANSPORT_ERROR=" +

          operation +

          " CODE=" + safeCode
        );
      }

      throw error;

    } finally {

      clearTimeout(timer);

      controller.signal.removeEventListener(
        "abort", abortHandler
      );
    }
  }

  function clear() {

    sessionEvents?.stop();

    sessionEvents = null;

    clearRecovery();
    token = null;
    identity = null;
    vault.clear();
  }

  // PAISARULE_TASK3_SERVER_VERIFIED_SESSION_RESUME

  function rememberOwnerSession(loginEvidence, verified, value) {
    if (!resumeStore) return;

    resumeStore.save({
      role: "OWNER",
      sessionToken: value,
      sessionId: loginEvidence.sessionId,
      ownerId: verified.ownerId,
      businessId: verified.businessId,
      branchId: verified.branchId,
      username: verified.username,
      loginAt: verified.loginAt,
      navigation: {
        page: "reception",
        collectionStudioOpen: false
      }
    });
  }

  async function restorePersistedOwnerSession() {
    if (!resumeStore) {
      return fail("SESSION_REQUIRED");
    }

    if (pending) {
      return fail("REQUEST_IN_PROGRESS");
    }

    pending = true;

    try {
      const saved = resumeStore.load();

      if (!saved) {
        return fail("SESSION_REQUIRED");
      }

      const response = await send(
        "verify",
        saved.sessionToken
      );

      const verified = response.data;

      if (
        response.httpStatus === 401 &&
        verified?.success === false &&
        ["SESSION_INVALID", "OWNER_SESSION_INVALID"].includes(
          verified.status ?? verified.error
        ) &&
        (
          verified.status === undefined ||
          verified.error === undefined ||
          verified.status === verified.error
        )
      ) {
        clear();
        resumeStore.clear();
        return fail("SESSION_INVALID");
      }

      if (
        response.httpStatus !== 200 ||
        verified?.success !== true ||
        verified.status !== "OWNER_SESSION_VALID"
      ) {
        return fail("SESSION_UNAVAILABLE");
      }

      if (
        !validIdentity(verified) ||
        !sameScope(saved, verified) ||
        verified.username !== saved.username ||
        verified.loginAt !== saved.loginAt ||
        (
          verified.sessionId !== undefined &&
          verified.sessionId !== saved.sessionId
        )
      ) {
        clear();
        return fail("SESSION_SCOPE_MISMATCH");
      }

      const verifiedLogin = Object.freeze({
        success: true,
        status: "OWNER_LOGGED_IN",
        role: verified.role,
        ownerId: verified.ownerId,
        businessId: verified.businessId,
        branchId: verified.branchId,
        sessionId: saved.sessionId,
        sessionToken: saved.sessionToken,
        username: verified.username,
        ownerName: verified.ownerName,
        businessName: verified.businessName,
        branchName: verified.branchName,
        loginAt: verified.loginAt,
        databaseNow: verified.databaseNow,
        expiresAt: verified.expiresAt
      });

      vault.establish(verifiedLogin, verified);

      const scope = vault.snapshot();

      if (!scope) {
        throw Error("PRIVATE_VAULT_REJECTED");
      }

      const restoredIdentity = publicSession(
        verified, scope
      );

      if (!restoredIdentity) {
        throw Error("PUBLIC_IDENTITY_REQUIRED");
      }

      token = saved.sessionToken;
      identity = restoredIdentity;

      return identity;

    } catch {
      clear();
      return fail("SESSION_UNAVAILABLE");
    } finally {
      pending = false;
    }
  }

  // PAISARULE_TASK3_NATIVE_LAST_PAGE_AUTHORITY

  const resumePages = new Set([
    "reception",
    "customerDepartment",
    "loans",
    "collections",
    "accounts",
    "reports",
    "settings"
  ]);

  function currentResumeRecord() {
    if (!resumeStore || !token || !identity) {
      return null;
    }

    const scope = vault.snapshot();

    if (!scope) return null;

    const record = resumeStore.load();

    if (
      !record ||
      record.sessionToken !== token ||
      !sameScope(record, scope) ||
      record.username !== identity.username ||
      record.loginAt !== identity.loginAt
    ) {
      return null;
    }

    return record;
  }

  function normalizeResumePage(value) {
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      !resumePages.has(value.page) ||
      typeof value.collectionStudioOpen !== "boolean" ||
      Object.keys(value).some(key =>
        key !== "page" &&
        key !== "collectionStudioOpen"
      )
    ) {
      return null;
    }

    return Object.freeze({
      page: value.page,
      collectionStudioOpen:
        value.page === "collections" &&
        value.collectionStudioOpen === true
    });
  }

  function getResumeNavigation() {
    try {
      const record = currentResumeRecord();

      if (!record) {
        return fail("SESSION_REQUIRED");
      }

      const navigation =
        normalizeResumePage({
          page: record.navigation?.page || "reception",
          collectionStudioOpen:
            record.navigation?.collectionStudioOpen === true
        }) ||
        Object.freeze({
          page: "reception",
          collectionStudioOpen: false
        });

      return Object.freeze({
        success: true,
        status: "NATIVE_NAVIGATION_AVAILABLE",
        navigation
      });

    } catch {
      return fail("NAVIGATION_UNAVAILABLE");
    }
  }

  function saveResumeNavigation(value) {
    const navigation = normalizeResumePage(value);

    if (!navigation) {
      return fail("INVALID_NAVIGATION");
    }

    try {
      const record = currentResumeRecord();

      if (!record) {
        return fail("SESSION_REQUIRED");
      }

      resumeStore.save({
        ...record,
        navigation
      });

      return Object.freeze({
        success: true,
        status: "NATIVE_NAVIGATION_SAVED"
      });

    } catch {
      return fail("NAVIGATION_UNAVAILABLE");
    }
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

    // A persisted session must be verified before
    // another login request can be issued.

    if (!token && resumeStore?.hasRecord()) {
      return fail("SESSION_REVALIDATION_REQUIRED");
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

    clearRecovery();

    let issued = null;

    try {

      const response =
        await send("login", null, credentials);

      const data = response.data;

      if (response.httpStatus === 403) {

        const restriction =
          projectTask2OwnerRestriction(data);

        if (restriction) {
          clearRecovery();
          return restriction;
        }
      }

      if (
        response.httpStatus === 409 &&
        data?.status === "ALREADY_LOGGED_IN"
      ) {
        let checked;

        try {

          const contract = await recoveryContract();

          checked = contract.recoveryConflict(data);

        } catch {

          // Preserve the authoritative HTTP 409 conflict.
          // Never fabricate remote logout authorization.

          clearRecovery();

          return fail("ALREADY_LOGGED_IN");
        }

        const remaining =
          Date.parse(checked.recoveryExpiresAt) -
          Date.now();

        if (
          checked.recoveryAvailable === true &&
          remaining > 0 &&
          remaining <= 660000
        ) {

          recovery = Object.freeze({
            intentId: checked.intentId,
            recoveryToken: checked.recoveryToken,
            recoveryExpiresAt:
              checked.recoveryExpiresAt,
            username: credentials.username
          });

          challenge = null;

          return Object.freeze({
            success: false,
            status: "ALREADY_LOGGED_IN",
            recoveryAvailable: true,
            maskedEmail: checked.maskedEmail,
            recoveryExpiresAt:
              checked.recoveryExpiresAt,
            device: checked.device
          });
        }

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

      if (production) {
        console.log(
          "[PAISARULE_AUTH] SERVER_VERIFICATION=PASS"
        );
      }

      vault.establish(data, verified);

      if (production) {
        console.log(
          "[PAISARULE_AUTH] VAULT_ESTABLISH=PASS"
        );
      }

      const scope = vault.snapshot();

      if (!scope) {
        throw Error("PRIVATE_VAULT_REJECTED");
      }

      token = issued;

      identity = publicSession(
        verified, scope
      );

      rememberOwnerSession(data, verified, issued);

      issued = null;

      if (production) {
        console.log(
          "[PAISARULE_AUTH] CLIENT_LOGIN=PASS"
        );
      }

      return identity;

    } catch (error) {

      if (production) {

        const known = new Set([

          "VERIFICATION_FAILED",

          "PRIVATE_VAULT_REJECTED",

          "REQUEST_TIMEOUT"

        ]);

        const reason =
          known.has(error?.message)
            ? error.message
            : "AUTH_CONTRACT_OR_TRANSPORT_FAILURE";

        console.log(

          "[PAISARULE_AUTH] LOGIN_FAILURE=" +

          reason
        );
      }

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


  function recoveryAvailable() {

    return Boolean(
      enabled &&
      !token &&
      recovery &&
      Date.parse(
        recovery.recoveryExpiresAt
      ) > Date.now()
    );
  }

  async function sendRemoteLogoutOtp() {

    if (pending) {
      return fail("REQUEST_IN_PROGRESS");
    }

    if (!recoveryAvailable()) {

      clearRecovery();

      return fail(
        "RECOVERY_INTENT_EXPIRED"
      );
    }

    pending = true;

    try {

      const current = recovery;

      const response = await send(
        "recoverySend",
        null,
        {
          intentId: current.intentId,
          recoveryToken:
            current.recoveryToken
        }
      );

      const data = response.data;

      if (
        response.httpStatus !== 200 ||
        data?.success !== true ||
        data.status !== "OTP_SENT"
      ) {

        const allowed = new Set([
          "OTP_RESEND_COOLDOWN",
          "RESEND_COOLDOWN",
          "OTP_RATE_LIMITED",
          "RATE_LIMITED",
          "REMOTE_LOGOUT_RATE_LIMITED",
          "RECOVERY_INTENT_EXPIRED",
          "OTP_DELIVERY_FAILED"
        ]);

        return fail(
          allowed.has(data?.status)
            ? data.status
            : "OTP_UNAVAILABLE"
        );
      }

      const expiry = Date.parse(data.expiresAt);
      const resend = Date.parse(data.resendAfter);

      if (
        typeof data.challengeId !== "string" ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
          .test(data.challengeId) ||
        !Number.isFinite(expiry) ||
        !Number.isFinite(resend) ||
        expiry <= Date.now() ||
        expiry > Date.now() + 330000 ||
        resend >= expiry ||
        resend > Date.now() + 90000
      ) {
        return fail("OTP_UNAVAILABLE");
      }

      challenge = Object.freeze({
        challengeId: data.challengeId,
        expiresAt: data.expiresAt,
        resendAfter: data.resendAfter
      });

      return Object.freeze({
        success: true,
        status: "OTP_SENT",
        expiresAt: challenge.expiresAt,
        resendAfter: challenge.resendAfter
      });

    } catch {

      return fail("OTP_UNAVAILABLE");

    } finally {

      pending = false;
    }
  }

  async function verifyRemoteLogoutOtp(code) {

    if (pending) {
      return fail("REQUEST_IN_PROGRESS");
    }

    if (
      typeof code !== "string" ||
      !/^[0-9]{6}$/.test(code)
    ) {
      return fail("INVALID_OTP_FORMAT");
    }

    if (
      !recoveryAvailable() ||
      !challenge ||
      Date.parse(challenge.expiresAt) <= Date.now()
    ) {
      return fail("OTP_EXPIRED");
    }

    pending = true;

    let issued = null;

    try {

      const current = recovery;

      const response = await send(
        "recoveryVerify",
        null,
        {
          intentId: current.intentId,
          recoveryToken:
            current.recoveryToken,
          challengeId:
            challenge.challengeId,
          code
        }
      );

      const data = response.data;

      if (
        response.httpStatus !== 200 ||
        data?.success !== true
      ) {

        const allowed = new Set([
          "OTP_INVALID",
          "OTP_EXPIRED",
          "OTP_LOCKED",
          "OTP_RATE_LIMITED",
          "RATE_LIMITED",
          "RECOVERY_INTENT_EXPIRED"
        ]);

        if (
          [
            "OTP_EXPIRED",
            "OTP_LOCKED"
          ].includes(data?.status)
        ) {
          challenge = null;
        }

        if (
          data?.status ===
            "RECOVERY_INTENT_EXPIRED"
        ) {
          clearRecovery();
        }

        return fail(
          allowed.has(data?.status)
            ? data.status
            : "REMOTE_LOGOUT_UNCONFIRMED"
        );
      }

      const contract = await recoveryContract();

      const checked =
        contract.validateReplacement(data);

      if (
        !checked ||
        checked.username !== current.username ||
        Date.parse(checked.expiresAt) <= Date.now()
      ) {

        clearRecovery();

        return fail(
          "REMOTE_LOGOUT_UNCONFIRMED"
        );
      }

      issued = checked.sessionToken;

      // Recovery credentials have been consumed.
      clearRecovery();

      const verification =
        await send("verify", issued);

      const verified = verification.data;

      if (
        verification.httpStatus !== 200 ||
        verified?.success !== true ||
        verified.status !==
          "OWNER_SESSION_VALID" ||
        !validIdentity(verified) ||
        !sameScope(checked, verified) ||
        verified.username !==
          current.username
      ) {
        throw Error("VERIFICATION_FAILED");
      }

      // Reuse the existing private vault.
      // Its original validation remains intact.

      // Both responses must refer to the same
      // verified Owner, Business and Branch.

      const canonicalTime = value =>
        typeof value === "string" &&
        Number.isFinite(Date.parse(value)) &&
        new Date(value).toISOString() === value;

      if (
        !canonicalTime(verified.databaseNow) ||
        !canonicalTime(verified.loginAt) ||
        !canonicalTime(verified.expiresAt) ||
        Date.parse(verified.loginAt) >
          Date.parse(verified.databaseNow) ||
        Date.parse(verified.expiresAt) <=
          Date.parse(verified.databaseNow) ||
        Date.parse(verified.expiresAt) >
          Date.parse(checked.expiresAt)
      ) {
        throw Error("INVALID_VERIFIED_SESSION_TIME");
      }

      // Session identity comes exclusively from
      // the authoritative server verification.

      const verifiedLogin = Object.freeze({

        success: true,
        status: "OWNER_LOGGED_IN",
        role: checked.role,

        ownerId: checked.ownerId,
        businessId: checked.businessId,
        branchId: checked.branchId,

        sessionId: checked.sessionId,
        sessionToken: checked.sessionToken,

        username: checked.username,

        ownerName: verified.ownerName,
        businessName: verified.businessName,
        branchName: verified.branchName,

        loginAt: verified.loginAt,
        databaseNow: verified.databaseNow,
        expiresAt: verified.expiresAt
      });

      vault.establish(verifiedLogin, verified);

      const scope = vault.snapshot();

      if (!scope) {
        throw Error("PRIVATE_VAULT_REJECTED");
      }

      const safeIdentity =
        publicSession(verified, scope);

      if (!safeIdentity) {
        throw Error("PUBLIC_IDENTITY_REQUIRED");
      }

      token = issued;
      identity = safeIdentity;

      rememberOwnerSession(verifiedLogin, verified, issued);

      issued = null;

      return Object.freeze({
        ...identity,
        previousSessionRevoked: true
      });

    } catch {

      clearRecovery();

      if (issued) {

        const cleaned = await revoke(issued);

        clear();

        if (!cleaned) {

          token = issued;

          return fail(
            "SESSION_CLEANUP_REQUIRED"
          );
        }

        return fail(
          "SESSION_VERIFICATION_FAILED"
        );
      }

      return fail(
        "REMOTE_LOGOUT_UNCONFIRMED"
      );

    } finally {

      pending = false;
    }
  }

  function cancelRemoteLogout() {

    if (pending) {
      return fail("REQUEST_IN_PROGRESS");
    }

    clearRecovery();

    return Object.freeze({
      success: true,
      status: "RECOVERY_CANCELLED"
    });
  }


  function startSessionEvents({

    onRevoked,

    onUnavailable

  } = {}) {

    if (

      !enabled ||

      typeof onRevoked !== "function" ||

      typeof onUnavailable !== "function" ||

      !token ||

      !vault.snapshot()

    ) {

      return fail("SESSION_REQUIRED");
    }

    sessionEvents?.stop();

    sessionEvents = createNativeSessionEvents({

      fetchImpl: (url, init) =>
        globalThis.fetch(url, init),

      currentSession() {

        const scope = vault.snapshot();

        return token && scope

          ? {

              token,

              binding: scope.binding
            }

          : null;
      },

      async verifyAuthority(expected) {

        const scope = vault.snapshot();

        if (

          !scope ||

          token !== expected.token ||

          scope.binding !== expected.binding

        ) {

          return "STALE";
        }

        const response = await send(

          "verify",

          expected.token
        );

        const data = response.data;

        if (

          token !== expected.token ||

          vault.snapshot()?.binding !==
            expected.binding

        ) {

          return "STALE";
        }

        if (

          response.httpStatus === 401 &&

          data?.success === false &&

          [

            "SESSION_INVALID",

            "OWNER_SESSION_INVALID"

          ].includes(data.status)

        ) {

          return "INVALID";
        }

        if (

          response.httpStatus === 200 &&

          data?.success === true &&

          data.status === "OWNER_SESSION_VALID" &&

          validIdentity(data) &&

          sameScope(scope, data)

        ) {

          return "ACTIVE";
        }

        return "UNAVAILABLE";
      },

      onRevoked(event) {

        if (

          vault.snapshot()?.binding !==
            event.binding

        ) {

          return;
        }

        clear();

        onRevoked(event);
      },

      onUnavailable(event) {

        if (

          vault.snapshot()?.binding ===
            event.binding

        ) {

          onUnavailable(event);
        }
      }
    });

    if (!sessionEvents.start()) {

      return fail("SESSION_REQUIRED");
    }

    return Object.freeze({

      success: true,

      status: "SESSION_EVENTS_STARTED"
    });
  }

  function stopSessionEvents() {

    sessionEvents?.stop();

    sessionEvents = null;

    return Object.freeze({

      success: true,

      status: "SESSION_EVENTS_STOPPED"
    });
  }

  async function verifySession() {

    if (!enabled) {
      return fail("NATIVE_CLIENT_DISABLED");
    }

    if (pending) {
      return fail("REQUEST_IN_PROGRESS");
    }

    if (!token && !identity && resumeStore) {
      return restorePersistedOwnerSession();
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
        response.data?.success === false &&
        ["SESSION_INVALID", "OWNER_SESSION_INVALID"].includes(response.data.status ?? response.data.error) &&
        (response.data.status === undefined || response.data.error === undefined || response.data.status === response.data.error)
      ) {

        clear();

        if (resumeStore) {
          resumeStore.clear();
        }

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
        response.data?.success === false &&
        ["SESSION_INVALID", "OWNER_SESSION_INVALID"].includes(response.data.status ?? response.data.error) &&
        (response.data.status === undefined || response.data.error === undefined || response.data.status === response.data.error)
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

  // PAISARULE R199S8
  // Fixed Settings operations only.
  // No token getter or arbitrary authenticated fetch.

  async function executeSettings(section, method, input, expectedBinding) {

    function denied(errorCode,httpStatus=503) {

      return Object.freeze({
        httpStatus,
        body:Object.freeze({
          success:false,
          errorCode
        })
      });
    }

    if (!enabled || !production) {
      return denied("NATIVE_SETTINGS_DISABLED");
    }

    if (
      ![
        "BUSINESS","BRANCH","OWNER","NUMBERING",
        "GOLD_STORAGE","GOLD_CUSTODY"
      ].includes(section) ||
      !["GET","PUT"].includes(method) ||
      (section === "GOLD_CUSTODY" && method !== "GET")
    ) {
      return denied("SETTINGS_OPERATION_DENIED",400);
    }

    if (
      pending ||
      accountLease !== null
    ) {
      return denied("REQUEST_IN_PROGRESS",409);
    }

    const initial = vault.snapshot();

    if (!token || !identity || !initial) {
      return denied("SESSION_REQUIRED",401);
    }

    if (
      typeof expectedBinding !== "string" ||
      !/^[a-f0-9]{64}$/.test(expectedBinding)
    ) {
      return denied("INVALID_SESSION_BINDING",400);
    }

    if (initial.binding !== expectedBinding) {
      return denied("SETTINGS_SESSION_CHANGED",401);
    }

    const expectedToken = token;

    const verified = await verifySession();

    if (
      verified?.success !== true ||
      !vault.snapshot() ||
      token !== expectedToken ||
      vault.snapshot()?.binding !== initial.binding ||
      !sameScope(initial,verified)
    ) {

      return denied(
        verified?.status || "SESSION_UNAVAILABLE",
        [
          "SESSION_REQUIRED",
          "SESSION_INVALID",
          "SESSION_EXPIRED"
        ].includes(verified?.status)
          ? 401 : 503
      );
    }

    if (pending || accountLease !== null) {
      return denied("REQUEST_IN_PROGRESS",409);
    }

    pending = true;

    try {

      const result = await settingsTransport.execute(
        section,
        method,
        expectedToken,
        input
      );

      const current = vault.snapshot();

      if (
        !current ||
        token !== expectedToken ||
        current.binding !== initial.binding ||
        !sameScope(initial,current)
      ) {

        return denied("SESSION_REVALIDATION_REQUIRED",401);
      }

      if (result?.body?.success === true) {

        const data = result.body.data;

        // PAISARULE R199S44:
// Gold uses the bearer-derived server scope.
// Existing session checks remain authoritative.
// Gold responses do not contain top-level scope IDs.

        if (section === "GOLD_STORAGE") {

          if (
            !data ||
            typeof data !== "object" ||
            Array.isArray(data) ||
            !Object.prototype.hasOwnProperty.call(
              data,"settings"
            ) ||
            !Object.prototype.hasOwnProperty.call(
              data,"revision"
            ) ||
            (
              data.settings === null
                ? method !== "GET" ||
                  data.revision !== null
                : typeof data.revision !== "string" ||
                  !/^[1-9][0-9]{0,18}$/.test(
                    data.revision
                  ) ||
                  BigInt(data.revision) >
                    9223372036854775807n ||
                  !data.settings ||
                  typeof data.settings !== "object" ||
                  Array.isArray(data.settings) ||
                  !Array.isArray(data.settings.rooms) ||
                  !Array.isArray(data.settings.lockers) ||
                  !Array.isArray(data.settings.racks)
            )
          ) {

            return denied(
              "INVALID_GOLD_SETTINGS_RESPONSE"
            );
          }

        } else if (section === "GOLD_CUSTODY") {

          if (
            method !== "GET" ||
            !Array.isArray(data) ||
            !data.every(row =>
              row !== null &&
              typeof row === "object" &&
              !Array.isArray(row)
            )
          ) {

            return denied(
              "INVALID_GOLD_CUSTODY_RESPONSE"
            );
          }

        } else if (section === "NUMBERING") {

          if (data?.status === "LOCKED") {

            if (!sameScope(
              initial,data.configuration
            )) {

              return denied(
                "NUMBERING_SCOPE_MISMATCH",403
              );
            }

          } else if (
            data?.status !== "UNCONFIGURED" ||
            data.configuration != null
          ) {

            return denied(
              "INVALID_CUSTOMER_SERIES_STATUS"
            );
          }

        } else if (
          data?.businessId !== initial.businessId ||
          (
            section !== "BUSINESS" &&
            data?.branchId !== initial.branchId
          )
        ) {

          return denied("SETTINGS_SCOPE_MISMATCH",403);
        }
      }

      return result;

    } catch {

      return denied("SETTINGS_SERVICE_UNAVAILABLE");

    } finally {

      pending = false;
    }
  }

  async function executeCustomerWrite(
    operation,
    payload,
    expectedBinding
  ) {

    const denied = (error,httpStatus=503) => ({
      httpStatus,
      body:{success:false,error}
    });

    const uncertain =
      typeof operation === "string" &&
      operation.startsWith("media/")
        ? "MEDIA_RECONCILIATION_REQUIRED"
        : "RECONCILIATION_REQUIRED";

    if (!enabled || !production)
      return denied("NATIVE_CUSTOMER_WRITE_DISABLED");

    if (pending || accountLease !== null)
      return denied("REQUEST_IN_PROGRESS",409);

    const initial = vault.snapshot();

    if (!token || !identity || !initial)
      return denied("SESSION_REQUIRED",401);

    if (
      typeof expectedBinding !== "string" ||
      !/^[a-f0-9]{64}$/.test(expectedBinding) ||
      expectedBinding !== initial.binding
    ) {
      return denied("SESSION_INVALID",401);
    }

    const expectedToken = token;

    const verified = await verifySession();

    if (
      verified?.success !== true ||
      token !== expectedToken ||
      !sameScope(initial,verified) ||
      vault.snapshot()?.binding !== initial.binding
    ) {
      return denied("SESSION_REVALIDATION_REQUIRED",401);
    }

    if (pending || accountLease !== null)
      return denied("REQUEST_IN_PROGRESS",409);

    pending = true;

    try {

      const result = await customerWriteTransport.execute(
        operation,
        payload,
        initial,
        expectedToken,
        () => token === expectedToken
          ? vault.snapshot()
          : null
      );

      const current = vault.snapshot();

      if (
        token !== expectedToken ||
        !sameScope(initial,current) ||
        current?.binding !== initial.binding
      ) {
        return denied(uncertain);
      }

      return result;

    } catch {

      return denied(uncertain);

    } finally {

      pending = false;
    }
  }

  async function executeLoanRequest(
    operation,
    rawBody,
    expectedBinding
  ) {

    const denied = (error,httpStatus=503) => ({
      httpStatus,
      body:{success:false,error}
    });

    const uncertain = "LOAN_DRAFT_RECONCILIATION_REQUIRED";

    if (!enabled || !production)
      return denied("NATIVE_LOAN_DISABLED");

    if (pending || accountLease !== null)
      return denied("REQUEST_IN_PROGRESS",409);

    const initial = vault.snapshot();

    if (!token || !identity || !initial)
      return denied("SESSION_REQUIRED",401);

    if (
      typeof expectedBinding !== "string" ||
      !/^[a-f0-9]{64}$/.test(expectedBinding) ||
      expectedBinding !== initial.binding
    ) {
      return denied("SESSION_INVALID",401);
    }

    const expectedToken = token;

    const verified = await verifySession();

    if (
      verified?.success !== true ||
      token !== expectedToken ||
      !sameScope(initial,verified) ||
      vault.snapshot()?.binding !== initial.binding
    ) {
      return denied("SESSION_REVALIDATION_REQUIRED",401);
    }

    if (pending || accountLease !== null)
      return denied("REQUEST_IN_PROGRESS",409);

    pending = true;

    try {

      const result = await loanTransport.execute(
        operation,
        rawBody,
        initial,
        expectedToken,
        () => token === expectedToken
          ? vault.snapshot()
          : null
      );

      const current = vault.snapshot();

      if (
        token !== expectedToken ||
        !sameScope(initial,current) ||
        current?.binding !== initial.binding
      ) {
        return denied(uncertain);
      }

      return result;

    } catch {

      return denied(uncertain);

    } finally {

      pending = false;
    }
  }

  async function executeCustomerRead(query, expectedBinding) {
    const denied = (error,httpStatus=503) => ({httpStatus,body:{success:false,error}});
    if (!enabled || !production) return denied("NATIVE_CUSTOMER_READ_DISABLED");
    if (pending || accountLease !== null) return denied("REQUEST_IN_PROGRESS",409);
    const initial = vault.snapshot();
    if (!token || !identity || !initial) return denied("SESSION_REQUIRED",401);
    if (typeof expectedBinding !== "string" || !/^[a-f0-9]{64}$/.test(expectedBinding) || initial.binding !== expectedBinding) {
      return denied("SESSION_INVALID",401);
    }
    const expectedToken = token;
    const verified = await verifySession();
    if (verified?.success !== true || token !== expectedToken || !sameScope(initial,verified) || vault.snapshot()?.binding !== initial.binding) {
      return denied("SESSION_REVALIDATION_REQUIRED",401);
    }
    if (pending || accountLease !== null) return denied("REQUEST_IN_PROGRESS",409);
    pending = true;
    try {
      const result = await customerReadTransport.execute(query,initial,expectedToken,() => token === expectedToken ? vault.snapshot() : null);
      const current = vault.snapshot();
      if (token !== expectedToken || !sameScope(initial,current) || current?.binding !== initial.binding) {
        return denied("SESSION_REVALIDATION_REQUIRED",401);
      }
      return result;
    } catch {
      return denied("CUSTOMER_STORAGE_UNAVAILABLE");
    } finally {
      pending = false;
    }
  }

  // TASK5 G1-D2: bounded, session-bound photo reads only.
  const customerPhotoConcurrency = 3;
  let customerPhotoBatch = null;
  let customerPhotoLogoutPending = false;
  let customerPhotoLogoutIntent = false;

  async function executeCustomerPhoto(mediaId, expectedBinding) {
    const denied = (error,httpStatus=503) =>
      ({httpStatus,body:{success:false,error}});

    if (!enabled || !production)
      return denied("NATIVE_CUSTOMER_PHOTO_DISABLED");

    if (typeof mediaId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(mediaId))
      return denied("INVALID_PHOTO_ID",400);

    if (customerPhotoLogoutPending || customerPhotoLogoutIntent)
      return denied("SESSION_INVALID",401);

    if (accountLease !== null)
      return denied("REQUEST_IN_PROGRESS",409);

    const initial = vault.snapshot();

    if (!token || !identity || !initial)
      return denied("SESSION_REQUIRED",401);

    if (typeof expectedBinding !== "string" ||
        !/^[a-f0-9]{64}$/.test(expectedBinding) ||
        initial.binding !== expectedBinding)
      return denied("SESSION_INVALID",401);

    const expectedToken = token;

    const currentScope = () => {
      const current = vault.snapshot();

      return !customerPhotoLogoutPending &&
        !customerPhotoLogoutIntent &&
        !batch?.invalidated &&
        token === expectedToken &&
        sameScope(initial,current) &&
        current?.binding === expectedBinding
          ? current
          : null;
    };

    let batch = customerPhotoBatch;

    if (batch) {
      if (batch.token !== expectedToken ||
          batch.binding !== expectedBinding ||
          !sameScope(batch.scope,initial))
        return denied("SESSION_REVALIDATION_REQUIRED",401);

      if (batch.admitted >= customerPhotoConcurrency)
        return denied("REQUEST_IN_PROGRESS",409);

    } else {

      if (pending)
        return denied("REQUEST_IN_PROGRESS",409);

      batch = {
        token:expectedToken,
        binding:expectedBinding,
        scope:initial,
        count:0, admitted:0, invalidated:false,
        ownsPending:false,
        verification:null
      };

      customerPhotoBatch = batch;

      const selected = batch;

      selected.verification = (async () => {
        const verified = await verifySession();

        if (verified?.success !== true ||
            !sameScope(initial,verified) ||
            !currentScope())
          return false;

        if (pending || accountLease !== null)
          return false;

        pending = true;
        selected.ownsPending = true;

        return true;
      })();
    }

    batch.count++; batch.admitted++;

    try {
      const verified = await batch.verification;

      if (!verified || !currentScope() ||
          accountLease !== null)
        return denied("SESSION_REVALIDATION_REQUIRED",401);

      const result = await customerPhotoTransport.execute(
        mediaId,
        initial,
        expectedToken,
        currentScope
      );

      if (!currentScope())
        return denied("SESSION_REVALIDATION_REQUIRED",401);

      return result;

    } catch {
      return denied("PRIVATE_PHOTO_UNAVAILABLE");

    } finally {
      batch.count--;

      if (batch.count === 0 &&
          customerPhotoBatch === batch) {

        customerPhotoBatch = null;

        if (batch.ownsPending && !customerPhotoLogoutPending)
          pending = false;
      }
    }
  }

  async function logout() {

    if (!enabled) {
      return fail("NATIVE_CLIENT_DISABLED");
    }

    if (customerPhotoLogoutPending ||
        customerPhotoLogoutIntent) {
      return fail("REQUEST_IN_PROGRESS");
    }

    const verifyingBatch = customerPhotoBatch;

    if (pending && verifyingBatch &&
        !verifyingBatch.ownsPending) {

      customerPhotoLogoutIntent = true;
      verifyingBatch.invalidated = true;

      try {
        await verifyingBatch.verification;
      } catch {
        // Continue through the original secure logout authority.
      } finally {
        customerPhotoLogoutIntent = false;
      }
    }

    const photoBatch = customerPhotoBatch;

    if (pending &&
        (!photoBatch || !photoBatch.ownsPending)) {
      return fail("REQUEST_IN_PROGRESS");
    }

    if (!token) {
      return fail("SESSION_REQUIRED");
    }

    customerPhotoLogoutPending = true;

    if (photoBatch) {
      photoBatch.invalidated = true;
      photoBatch.ownsPending = false;
      customerPhotoBatch = null;
    }

    pending = true;

    try {

      if (!await revoke(token)) {
        return fail("LOGOUT_UNCONFIRMED");
      }

      clear();

      if (resumeStore) {
        try {
          resumeStore.clear();
        } catch {
          return fail("SESSION_LOCAL_CLEANUP_REQUIRED");
        }
      }

      return Object.freeze({
        success: true,
        status: "OWNER_LOGGED_OUT"
      });

    } finally {
      customerPhotoLogoutPending = false;
      pending = false;
    }
  }

  // PAISARULE R170
  // Main Process only. Never expose this method
  // through the renderer contextBridge.

  function canStartAccountOperation() {

    return (

      enabled === true &&

      (!resumeStore || !resumeStore.hasRecord()) &&

      pending === false &&

      token === null &&

      identity === null &&

      recovery === null &&

      challenge === null &&

      sessionEvents === null
    );
  }

  function tryAcquireAccountOperation() {

    if (
      accountLease !== null ||
      !canStartAccountOperation()
    ) {

      return null;
    }

    const lease = Symbol("ACCOUNT_OPERATION");

    accountLease = lease;

    let released = false;

    return function releaseAccountOperation() {

      if (released) return;

      released = true;

      if (accountLease === lease) {

        accountLease = null;
      }
    };
  }

  function guardOwnerOperation(operation) {

    return async function guardedOwnerOperation(
      ...args
    ) {

      if (accountLease !== null) {

        return fail("REQUEST_IN_PROGRESS");
      }

      return operation(...args);
    };
  }

  return Object.freeze({
    getResumeNavigation,
    saveResumeNavigation,
    canStartAccountOperation,
    tryAcquireAccountOperation,
    executeSettings,
    executeCustomerWrite,
    executeLoanRequest,
    executeCustomerRead,
    executeCustomerPhoto,
    login:guardOwnerOperation(login),
    verifySession:guardOwnerOperation(verifySession),
    touchSession:guardOwnerOperation(touchSession),
    logout:guardOwnerOperation(logout),
    sendRemoteLogoutOtp:guardOwnerOperation(sendRemoteLogoutOtp),
    verifyRemoteLogoutOtp:guardOwnerOperation(verifyRemoteLogoutOtp),
    cancelRemoteLogout,
    startSessionEvents,
    stopSessionEvents
  });
}

module.exports = Object.freeze({
  createNativeOwnerHttpsClient
});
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
