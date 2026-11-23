import type { FinoraOwnerAuthorityScope } from "./finoraOwnerAuthorityScope.js";
/* ============================================================
   FINORA ENTERPRISE OS

   ELECTRON CONTROL
   BRANCH LOGIN SESSION AUTHORITY

   RESPONSIBILITY:

   - Authenticate a recipient-local FINORA Branch Credential
   - Bind credential proof to authoritative signed Branch Access
   - Require ACTIVE Branch Activation
   - Require exact selected storage mode
   - Require exact native-bound ACTIVE storage entitlement
   - Issue a cryptographically random opaque login session ID
   - Keep authenticated session authority only in Electron main
   - Revalidate authoritative credential/access state without
     re-submitting the password
   - Own the authoritative in-process idle-session lifetime

   SECURITY:

   - Renderer never supplies identity/scope/role authority.
   - Renderer supplies only username/password/storage selection
     for initial login.
   - Password is never stored in a session record.
   - credentialId is an internal authority handle, not a bearer
     token exposed as session authority.
   - sessionId is a 256-bit random bearer token.
   - Session records are never persisted to disk.
   - Electron process restart invalidates every login session.
   - Main-process monotonic time owns idle expiration.
   - Branch Access uses its authoritative wall-clock service.
   - FINORA Business Date is deliberately absent.

   VERSION : 1.0
   STATUS  : Production Foundation
============================================================ */

import {
  randomBytes,
} from "node:crypto";

import {
  authenticateFinoraBranchCredential,
  resolveFinoraBranchCredentialAuthGeneration,
} from "./finoraBranchCredentialAuthenticationService.js";

import type {
  FinoraBranchCredentialAuthenticationSuccess,
} from "./finoraBranchCredentialAuthenticationService.js";

import {
  evaluateFinoraAuthoritativeBranchAccess,
} from "./finoraBranchAccessAuthorityService.js";

import {
  findFinoraBranchActivation,
  findFinoraStorageEntitlement,
  readFinoraControlStore,
} from "./finoraControlStore.js";

import type {
  FinoraControlBranchCredential,
  FinoraControlStorageMode,
} from "./finoraControlStore.js";

import {
  authorizeFinoraCurrentBranchDevice,
  checkFinoraCurrentBranchDeviceTrust,
} from "./finoraBranchDeviceTrustAuthority.js";

import type {
  FinoraPortableBranchAuthStore,
} from "./finoraPortableBranchAuthStore.js";

import type {
  FinoraPortableBranchAuthV2Store,
} from "./finoraPortableBranchAuthV2Store.js";

import {
  bootstrapFinoraLegacySecurityCode,
} from "./finoraLegacySecurityCodeBootstrapCoordinator.js";

import {
  restoreFinoraWalletBranchCertificationAuthority,
} from "./finoraWalletBranchCertificationLoginAuthority.js";

import {
  observeFinoraServerTimeAuthority,
} from "./finoraServerTimeAuthority.js";

// ============================================================
// CONSTANTS
// ============================================================

const FINORA_BRANCH_LOGIN_SESSION_PREFIX =
  "FINORA-SESSION-";

const FINORA_BRANCH_LOGIN_SESSION_RANDOM_BYTES =
  32;

// FINORA_R195_C1_IDLE_60_MINUTES
// Authoritative monotonic inactivity limit.
const FINORA_BRANCH_LOGIN_IDLE_TIMEOUT_MS =
  60 *
  60 *
  1000;

// ============================================================
// PUBLIC CONTRACTS
// ============================================================

export interface FinoraBranchLoginRequest {
  username:
    string;

  password:
    string;

  storageMode:
    FinoraControlStorageMode;

  /**
   * Present only after Electron main has authenticated the
   * username/password and returned SECURITY_CODE_REQUIRED for
   * an unknown current device.
   *
   * This value is never persisted in a login session.
   */
  securityCode?:
    string;
}

export type FinoraBranchLoginAccessMode =
  | "ACTIVE"
  | "REGISTERED_EXPIRED_READ_ONLY";

export interface FinoraBranchLoginSessionView {
  sessionId:
    string;

  userId:
    string;

  username:
    string;

  fullName:
    string;

  role:
    | "OWNER" | "ADMIN" | "MANAGER" | "COLLECTOR" | "VIEWER";

  ownerId:
    string;

  businessId:
    string;

  branchId:
    string;

  storageMode:
    FinoraControlStorageMode;

  dataContext:
    | "REAL"
    | "DEMO";

  demoId?:
    string;

  credentialChangeRequired?:
    boolean;

  accessMode:
    FinoraBranchLoginAccessMode;

  loginTime:
    string;

  lastActivity:
    string;

  validatedAt:
    string;
}

export type FinoraBranchLoginErrorCode =
  | "INVALID_REQUEST"
  | "INVALID_CREDENTIALS"
  | "AUTHENTICATION_FAILED"
  | "NATIVE_BINDING_UNAVAILABLE"
  | "SECURITY_CODE_SETUP_REQUIRED"
  | "SECURITY_CODE_REQUIRED"
  | "SECURITY_CODE_INVALID"
  | "DEVICE_TRUST_FAILED"
  | "ACTIVATION_REQUIRED"
  | "BRANCH_ACCESS_DENIED"
  | "STORAGE_MODE_MISMATCH"
  | "RUNTIME_AUTHORITY_MISSING"
  | "STORAGE_ENTITLEMENT_DENIED"
  | "CONTROL_STATE_FAILED"
  | "SYSTEM_CLOCK_INVALID"
  | "SERVER_TIME_UNAVAILABLE";

export type FinoraBranchLoginResult =
  | {
      success:
        true;

      data:
        FinoraBranchLoginSessionView;
    }
  | {
      success:
        false;

      errorCode:
        FinoraBranchLoginErrorCode;

      error:
        string;
    };

export interface FinoraBranchSessionRequest {
  sessionId:
    string;
}

