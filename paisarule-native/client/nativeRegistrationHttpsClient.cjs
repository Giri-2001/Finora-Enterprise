"use strict";

// PAISARULE R50E-R30
// Privileged process only.
// Synthetic local integration.
// No production activation.

const BASE =
  "https://native-api.paisarule.com/native/v1";

const USERNAME = /^[a-z][a-z0-9._]{3,23}$/;

const EMAIL =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@gmail\.com$/i;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TOKEN = /^[a-f0-9]{64}$/i;

const ROUTES = Object.freeze({
  username: "/registration/username-availability",
  intent: "/registration/intents",
  send: "/registration/otp/send",
  verify: "/registration/otp/verify",
  submit: "/registration/applications/submit",
  setup: "/registration/owner/setup-password",
  recoveryRequest: "/owner/auth/recovery/request",
  recoveryVerify: "/owner/auth/recovery/verify",
  recoveryReset: "/owner/auth/recovery/reset"
});

function fail(status) {
  return Object.freeze({
    success: false,
    status
  });
}

function validEmail(value) {
  return (
    typeof value === "string" &&
    value.length <= 254 &&
    EMAIL.test(value)
  );
}

function validUsername(value) {
  return (
    typeof value === "string" &&
    USERNAME.test(value)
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

function validOtp(value) {
  return (
    typeof value === "string" &&
    /^\d{6}$/.test(value)
  );
}

async function readJson(response, signal) {

  if (
    response.redirected ||
    (response.status >= 300 &&
     response.status < 400) ||
    !response.body ||
    !/^application\/json\b/i.test(
      response.headers.get("content-type") || ""
    )
  ) {
    throw Error("INVALID_RESPONSE");
  }

  const reader = response.body.getReader();
  const buffer = new Uint8Array(65536);

  let offset = 0;
  let abortHandler;

  const aborted = new Promise((_, reject) => {

    abortHandler = () =>
      reject(Error("TIMEOUT"));

    if (signal.aborted) {
      abortHandler();
    } else {
      signal.addEventListener(
        "abort",
        abortHandler,
        { once: true }
      );
    }
  });

  try {

    while (true) {

      const part = await Promise.race([
        reader.read(),
        aborted
      ]);

      if (part.done) break;

      if (
        offset + part.value.byteLength >
        buffer.byteLength
      ) {
        throw Error("RESPONSE_TOO_LARGE");
      }

      buffer.set(part.value, offset);
      offset += part.value.byteLength;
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

function createNativeRegistrationHttpsClient({
  enabled = false,
  testOnly = false,
  fetchImpl,
  timeoutMs = 30000,
  monotonicNow = () => performance.now()
} = {}) {

  if (enabled && testOnly !== true) {
    throw Error("LOCAL_TEST_MODE_REQUIRED");
  }

  if (
    enabled &&
    typeof fetchImpl !== "function"
  ) {
    throw Error("TRANSPORT_REQUIRED");
  }

  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 50 ||
    timeoutMs > 60000
  ) {
    throw Error("INVALID_TIMEOUT");
  }

  let registration = null;
  let recovery = null;
  let pending = false;

  async function send(
    operation,
    payload,
    bearer,
    username
  ) {

    if (!Object.hasOwn(ROUTES, operation)) {
      throw Error("INVALID_OPERATION");
    }

    let url = BASE + ROUTES[operation];

    if (operation === "username") {
      url += "?username=" +
        encodeURIComponent(username);
    }

    const headers = {
      Accept: "application/json"
    };

    if (payload !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    if (bearer) {
      headers.Authorization = "Bearer " + bearer;
    }

    const body = payload === undefined
      ? undefined
      : JSON.stringify(payload);

    if (body !== undefined) {

      const limit = operation === "submit"
        ? 65536
        : 1024;

      if (
        new TextEncoder().encode(body).length >
        limit
      ) {
        throw Error("REQUEST_TOO_LARGE");
      }
    }

    const controller = new AbortController();

    const timer = setTimeout(
      () => controller.abort(),
      timeoutMs
    );

    let abortHandler;

    const deadline = new Promise((_, reject) => {

      abortHandler = () =>
        reject(Error("TIMEOUT"));

      controller.signal.addEventListener(
        "abort",
        abortHandler,
        { once: true }
      );
    });

    try {

      const response = await Promise.race([

        fetchImpl(url, {

          method: operation === "username"
            ? "GET"
            : "POST",

          headers,
          body,

          credentials: "omit",
          redirect: "error",
          cache: "no-store",
          signal: controller.signal
        }),

        deadline
      ]);

      const data = await Promise.race([
        readJson(response, controller.signal),
        deadline
      ]);

      if (response.status === 429) {

        const retry =
          response.headers.get("retry-after");

        return {
          ok: false,
          status: "RATE_LIMITED",
          retryAfterSeconds:
            /^\d{1,6}$/.test(retry || "")
              ? Number(retry)
              : null
        };
      }

      return {
        ok: response.ok,
        data
      };

    } finally {

      clearTimeout(timer);

      controller.signal.removeEventListener(
        "abort", abortHandler
      );
    }
  }

  function failedResponse(response) {

    if (response.status === "RATE_LIMITED") {
      return Object.freeze({
        success: false,
        status: "RATE_LIMITED",
        retryAfterSeconds:
          response.retryAfterSeconds
      });
    }

    return fail("REQUEST_UNCONFIRMED");
  }

  async function run(action) {

    if (!enabled) {
      return fail("NATIVE_CLIENT_DISABLED");
    }

    if (pending) {
      return fail("REQUEST_IN_PROGRESS");
    }

    pending = true;

    try {

      return await action();

    } catch {

      // Do not automatically retry mutations.
      // The server may already have processed them.

      return fail("REQUEST_UNCONFIRMED");

    } finally {
      pending = false;
    }
  }

  function currentRegistration() {

    if (
      !registration ||
      !Number.isFinite(monotonicNow()) ||
      monotonicNow() >= registration.deadline
    ) {
      registration = null;
      return null;
    }

    return registration;
  }

  function checkUsername(username) {

    return run(async () => {

      if (!validUsername(username)) {
        return fail("INVALID_USERNAME");
      }

      const r = await send(
        "username",
        undefined,
        undefined,
        username
      );

      if (!r.ok) return failedResponse(r);

      if (
        r.data?.success !== true ||
        r.data.verified !== true ||
        r.data.username !== username ||
        typeof r.data.available !== "boolean"
      ) {
        return fail("USERNAME_UNCONFIRMED");
      }

      return Object.freeze({
        success: true,
        verified: true,
        username,
        available: r.data.available
      });
    });
  }

  function beginRegistration(email) {

    return run(async () => {

      if (!validEmail(email)) {
        return fail("INVALID_EMAIL");
      }

      if (currentRegistration()) {
        return fail("REGISTRATION_ALREADY_STARTED");
      }

      const started = monotonicNow();

      if (!Number.isFinite(started)) {
        return fail("CLOCK_UNAVAILABLE");
      }

      const r = await send("intent", { email });

      if (!r.ok) return failedResponse(r);

      const data = r.data;

      if (
        data?.success !== true ||
        data.status !== "CREATED" ||
        !UUID.test(data.registrationIntentId || "") ||
        !TOKEN.test(data.bearerToken || "") ||
        data.email !== email ||
        !Number.isInteger(data.expiresInSeconds) ||
        data.expiresInSeconds <= 0 ||
        data.expiresInSeconds > 900
      ) {
        return fail("REGISTRATION_UNCONFIRMED");
      }

      registration = {
        email,

        registrationIntentId:
          data.registrationIntentId,

        bearerToken: data.bearerToken,

        challengeId: null,
        verified: false,
        submitUnconfirmed: false,

        deadline:
          started + data.expiresInSeconds * 1000
      };

      return Object.freeze({
        success: true,
        status: "CREATED",
        expiresInSeconds: data.expiresInSeconds
      });
    });
  }

  function sendRegistrationOtp() {

    return run(async () => {

      const context = currentRegistration();

      if (!context) {
        return fail("REGISTRATION_REQUIRED");
      }

      if (context.submitUnconfirmed) {
        return fail("SUBMISSION_RECONCILIATION_REQUIRED");
      }

      context.verified = false;
      context.challengeId = null;

      const r = await send("send", {

        registrationIntentId:
          context.registrationIntentId,

        email: context.email

      }, context.bearerToken);

      if (!r.ok) return failedResponse(r);

      if (
        r.data?.success !== true ||
        r.data.status !== "OTP_SENT" ||
        !UUID.test(r.data.challengeId || "")
      ) {
        return fail("OTP_SEND_UNCONFIRMED");
      }

      context.challengeId = r.data.challengeId;

      return Object.freeze({
        success: true,
        status: "OTP_SENT"
      });
    });
  }

  function verifyRegistrationOtp(code) {

    return run(async () => {

      const context = currentRegistration();

      if (
        !context ||
        !context.challengeId ||
        context.submitUnconfirmed
      ) {
        return fail("OTP_CHALLENGE_REQUIRED");
      }

      if (!validOtp(code)) {
        return fail("INVALID_OTP");
      }

      const r = await send("verify", {

        registrationIntentId:
          context.registrationIntentId,

        email: context.email,
        challengeId: context.challengeId,
        otpCode: code

      }, context.bearerToken);

      if (!r.ok) return failedResponse(r);

      if (
        r.data?.success !== true ||
        r.data.status !== "OTP_VERIFIED"
      ) {
        return fail("OTP_NOT_VERIFIED");
      }

      context.verified = true;

      return Object.freeze({
        success: true,
        status: "OTP_VERIFIED"
      });
    });
  }

  function submitBusiness(profile) {

    return run(async () => {

      const context = currentRegistration();

      if (!context || !context.verified) {
        return fail("VERIFIED_OTP_REQUIRED");
      }

      if (context.submitUnconfirmed) {
        return fail("SUBMISSION_RECONCILIATION_REQUIRED");
      }

      const fields = [
        "branchArea",
        "businessName",
        "ownerName",
        "username",
        "whatsapp"
      ];

      if (
        !profile ||
        typeof profile !== "object" ||
        Array.isArray(profile) ||
        Object.keys(profile).sort().join(",") !==
          fields.sort().join(",") ||
        !fields.every(
          field =>
            typeof profile[field] === "string" &&
            profile[field].trim().length > 0 &&
            profile[field].length <= 512
        ) ||
        !validUsername(profile.username)
      ) {
        return fail("INVALID_BUSINESS_PROFILE");
      }

      // Preserve the existing server's
      // authority over duplicate submissions.

      context.submitUnconfirmed = true;

      const r = await send("submit", {

        registrationIntentId:
          context.registrationIntentId,

        email: context.email,

        challengeId: context.challengeId,

        bearerToken: context.bearerToken,

        profile

      });

      if (!r.ok) return failedResponse(r);

      if (
        r.data?.success !== true ||
        r.data.status !== "PENDING" ||
        r.data.registrationIntentId !==
          context.registrationIntentId
      ) {
        return fail("SUBMISSION_UNCONFIRMED");
      }

      registration = null;

      return Object.freeze({
        success: true,
        status: "PENDING"
      });
    });
  }

  function setupPassword(token, password, confirmPassword) {

    return run(async () => {

      if (
        typeof token !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(token) ||
        !validPassword(password) ||
        password !== confirmPassword
      ) {
        return fail("INVALID_PASSWORD_SETUP");
      }

      const r = await send("setup", {
        token,
        password,
        confirmPassword
      });

      if (!r.ok) return failedResponse(r);

      if (
        r.data?.success !== true ||
        r.data.status !== "PASSWORD_SETUP_COMPLETE"
      ) {
        return fail("PASSWORD_SETUP_UNCONFIRMED");
      }

      return Object.freeze({
        success: true,
        status: "PASSWORD_SETUP_COMPLETE"
      });
    });
  }

  function requestRecovery(username, email) {

    return run(async () => {

      if (
        !validUsername(username) ||
        !validEmail(email)
      ) {
        return fail("INVALID_RECOVERY_IDENTITY");
      }

      if (
        recovery &&
        recovery.resetUnconfirmed
      ) {
        return fail("RESET_RECONCILIATION_REQUIRED");
      }

      if (
        recovery &&
        monotonicNow() < recovery.resendAt
      ) {
        return fail("RESEND_COOLDOWN");
      }

      recovery = null;

      const r = await send(
        "recoveryRequest",
        { username, email }
      );

      if (!r.ok) return failedResponse(r);

      if (
        r.data?.status !== "ACCEPTED" ||
        !UUID.test(r.data.challengeId || "")
      ) {
        return fail("RECOVERY_UNCONFIRMED");
      }

      recovery = {
        username,
        email,

        challengeId: r.data.challengeId,

        authorizationId: null,
        authorizationToken: null,

        resetUnconfirmed: false,

        resendAt: monotonicNow() + 60000
      };

      return Object.freeze({
        success: true,
        status: "ACCEPTED",
        resendAfterSeconds: 60
      });
    });
  }

  function verifyRecoveryOtp(code) {

    return run(async () => {

      if (
        !recovery ||
        recovery.resetUnconfirmed
      ) {
        return fail("RECOVERY_REQUIRED");
      }

      if (!validOtp(code)) {
        return fail("INVALID_OTP");
      }

      const r = await send(
        "recoveryVerify",
        {
          username: recovery.username,
          email: recovery.email,
          challengeId: recovery.challengeId,
          code
        }
      );

      if (!r.ok) return failedResponse(r);

      if (
        r.data?.status !== "VERIFIED" ||
        r.data.challengeId !== recovery.challengeId ||
        !UUID.test(r.data.authorizationId || "") ||
        !TOKEN.test(r.data.authorizationToken || "")
      ) {
        return fail("RECOVERY_NOT_VERIFIED");
      }

      recovery.authorizationId =
        r.data.authorizationId;

      recovery.authorizationToken =
        r.data.authorizationToken;

      return Object.freeze({
        success: true,
        status: "VERIFIED"
      });
    });
  }

  function resetPassword(newPassword, confirmPassword) {

    return run(async () => {

      if (
        !recovery ||
        !recovery.authorizationToken
      ) {
        return fail("RECOVERY_AUTHORIZATION_REQUIRED");
      }

      if (recovery.resetUnconfirmed) {
        return fail("RESET_RECONCILIATION_REQUIRED");
      }

      if (
        !validPassword(newPassword) ||
        newPassword !== confirmPassword
      ) {
        return fail("INVALID_PASSWORD");
      }

      recovery.resetUnconfirmed = true;

      const r = await send("recoveryReset", {

        username: recovery.username,
        email: recovery.email,
        challengeId: recovery.challengeId,

        authorizationId:
          recovery.authorizationId,

        authorizationToken:
          recovery.authorizationToken,

        newPassword,
        confirmPassword
      });

      if (!r.ok) return failedResponse(r);

      if (r.data?.status === "PASSWORD_REUSED") {
        recovery.resetUnconfirmed = false;
        return fail("PASSWORD_REUSED");
      }

      if (r.data?.status !== "RESET") {
        return fail("PASSWORD_RESET_UNCONFIRMED");
      }

      recovery = null;

      return Object.freeze({
        success: true,
        status: "RESET",
        notificationAccepted:
          r.data.notificationAccepted === true
      });
    });
  }

  return Object.freeze({
    checkUsername,
    beginRegistration,
    sendRegistrationOtp,
    verifyRegistrationOtp,
    submitBusiness,
    setupPassword,
    requestRecovery,
    verifyRecoveryOtp,
    resetPassword
  });
}

module.exports = Object.freeze({
  createNativeRegistrationHttpsClient
});