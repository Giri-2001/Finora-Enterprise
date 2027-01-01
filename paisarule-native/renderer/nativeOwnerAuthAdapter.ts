import type {
  OwnerCloudSession,
  OwnerCloudLoginResult,
  OwnerRecoveryResult
} from "../../app/renderer/v2/pages/auth/paisaruleOwnerAuthClient.D521";

import {
  readOwnerAccessRestriction
} from "../../app/renderer/v2/pages/auth/paisaruleOwnerAccessNotice.T2";

type NativeAuthBridge = Readonly<{
  recoverSession: () => Promise<unknown>;

  login: (credentials: {
    username: string;
    password: string;
  }) => Promise<unknown>;
}>;

function getBridge(): NativeAuthBridge | null {

  if (
    !(
        (
          window.location.protocol === "paisarule-app:" &&
          window.location.hostname === "app"
        ) ||
        (
          window.location.protocol === "https:" &&
          window.location.hostname === "localhost" &&
          window.location.origin === "https://localhost"
        )
      ) ||
      window.location.port !== "" ||
      window.top !== window ||
      !window.isSecureContext
  ) {
    return null;
  }

  const bridge = (
    window as unknown as {
      paisaruleNativeAuth?: NativeAuthBridge;
    }
  ).paisaruleNativeAuth;

  if (
    !bridge ||
    typeof bridge.login !== "function" ||
    typeof bridge.recoverSession !== "function"
  ) {
    return null;
  }

  return bridge;
}

export function nativeAuthAvailable(): boolean {
  return getBridge() !== null;
}

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function validDate(value: unknown): value is string {

  if (typeof value !== "string") return false;

  const date = new Date(value);

  return Number.isFinite(date.getTime()) &&
    date.toISOString() === value;
}

function validName(value: unknown): value is string {

  return typeof value === "string" &&
    value.length > 0 &&
    value.length <= 256 &&
    value === value.trim() &&
    !/[\u0000-\u001f\u007f]/.test(value);
}

function normalizeSession(
  input: unknown
): OwnerCloudSession | null {

  if (!input || typeof input !== "object") {
    return null;
  }

  const data = input as Record<string, unknown>;

  if (
    data.success !== true ||
    data.status !== "OWNER_SESSION_VALID" ||
    data.role !== "OWNER" ||

    typeof data.ownerId !== "string" ||
    !UUID.test(data.ownerId) ||

    typeof data.businessId !== "string" ||
    !UUID.test(data.businessId) ||

    typeof data.branchId !== "string" ||
    !UUID.test(data.branchId) ||

    typeof data.binding !== "string" ||
    !/^[a-f0-9]{64}$/.test(data.binding) ||

    !validDate(data.databaseNow) ||
    !validDate(data.expiresAt) ||
    !validDate(data.loginAt) ||

    Date.parse(data.expiresAt) <=
      Date.parse(data.databaseNow) ||

    Date.parse(data.loginAt) >
      Date.parse(data.databaseNow) ||

    !validName(data.ownerName) ||
    !validName(data.businessName) ||

    "sessionToken" in data ||
    "bearerToken" in data ||
    "authorizationToken" in data ||
    "authorization" in data
  ) {
    return null;
  }

  // Existing React UI contract only.
  // Native bearer credentials never enter Renderer.

  return Object.freeze({
    success: true,
    status: "OWNER_LOGGED_IN",
    role: "OWNER",

    ownerId: data.ownerId,
    businessId: data.businessId,
    branchId: data.branchId,

    binding: data.binding,
    expiresAt: data.expiresAt,

    ownerName: data.ownerName,
    businessName: data.businessName,
    loginAt: data.loginAt
  });
}

export async function recoverCloudOwner(
  signal?: AbortSignal
): Promise<OwnerRecoveryResult> {

  const bridge = getBridge();

  if (!bridge || signal?.aborted) {
    return { kind: "UNAVAILABLE" };
  }

  try {

    const result = await bridge.recoverSession();

    if (signal?.aborted) {
      return { kind: "UNAVAILABLE" };
    }

    if (!result || typeof result !== "object") {
      return { kind: "UNAVAILABLE" };
    }

    const data = result as Record<string, unknown>;

    // Only an explicit Main Process confirmation
    // may establish the unauthenticated state.

    if (
      data.success === true &&
      data.status === "NO_LOCAL_SESSION"
    ) {
      return { kind: "NONE" };
    }

    const session = normalizeSession(result);

    return session
      ? { kind: "ACTIVE", session }
      : { kind: "UNAVAILABLE" };

  } catch {
    return { kind: "UNAVAILABLE" };
  }
}

export async function loginCloudOwner(
  identity: string,
  password: string
): Promise<OwnerCloudLoginResult> {

  const bridge = getBridge();

  if (!bridge) {
    return {
      success: false,
      status: "OWNER_AUTH_UNAVAILABLE"
    };
  }

  const username = identity.trim().toLowerCase();

  if (
    !/^[a-z0-9._]{3,64}$/.test(username) ||
    password.length < 12 ||
    password.length > 128 ||
    new TextEncoder().encode(password).length > 256 ||
    /[\u0000-\u001f\u007f]/.test(password)
  ) {
    return {
      success: false,
      status: "INVALID_CREDENTIALS"
    };
  }

  try {

    const result = await bridge.login({
      username,
      password
    });

    if (result && typeof result === "object") {

      const data = result as Record<string, unknown>;

      if (data.success === false) {

        const restriction =
          readOwnerAccessRestriction(data);

        if (restriction) {
          return restriction;
        }

        switch (data.status) {

          case "ALREADY_LOGGED_IN": {
            // PAISARULE_R198E_REMOTE_LOGOUT_METADATA
            // Only public recovery metadata leaves the bridge.
            const conflict = {
              success: false as const,
              status: "ALREADY_LOGGED_IN" as const,
              recoveryAvailable:
                data.recoveryAvailable === true &&
                typeof data.maskedEmail === "string" &&
                typeof data.recoveryExpiresAt === "string" &&
                Date.parse(data.recoveryExpiresAt) > Date.now(),
              maskedEmail:
                typeof data.maskedEmail === "string"
                  ? data.maskedEmail
                  : "",
              recoveryExpiresAt:
                typeof data.recoveryExpiresAt === "string"
                  ? data.recoveryExpiresAt
                  : ""
            };
            return conflict;
          }
          case "INVALID_CREDENTIALS":
          case "RATE_LIMITED":

            return {
              success: false,
              status: data.status
            };
        }
      }

      if (data.username === username) {

        const session = normalizeSession(result);

        if (session) return session;
      }
    }

  } catch {
    // Never claim authentication succeeded.
  }

  return {
    success: false,
    status: "OWNER_AUTH_UNAVAILABLE"
  };
}