export type FinoraBranchSessionValidationErrorCode =
  | "INVALID_REQUEST"
  | "SESSION_NOT_FOUND"
  | "SESSION_EXPIRED"
  | "SESSION_INVALID"
  | "NATIVE_BINDING_UNAVAILABLE"
  | "ACTIVATION_REQUIRED"
  | "BRANCH_ACCESS_DENIED"
  | "STORAGE_MODE_MISMATCH"
  | "STORAGE_ENTITLEMENT_DENIED"
  | "CONTROL_STATE_FAILED";

export type FinoraBranchSessionValidationResult =
  | {
      success:
        true;

      data:
        FinoraBranchLoginSessionView;
    }
  | {
      success:
        false;

      errorCode:
        FinoraBranchSessionValidationErrorCode;

      error:
        string;
    };

export interface FinoraBranchOperationalSessionPrincipal {
  authGeneration:
    number;

  userId:
    string;

  username:
    string;

  ownerId:
    string;

  businessId:
    string;

  branchId:
    string;

  storageMode:
    FinoraControlStorageMode;

  dataContext:
    | "REAL"
    | "DEMO";

  demoId?:
    string;
}

export interface FinoraBranchOperationalSessionContext {
  session:
    FinoraBranchLoginSessionView;

  principal:
    FinoraBranchOperationalSessionPrincipal;
}

export type FinoraBranchOperationalSessionContextResult =
  | {
      success:
        true;

      data:
        FinoraBranchOperationalSessionContext;
    }
  | {
      success:
        false;

      errorCode:
        FinoraBranchSessionValidationErrorCode;

      error:
        string;
    };

export type FinoraBranchSessionTouchResult =
  | {
      success:
        true;

      data: {
        sessionId:
          string;

        lastActivity:
          string;
      };
    }
  | {
      success:
        false;

      errorCode:
        | "INVALID_REQUEST"
        | "SESSION_NOT_FOUND"
        | "SESSION_EXPIRED";

      error:
        string;
    };

// ============================================================
// INTERNAL SESSION RECORD
//
// SECURITY:
//
// credentialId identifies the authoritative encrypted credential
// record.
//
// selectedStorageMode binds the login to the exact storage mode
// selected when the password was successfully authenticated.
//
// No username/password/verifier/salt/derived key is stored here.
// ============================================================

interface FinoraBranchLoginSessionRecord {
  sessionId:
    string;

    verifiedOwnerScope?: FinoraOwnerAuthorityScope;

credentialId:
    string;

  selectedStorageMode:
    FinoraControlStorageMode;

  loginTime:
    string;

  lastActivity:
    string;

  lastActivityMonotonicMs:
    bigint;

  authoritativeBaseTimeMs:
    number;

  authoritativeBaseMonotonicMs:
    bigint;
}

const activeSessions =
  new Map<
    string,
    FinoraBranchLoginSessionRecord
  >();

// ============================================================
// INTERNAL AUTHORIZATION CONTRACT
// ============================================================

type FinoraBranchLoginPrincipal = {
  credentialId:
    string;

  authGeneration:
    number;

  credentialChangeRequired?:
    boolean;

  userId:
    string;

  username:
    string;

  fullName:
    string;

  role:
    | "OWNER" | "ADMIN" | "MANAGER" | "COLLECTOR" | "VIEWER";

  ownerId:
    string;

  businessId:
    string;

  branchId:
    string;

  storageMode:
    FinoraControlStorageMode;

  dataContext:
    | "REAL"
    | "DEMO";

  demoId?:
    string;
};

type FinoraBranchAuthorizationFailureCode =
  | "NATIVE_BINDING_UNAVAILABLE"
  | "ACTIVATION_REQUIRED"
  | "BRANCH_ACCESS_DENIED"
  | "STORAGE_MODE_MISMATCH"
  | "STORAGE_ENTITLEMENT_DENIED"
  | "CONTROL_STATE_FAILED";

type FinoraBranchAuthorizationResult =
  | {
      success:
        true;

      accessMode:
        FinoraBranchLoginAccessMode;
    }
  | {
      success:
        false;

      errorCode:
        FinoraBranchAuthorizationFailureCode;

      error:
        string;
    };

// ============================================================
// GENERIC HELPERS
// ============================================================

function isRecord(
  value:
    unknown,
): value is Record<string, unknown> {
  return (
    typeof value ===
      "object" &&
    value !==
      null &&
    !Array.isArray(
      value,
    )
  );
}

function isNonEmptyString(
  value:
    unknown,
): value is string {
  return (
    typeof value ===
      "string" &&
    value.trim().length >
      0
  );
}

function isStorageMode(
  value:
    unknown,
): value is FinoraControlStorageMode {
  return (
    value ===
      "LOCAL" ||
    value ===
      "USB"
  );
}

function hasExactKeys(
  value:
    Record<string, unknown>,

  expected:
    readonly string[],
): boolean {
  const keys =
    Object.keys(
      value,
    );

  return (
    keys.length ===
      expected.length &&
    expected.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(
          value,
          key,
        ),
    )
  );
}

function sanitizeLoginRequest(
  input:
    unknown,
): FinoraBranchLoginRequest | undefined {
  if (
    !isRecord(
      input,
    )
  ) {
    return undefined;
  }

  const passwordOnlyRequest =
    hasExactKeys(
      input,
      [
        "username",
        "password",
        "storageMode",
      ],
    );

  const securityCodeRequest =
    hasExactKeys(
      input,
      [
        "username",
        "password",
        "storageMode",
        "securityCode",
      ],
    );

  const securityCode =
    securityCodeRequest
      ? input.securityCode
      : undefined;

  if (
    (
      !passwordOnlyRequest &&
      !securityCodeRequest
    ) ||
    !isNonEmptyString(
      input.username,
    ) ||
    typeof input.password !==
      "string" ||
    !isStorageMode(
      input.storageMode,
    ) ||
    (
      securityCode !==
        undefined &&
      typeof securityCode !==
        "string"
    )
  ) {
    return undefined;
  }

  return {
    username:
      input.username.trim(),

    password:
      input.password,

    storageMode:
      input.storageMode,

    ...(
      typeof securityCode ===
        "string"
        ? {
            securityCode,
          }
        : {}
    ),
  };
}

function sanitizeSessionRequest(
  input:
    unknown,
): FinoraBranchSessionRequest | undefined {
  if (
    !isRecord(
      input,
    ) ||
    !hasExactKeys(
      input,
      [
        "sessionId",
      ],
    ) ||
    !isNonEmptyString(
      input.sessionId,
    )
  ) {
    return undefined;
  }

  return {
    sessionId:
      input.sessionId,
  };
}

function monotonicNowMs():
  bigint {
  return (
    process.hrtime.bigint() /
    1_000_000n
  );
}

function resolveSessionAuthoritativeNow(
  record:
    FinoraBranchLoginSessionRecord,

  currentMonotonicMs:
    bigint,
): Date {
  const elapsedMs =
    Number(
      currentMonotonicMs -
      record.authoritativeBaseMonotonicMs,
    );

  return new Date(
    record.authoritativeBaseTimeMs +
      elapsedMs,
  );
}

function isSessionExpired(
  record:
    FinoraBranchLoginSessionRecord,

  currentMonotonicMs:
    bigint,
): boolean {
  const idleMilliseconds =
    currentMonotonicMs -
    record.lastActivityMonotonicMs;

  return (
    idleMilliseconds >
    BigInt(
      FINORA_BRANCH_LOGIN_IDLE_TIMEOUT_MS,
    )
  );
}

function pruneExpiredSessions():
  void {
  const currentMonotonicMs =
    monotonicNowMs();

  for (
    const [
      sessionId,
      record,
    ] of activeSessions
  ) {
    if (
      isSessionExpired(
        record,
        currentMonotonicMs,
      )
    ) {
      activeSessions.delete(
        sessionId,
      );
    }
  }
}

function createOpaqueSessionId():
  string {
  let sessionId:
    string;

  do {
    sessionId =
      FINORA_BRANCH_LOGIN_SESSION_PREFIX +
      randomBytes(
        FINORA_BRANCH_LOGIN_SESSION_RANDOM_BYTES,
      ).toString(
        "base64url",
      );
  } while (
    activeSessions.has(
      sessionId,
    )
  );

  return sessionId;
}

function toPrincipalFromAuthentication(
  value:
    FinoraBranchCredentialAuthenticationSuccess,
): FinoraBranchLoginPrincipal {
  return {
    credentialId:
      value.credentialId,

    authGeneration:
      value.authGeneration,

    credentialChangeRequired:
      value.credentialChangeRequired === true,

    userId:
      value.userId,

    username:
      value.username,

    fullName:
      value.fullName,

    role:
      value.role,

    ownerId:
      value.ownerId,

    businessId:
      value.businessId,

    branchId:
      value.branchId,

    storageMode:
      value.storageMode,

    dataContext:
      value.dataContext,

    ...(
      value.demoId ===
        undefined
        ? {}
        : {
            demoId:
              value.demoId,
          }
    ),
  };
}

function toPrincipalFromCredential(
  credential:
    FinoraControlBranchCredential,
): FinoraBranchLoginPrincipal {
  return {
    credentialId:
      credential.credentialId,

    authGeneration:
      resolveFinoraBranchCredentialAuthGeneration(
        credential.authGeneration,
      ),

    credentialChangeRequired:
      credential.credentialChangeRequired === true,

    userId:
      credential.userId,

    username:
      credential.username,

    fullName:
      credential.fullName,

    role:
      credential.role,

    ownerId:
      credential.ownerId,

    businessId:
      credential.businessId,

    branchId:
      credential.branchId,

    storageMode:
      credential.storageMode,

    dataContext:
      credential.dataContext,

    ...(
      credential.demoId ===
        undefined
        ? {}
        : {
            demoId:
              credential.demoId,
          }
    ),
  };
}

function toSessionView(
  record:
    FinoraBranchLoginSessionRecord,

  principal:
    FinoraBranchLoginPrincipal,

  accessMode:
    FinoraBranchLoginAccessMode,
): FinoraBranchLoginSessionView {
  return {
    sessionId:
      record.sessionId,

    credentialChangeRequired:
      principal.credentialChangeRequired === true,

    userId:
      principal.userId,

    username:
      principal.username,

    fullName:
      principal.fullName,

    role:
      principal.role,

    ownerId:
      principal.ownerId,

    businessId:
      principal.businessId,

    branchId:
      principal.branchId,

    storageMode:
      principal.storageMode,

    dataContext:
      principal.dataContext,

    ...(
      principal.demoId ===
        undefined
        ? {}
        : {
            demoId:
              principal.demoId,
          }
    ),

    accessMode,

    loginTime:
      record.loginTime,

    lastActivity:
      record.lastActivity,

    validatedAt:
      new Date().toISOString(),
  };
}

// ============================================================
// AUTHORITATIVE LOGIN ACCESS
//
// This is deliberately duplicated at login/session authority
// rather than trusting renderer-side checks.
//
// AuthenticatedApplication may re-check the same authorities as
// defense in depth before exposing business data.
// ============================================================

async function authorizePrincipal(
  principal:
    FinoraBranchLoginPrincipal,

  requestedStorageMode:
    FinoraControlStorageMode,

  trustedObservedNow?:
    Date,

  verifiedOwnerScope?: FinoraOwnerAuthorityScope,
): Promise<
  FinoraBranchAuthorizationResult
> {
  if (
    principal.storageMode !==
      requestedStorageMode
  ) {
    return {
      success:
        false,

      errorCode:
        "STORAGE_MODE_MISMATCH",

      error:
        "This FINORA credential is not authorized for the selected storage mode.",
    };
  }


  const accessResult =
    await evaluateFinoraAuthoritativeBranchAccess({
      userId:
        principal.userId,

      ownerId:
        principal.ownerId,

      businessId:
        principal.businessId,

      branchId:
        principal.branchId,
    },
      trustedObservedNow,
      verifiedOwnerScope,
    );

  if (
    !accessResult.success
  ) {
    return {
      success:
        false,

      errorCode:
        "CONTROL_STATE_FAILED",

      error:
        accessResult.error,
    };
  }

  const accessDecision =
    accessResult.data;

  const accessGrant =
    accessDecision.grant;

  if (!accessGrant) {
    return {
      success:
        false,

      errorCode:
        "BRANCH_ACCESS_DENIED",

      error:
        accessDecision.reason,
    };
  }

  const portableUsbAccess =
    accessGrant.deviceAccessPolicy ===
      "PORTABLE_USB" &&
    accessGrant.storageMode ===
      "USB" &&
    principal.storageMode ===
      "USB" &&
    requestedStorageMode ===
      "USB";

  /*
   * Legacy grants preserve the original Branch Activation gate.
   *
   * PORTABLE_USB grants are intentionally branch-portable:
   * the signed Branch Access Grant + exact logical USB entitlement
   * are the authority. No installation/device activation is required.
   */
  if (!portableUsbAccess) {
    const activationResult =
      await findFinoraBranchActivation(
        principal.ownerId,
        principal.businessId,
        principal.branchId,
      );

    if (
      !activationResult.success
    ) {
      return {
        success:
          false,

        errorCode:
          "CONTROL_STATE_FAILED",

        error:
          activationResult.error ??
          "Unable to verify FINORA Branch Activation.",
      };
    }

    if (
      !activationResult.data ||
      activationResult.data.status !==
        "ACTIVE"
    ) {
      return {
        success:
          false,

        errorCode:
          "ACTIVATION_REQUIRED",

        error:
          "An ACTIVE FINORA Branch Activation is required.",
      };
    }
  }

  const identityMatches =
    accessGrant.userId ===
      principal.userId &&
    accessGrant.ownerId ===
      principal.ownerId &&
    accessGrant.businessId ===
      principal.businessId &&
    accessGrant.branchId ===
      principal.branchId;

  const storageMatches =
    accessGrant.storageMode ===
      principal.storageMode &&
    accessGrant.storageMode ===
      requestedStorageMode;

  const contextMatches =
    principal.dataContext ===
      "DEMO"
      ? (
          accessGrant.accessType ===
            "DEMO" &&
          principal.demoId !==
            undefined &&
          accessGrant.demoId ===
            principal.demoId
        )
      : (
          accessGrant.accessType ===
            "REGISTERED" &&
          principal.demoId ===
            undefined &&
          accessGrant.demoId ===
            undefined
        );

  if (
    !identityMatches ||
    !storageMatches ||
    !contextMatches
  ) {
    return {
      success:
        false,

      errorCode:
        "BRANCH_ACCESS_DENIED",

      error:
        "The FINORA credential does not match its authoritative signed Branch Access Grant.",
    };
  }

  const registeredExpiredReadOnly =
    !accessDecision.allowed &&
    accessDecision.state ===
      "EXPIRED" &&
    accessGrant.accessType ===
      "REGISTERED";

  if (
    !accessDecision.allowed &&
    !registeredExpiredReadOnly
  ) {
    return {
      success:
        false,

      errorCode:
        "BRANCH_ACCESS_DENIED",

      error:
        accessDecision.reason,
    };
  }

  /*
   * Current-device authorization is owned by Branch Device
   * Trust before this authorization layer is entered.
   *
   * The signed storage entitlement remains the durable logical
   * authorization for the exact user + branch + storage mode.
   *
   * Its historical installation-binding fields are NOT
   * rewritten when another legitimate device becomes trusted.
   * This preserves concurrent trusted devices for one branch.
   */
  const entitlementResult =
    await findFinoraStorageEntitlement(
      principal.userId,
      principal.ownerId,
      principal.businessId,
      principal.branchId,
      requestedStorageMode,
      verifiedOwnerScope,
    );

  if (
    !entitlementResult.success
  ) {
    return {
      success:
        false,

      errorCode:
        "CONTROL_STATE_FAILED",

      error:
        entitlementResult.error ??
          "Unable to verify PAISARULE storage entitlement.",
    };
  }

  const entitlement =
    entitlementResult.data;

  const logicalEntitlementMatches =
    entitlement !==
      undefined &&
    entitlement.status ===
      "ACTIVE" &&
    entitlement.userId ===
      principal.userId &&
    entitlement.ownerId ===
      principal.ownerId &&
    entitlement.businessId ===
      principal.businessId &&
    entitlement.branchId ===
      principal.branchId &&
    entitlement.storageMode ===
      requestedStorageMode;

  if (
    !logicalEntitlementMatches
  ) {
    return {
      success:
        false,

      errorCode:
        "STORAGE_ENTITLEMENT_DENIED",

      error:
        `No active ${requestedStorageMode} storage entitlement exists for this PAISARULE login.`,
    };
  }

  return {
    success:
      true,

    accessMode:
      registeredExpiredReadOnly
        ? "REGISTERED_EXPIRED_READ_ONLY"
        : "ACTIVE",
  };
}

// ============================================================
// FRESH-DEVICE LOGIN RECOVERY INJECTION
//
// Production recovery is optional and main-process owned.
// When absent, login semantics remain unchanged.
//
// Recovery may run only after ordinary local authentication
// returns INVALID_CREDENTIALS. It must never run for other
// authentication failures.
//
// After recovery succeeds, the local credential MUST be
// authenticated again before Device Trust or session creation.
// ============================================================

export type FinoraBranchFreshDeviceRecoveryResult =
  | {
      success:
        true;

      /** Trusted Main-process recovery result only. */
      verifiedOwnerScope?: FinoraOwnerAuthorityScope;
    }
  | Extract<
      FinoraBranchLoginResult,
      {
        success:
          false;
      }
    >;

export type FinoraBranchFreshDeviceRecovery =
  (
    request:
      unknown,

    portableStore:
      FinoraPortableBranchAuthStore,
  ) =>
    Promise<
      FinoraBranchFreshDeviceRecoveryResult
    >;

// ============================================================
// SECURE LOGIN
// ============================================================

export async function createFinoraBranchLoginSession(
  input:
    unknown,

  portableStore?:
    FinoraPortableBranchAuthStore,

  recoverFreshDevice?:
    FinoraBranchFreshDeviceRecovery,

  portableV2Store?:
    FinoraPortableBranchAuthV2Store,
): Promise<
  FinoraBranchLoginResult
> {
  const request =
    sanitizeLoginRequest(
      input,
    );

  if (!request) {
    return {
      success:
        false,

      errorCode:
        "INVALID_REQUEST",

      error:
        "A valid FINORA login request is required.",
    };
  }

  let recoveryVerifiedScope: FinoraOwnerAuthorityScope | undefined;

  let authenticationResult =
    await authenticateFinoraBranchCredential({
      username:
        request.username,

      password:
        request.password,
    });
  // D211B: Safe login-route diagnostics.
  // Never log credentials, identities, tokens or secrets.
  console.log(
    "[FINORA D211 LOCAL AUTH]",
    JSON.stringify({
      success: authenticationResult.success,
      errorCode: authenticationResult.success
        ? "NONE"
        : authenticationResult.errorCode,
      recoveryAvailable:
        portableStore !== undefined &&
        recoverFreshDevice !== undefined,
    }),
  );


  // ----------------------------------------------------------
  // FRESH-DEVICE LOCAL-CREDENTIAL RECOVERY
  //
  // A genuinely fresh device has no local credential yet.
  //
  // We intentionally enter portability recovery only for the
  // ordinary indistinguishable INVALID_CREDENTIALS result.
  //
  // Wrong Password remains INVALID_CREDENTIALS because the
  // recovery implementation must verify Portable Auth Password
  // before it can return SECURITY_CODE_REQUIRED.
  //
  // Any successful recovery must hydrate the local authority
  // first. We then authenticate the newly hydrated local
  // credential again before continuing to Device Trust.
  // ----------------------------------------------------------

  if (
    !authenticationResult.success &&
    authenticationResult.errorCode ===
      "INVALID_CREDENTIALS" &&
    portableStore !==
      undefined &&
    recoverFreshDevice !==
      undefined
  ) {
    const recoveryResult =
      await recoverFreshDevice(
        request,
        portableStore,
      );

    if (!recoveryResult.success) {
      return recoveryResult;
    }

    recoveryVerifiedScope = recoveryResult.verifiedOwnerScope;

    authenticationResult =
      await authenticateFinoraBranchCredential({
        username:
          request.username,

        password:
          request.password,
      },
        recoveryResult.verifiedOwnerScope,
      );
  }

  if (
    !authenticationResult.success
  ) {
    if (
      authenticationResult.errorCode ===
        "INVALID_CREDENTIALS" ||
      authenticationResult.errorCode ===
        "INVALID_REQUEST"
    ) {
      return {
        success:
          false,

        errorCode:
          "INVALID_CREDENTIALS",

        error:
          "Invalid username or password.",
      };
    }

    return {
      success:
        false,

      errorCode:
        "AUTHENTICATION_FAILED",

      error:
        "FINORA could not securely authenticate the local credential.",
    };
  }

  // ----------------------------------------------------------
  // CURRENT DEVICE TRUST
  //
  // Username/password authentication above always happens
  // before this block.
  //
  // Therefore an invalid credential can never trigger a
  // Security Code challenge or Device Trust mutation.
  // ----------------------------------------------------------

  if (!portableStore) {
    return {
      success:
        false,

      errorCode:
        "DEVICE_TRUST_FAILED",

      error:
        "FINORA device-trust authority is unavailable.",
    };
  }

  // ----------------------------------------------------------
  // LEGACY SECURITY CODE BOOTSTRAP
  //
  // Password authentication has already succeeded above.
  // A credential that predates Security Code / Portable Auth
  // must establish that authority before Device Trust runs.
  // ----------------------------------------------------------

  const legacyControlStoreResult =
    await readFinoraControlStore(recoveryVerifiedScope);

  if (
    !legacyControlStoreResult.success ||
    !legacyControlStoreResult.data
  ) {
    return {
      success: false,
      errorCode: "CONTROL_STATE_FAILED",
      error: "FINORA could not verify the authenticated credential state.",
    };
  }

  const authenticatedCredential =
    legacyControlStoreResult.data.branchCredentials?.find(
      (item) =>
        item.credentialId === authenticationResult.data.credentialId &&
        item.userId === authenticationResult.data.userId &&
        item.ownerId === authenticationResult.data.ownerId &&
        item.businessId === authenticationResult.data.businessId &&
        item.branchId === authenticationResult.data.branchId &&
        item.storageMode === authenticationResult.data.storageMode &&
        (item.authGeneration ?? 1) === authenticationResult.data.authGeneration,
    );

  if (!authenticatedCredential) {
    return {
      success: false,
      errorCode: "CONTROL_STATE_FAILED",
      error: "FINORA authenticated credential state is unavailable.",
    };
  }

  const authenticatedAccessGrant =
    legacyControlStoreResult.data.branchAccessGrants?.find(
      (item) =>
        item.userId === authenticationResult.data.userId &&
        item.ownerId === authenticationResult.data.ownerId &&
        item.businessId === authenticationResult.data.businessId &&
        item.branchId === authenticationResult.data.branchId,
    );

  const portableUsbAccess =
    authenticatedAccessGrant?.deviceAccessPolicy === "PORTABLE_USB" &&
    authenticatedAccessGrant.storageMode === "USB" &&
    authenticationResult.data.storageMode === "USB" &&
    request.storageMode === "USB";

  if (
    !portableUsbAccess &&
    authenticatedCredential.securityVerifier === undefined
  ) {
    if (request.securityCode === undefined) {
      return {
        success: false,
        errorCode: "SECURITY_CODE_SETUP_REQUIRED",
        error: "Create and confirm a Security Code to upgrade this FINORA credential.",
      };
    }

    const legacyBootstrapResult =
      await bootstrapFinoraLegacySecurityCode(
        {
          username: request.username,
          password: request.password,
          securityCode: request.securityCode,
        },
        portableStore,
      );

    if (!legacyBootstrapResult.success) {
      if (legacyBootstrapResult.errorCode === "ALREADY_BOOTSTRAPPED") {
        return createFinoraBranchLoginSession(
          request,
          portableStore,
          recoverFreshDevice,
        );
      }

      if (legacyBootstrapResult.errorCode === "NATIVE_BINDING_UNAVAILABLE") {
        return {
          success: false,
          errorCode: "NATIVE_BINDING_UNAVAILABLE",
          error: "FINORA native device binding is unavailable.",
        };
      }

      if (legacyBootstrapResult.errorCode === "STORAGE_ENTITLEMENT_DENIED") {
        return {
          success: false,
          errorCode: "STORAGE_ENTITLEMENT_DENIED",
          error: "This device does not hold the exact active storage authority required for legacy Security Code setup.",
        };
      }

      if (legacyBootstrapResult.errorCode === "SIGNED_PROVENANCE_UNAVAILABLE") {
        return {
          success: false,
          errorCode: "CONTROL_STATE_FAILED",
          error: "This legacy credential does not contain the retained signed portability authority required for automatic Security Code upgrade.",
        };
      }

      if (legacyBootstrapResult.errorCode === "PORTABLE_AUTH_FAILED") {
        return {
          success: false,
          errorCode: "CONTROL_STATE_FAILED",
          error: "FINORA could not read or persist the Portable Auth state required for this Security Code upgrade.",
        };
      }

      if (legacyBootstrapResult.errorCode === "PORTABLE_AUTH_MISMATCH") {
        return {
          success: false,
          errorCode: "CONTROL_STATE_FAILED",
          error: "Existing Portable Auth state does not match this legacy credential migration.",
        };
      }

      if (legacyBootstrapResult.errorCode === "MATERIAL_DERIVATION_FAILED") {
        return {
          success: false,
          errorCode: "CONTROL_STATE_FAILED",
          error: "FINORA could not derive the protected credential material for this Security Code upgrade.",
        };
      }

      if (legacyBootstrapResult.errorCode === "CONTROL_COMMIT_FAILED") {
        return {
          success: false,
          errorCode: "CONTROL_STATE_FAILED",
          error: "FINORA could not commit the upgraded legacy credential state.",
        };
      }

      return {
        success: false,
        errorCode: "CONTROL_STATE_FAILED",
        error: "FINORA could not complete the legacy Security Code upgrade.",
      };
    }

    // Re-authenticate against the advanced credential generation.
    // The same Security Code can then authorize the current device
    // through the ordinary Device Trust path below.
    return createFinoraBranchLoginSession(
      request,
      portableStore,
      recoverFreshDevice,
    );
  }

  // ----------------------------------------------------------
  // SIGNED BUSINESS PROFILE PARTIAL-HYDRATION REPAIR
  //
  // Password authentication has already succeeded.
  //
  // A previous fresh-device attempt may have committed the exact
  // branch credential and authority before Business Profile
  // hydration completed. Only an absent exact scoped profile
  // re-enters the existing signed portability recovery path.
  //
  // Fully hydrated devices skip this block.
  // ----------------------------------------------------------

  const hasAuthenticatedBusinessProfile =
    (
      legacyControlStoreResult.data.businessProfiles ??
      []
    ).some(
      (profile) =>
        profile.ownerId ===
          authenticationResult.data.ownerId &&
        profile.businessId ===
          authenticationResult.data.businessId &&
        profile.branchId ===
          authenticationResult.data.branchId,
    );
  // D216: Boolean-only Business Profile diagnostics.
  // No credentials, IDs, paths or secrets.
  console.log(
    "[FINORA D216 PROFILE]",
    JSON.stringify({
      profilePresent: hasAuthenticatedBusinessProfile,
      recoveryAvailable: recoverFreshDevice !== undefined,
      recoveryRequired:
        !hasAuthenticatedBusinessProfile &&
        recoverFreshDevice !== undefined,
    }),
  );


  if (
    !hasAuthenticatedBusinessProfile &&
    recoverFreshDevice !==
      undefined
  ) {
    const profileRecoveryResult =
      await recoverFreshDevice(
        request,
        portableStore,
      );

    if (!profileRecoveryResult.success) {
      return profileRecoveryResult;
    }

    const repairedControlStoreResult =
      await readFinoraControlStore(recoveryVerifiedScope);

    if (
      !repairedControlStoreResult.success ||
      !repairedControlStoreResult.data
    ) {
      return {
        success:
          false,

        errorCode:
          "CONTROL_STATE_FAILED",

        error:
          "FINORA could not verify the repaired Business Profile state.",
      };
    }

    const repairedBusinessProfile =
      (
        repairedControlStoreResult.data.businessProfiles ??
        []
      ).find(
        (profile) =>
          profile.ownerId ===
            authenticationResult.data.ownerId &&
          profile.businessId ===
            authenticationResult.data.businessId &&
          profile.branchId ===
            authenticationResult.data.branchId,
      );

    if (!repairedBusinessProfile) {
      return {
        success:
          false,

        errorCode:
          "CONTROL_STATE_FAILED",

        error:
          "The signed FINORA Business Profile is required for this branch.",
      };
    }
  }

  // Portable USB does NOT bypass current-device trust.
  // Branch Activation portability remains separate above.
  //
  // Exact flow:
  // Password -> Device Trust -> Security Code when required
  // -> trusted session -> portable Business Profile.
  {
    const deviceTrustResult =
      await checkFinoraCurrentBranchDeviceTrust({
        principal:
          authenticationResult.data,

        portableStore,

        portableV2Store,
      });


    if (
      !deviceTrustResult.success
    ) {
      return {
        success:
          false,

        errorCode:
          deviceTrustResult.errorCode ===
            "NATIVE_BINDING_UNAVAILABLE"
            ? "NATIVE_BINDING_UNAVAILABLE"
            : "DEVICE_TRUST_FAILED",

        error:
           `FINORA device trust check failed (${deviceTrustResult.errorCode}): ${deviceTrustResult.error}`,
      };
    }

    if (
      deviceTrustResult.status ===
        "SECURITY_CODE_REQUIRED"
    ) {
      if (
        request.securityCode ===
          undefined
      ) {
        return {
          success:
            false,

          errorCode:
            "SECURITY_CODE_REQUIRED",

          error:
            "Security Code is required to authorize this device.",
        };
      }

      const deviceAuthorizationResult =
        await authorizeFinoraCurrentBranchDevice({
          principal:
            authenticationResult.data,

          portableStore,

          portableV2Store,

          password:
            request.password,

          securityCode:
            request.securityCode,
        });

      if (
        !deviceAuthorizationResult.success
      ) {
        if (
          deviceAuthorizationResult.errorCode ===
            "NATIVE_BINDING_UNAVAILABLE"
        ) {
          return {
            success:
              false,

            errorCode:
              "NATIVE_BINDING_UNAVAILABLE",

            error:
              "FINORA native device binding is unavailable.",
          };
        }

        if (
          deviceAuthorizationResult.errorCode ===
            "PORTABLE_AUTH_AUTHENTICATION_FAILED"
        ) {
          return {
            success:
              false,

            errorCode:
              "SECURITY_CODE_INVALID",

            error:
              "Security Code could not authorize this device.",
          };
        }

        return {
          success:
            false,

          errorCode:
            "DEVICE_TRUST_FAILED",

          error:
             `FINORA device authorization failed (${deviceAuthorizationResult.errorCode}): ${deviceAuthorizationResult.error}`,
        };
      }
    }
  }

  const serverTimeResult =
    await observeFinoraServerTimeAuthority();

  if (!serverTimeResult.success) {
    return {
      success:
        false,

      errorCode:
        serverTimeResult.errorCode ===
          "SYSTEM_CLOCK_INVALID"
          ? "SYSTEM_CLOCK_INVALID"
          : "SERVER_TIME_UNAVAILABLE",

      error:
        serverTimeResult.error,
    };
  }

  const authoritativeLoginTime =
    serverTimeResult.data.serverTime;

  const principal =
    toPrincipalFromAuthentication(
      authenticationResult.data,
    );

  const walletBranchCertificationResult =
    await restoreFinoraWalletBranchCertificationAuthority({
      ownerId: principal.ownerId,
      businessId: principal.businessId,
      branchId: principal.branchId,
      userId: principal.userId,
      username: principal.username,
      fullName: principal.fullName,
      role: principal.role,
      authGeneration: principal.authGeneration,
      storageMode: principal.storageMode,
      dataContext: principal.dataContext,
      ...(principal.demoId === undefined ? {} : { demoId: principal.demoId }),
      password: request.password,
      ...(request.securityCode === undefined ? {} : { securityCode: request.securityCode }),
      portableSessionOnly: portableUsbAccess,
      portableStore,
      portableV2Store,
    });

  if (!walletBranchCertificationResult.success) {
    return walletBranchCertificationResult;
  }

  const authorizationResult =
    await authorizePrincipal(
      principal,
      request.storageMode,
      new Date(serverTimeResult.data.serverTimeMs),
      recoveryVerifiedScope,
    );

  if (
    !authorizationResult.success
  ) {
    return authorizationResult;
  }

  if (
    recoveryVerifiedScope &&
    (
      recoveryVerifiedScope.userId !== principal.userId ||
      recoveryVerifiedScope.ownerId !== principal.ownerId ||
      recoveryVerifiedScope.businessId !== principal.businessId ||
      recoveryVerifiedScope.branchId !== principal.branchId
    )
  ) {
    return {
      success: false,
      errorCode: "AUTHENTICATION_FAILED",
      error: "Verified Owner scope does not match authenticated principal.",
    };
  }

  pruneExpiredSessions();
  // FINORA_P1_677O_MULTI_DEVICE_SESSIONS
  // Preserve independently authenticated sessions for the same
  // credential. Existing expiry, revocation and authorization
  // validation continue to apply to every session.

  const now =
    authoritativeLoginTime;

  const sessionId =
    createOpaqueSessionId();

  const record:
    FinoraBranchLoginSessionRecord = {
      sessionId,

      verifiedOwnerScope: recoveryVerifiedScope,

      credentialId:
        principal.credentialId,

      selectedStorageMode:
        request.storageMode,

      loginTime:
        now,

      lastActivity:
        now,

      lastActivityMonotonicMs:
        monotonicNowMs(),

      authoritativeBaseTimeMs:
        serverTimeResult.data.serverTimeMs,

      authoritativeBaseMonotonicMs:
        monotonicNowMs(),
    };

  activeSessions.set(
    sessionId,
    record,
  );

  return {
    success:
      true,

    data:
      toSessionView(
        record,
        principal,
        authorizationResult.accessMode,
      ),
  };
}

// ============================================================
// AUTHORITATIVE SESSION VALIDATION
//
// Password is not required again.
//
// The opaque sessionId resolves only to an in-memory credential
// handle. The encrypted Control Store is then re-read and all
// access authorities are re-evaluated fresh.
// ============================================================

export async function resolveFinoraBranchOperationalSessionContext(
  input:
    unknown,
): Promise<
  FinoraBranchOperationalSessionContextResult
> {
  const request =
    sanitizeSessionRequest(
      input,
    );

  if (!request) {
    return {
      success:
        false,

      errorCode:
        "INVALID_REQUEST",

      error:
        "A valid FINORA session request is required.",
    };
  }

  const record =
    activeSessions.get(
      request.sessionId,
    );

  if (!record) {
    return {
      success:
        false,

      errorCode:
        "SESSION_NOT_FOUND",

      error:
        "PAISARULE login session is unavailable.",
    };
  }

  if (
    isSessionExpired(
      record,
      monotonicNowMs(),
    )
  ) {
    activeSessions.delete(
      request.sessionId,
    );

    return {
      success:
        false,

      errorCode:
        "SESSION_EXPIRED",

      error:
        "PAISARULE login session has expired.",
    };
  }

  const storeResult =
    await readFinoraControlStore(record.verifiedOwnerScope);

  if (
    !storeResult.success ||
    !storeResult.data
  ) {
    activeSessions.delete(
      request.sessionId,
    );

    return {
      success:
        false,

      errorCode:
        "CONTROL_STATE_FAILED",

      error:
        storeResult.error ??
        "Unable to load authoritative FINORA credential state.",
    };
  }

  const credential =
    (
      storeResult.data.branchCredentials ??
      []
    ).find(
      (item) =>
        item.credentialId ===
        record.credentialId,
    );

  if (
    !credential ||
    credential.status !==
      "ACTIVE"
  ) {
    activeSessions.delete(
      request.sessionId,
    );

    return {
      success:
        false,

      errorCode:
        "SESSION_INVALID",

      error:
        "PAISARULE login session credential is no longer valid.",
    };
  }

    if (
    record.verifiedOwnerScope &&
    (
      credential.userId !== record.verifiedOwnerScope.userId ||
      credential.ownerId !== record.verifiedOwnerScope.ownerId ||
      credential.businessId !== record.verifiedOwnerScope.businessId ||
      credential.branchId !== record.verifiedOwnerScope.branchId
    )
  ) {
    activeSessions.delete(request.sessionId);

    return {
      success: false,
      errorCode: "SESSION_INVALID",
      error: "Session Owner identity no longer matches its verified scope.",
    };
  }

const principal =
    toPrincipalFromCredential(
      credential,
    );

  const authorizationResult =
    await authorizePrincipal(
      principal,
      record.selectedStorageMode,
      resolveSessionAuthoritativeNow(record, monotonicNowMs()),
      record.verifiedOwnerScope,
    );

  if (
    !authorizationResult.success
  ) {
    activeSessions.delete(
      request.sessionId,
    );

    return authorizationResult;
  }

  return {
    success:
      true,

    data: {
      session:
        toSessionView(
          record,
          principal,
          authorizationResult.accessMode,
        ),

      principal: {
        authGeneration:
          principal.authGeneration,

        userId:
          principal.userId,

        username:
          principal.username,

        ownerId:
          principal.ownerId,

        businessId:
          principal.businessId,

        branchId:
          principal.branchId,

        storageMode:
          principal.storageMode,

        dataContext:
          principal.dataContext,

        ...(
          principal.demoId ===
            undefined
            ? {}
            : {
                demoId:
                  principal.demoId,
              }
        ),
      },
    },
  };
}

// ============================================================
// SERVER-VERIFIED FIRST LOGIN OWNER SCOPE
//
// Main-process use only. A locally authenticated session without
// server-verified Owner scope is never sufficient for credential
// rotation. Revalidate live session and fail closed.
// ============================================================

export async function resolveFinoraVerifiedFirstLoginOwnerScope(
  sessionId: string,
): Promise<FinoraOwnerAuthorityScope | null> {
  if (typeof sessionId !== "string" || !sessionId.trim()) {
    return null;
  }

  const record = activeSessions.get(sessionId);
  const signedScope = record?.verifiedOwnerScope;

  if (!record || !signedScope) {
    return null;
  }

  try {
    const validation =
      await resolveFinoraBranchOperationalSessionContext({
        sessionId,
      });

    if (!validation.success) {
      return null;
    }

    // Protect against invalidation or replacement while awaiting.
    if (activeSessions.get(sessionId) !== record) {
      return null;
    }

    const principal = validation.data.principal;

    if (
      validation.data.session.role !== "OWNER" ||
      principal.dataContext !== "REAL" ||
      principal.userId !== signedScope.userId ||
      principal.ownerId !== signedScope.ownerId ||
      principal.businessId !== signedScope.businessId ||
      principal.branchId !== signedScope.branchId
    ) {
      return null;
    }

    return {
      userId: signedScope.userId,
      ownerId: signedScope.ownerId,
      businessId: signedScope.businessId,
      branchId: signedScope.branchId,
    };
  } catch {
    return null;
  }
}
// ============================================================
// SESSION ACTIVITY
//
// Activity refresh changes only the in-memory idle timer and
// security timestamp.
//
// It does not modify credential/access authority.
// ============================================================

export async function validateFinoraBranchLoginSession(
  input:
    unknown,
): Promise<
  FinoraBranchSessionValidationResult
> {
  const contextResult =
    await resolveFinoraBranchOperationalSessionContext(
      input,
    );

  if (
    !contextResult.success
  ) {
    return contextResult;
  }

  return {
    success:
      true,

    data:
      contextResult.data.session,
  };
}

export function touchFinoraBranchLoginSession(
  input:
    unknown,
): FinoraBranchSessionTouchResult {
  const request =
    sanitizeSessionRequest(
      input,
    );

  if (!request) {
    return {
      success:
        false,

      errorCode:
        "INVALID_REQUEST",

      error:
        "A valid FINORA session request is required.",
    };
  }

  const record =
    activeSessions.get(
      request.sessionId,
    );

  if (!record) {
    return {
      success:
        false,

      errorCode:
        "SESSION_NOT_FOUND",

      error:
        "PAISARULE login session is unavailable.",
    };
  }

  const currentMonotonicMs =
    monotonicNowMs();

  if (
    isSessionExpired(
      record,
      currentMonotonicMs,
    )
  ) {
    activeSessions.delete(
      request.sessionId,
    );

    return {
      success:
        false,

      errorCode:
        "SESSION_EXPIRED",

      error:
        "PAISARULE login session has expired.",
    };
  }

  const lastActivity =
    resolveSessionAuthoritativeNow(record, currentMonotonicMs).toISOString();

  record.lastActivity =
    lastActivity;

  record.lastActivityMonotonicMs =
    currentMonotonicMs;

  return {
    success:
      true,

    data: {
      sessionId:
        record.sessionId,

      lastActivity,
    },
  };
}

// ============================================================
// SESSION INVALIDATION
// ============================================================

export function invalidateFinoraBranchLoginSession(
  input:
    unknown,
): boolean {
  const request =
    sanitizeSessionRequest(
      input,
    );

  if (!request) {
    return false;
  }

  return activeSessions.delete(
    request.sessionId,
  );
}

// ============================================================
// END
// ============================================================

