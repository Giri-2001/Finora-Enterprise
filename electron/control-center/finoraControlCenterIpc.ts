import { loadFinoraServerDashboard } from "./finoraServerDashboardClient.js";
import {
  createFinoraRechargeDecisionClient,
  type FinoraRechargeDecisionInput,
} from "./finoraServerRechargeDecisionClient.js";
import { FINORA_API_BASE_URL } from "./finoraServerAdminClient.js";
import { loadFinoraFourPlanPricingFromServer } from "./finoraFourPlanPricingGetClient.js";
import {
  saveFinoraFourPlanPricingToServer,
  type FinoraPricingSavePayload,
} from "./finoraFourPlanPricingSaveClient.js";
// FINORA_C8T2_PRICING_GET
// FINORA_P567K - Read-only local-test pricing.
import {
  loadFinoraServerEffectivePricing,
} from "./finoraServerEffectivePricingClient";

import {
  loadFinoraServerBranchDirectory,
} from "./finoraServerBranchDirectoryClient.js";
// ============================================================
// FINORA ENTERPRISE OS
//
// CONTROL CENTER
// PRIVILEGED IPC
//
// RESPONSIBILITY:
//
// - Expose safe public Control Center trust identity
// - Expose narrow purpose-specific issuance operations
// - Require the dedicated Control Center BrowserWindow mainFrame
// - Normalize privileged-operation failures for the renderer
//
// SECURITY:
//
// - Dedicated Control Center renderer only.
// - Operational renderer trust is NOT accepted here.
// - No generic signer IPC.
// - No signing-key vault IPC.
// - No private-key material crosses IPC.
// - Renderer cannot provide packageId / sequence / root issuedAt.
//
// CURRENT ISSUANCE SURFACE:
//
// - BRANCH_ACTIVATION
// - STORAGE_ENTITLEMENT
// - BUSINESS_PROFILE
// - PRICING_POLICY
// - WALLET_RECHARGE
// ============================================================

import {
  BrowserWindow,
  dialog,
  ipcMain,
} from "electron";

import {
  readFile,
} from "node:fs/promises";

import {
  issueFinoraBranchActivationPackage,
  issueFinoraBranchAccessPackage,
  issueFinoraBranchDeviceRevocationPackage,
  issueFinoraBusinessProfilePackage,
  issueFinoraControlBundlePackage,
  issueFinoraPricingPolicyPackage,
  issueFinoraStorageEntitlementPackage,
  issueFinoraPortableStorageEntitlementPackage,
  issueFinoraWalletRechargePackage,
  type IssueFinoraBranchActivationRequest,
  type IssueFinoraBranchAccessRequest,
  type IssueFinoraBranchDeviceRevocationRequest,
  type IssueFinoraBusinessProfileRequest,
  type IssueFinoraControlBundleRequest,
  type IssueFinoraPricingPolicyRequest,
  type IssueFinoraStorageEntitlementRequest,
  type IssueFinoraWalletRechargeRequest,
} from "./finoraControlCenterIssuanceCoordinator.js";

import {
  updateFinoraControlCenterBranchAccessSummary,
  deleteFinoraControlCenterBranchRegistryRecord,
  loadFinoraDeletedBranchRestoreBin,
  restoreFinoraControlCenterBranchRegistryRecord,
} from "./finoraControlCenterBranchRegistryStore.js";

import {
  getFinoraControlCenterTrustRecord,
} from "./finoraControlCenterSigner.js";

import {
  exportFinoraControlBundleFile,
} from "./finoraControlBundleFileTransport.js";

import {
  openVerifiedFinoraInstallationEnrollmentRequest,
} from "./finoraInstallationEnrollmentRequestFileTransport.js";

import {
  openVerifiedFinoraWalletRechargeRequest,
} from "./finoraWalletRechargeRequestFileTransport.js";

import {
  clearFinoraVerifiedWalletRechargeRequestFileEvidence,
  getFinoraVerifiedWalletRechargeRequest,
  getFinoraVerifiedWalletRechargeRequestFileEvidence,
  rememberFinoraVerifiedWalletRechargeRequest,
  rememberFinoraVerifiedWalletRechargeRequestFileEvidence,
  takeFinoraVerifiedWalletRechargeRequest,
} from "./finoraWalletRechargeRequestSessionAuthority.js";

import {
  issueFinoraVerifiedWalletRechargeApprovalBundle,
} from "./finoraWalletRechargeRequestApprovalBundleService.js";

import {
  appendFinoraControlCenterWalletHistory,
  loadFinoraControlCenterWalletHistory,
  mergeFinoraControlCenterWalletHistory,
} from "./finoraControlCenterWalletHistoryStore.js";
import {
  issueFinoraVerifiedWalletRechargeDeclineBundle,
} from "./finoraWalletRechargeRequestDeclineBundleService.js";


import {
  createFinoraWalletRechargeResultFileName,
} from "../control/finoraWalletRechargeRequestFileContract.js";

import {
  getFinoraVerifiedInstallationEnrollment,
  rememberFinoraVerifiedInstallationEnrollment,
  takeFinoraVerifiedInstallationEnrollment,
} from "./finoraInstallationEnrollmentSessionAuthority.js";

import {
  issueFinoraInstallationEnrollmentResponse,
  type FinoraInstallationEnrollmentOperatorAssignment,
} from "./finoraInstallationEnrollmentResponseIssuanceCoordinator.js";

import {
  exportFinoraInstallationEnrollmentResponseFile,
} from "./finoraInstallationEnrollmentResponseFileTransport.js";

import {
  loadFinoraControlCenterBranchRegistry,
  registerFinoraControlCenterBranch,
} from "./finoraControlCenterBranchRegistryStore.js";

import {
  loadFinoraControlCenterBranchDirectoryMetadata,
} from "./finoraControlCenterBranchDirectoryMetadataStore.js";

import {
  findFinoraControlCenterProvisioningResume,
  upsertFinoraControlCenterProvisioningResume,
} from "./finoraControlCenterProvisioningResumeStore.js";
import {
  authorizeFinoraControlCenterRegistryBoundIssuanceTarget,
} from "./finoraControlCenterBranchIssuanceAuthorization.js";

import {
  backfillFinoraControlCenterBranchFromHistoricalEnrollmentEvidence,
} from "./finoraInstallationEnrollmentHistoricalBackfillCoordinator.js";
import {
  exportFinoraControlCenterAdminAuthorityRecovery,
  importAndRecoverFinoraControlCenterAdminAuthority,
} from "./finoraControlCenterAdminAuthorityRecoveryCoordinator.js";

import {
  exportFinoraControlCenterPortableStateToPath,
} from "./finoraControlCenterPortableStateExportService.js";

import {
  parseFinoraControlCenterPortableStateTransferBundleV1,
  decryptFinoraControlCenterPortableStateTransferBundleV1,
} from "./finoraControlCenterPortableStateTransferCrypto.js";

import {
  FINORA_CONTROL_CENTER_PORTABLE_STATE_FORMAT,
  FINORA_CONTROL_CENTER_PORTABLE_STATE_SCHEMA_VERSION,
  type FinoraControlCenterPortableStateEnvelope,
} from "./finoraControlCenterPortableState.types.js";

import {
  canonicalizeFinoraControlCenterValue,
  createFinoraControlCenterSha256,
} from "./finoraControlCenterCanonicalization.js";

import {
  verifyFinoraControlCenterCanonicalSignature,
} from "./finoraControlCenterCrypto.js";

import {
  getFinoraControlCenterPublicIdentity,
} from "./finoraControlCenterKeyVault.js";

import {
  adoptFinoraControlCenterPortableStateImportedHead,
} from "./finoraControlCenterPortableStateHeadStore.js";

import {
  advanceFinoraControlCenterPortableStateGenerationFloor,
} from "./finoraControlCenterPortableStateGenerationStore.js";
import {
  FINORA_CONTROL_CENTER_ADMIN_SECURITY_CODE_MAX_LENGTH,
  FINORA_CONTROL_CENTER_ADMIN_SECURITY_CODE_MIN_LENGTH,
} from "./finoraControlCenterAdminAuthorityRecoveryBundle.js";

import {
  readFinoraControlCenterIncomePricing,
  updateFinoraControlCenterIncomePricing,
} from "./finoraControlCenterIncomePricingStore.js";

import {
  readFinoraControlCenterBranchPricing,
  updateFinoraControlCenterBranchPricing,
} from "./finoraControlCenterBranchPricingStore.js";

import {
  isTrustedFinoraControlCenterRenderer,
} from "./finoraControlCenterWindow.js";

import {
  assertFinoraDeveloperControlCenterUnlocked,
  changeFinoraDeveloperControlCenterSecurityCode,
  lockFinoraDeveloperControlCenter,
  readFinoraDeveloperControlCenterSecuritySessionState,
  unlockFinoraDeveloperControlCenter,
} from "./finoraDeveloperControlCenterSecurityAuthority.js";

import {
  enrollFinoraDeveloperSecurityCodeFromAdminRecovery,
} from "./finoraDeveloperControlCenterSecurityCodeRecoveryEnrollmentProductionAuthority.js";
import {
  resolveFinoraDeveloperControlCenterBootstrapState,
} from "./finoraDeveloperControlCenterBootstrapAuthority.js";

import {
  readFinoraDeveloperSecurityCodeConfigurationState,
} from "./finoraDeveloperControlCenterSecurityCodeStore.js";

import {
  verifyFinoraServerAdminCredential,
  provisionFinoraServerOwner,
  fetchFinoraServerLiveWallets,
  fetchFinoraServerGlobalPricing,
  updateFinoraServerGlobalPricing,
  type FinoraServerGlobalPricingInput,
  type FinoraServerProvisionOwnerInput,
} from "./finoraServerAdminClient.js";
// FINORA_P1_579IC_SERVER_GLOBAL_PRICING

import {
  fetchFinoraServerPendingRecharges,
} from "./finoraServerPendingRechargeClient.js";
import {
  fetchFinoraServerRechargeHistory,
} from "./finoraServerRechargeHistoryClient.js";

import {
  hasFinoraServerAdminCredential,
  clearFinoraServerAdminCredential,
  readFinoraServerAdminCredential,
  storeFinoraServerAdminCredential,
} from "./finoraServerAdminCredentialVault.js";

import {
  FINORA_DEVELOPER_SECURITY_CODE_MAX_LENGTH,
} from "./finoraDeveloperControlCenterSecurityCodeCrypto.js";

import {
  openVerifiedFinoraBranchCertificationRotationRequest,
} from "./finoraBranchCertificationRotationRequestFileTransport.js";

import {
  getFinoraVerifiedBranchCertificationRotationRequest,
  rememberFinoraVerifiedBranchCertificationRotationRequest,
  takeFinoraVerifiedBranchCertificationRotationRequest,
} from "./finoraBranchCertificationRotationSessionAuthority.js";

import {
  issueExportAndCommitFinoraBranchCertificationRotation,
} from "./finoraBranchCertificationRotationTransaction.js";
// ============================================================
// IPC CHANNELS
// ============================================================

export const FINORA_CONTROL_CENTER_IPC_CHANNELS = {
  GET_DEVELOPER_SECURITY_STATE:
    "finora:control-center:get-developer-security-state",

  INITIALIZE_DEVELOPER_SECURITY_CODE_FROM_ADMIN_RECOVERY:
    "finora:control-center:initialize-developer-security-code-from-admin-recovery",

  UNLOCK_DEVELOPER_CONTROL_CENTER:
    "finora:control-center:unlock-developer-control-center",

  LOCK_DEVELOPER_CONTROL_CENTER:
    "finora:control-center:lock-developer-control-center",

  CHANGE_DEVELOPER_SECURITY_CODE:
    "finora:control-center:change-developer-security-code",

  GET_TRUST_RECORD:
    "finora:control-center:get-trust-record",

  GET_SERVER_EFFECTIVE_PRICING: "finora:control-center:get-server-effective-pricing",

    // FINORA_P1_594G2_DASHBOARD
  GET_SERVER_DASHBOARD:
    "finora:control-center:get-server-dashboard",
GET_SERVER_FOUR_PLAN_PRICING:
    "finora-control-center:get-server-four-plan-pricing",
  SAVE_SERVER_FOUR_PLAN_PRICING:
    "finora-control-center:save-server-four-plan-pricing",

GET_SERVER_BRANCH_DIRECTORY:
    "finora:control-center:get-server-branch-directory",
  GET_PENDING_REGISTRATION_APPLICATIONS:
    "finora:control-center:get-pending-registration-applications",

  GET_BRANCH_REGISTRY:
    "finora:control-center:get-branch-registry",

  DELETE_BRANCH_REGISTRY_RECORD:
    "finora:control-center:delete-branch-registry-record",

  GET_DELETED_BRANCH_RESTORE_BIN:
    "finora:control-center:get-deleted-branch-restore-bin",

  RESTORE_BRANCH_REGISTRY_RECORD:
    "finora:control-center:restore-branch-registry-record",

  GET_BRANCH_DIRECTORY_METADATA:
    "finora:control-center:get-branch-directory-metadata",

  GET_PROVISIONING_RESUME:
    "finora:control-center:get-provisioning-resume",

  UPSERT_PROVISIONING_RESUME:
    "finora:control-center:upsert-provisioning-resume",

  HAS_SERVER_ADMIN_CREDENTIAL:
    "finora:control-center:has-server-admin-credential",

  CONFIGURE_SERVER_ADMIN_CREDENTIAL:
    "finora:control-center:configure-server-admin-credential",

  VERIFY_SERVER_ADMIN_CREDENTIAL:
    "finora:control-center:verify-server-admin-credential",

  DISCONNECT_SERVER_ADMIN_CREDENTIAL:
    "finora:control-center:disconnect-server-admin-credential",

  PROVISION_SERVER_OWNER:
    "finora:control-center:provision-server-owner",
  GET_SERVER_LIVE_WALLETS:
    "finora:control-center:get-server-live-wallets",
  GET_SERVER_PENDING_RECHARGES:
    "finora:control-center:get-server-pending-recharges",
  // FINORA_P1_742A2_HISTORY_CHANNEL
  GET_SERVER_RECHARGE_HISTORY:
    "finora:control-center:get-server-recharge-history",
  DECIDE_SERVER_WALLET_RECHARGE:
    "finora:control-center:decide-server-wallet-recharge",

  GET_FINORA_INCOME_PRICING:
    "finora:control-center:get-finora-income-pricing",

  UPDATE_FINORA_INCOME_PRICING:
    "finora:control-center:update-finora-income-pricing",
  GET_FINORA_BRANCH_PRICING:
    "finora:control-center:get-finora-branch-pricing",

  UPDATE_FINORA_BRANCH_PRICING:
    "finora:control-center:update-finora-branch-pricing",

  GET_WALLET_HISTORY:
    "finora:control-center:get-wallet-history",

  BACKFILL_HISTORICAL_ENROLLMENT_BRANCH:
    "finora:control-center:backfill-historical-enrollment-branch",
  OPEN_BRANCH_CERTIFICATION_ROTATION_REQUEST:
    "finora:control-center:open-branch-certification-rotation-request",

  ISSUE_AND_EXPORT_BRANCH_CERTIFICATION_ROTATION:
    "finora:control-center:issue-and-export-branch-certification-rotation",
  OPEN_INSTALLATION_ENROLLMENT_REQUEST:
    "finora:control-center:open-installation-enrollment-request",

  OPEN_WALLET_RECHARGE_REQUEST:
    "finora:control-center:open-wallet-recharge-request",

  APPROVE_AND_EXPORT_WALLET_RECHARGE_REQUEST:
    "finora:control-center:approve-and-export-wallet-recharge-request",

  DECLINE_AND_EXPORT_WALLET_RECHARGE_REQUEST:
    "finora:control-center:decline-and-export-wallet-recharge-request",

  ISSUE_AND_EXPORT_INSTALLATION_ENROLLMENT_RESPONSE:
    "finora:control-center:issue-and-export-installation-enrollment-response",

  ISSUE_BRANCH_ACTIVATION:
    "finora:control-center:issue-branch-activation",

  ISSUE_BRANCH_ACCESS:
    "finora:control-center:issue-branch-access",

  ISSUE_TEMPORARY_CREDENTIAL:

    "finora:control-center:issue-temporary-credential",

  ISSUE_BRANCH_DEVICE_REVOCATION:
    "finora:control-center:issue-branch-device-revocation",

  ISSUE_STORAGE_ENTITLEMENT:
    "finora:control-center:issue-storage-entitlement",

  ISSUE_PORTABLE_STORAGE_ENTITLEMENT:
    "finora:control-center:issue-portable-storage-entitlement",

  ISSUE_BUSINESS_PROFILE:
    "finora:control-center:issue-business-profile",

  ISSUE_PRICING_POLICY:
    "finora:control-center:issue-pricing-policy",

  ISSUE_WALLET_RECHARGE:
    "finora:control-center:issue-wallet-recharge",

  ISSUE_AND_EXPORT_CONTROL_BUNDLE:
    "finora:control-center:issue-and-export-control-bundle",

  EXPORT_PORTABLE_STATE:
    "finora:control-center:export-portable-state",
  IMPORT_PORTABLE_STATE:
    "finora:control-center:import-portable-state",
  EXPORT_ADMIN_AUTHORITY_RECOVERY:
    "finora:control-center:export-admin-authority-recovery",

  IMPORT_AND_RECOVER_ADMIN_AUTHORITY:
    "finora:control-center:import-and-recover-admin-authority",
} as const;

// ============================================================
// RESULT
// ============================================================

export interface FinoraControlCenterIpcSuccess<T> {
  success:
    true;

  data:
    T;
}

export interface FinoraControlCenterIpcFailure {
  success:
    false;

  error:
    string;
}

export type FinoraControlCenterIpcResult<T> =
  | FinoraControlCenterIpcSuccess<T>
  | FinoraControlCenterIpcFailure;

function success<T>(
  data:
    T,
): FinoraControlCenterIpcSuccess<T> {

  return {
    success:
      true,

    data,
  };
}

function failure(
  error:
    string,
): FinoraControlCenterIpcFailure {

  return {
    success:
      false,

    error,
  };
}

function getErrorMessage(
  error:
    unknown,
): string {

  return error instanceof Error
    ? error.message
    : "FINORA Control Center privileged operation failed.";
}

// ============================================================
// REQUEST VALIDATION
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

function isIssuanceTarget(
  value:
    unknown,
): boolean {

  if (!isRecord(value)) {
    return false;
  }

  return (
    isNonEmptyString(
      value.ownerId,
    ) &&
    isNonEmptyString(
      value.businessId,
    ) &&
    isNonEmptyString(
      value.branchId,
    ) &&
    isNonEmptyString(
      value.installationId,
    ) &&
    isNonEmptyString(
      value.bindingKeyId,
    ) &&
    value.fingerprintAlgorithm ===
      "SHA-256" &&
    isNonEmptyString(
      value.publicKeyFingerprint,
    )
  );
}

function isBaseIssuanceRequest(
  value:
    unknown,
): boolean {

  if (!isRecord(value)) {
    return false;
  }

  if (
    !isIssuanceTarget(
      value.target,
    ) ||
    !isRecord(
      value.payload,
    )
  ) {
    return false;
  }

  /*
   * Envelope authority fields must never arrive from renderer.
   *
   * Reject rather than silently ignore them.
   */
  if (
    Object.prototype.hasOwnProperty.call(
      value,
      "packageId",
    ) ||
    Object.prototype.hasOwnProperty.call(
      value,
      "sequence",
    ) ||
    Object.prototype.hasOwnProperty.call(
      value,
      "issuedAt",
    )
  ) {
    return false;
  }

  /*
   * packageValidity remains optional. Its semantic validation is
   * performed by the purpose-specific issuer / generic signer.
   */
  if (
    value.packageValidity !==
      undefined &&
    !isRecord(
      value.packageValidity,
    )
  ) {
    return false;
  }

  return true;
}

// ============================================================
// DEVELOPER SESSION IPC GATE
//
// DEFAULT:
// - Every existing Control Center IPC handler requires an
//   unlocked Developer Control Center session.
//
// EXACT LOCKED-STATE EXCEPTION:
// - IMPORT_AND_RECOVER_ADMIN_AUTHORITY
//
// WHY:
// - Fresh-machine Admin Authority Recovery must be possible
//   before a local Developer Security Code session exists.
// - The recovery handler still independently requires the
//   dedicated trusted renderer, exact main frame, and valid
//   Admin Authority Recovery Security Code.
//
// No other existing business / issuance / export handler may
// execute while the Developer session is locked.
// ============================================================

type FinoraControlCenterInvokeHandler =
  Parameters<
    typeof ipcMain.handle
  >[1];

function registerFinoraDeveloperProtectedControlCenterHandler(
  channel:
    string,
  handler:
    FinoraControlCenterInvokeHandler,
): void {

  ipcMain.handle(
    channel,
    async (
      event,
      ...args
    ) => {

      const recoveryAllowedWhileLocked =
        channel ===
          FINORA_CONTROL_CENTER_IPC_CHANNELS
            .IMPORT_AND_RECOVER_ADMIN_AUTHORITY;

      if (
        !recoveryAllowedWhileLocked
      ) {
        try {
          assertFinoraDeveloperControlCenterUnlocked();
        } catch (error) {
          return failure(
            getErrorMessage(
              error,
            ),
          );
        }
      }

      return handler(
        event,
        ...args,
      );
    },
  );
}

const FINORA_ADMIN_RECOVERY_SECURITY_CODE_IPC_MAX_LENGTH =
  20;

// ============================================================
// DEVELOPER SECURITY SESSION IPC
//
// These handlers are intentionally outside the normal unlocked
// business/admin gate because they query, establish, or close
// that in-memory Developer session.
//
// They are NOT public IPC:
// - dedicated Control Center renderer required,
// - exact owning BrowserWindow required,
// - exact mainFrame required.
// ============================================================

function registerFinoraDeveloperSecurityControlCenterHandler(
  channel:
    string,
  handler:
    FinoraControlCenterInvokeHandler,
): void {

  ipcMain.handle(
    channel,
    async (
      event,
      ...args
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Developer security access is restricted to the dedicated Control Center renderer.",
        );
      }

      const parentWindow =
        BrowserWindow.fromWebContents(
          event.sender,
        );

      if (
        !parentWindow ||
        parentWindow.isDestroyed() ||
        parentWindow.webContents !==
          event.sender ||
        event.senderFrame !==
          parentWindow.webContents.mainFrame
      ) {
        return failure(
          "FINORA Developer security access is restricted to the dedicated Control Center main frame.",
        );
      }

      try {
        return await handler(
          event,
          ...args,
        );
      } catch (error) {
        return failure(
          getErrorMessage(
            error,
          ),
        );
      }
    },
  );
}

// ============================================================
// PRIVILEGED EXECUTION
// ============================================================

async function executePrivileged<T>(
  operation:
    () => Promise<T>,
): Promise<
  FinoraControlCenterIpcResult<T>
> {

  try {

    return success(
      await operation(),
    );

  } catch (error) {

    return failure(
      getErrorMessage(
        error,
      ),
    );
  }
}

// ============================================================
// INSTALLATION ENROLLMENT OPERATOR ASSIGNMENT
// ============================================================

function isInstallationEnrollmentOperatorAssignment(
  value:
    unknown,
): value is FinoraInstallationEnrollmentOperatorAssignment {

  if (!isRecord(value)) {
    return false;
  }

  const expectedKeys = [
    "ownerId",
    "businessId",
    "branchId",
    "businessCode",
    "branchCode",
  ].sort();

  const actualKeys =
    Object.keys(
      value,
    ).sort();

  if (
    actualKeys.length !==
      expectedKeys.length ||
    !actualKeys.every(
      (key, index) =>
        key ===
          expectedKeys[index],
    )
  ) {
    return false;
  }

  function isAssignmentText(
    candidate:
      unknown,
    maxLength:
      number,
  ): candidate is string {

    return (
      typeof candidate ===
        "string" &&
      candidate.length >
        0 &&
      candidate.length <=
        maxLength &&
      candidate ===
        candidate.trim()
    );
  }

  return (
    isAssignmentText(
      value.ownerId,
      256,
    ) &&
    isAssignmentText(
      value.businessId,
      256,
    ) &&
    isAssignmentText(
      value.branchId,
      256,
    ) &&
    isAssignmentText(
      value.businessCode,
      64,
    ) &&
    isAssignmentText(
      value.branchCode,
      64,
    )
  );
}

// ============================================================
// REGISTRATION STATE
// ============================================================

let controlCenterHandlersRegistered =
  false;

// ============================================================
// CONTROL BUNDLE REQUEST
// ============================================================

function isControlBundleIssuanceRequest(
  value:
    unknown,
): boolean {

  if (
    !isBaseIssuanceRequest(
      value,
    ) ||
    !isRecord(
      value,
    )
  ) {
    return false;
  }

  /*
   * CONTROL_BUNDLE v1 does not expose an outer validity draft.
   *
   * Reject extra packageValidity authority instead of silently
   * dropping it at the coordinator boundary.
   */
  if (
    Object.prototype.hasOwnProperty.call(
      value,
      "packageValidity",
    )
  ) {
    return false;
  }

  return true;
}

function isFinoraControlCenterAdminSecurityCodeInput(
  value:
    unknown,
): value is string {
  if (
    typeof value !==
      "string"
  ) {
    return false;
  }

  const length =
    Array.from(
      value,
    ).length;

  return (
    length >=
      FINORA_CONTROL_CENTER_ADMIN_SECURITY_CODE_MIN_LENGTH &&
    length <=
      FINORA_CONTROL_CENTER_ADMIN_SECURITY_CODE_MAX_LENGTH &&
    value.trim().length >
      0
  );
}

// ============================================================
// REGISTER
// ============================================================

export function registerFinoraControlCenterHandlers():
  void {
  // ----------------------------------------------------------
  // EXACT-BRANCH PRICING
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.GET_FINORA_BRANCH_PRICING,
    async (
      event,
      request:
        unknown,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Branch Pricing read is restricted to the dedicated Control Center renderer.",
        );
      }

      return executePrivileged(
        () =>
          readFinoraControlCenterBranchPricing(
            request,
          ),
      );
    },
  );

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.UPDATE_FINORA_BRANCH_PRICING,
    async (
      event,
      request:
        unknown,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Branch Pricing mutation is restricted to the dedicated Control Center renderer.",
        );
      }

      return executePrivileged(
        () =>
          updateFinoraControlCenterBranchPricing(
            request,
          ),
      );
    },
  );
  // ----------------------------------------------------------
  // FINORA INCOME GLOBAL PRICING
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.GET_FINORA_INCOME_PRICING,
    async (
      event,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Income Pricing read is restricted to the dedicated Control Center renderer.",
        );
      }

      return executePrivileged(
        async () => {
          const adminApiKey =
            await readFinoraServerAdminCredential();

          return fetchFinoraServerGlobalPricing(
            adminApiKey,
          );
        },
      );
    },
  );

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.UPDATE_FINORA_INCOME_PRICING,
    async (
      event,
      request:
        unknown,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Income Pricing mutation is restricted to the dedicated Control Center renderer.",
        );
      }

      return executePrivileged(
        async () => {
          if (
            typeof request !== "object" ||
            request === null ||
            Array.isArray(request)
          ) {
            throw new Error(
              "FINORA global pricing request is invalid.",
            );
          }

          const candidate =
            request as Record<string, unknown>;

          for (
            const field of [
              "subscription1MonthFee",
              "subscription3MonthFee",
              "subscription6MonthFee",
              "subscription12MonthFee",
            ] as const
          ) {
            if (candidate[field] === undefined) {
              throw new Error(
                `FINORA ${field} is not configured. Configure all subscription prices before publishing.`,
              );
            }
          }

          const adminApiKey =
            await readFinoraServerAdminCredential();

          // FINORA_P1_579IR_IPC_PRICING_SHAPE
          const serverPricingInput:
            FinoraServerGlobalPricingInput = {
              customerCreateFee:
                candidate.customerCreateFee as number,
              loanDisbursementFee:
                candidate.loanDisbursementFee as number,
              collectionBelow25000Fee:
                candidate.collectionBelow25000Fee as number,
              collection25000To50000Fee:
                candidate.collection25000To50000Fee as number,
              collectionAbove50000Fee:
                candidate.collectionAbove50000Fee as number,
              subscription1MonthFee:
                candidate.subscription1MonthFee as number,
              subscription3MonthFee:
                candidate.subscription3MonthFee as number,
              subscription6MonthFee:
                candidate.subscription6MonthFee as number,
              subscription12MonthFee:
                candidate.subscription12MonthFee as number,
              ...(
                typeof candidate.pricingNoticeTitle === "string"
                  ? {
                      pricingNoticeTitle:
                        candidate.pricingNoticeTitle,
                    }
                  : {}
              ),
              ...(
                typeof candidate.pricingNoticeMessage === "string"
                  ? {
                      pricingNoticeMessage:
                        candidate.pricingNoticeMessage,
                    }
                  : {}
              ),
            };

          return updateFinoraServerGlobalPricing(
            adminApiKey,
            serverPricingInput,
          );
        },
      );
    },
  );

  if (
    controlCenterHandlersRegistered
  ) {
    return;
  }

  controlCenterHandlersRegistered =
    true;

  // ----------------------------------------------------------
  // FINORA PRODUCTION SERVER ADMINISTRATION
  //
  // The administrator API credential remains encrypted in the
  // Electron main-process vault and is never returned to the
  // renderer.
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .HAS_SERVER_ADMIN_CREDENTIAL,
    async (event) => {
      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Server credential status is restricted to the dedicated Control Center renderer.",
        );
      }

      return executePrivileged(
        () =>
          hasFinoraServerAdminCredential(),
      );
    },
  );

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .CONFIGURE_SERVER_ADMIN_CREDENTIAL,
    async (
      event,
      apiKey:
        unknown,
    ) => {
      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Server administration is restricted to the dedicated Control Center renderer.",
        );
      }

      if (
        typeof apiKey !==
        "string"
      ) {
        return failure(
          "FINORA Server administrator credential is invalid.",
        );
      }

      return executePrivileged(
        async () => {
          await storeFinoraServerAdminCredential(
            apiKey,
          );


// FINORA_CONFIGURE_ADMIN_LIVE_VERIFY_V1

try {

  if (process.env.FINORA_LOCAL_CONTROL_CENTER_DIRECTORY === "1") {
    // Local development API only; never silently fall back to production.
    const response = await fetch(
        "http://127.0.0.1:3000/admin/verify",
        {
            method: "GET",
            headers: {
                "x-finora-admin-key": apiKey,
                accept: "application/json",
            },
            redirect: "error",
            cache: "no-store",
            signal: AbortSignal.timeout(10000),
        },
    );

    if (response.status === 401 || response.status === 403) {
        throw new Error(
            "FINORA Server rejected the Control Center administrator credential.",
        );
    }

    if (!response.ok) {
        throw new Error("FINORA_LOCAL_ADMIN_VERIFY_FAILED");
    }

    const result: unknown = await response.json();

    if (
        !result ||
        typeof result !== "object" ||
        (result as { ok?: unknown }).ok !== true
    ) {
        throw new Error("FINORA_LOCAL_ADMIN_VERIFY_INVALID");
    }
} else {
    await verifyFinoraServerAdminCredential(apiKey);
}

} catch (error) {

  if (

    error instanceof Error &&

    error.message ===

      "FINORA Server rejected the Control Center administrator credential."

  ) {

    await clearFinoraServerAdminCredential();

  }


  throw error;

}

          return true;
        },
      );
    },
  );

  // FINORA_SERVER_ADMIN_VERIFY_HANDLER_V1
  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .VERIFY_SERVER_ADMIN_CREDENTIAL,
    async (event) => {
      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Server verification is restricted to the dedicated Control Center renderer.",
        );
      }

      return executePrivileged(
        async () => {
          const adminApiKey =
            await readFinoraServerAdminCredential();

          try {
            await verifyFinoraServerAdminCredential(
              adminApiKey,
            );

            return true;
          } catch (error) {
            if (
              error instanceof Error &&
              error.message ===
                "FINORA Server rejected the Control Center administrator credential."
            ) {
              await clearFinoraServerAdminCredential();
            }

            throw error;
          }
        },
      );
    },
  );

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .DISCONNECT_SERVER_ADMIN_CREDENTIAL,
    async (event) => {
      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Server disconnect is restricted to the dedicated Control Center renderer.",
        );
      }

      return executePrivileged(
        async () => {
          await clearFinoraServerAdminCredential();

          return true;
        },
      );
    },
  );


  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .PROVISION_SERVER_OWNER,
    async (
      event,
      input:
        unknown,
    ) => {
      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Server provisioning is restricted to the dedicated Control Center renderer.",
        );
      }

      if (
        typeof input !==
          "object" ||
        input === null ||
        Array.isArray(
          input,
        )
      ) {
        return failure(
          "FINORA Server provisioning request is invalid.",
        );
      }

      return executePrivileged(
        async () => {
          const adminApiKey =
            await readFinoraServerAdminCredential();

          // FINORA_PROVISION_ADMIN_REJECTION_CLEAR_V1
          try {
            return await provisionFinoraServerOwner(
              input as FinoraServerProvisionOwnerInput,
              adminApiKey,
            );
          } catch (error) {
            if (
              error instanceof Error &&
              error.message ===
                "FINORA Server rejected the Control Center administrator credential."
            ) {
              await clearFinoraServerAdminCredential();
            }

            throw error;
          }
        },
      );
    },
  );


  // ----------------------------------------------------------
  // DEVELOPER SECURITY SESSION STATE
  //
  // LOCKED-STATE CALLABLE.
  // No private key / verifier / plaintext Security Code leaves
  // the main process.
  // ----------------------------------------------------------

  // FINORA_P294_LIVE_WALLET_IPC
  // Admin credentials remain in the privileged Electron process.
  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .GET_SERVER_LIVE_WALLETS,
    async (event, input: unknown) => {
      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Live Wallet access is restricted to the dedicated Control Center renderer.",
        );
      }

      if (
        typeof input !== "object" ||
        input === null ||
        Array.isArray(input)
      ) {
        return failure(
          "FINORA Live Wallet pagination request is invalid.",
        );
      }

      const request = input as Record<string, unknown>;
      const limit = request.limit;
      const offset = request.offset;

      if (
        typeof limit !== "number" ||
        typeof offset !== "number" ||
        !Number.isSafeInteger(limit) ||
        !Number.isSafeInteger(offset) ||
        limit < 1 ||
        limit > 100 ||
        offset < 0 ||
        offset > 99999999
      ) {
        return failure(
          "FINORA Live Wallet pagination request is invalid.",
        );
      }

      return executePrivileged(
        async () => {
          const adminApiKey =
            await readFinoraServerAdminCredential();

          try {
            return await fetchFinoraServerLiveWallets(
              adminApiKey,
              limit,
              offset,
            );
          } catch (error) {
            if (
              error instanceof Error &&
              error.message ===
                "FINORA Server rejected the Control Center administrator credential."
            ) {
              await clearFinoraServerAdminCredential();
            }

            throw error;
          }
        },
      );
    },
  );

  // FINORA_P1_590S_PENDING_IPC
  // Read-only pending requests. Admin key never leaves Electron main.
  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .GET_SERVER_PENDING_RECHARGES,
    async (event, input: unknown) => {
      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Pending Recharge access is restricted to the dedicated Control Center renderer.",
        );
      }

      if (
        typeof input !== "object" ||
        input === null ||
        Array.isArray(input)
      ) {
        return failure(
          "FINORA Pending Recharge pagination request is invalid.",
        );
      }

      const request = input as Record<string, unknown>;
      if (
        Object.keys(request).some(
          key => key !== "limit" && key !== "offset",
        )
      ) {
        return failure(
          "FINORA Pending Recharge request contains unsupported fields.",
        );
      }

      const limit = request.limit;
      const offset = request.offset;
      if (
        typeof limit !== "number" ||
        typeof offset !== "number" ||
        !Number.isSafeInteger(limit) ||
        !Number.isSafeInteger(offset) ||
        limit < 1 ||
        limit > 100 ||
        offset < 0 ||
        offset > 10000000
      ) {
        return failure(
          "FINORA Pending Recharge pagination request is invalid.",
        );
      }

      return executePrivileged(
        async () => {
          const adminApiKey =
            await readFinoraServerAdminCredential();
          try {
            return await fetchFinoraServerPendingRecharges(
              adminApiKey,
              limit,
              offset,
            );
          } catch (error) {
            if (
              error instanceof Error &&
              error.message === "RECHARGE_ADMIN_UNAUTHORIZED"
            ) {
              await clearFinoraServerAdminCredential();
            }
            throw error;
          }
        },
      );
    },
  );
  // FINORA_P1_742B_HISTORY_HANDLER
  // Read-only pending requests. Admin key never leaves Electron main.
  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .GET_SERVER_RECHARGE_HISTORY,
    async (event, input: unknown) => {
      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Recharge History access is restricted to the dedicated Control Center renderer.",
        );
      }

      if (
        typeof input !== "object" ||
        input === null ||
        Array.isArray(input)
      ) {
        return failure(
          "FINORA Recharge History pagination request is invalid.",
        );
      }

      const request = input as Record<string, unknown>;
      if (
        Object.keys(request).some(
          key => key !== "limit" && key !== "offset" && key !== "status" && key !== "search",
        )
      ) {
        return failure(
          "FINORA Recharge History request contains unsupported fields.",
        );
      }

      const limit = request.limit;
      const offset = request.offset;
      const status = request.status;
      const search = request.search ?? "";
      if (
        typeof limit !== "number" ||
        typeof offset !== "number" ||
        !Number.isSafeInteger(limit) ||
        !Number.isSafeInteger(offset) ||
        limit < 1 ||
        limit > 100 ||
        offset < 0 ||
        offset > 10000000
      ) {
        return failure(
          "FINORA Recharge History pagination request is invalid.",
        );
      }

      if (
        status !== "ALL" &&
        status !== "APPROVED" &&
        status !== "DECLINED"
      ) {
        return failure("Invalid recharge history status.");
      }

      if (
        typeof search !== "string" ||
        search.length > 100 ||
        /[\u0000-\u001f\u007f]/.test(search)
      ) {
        return failure("Invalid recharge history search.");
      }

      return executePrivileged(
        async () => {
          const adminApiKey =
            await readFinoraServerAdminCredential();
          try {
            return await fetchFinoraServerRechargeHistory(
              adminApiKey,
              limit,
              offset,
              status,
              search,
            );
          } catch (error) {
            if (
              error instanceof Error &&
              error.message === "RECHARGE_ADMIN_UNAUTHORIZED"
            ) {
              await clearFinoraServerAdminCredential();
            }
            throw error;
          }
        },
      );
    },
  );
  // FINORA_P1_591C_APPROVAL_IPC
  // Trusted Control Center only. The credential stays in Electron main.
  // The server owns wallet identity, amount and financial transaction.
  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .DECIDE_SERVER_WALLET_RECHARGE,
    async (event, input: unknown) => {
      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA recharge decisions require the trusted Control Center.",
        );
      }

      if (
        typeof input !== "object" ||
        input === null ||
        Array.isArray(input)
      ) {
        return failure(
          "Invalid FINORA recharge decision.",
        );
      }

      // Strict payload validation is performed inside the decision client
      // BEFORE transport. Amount, wallet and admin identity are forbidden.
      return executePrivileged(
        async () => {
          const adminApiKey =
            await readFinoraServerAdminCredential();

          const client =
            createFinoraRechargeDecisionClient(fetch);

          try {
            return await client(
              adminApiKey,
              input as FinoraRechargeDecisionInput,
            );
          } catch (error) {
            if (
              error instanceof Error &&
              error.message === "RECHARGE_ADMIN_UNAUTHORIZED"
            ) {
              await clearFinoraServerAdminCredential();
            }

            throw error;
          }
        },
      );
    },
  );
  registerFinoraDeveloperSecurityControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .GET_DEVELOPER_SECURITY_STATE,
    async () => {

      const bootstrap =
        await resolveFinoraDeveloperControlCenterBootstrapState();

      let securityCodeConfigured =
        false;

      if (
        bootstrap.status ===
          "READY_WITH_EXISTING_AUTHORITY"
      ) {
        const configuration =
          await readFinoraDeveloperSecurityCodeConfigurationState();

        securityCodeConfigured =
          configuration.configured;
      }

      return success({
        bootstrapStatus:
          bootstrap.status,

        authorityPresent:
          bootstrap.authorityPresent,

        securityCodeConfigured,

        session:
          readFinoraDeveloperControlCenterSecuritySessionState(),
      });
    },
  );

  // ----------------------------------------------------------
  // DEVELOPER SECURITY SESSION UNLOCK
  //
  // LOCKED-STATE CALLABLE.
  // Candidate Security Code is forwarded directly to the
  // main-process session verifier and is never persisted here.
  // ----------------------------------------------------------

  registerFinoraDeveloperSecurityControlCenterHandler(
  FINORA_CONTROL_CENTER_IPC_CHANNELS
    .INITIALIZE_DEVELOPER_SECURITY_CODE_FROM_ADMIN_RECOVERY,
  async (
    _event,
    request:
      unknown,
  ) => {

    if (
      !isRecord(
        request,
      )
    ) {
      return failure(
        "FINORA Developer Security Code initialization request is invalid.",
      );
    }

    const requestKeys =
      Object.keys(
        request,
      ).sort();

    const expectedRequestKeys =
      [
        "adminRecoverySecurityCode",
        "newDeveloperSecurityCode",
      ];

    if (
      requestKeys.length !==
        expectedRequestKeys.length ||
      !requestKeys.every(
        (
          key,
          index,
        ) =>
          key ===
            expectedRequestKeys[index],
      )
    ) {
      return failure(
        "FINORA Developer Security Code initialization request is invalid.",
      );
    }

    const adminRecoverySecurityCode =
      request.adminRecoverySecurityCode;

    const newDeveloperSecurityCode =
      request.newDeveloperSecurityCode;

    if (
      typeof adminRecoverySecurityCode !==
        "string" ||
      adminRecoverySecurityCode.length ===
        0 ||
      adminRecoverySecurityCode.length >
        FINORA_ADMIN_RECOVERY_SECURITY_CODE_IPC_MAX_LENGTH ||
      typeof newDeveloperSecurityCode !==
        "string" ||
      newDeveloperSecurityCode.length ===
        0 ||
      newDeveloperSecurityCode.length >
        FINORA_DEVELOPER_SECURITY_CODE_MAX_LENGTH
    ) {
      return failure(
        "FINORA Developer Security Code initialization request is invalid.",
      );
    }

    /*
     * The Recovery-backed production authority owns:
     * - native Recovery-file selection,
     * - Admin Recovery authentication,
     * - fresh restore / existing exact match,
     * - first local Developer Security Code persistence.
     *
     * This IPC handler owns no recovery or persistence authority.
     */
    const result =
      await enrollFinoraDeveloperSecurityCodeFromAdminRecovery(
        adminRecoverySecurityCode,
        newDeveloperSecurityCode,
      );

    /*
     * Do NOT automatically unlock here.
     *
     * Successful first setup leaves the Developer session locked.
     * The configured Developer Security Code must subsequently pass
     * the normal UNLOCK_DEVELOPER_CONTROL_CENTER authority.
     */
    return success(
      result,
    );
  },
);
registerFinoraDeveloperSecurityControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .UNLOCK_DEVELOPER_CONTROL_CENTER,
    async (
      _event,
      securityCode:
        unknown,
    ) => {

      if (
        typeof securityCode !==
          "string" ||
        Array.from(
          securityCode,
        ).length >
          FINORA_DEVELOPER_SECURITY_CODE_MAX_LENGTH
      ) {
        return failure(
          "A valid FINORA Developer Security Code input is required.",
        );
      }

      return success(
        await unlockFinoraDeveloperControlCenter(
          securityCode,
        ),
      );
    },
  );

  // ----------------------------------------------------------
  // DEVELOPER SECURITY SESSION LOCK
  //
  // LOCKED-STATE CALLABLE and idempotent.
  // ----------------------------------------------------------

  registerFinoraDeveloperSecurityControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .LOCK_DEVELOPER_CONTROL_CENTER,
    async () => {

      lockFinoraDeveloperControlCenter();

      return success({
        locked:
          true as const,

        session:
          readFinoraDeveloperControlCenterSecuritySessionState(),
      });
    },
  );

  // ----------------------------------------------------------
  // PUBLIC TRUST RECORD
  // ----------------------------------------------------------

  // ----------------------------------------------------------
  // DEVELOPER SECURITY CODE CHANGE
  //
  // UNLOCKED-STATE ONLY.
  //
  // The normal protected-handler gate first requires an
  // unlocked Developer Control Center session.
  //
  // The production change authority independently reasserts
  // the unlocked session and the Security Code store verifies
  // oldSecurityCode before replacing the verifier.
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .CHANGE_DEVELOPER_SECURITY_CODE,
    async (
      event,
      request:
        unknown,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Developer Security Code change is restricted to the dedicated Control Center renderer.",
        );
      }

      if (
        !isRecord(
          request,
        )
      ) {
        return failure(
          "FINORA Developer Security Code change request is invalid.",
        );
      }

      const requestKeys =
        Object.keys(
          request,
        ).sort();

      /*
       * Object.keys(request) is sorted above.
       * Keep expected keys in the same lexical order.
       */
      const expectedRequestKeys =
        [
          "newDeveloperSecurityCode",
          "oldSecurityCode",
        ];

      if (
        requestKeys.length !==
          expectedRequestKeys.length ||
        !requestKeys.every(
          (
            key,
            index,
          ) =>
            key ===
              expectedRequestKeys[index],
        )
      ) {
        return failure(
          "FINORA Developer Security Code change request is invalid.",
        );
      }

      const oldSecurityCode =
        request.oldSecurityCode;

      const newDeveloperSecurityCode =
        request.newDeveloperSecurityCode;

      if (
        typeof oldSecurityCode !==
          "string" ||
        Array.from(
          oldSecurityCode,
        ).length ===
          0 ||
        Array.from(
          oldSecurityCode,
        ).length >
          FINORA_DEVELOPER_SECURITY_CODE_MAX_LENGTH ||
        typeof newDeveloperSecurityCode !==
          "string" ||
        Array.from(
          newDeveloperSecurityCode,
        ).length ===
          0 ||
        Array.from(
          newDeveloperSecurityCode,
        ).length >
          FINORA_DEVELOPER_SECURITY_CODE_MAX_LENGTH
      ) {
        return failure(
          "FINORA Developer Security Code change request is invalid.",
        );
      }

      return executePrivileged(
        () =>
          changeFinoraDeveloperControlCenterSecurityCode(
            oldSecurityCode,
            newDeveloperSecurityCode,
          ),
      );
    },
  );
  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.GET_TRUST_RECORD,
    async (
      event,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Control Center access is restricted to the dedicated privileged renderer.",
        );
      }

      return executePrivileged(
        () =>
          getFinoraControlCenterTrustRecord(),
      );
    },
  );

  // ----------------------------------------------------------
  // BRANCH REGISTRY READ
  //
  // SECURITY:
  //
  // - Dedicated privileged Control Center renderer only.
  // - Zero renderer arguments.
  // - Read-only defensive registry snapshot.
  // - No registry mutation capability crosses IPC.
  // ----------------------------------------------------------

  // FINORA P1-566DC: Server-authoritative directory.
  // FINORA_P567K - Protected, read-only effective pricing.
  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.GET_SERVER_EFFECTIVE_PRICING,
    async (event, input: unknown) => {
      if (!isTrustedFinoraControlCenterRenderer(event.senderFrame)) {
        return failure("PRICING_RENDERER_NOT_TRUSTED");
      }

      if (
        typeof input !== "object" ||
        input === null ||
        Array.isArray(input) ||
        Object.getPrototypeOf(input) !== Object.prototype ||
        Object.keys(input).length !== 3 ||
        !["ownerId", "businessId", "branchId"].every(
          key => Object.prototype.hasOwnProperty.call(input, key)
        )
      ) {
        return failure("PRICING_IDENTITY_INVALID");
      }

      const identity = input as Record<string, unknown>;

      const validId = (value: unknown): value is string =>
        typeof value === "string" &&
        value.length > 0 &&
        value.length <= 128 &&
        /^[A-Za-z0-9_-]+$/.test(value);

      if (
        !validId(identity.ownerId) ||
        !validId(identity.businessId) ||
        !validId(identity.branchId)
      ) {
        return failure("PRICING_IDENTITY_INVALID");
      }

      // FINORA_P567K: Explicit validated string identity.
      // No unchecked 'unknown' reaches the pricing client.
      const selectedIdentity = {
        ownerId: identity.ownerId as string,
        businessId: identity.businessId as string,
        branchId: identity.branchId as string,
      };

      if (
        process.env.FINORA_LOCAL_CONTROL_CENTER_DIRECTORY !== "1"
      ) {
        return failure("PRICING_LOCAL_TEST_DISABLED");
      }

      return executePrivileged(async () => {
        const adminApiKey =
          await readFinoraServerAdminCredential();

        try {
          return await loadFinoraServerEffectivePricing(
            adminApiKey,
            selectedIdentity
          );
        } catch (error) {
          if (
            error instanceof Error &&
            error.message === "PRICING_ACCESS_DENIED"
          ) {
            await clearFinoraServerAdminCredential();
          }

          throw error;
        }
      });
    }
  );

    // FINORA_P1_594G2_DASHBOARD
  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.GET_SERVER_DASHBOARD,
    async (event, input: unknown) => {
      if (!isTrustedFinoraControlCenterRenderer(event.senderFrame)) {
        return failure("DASHBOARD_RENDERER_NOT_TRUSTED");
      }

      if (
        input !== undefined &&
        (
          input === null ||
          typeof input !== "object" ||
          Array.isArray(input) ||
          Object.getPrototypeOf(input) !== Object.prototype ||
          Object.keys(input).some(
            key => !["page", "size", "month"].includes(key)
          )
        )
      ) {
        return failure("DASHBOARD_QUERY_INVALID");
      }

      const query = input as
        | { page?: unknown; size?: unknown; month?: unknown }
        | undefined;

      if (
        (query?.page !== undefined &&
          (typeof query.page !== "number" ||
           !Number.isSafeInteger(query.page) ||
           query.page < 1 || query.page > 100000)) ||
        (query?.size !== undefined &&
          (typeof query.size !== "number" ||
           !Number.isSafeInteger(query.size) ||
           query.size < 1 || query.size > 100)) ||
        // FINORA_P1_739P_MONTH_VALIDATION
        (query?.month !== undefined &&
          (typeof query.month !== "string" ||
           !/^\d{4}-(0[1-9]|1[0-2])$/.test(query.month) ||
           Number(query.month.slice(0, 4)) < 2020 ||
           Number(query.month.slice(0, 4)) > 9999))
      ) {
        return failure("DASHBOARD_QUERY_INVALID");
      }

      return executePrivileged(async () => {
                  // FINORA_P1_631E_PRODUCTION_DASHBOARD_VAULT
          // Production Admin Key stays in Electron Main's encrypted vault.
          // Local development may use its separate test credential.
          const useLocalDashboard =
            process.env.NODE_ENV !== "production" &&
            process.env.FINORA_LOCAL_CONTROL_CENTER_DIRECTORY === "1";

          const adminApiKey = useLocalDashboard
            ? process.env.FINORA_LOCAL_DASHBOARD_ADMIN_KEY
            : await readFinoraServerAdminCredential();

          if (
            typeof adminApiKey !== "string" ||
            adminApiKey.trim().length < 32 ||
            adminApiKey.length > 4096
          ) {
            throw new Error("DASHBOARD_ADMIN_AUTH_UNAVAILABLE");
          }

        try {
          return await loadFinoraServerDashboard(
            adminApiKey,
            query?.page as number | undefined,
            query?.size as number | undefined,
            undefined,
            query?.month as string | undefined,
          );
        } catch (error) {
          throw error;
        }
      });
    },
  );
  // FINORA_C8T2_PRICING_GET
  // Read-only. Developer unlock and trusted renderer required.
  // Admin Key stays exclusively inside Electron Main Process.
  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.GET_SERVER_FOUR_PLAN_PRICING,
    async (event, request: unknown) => {
      if (!isTrustedFinoraControlCenterRenderer(event.senderFrame)) {
        return failure(
          "FINORA Pricing access requires the trusted Control Center renderer.",
        );
      }

      if (
        request === null ||
        typeof request !== "object" ||
        Array.isArray(request) ||
        Object.getPrototypeOf(request) !== Object.prototype
      ) {
        return failure("Invalid FINORA Pricing request.");
      }

      const input = request as Record<string, unknown>;
      const keys = Object.keys(input);

      if (
        keys.length !== 2 ||
        !Object.prototype.hasOwnProperty.call(input, "scope") ||
        !Object.prototype.hasOwnProperty.call(input, "branchId")
      ) {
        return failure("Invalid FINORA Pricing request fields.");
      }

      const scope = input.scope;
      const branchId = input.branchId;

      if (scope !== "GLOBAL" && scope !== "BRANCH") {
        return failure("Invalid FINORA Pricing scope.");
      }

      if (
        (scope === "GLOBAL" && branchId !== null) ||
        (scope === "BRANCH" &&
          (typeof branchId !== "string" ||
            !/^[A-Za-z0-9_-]{1,128}$/.test(branchId)))
      ) {
        return failure("Invalid FINORA Pricing branch scope.");
      }

      return executePrivileged(async () => {
        const adminApiKey =
          await readFinoraServerAdminCredential();

        return loadFinoraFourPlanPricingFromServer({
          baseUrl: FINORA_API_BASE_URL,
          adminKey: adminApiKey,
          scope,
          branchId: branchId as string | null,
        });
      });
    },
  );

  // FINORA_C8_X42_AK_PROTECTED_PRICING_SAVE
  // Developer-unlocked Control Center only.
  // Admin credential remains in the privileged Main Process.
  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.SAVE_SERVER_FOUR_PLAN_PRICING,
    async (event, request: unknown) => {
      if (!isTrustedFinoraControlCenterRenderer(event.senderFrame)) {
        return failure("FINORA_PRICING_SAVE_RENDERER_NOT_TRUSTED");
      }

      if (
        request === null ||
        typeof request !== "object" ||
        Array.isArray(request) ||
        Object.getPrototypeOf(request) !== Object.prototype
      ) {
        return failure("FINORA_PRICING_SAVE_REQUEST_INVALID");
      }

      const input = request as Record<string, unknown>;

      if (
        Object.keys(input).length !== 2 ||
        !Object.prototype.hasOwnProperty.call(input, "scope") ||
        !Object.prototype.hasOwnProperty.call(input, "plans")
      ) {
        return failure("FINORA_PRICING_SAVE_FIELDS_INVALID");
      }

      // The dedicated Save Client validates all nested fields,
      // exact plan order, money limits and branch scope before HTTP.
      return executePrivileged(async () => {
        const adminApiKey =
          await readFinoraServerAdminCredential();

        return saveFinoraFourPlanPricingToServer({
          baseUrl: FINORA_API_BASE_URL,
          adminKey: adminApiKey,
          payload: input as FinoraPricingSavePayload,
        });
      });
    },
  );
  // PAISARULE C5-T2-R10-D
  // Developer unlock is enforced by the protected IPC wrapper.
  // Main Process alone owns the local Admin token.
  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.GET_PENDING_REGISTRATION_APPLICATIONS,
    async (event) => {
      if (!isTrustedFinoraControlCenterRenderer(event.senderFrame)) {
        return failure("REGISTRATION_RENDERER_NOT_TRUSTED");
      }

      if (process.env.RAILWAY_PROJECT_ID) {
        return failure("REGISTRATION_ADMIN_LOCAL_ONLY");
      }

      const token =
        process.env.PAISARULE_REGISTRATION_ADMIN_LOCAL_TOKEN;

      if (
        typeof token !== "string" ||
        !/^[A-Za-z0-9_-]{43,128}$/.test(token)
      ) {
        return failure("REGISTRATION_ADMIN_LOCAL_TOKEN_REQUIRED");
      }

      return executePrivileged(async () => {
        const response = await fetch(
          "http://127.0.0.1:55440/registration/admin/applications/pending",
          {
            method: "GET",
            redirect: "error",
            cache: "no-store",
            headers: {
              Authorization: `Bearer ${token}`
            },
            signal: AbortSignal.timeout(5000)
          }
        );

        if (!response.ok) {
          throw new Error(
            response.status === 401 || response.status === 403
              ? "REGISTRATION_ADMIN_ACCESS_DENIED"
              : "REGISTRATION_ADMIN_API_UNAVAILABLE"
          );
        }

        const contentType =
          response.headers.get("content-type") || "";

        if (!contentType.includes("application/json")) {
          throw new Error("REGISTRATION_ADMIN_RESPONSE_INVALID");
        }

        const text = await response.text();

        if (text.length > 200000) {
          throw new Error("REGISTRATION_ADMIN_RESPONSE_TOO_LARGE");
        }

        const result: unknown = JSON.parse(text);

        if (
          !result ||
          typeof result !== "object" ||
          !("success" in result) ||
          result.success !== true ||
          !("applications" in result) ||
          !Array.isArray(result.applications) ||
          result.applications.length > 100
        ) {
          throw new Error("REGISTRATION_ADMIN_RESPONSE_INVALID");
        }

        const valid = result.applications.every(
          (item: unknown) =>
            item !== null &&
            typeof item === "object" &&
            "registrationIntentId" in item &&
            typeof item.registrationIntentId === "string" &&
            "businessName" in item &&
            typeof item.businessName === "string" &&
            "reviewDueAt" in item &&
            typeof item.reviewDueAt === "string" &&
            "remainingSeconds" in item &&
            typeof item.remainingSeconds === "number" &&
            Number.isFinite(item.remainingSeconds) &&
            "approvalStatus" in item &&
            item.approvalStatus === "PENDING"
        );

        if (!valid) {
          throw new Error("REGISTRATION_ADMIN_RECORD_INVALID");
        }

        return {
          applications: result.applications
        };
      });
    },
  );

registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.GET_SERVER_BRANCH_DIRECTORY,
    async (event, query: unknown) => {
      if (!isTrustedFinoraControlCenterRenderer(event.senderFrame)) {
        return failure("DIRECTORY_RENDERER_NOT_TRUSTED");
      }

      if (
        query !== undefined &&
        (
          query === null ||
          typeof query !== "object" ||
          Array.isArray(query) ||
          Object.getPrototypeOf(query) !== Object.prototype ||
          Object.keys(query).some(
            (key) => !["search", "limit", "offset"].includes(key),
          )
        )
      ) {
        return failure("DIRECTORY_QUERY_INVALID");
      }

      const input = query as
        | { search?: unknown; limit?: unknown; offset?: unknown }
        | undefined;

      if (
        (input?.search !== undefined &&
          (typeof input.search !== "string" ||
            input.search.length > 100)) ||
        (input?.limit !== undefined &&
          (typeof input.limit !== "number" ||
            !Number.isSafeInteger(input.limit) ||
            input.limit < 1 ||
            input.limit > 100)) ||
        (input?.offset !== undefined &&
          (typeof input.offset !== "number" ||
            !Number.isSafeInteger(input.offset) ||
            input.offset < 0 ||
            input.offset > 99999999))
      ) {
        return failure("DIRECTORY_QUERY_INVALID");
      }

      // P1-566DZ: Main-process vault is the sole credential source.
      // Developer unlock and trusted-renderer checks run above.
      return executePrivileged(async () => {
        const adminApiKey =
          await readFinoraServerAdminCredential();

        try {
          return await loadFinoraServerBranchDirectory(
            adminApiKey,
            {
              search: input?.search as string | undefined,
              limit: input?.limit as number | undefined,
              offset: input?.offset as number | undefined,
            },
          );
        } catch (error) {
          if (
            error instanceof Error &&
            error.message === "DIRECTORY_ACCESS_DENIED"
          ) {
            await clearFinoraServerAdminCredential();
          }

          throw error;
        }
      });
    },
  );
  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.GET_BRANCH_REGISTRY,
    async (
      event,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Control Center Branch Registry access is restricted to the dedicated privileged renderer.",
        );
      }

      return executePrivileged(
        () =>
          loadFinoraControlCenterBranchRegistry(),
      );
    },
  );

  // ----------------------------------------------------------
  // ----------------------------------------------------------
  // FINORA BRANCH RESTORE BIN V1
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.GET_DELETED_BRANCH_RESTORE_BIN,
    async (
      event,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Branch Restore Bin access is restricted to the dedicated privileged Control Center renderer.",
        );
      }

      return executePrivileged(
        () =>
          loadFinoraDeletedBranchRestoreBin(),
      );
    },
  );

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.RESTORE_BRANCH_REGISTRY_RECORD,
    async (
      event,
      request:
        unknown,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Branch restore is restricted to the dedicated privileged Control Center renderer.",
        );
      }

      if (
        request ===
          null ||
        typeof request !==
          "object"
      ) {
        return failure(
          "FINORA Branch restore request is invalid.",
        );
      }

      const candidate =
        request as {
          ownerId?: unknown;
          businessId?: unknown;
          branchId?: unknown;
        };

      if (
        typeof candidate.ownerId !==
          "string" ||
        typeof candidate.businessId !==
          "string" ||
        typeof candidate.branchId !==
          "string"
      ) {
        return failure(
          "FINORA Branch restore identity is invalid.",
        );
      }

      return executePrivileged(
        () =>
          restoreFinoraControlCenterBranchRegistryRecord({
            ownerId:
              candidate.ownerId as string,

            businessId:
              candidate.businessId as string,

            branchId:
              candidate.branchId as string,
          }),
      );
    },
  );
  // BRANCH DIRECTORY METADATA READ
  //
  // SECURITY:
  //
  // - Dedicated privileged Control Center renderer only.
  // - Zero renderer arguments.
  // - Display metadata only.
  // - No Registry mutation.
  // - No wallet mutation.
  // ----------------------------------------------------------
  // ----------------------------------------------------------
  // BRANCH REGISTRY DELETE
  //
  // Exact immutable scope + 15 non-space confirmation chars.
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.DELETE_BRANCH_REGISTRY_RECORD,
    async (
      event,
      request:
        unknown,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Branch deletion is restricted to the dedicated privileged Control Center renderer.",
        );
      }

      if (
        request === null ||
        typeof request !== "object" ||
        Array.isArray(request)
      ) {
        return failure(
          "FINORA Branch delete request is invalid.",
        );
      }

      const value =
        request as
          Record<
            string,
            unknown
          >;

      const actualKeys =
        Object.keys(
          value,
        ).sort();

      const requiredKeys = [
        "branchId",
        "businessId",
        "confirmationText",
        "ownerId",
      ];

      if (
        actualKeys.length !==
          requiredKeys.length ||
        actualKeys.some(
          (
            key,
            index,
          ) =>
            key !==
              requiredKeys[index],
        )
      ) {
        return failure(
          "FINORA Branch delete request contains unsupported fields.",
        );
      }

      if (
        typeof value.ownerId !== "string" ||
        value.ownerId.trim().length === 0 ||
        typeof value.businessId !== "string" ||
        value.businessId.trim().length === 0 ||
        typeof value.branchId !== "string" ||
        value.branchId.trim().length === 0 ||
        typeof value.confirmationText !== "string" ||
        value.confirmationText.replace(
          /\s/g,
          "",
        ).length < 15
      ) {
        return failure(
          "FINORA Branch delete confirmation requires exact branch scope and at least 15 non-space characters.",
        );
      }

      return executePrivileged(
        () =>
          deleteFinoraControlCenterBranchRegistryRecord({
            ownerId:
              value.ownerId as string,

            businessId:
              value.businessId as string,

            branchId:
              value.branchId as string,

            confirmationText:
              value.confirmationText as string,
          }),
      );
    },
  );



  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.GET_BRANCH_DIRECTORY_METADATA,
    async (
      event,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Control Center Branch Directory metadata access is restricted to the dedicated privileged renderer.",
        );
      }

      return executePrivileged(
        () =>
          loadFinoraControlCenterBranchDirectoryMetadata(),
      );
    },
  );

  // ----------------------------------------------------------
  // WALLET HISTORY READ
  //
  // SECURITY:
  //
  // - Dedicated privileged Control Center renderer only.
  // - Zero renderer arguments.
  // - Read-only audit journal snapshot.
  // - No Wallet mutation.
  // - No issuance authority.
  // ----------------------------------------------------------

  // ----------------------------------------------------------
  // PROVISIONING RESUME HANDLERS
  //
  // Non-secret new-branch provisioning metadata only.
  // Password and Security Code are never accepted here.
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.GET_PROVISIONING_RESUME,
    async (
      event,
      request:
        unknown,
    ) => {
      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Control Center provisioning resume access is restricted to the dedicated privileged renderer.",
        );
      }

      if (
        request === null ||
        typeof request !== "object" ||
        Array.isArray(request)
      ) {
        return failure(
          "FINORA provisioning resume lookup requires a valid branch scope.",
        );
      }

      const candidate =
        request as Record<string, unknown>;

      const ownerId =
        typeof candidate.ownerId === "string"
          ? candidate.ownerId.trim()
          : "";

      const businessId =
        typeof candidate.businessId === "string"
          ? candidate.businessId.trim()
          : "";

      const branchId =
        typeof candidate.branchId === "string"
          ? candidate.branchId.trim()
          : "";

      if (
        ownerId.length === 0 ||
        businessId.length === 0 ||
        branchId.length === 0
      ) {
        return failure(
          "FINORA provisioning resume lookup requires ownerId, businessId and branchId.",
        );
      }

      return executePrivileged(
        () =>
          findFinoraControlCenterProvisioningResume(
            ownerId,
            businessId,
            branchId,
          ),
      );
    },
  );

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.UPSERT_PROVISIONING_RESUME,
    async (
      event,
      request:
        unknown,
    ) => {
      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Control Center provisioning resume mutation is restricted to the dedicated privileged renderer.",
        );
      }

      if (
        request === null ||
        typeof request !== "object" ||
        Array.isArray(request)
      ) {
        return failure(
          "FINORA provisioning resume mutation requires a valid draft.",
        );
      }

      const candidate =
        request as Record<string, unknown>;

      function requiredResumeString(
        field: string,
      ): string {
        const value =
          candidate[field];

        if (
          typeof value !== "string" ||
          value.trim().length === 0
        ) {
          throw new Error(
            `FINORA provisioning resume requires ${field}.`,
          );
        }

        return value.trim();
      }

      return executePrivileged(
        () =>
          upsertFinoraControlCenterProvisioningResume({
            ownerId:
              requiredResumeString("ownerId"),
            businessId:
              requiredResumeString("businessId"),
            branchId:
              requiredResumeString("branchId"),

            ownerName:
              requiredResumeString("ownerName"),
            businessName:
              requiredResumeString("businessName"),
            branchName:
              requiredResumeString("branchName"),

            userId:
              requiredResumeString("userId"),
            username:
              requiredResumeString("username"),
          }),
      );
    },
  );

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.GET_WALLET_HISTORY,
    async (
      event,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Wallet History is restricted to the dedicated privileged Control Center renderer.",
        );
      }

      return executePrivileged(
        () =>
          loadFinoraControlCenterWalletHistory(),
      );
    },
  );

  // ----------------------------------------------------------
  // VERIFIED INSTALLATION ENROLLMENT REQUEST
  //
  // SECURITY:
  //
  // - Dedicated Control Center renderer only.
  // - Zero renderer arguments.
  // - Renderer supplies no filesystem path.
  // - Renderer supplies no request bytes.
  // - Main process owns native file selection and verification.
  // - Native public key bytes are not returned to renderer.
  // - Opening/verifying a request does not approve enrollment.
  // ----------------------------------------------------------

  // ----------------------------------------------------------
  // HISTORICAL ENROLLMENT BRANCH BACKFILL
  //
  // Renderer supplies ZERO identity fields, ZERO file paths,
  // and ZERO file bytes.
  //
  // Native file selection, Request verification, historical
  // Response authentication, and Registry persistence remain
  // authoritative Electron-main responsibilities.
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .BACKFILL_HISTORICAL_ENROLLMENT_BRANCH,
    async (
      event,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "Unauthorized FINORA Control Center historical Branch backfill request.",
        );
      }

      /*
       * The trusted renderer predicate proves this invocation
       * originates from the dedicated Control Center main frame.
       *
       * Native dialogs must be parented by that exact owning
       * BrowserWindow. No renderer-supplied window/path is used.
       */
      const parentWindow =
        BrowserWindow.fromWebContents(
          event.sender,
        );

      if (
        !parentWindow ||
        parentWindow.isDestroyed() ||
        parentWindow.webContents !==
          event.sender
      ) {
        return failure(
          "FINORA Control Center historical Branch backfill requires the trusted owning Control Center window.",
        );
      }

      const backfill =
        await backfillFinoraControlCenterBranchFromHistoricalEnrollmentEvidence(
          parentWindow,
        );

      if (!backfill.success) {
        return failure(
          backfill.error,
        );
      }

      if (backfill.cancelled) {
        return success({
          cancelled:
            true as const,

          cancelledAt:
            backfill.cancelledAt,
        });
      }

      /*
       * Return only the minimal operator-facing summary.
       *
       * Do not expose:
       * - recipient public-key material
       * - verification signing-key metadata
       * - native filesystem paths
       * - raw Enrollment evidence
       *
       * The renderer can refresh the normal read-only Branch
       * Registry view after successful completion.
       */
      return success({
        cancelled:
          false as const,

        created:
          backfill.created,

        requestFileName:
          backfill.requestFileName,

        responseFileName:
          backfill.responseFileName,

        branchId:
          backfill.record.identity.branchId,

        businessCode:
          backfill.record.identity.businessCode,

        branchCode:
          backfill.record.identity.branchCode,
      });
    },
  );

  // ----------------------------------------------------------
  // BRANCH CERTIFICATION ROTATION REQUEST
  // ----------------------------------------------------------
  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .OPEN_BRANCH_CERTIFICATION_ROTATION_REQUEST,
    async (
      event,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Branch Certification Rotation Request access is restricted to the dedicated Control Center renderer.",
        );
      }

      const parentWindow =
        BrowserWindow.fromWebContents(
          event.sender,
        );

      if (
        !parentWindow ||
        parentWindow.isDestroyed()
      ) {
        return failure(
          "The FINORA Control Center window is unavailable for Branch Certification Rotation Request selection.",
        );
      }

      if (
        event.senderFrame !==
          parentWindow.webContents.mainFrame
      ) {
        return failure(
          "FINORA Branch Certification Rotation Request access is restricted to the dedicated Control Center main frame.",
        );
      }

      const openResult =
        await openVerifiedFinoraBranchCertificationRotationRequest(
          parentWindow,
        );

      if (
        !openResult.success
      ) {
        return failure(
          openResult.error,
        );
      }

      if (
        openResult.cancelled
      ) {
        return success({
          cancelled:
            true as const,
        });
      }

      const verifiedRequest =
        openResult.verifiedRequest;

      rememberFinoraVerifiedBranchCertificationRotationRequest(
        event.sender,
        verifiedRequest,
      );

      return success({
        cancelled:
          false as const,

        fileName:
          openResult.fileName,

        bytesRead:
          openResult.bytesRead,

        requestId:
          verifiedRequest.request.requestId,

        ownerId:
          verifiedRequest.request.ownerId,

        businessId:
          verifiedRequest.request.businessId,

        branchId:
          verifiedRequest.request.branchId,

        requestingInstallationId:
          verifiedRequest.request.requestingInstallationId,

        requestedAt:
          verifiedRequest.request.requestedAt,

        previousCertificationKeyId:
          verifiedRequest.request.previousCertificationKeyId,

        replacementCertificationKeyId:
          verifiedRequest.request.replacementCertificationPublicKey.keyId,
      });
    },
  );

  // ----------------------------------------------------------
  // BRANCH CERTIFICATION ROTATION
  //
  // Verified native possession evidence is consumed before
  // asynchronous issuance starts.
  //
  // Before export:
  //   cancellation/failure restores the verified request only
  //   if no newer request has replaced it.
  //
  // After export:
  //   request is permanently consumed even if Registry commit
  //   fails, because a signed authority now exists externally.
  // ----------------------------------------------------------
  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .ISSUE_AND_EXPORT_BRANCH_CERTIFICATION_ROTATION,
    async (
      event,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Branch Certification Rotation issuance is restricted to the dedicated Control Center renderer.",
        );
      }

      const parentWindow =
        BrowserWindow.fromWebContents(
          event.sender,
        );

      if (
        !parentWindow ||
        parentWindow.isDestroyed()
      ) {
        return failure(
          "The FINORA Control Center window is unavailable for Branch Certification Rotation issuance.",
        );
      }

      if (
        event.senderFrame !==
          parentWindow.webContents.mainFrame
      ) {
        return failure(
          "FINORA Branch Certification Rotation issuance is restricted to the dedicated Control Center main frame.",
        );
      }

      const verifiedRequest =
        takeFinoraVerifiedBranchCertificationRotationRequest(
          event.sender,
        );

      if (
        verifiedRequest ===
          undefined
      ) {
        return failure(
          "Open and cryptographically verify a Branch Certification Rotation Request before issuing its signed authority.",
        );
      }

      let authorityExported =
        false;

      try {
        const result =
          await issueExportAndCommitFinoraBranchCertificationRotation(
            parentWindow,
            verifiedRequest,
          );

        authorityExported =
          result.exported;

        if (
          !result.success
        ) {
          return failure(
            result.error,
          );
        }

        if (
          result.cancelled
        ) {
          return success({
            cancelled:
              true as const,
          });
        }

        return success({
          cancelled:
            false as const,

          fileName:
            result.fileName,

          bytesWritten:
            result.bytesWritten,

          packageId:
            result.packageId,

          requestId:
            result.requestId,

          sequence:
            result.sequence,

          registryUpdated:
            result.registryUpdated,
        });
      }
      finally {

        if (
          !authorityExported &&
          !event.sender.isDestroyed() &&
          getFinoraVerifiedBranchCertificationRotationRequest(
            event.sender,
          ) ===
            undefined
        ) {
          rememberFinoraVerifiedBranchCertificationRotationRequest(
            event.sender,
            verifiedRequest,
          );
        }
      }
    },
  );
  // ----------------------------------------------------------
  // INSTALLATION ENROLLMENT REQUEST
  // ----------------------------------------------------------
  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .OPEN_INSTALLATION_ENROLLMENT_REQUEST,
    async (
      event,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Installation Enrollment Request access is restricted to the dedicated Control Center renderer.",
        );
      }

      const parentWindow =
        BrowserWindow.fromWebContents(
          event.sender,
        );

      if (
        !parentWindow ||
        parentWindow.isDestroyed()
      ) {
        return failure(
          "The FINORA Control Center window is unavailable for Installation Enrollment Request selection.",
        );
      }

      if (
        event.senderFrame !==
          parentWindow.webContents.mainFrame
      ) {
        return failure(
          "FINORA Installation Enrollment Request access is restricted to the dedicated Control Center main frame.",
        );
      }

      const openResult =
        await openVerifiedFinoraInstallationEnrollmentRequest(
          parentWindow,
        );

      if (!openResult.success) {
        return failure(
          openResult.error,
        );
      }

      if (openResult.cancelled) {
        return success({
          cancelled:
            true as const,
        });
      }

      const enrollment =
        openResult.enrollment;

      rememberFinoraVerifiedInstallationEnrollment(
        event.sender,
        enrollment,
      );

      return success({
        cancelled:
          false as const,

        fileName:
          openResult.fileName,

        bytesRead:
          openResult.bytesRead,

        requestId:
          enrollment.requestId,

        requestedAt:
          enrollment.requestedAt,

        installationId:
          enrollment.target.installationId,

        bindingKeyId:
          enrollment.target.bindingKeyId,

        fingerprintAlgorithm:
          enrollment.target.fingerprintAlgorithm,

        publicKeyFingerprint:
          enrollment.target.publicKeyFingerprint,
      });
    },
  );

  // ----------------------------------------------------------
  // INSTALLATION ENROLLMENT RESPONSE
  //
  // Renderer authority is limited to the five operator
  // assignment strings validated above.
  //
  // Native installation identity / binding data comes only
  // from the previously verified main-process session.
  // ----------------------------------------------------------

  // ----------------------------------------------------------
  // WALLET RECHARGE REQUEST - OPEN + VERIFY
  //
  // The renderer supplies no filepath, branch identity, amount,
  // paymentReference, payment method, or payment source.
  //
  // Native file selection verifies the signed request against
  // the authoritative Branch Registry, then the exact verified
  // request is bound to this Control Center WebContents for a
  // later privileged Approve / Decline operation.
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .OPEN_WALLET_RECHARGE_REQUEST,
    async (
      event,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Wallet Recharge Request access is restricted to the dedicated Control Center renderer.",
        );
      }

      const parentWindow =
        BrowserWindow.fromWebContents(
          event.sender,
        );

      if (
        !parentWindow ||
        parentWindow.isDestroyed()
      ) {
        return failure(
          "The FINORA Control Center window is unavailable for Wallet Recharge Request selection.",
        );
      }

      if (
        event.senderFrame !==
          parentWindow.webContents.mainFrame
      ) {
        return failure(
          "FINORA Wallet Recharge Request access is restricted to the dedicated Control Center main frame.",
        );
      }

      const openResult =
        await openVerifiedFinoraWalletRechargeRequest(
          parentWindow,
        );

      if (!openResult.success) {
        return failure(
          openResult.error,
        );
      }

      if (openResult.cancelled) {
        return success({
          cancelled:
            true as const,
        });
      }

      const request =
        openResult.request;

      rememberFinoraVerifiedWalletRechargeRequest(
        event.sender,
        request,
      );

      rememberFinoraVerifiedWalletRechargeRequestFileEvidence(
        event.sender,
        {
          requestId:
            request.requestId,

          fileName:
            openResult.fileName,

          filePath:
            openResult.filePath,
        },
      );

      return success({
        cancelled:
          false as const,

        fileName:
          openResult.fileName,

        bytesRead:
          openResult.bytesRead,

        requestId:
          request.requestId,

        paymentReference:
          request.paymentReference,

        ownerId:
          request.target.ownerId,

        businessId:
          request.target.businessId,

        branchId:
          request.target.branchId,

        businessCode:
          request.target.businessCode,

        branchCode:
          request.target.branchCode,

        installationId:
          request.target.installationId,

        bindingKeyId:
          request.target.bindingKeyId,

        fingerprintAlgorithm:
          request.target.fingerprintAlgorithm,

        publicKeyFingerprint:
          request.target.publicKeyFingerprint,

        amountMinor:
          request.amountMinor,

        currency:
          request.currency,

        paymentMethod:
          request.paymentMethod,

        paymentSource:
          request.paymentSource,

        requestedAt:
          request.requestedAt,
      });
    },
  );

  // ----------------------------------------------------------
  // WALLET RECHARGE REQUEST - APPROVE + EXPORT DONE
  //
  // SECURITY:
  //
  // - Renderer supplies zero target / financial arguments.
  // - Exact verified request is atomically taken from the
  //   main-process WebContents session before async issuance.
  // - Existing approval service re-authorizes Branch Registry.
  // - Existing WALLET_RECHARGE + CONTROL_BUNDLE issuance paths
  //   own authoritative packageId / sequence / issuedAt.
  // - Native Save dialog receives only a deterministic
  //   filename convenience hint; filename is never authority.
  // - Successful export consumes the verified request.
  // - Cancel / failure restores it only when no newer verified
  //   request has replaced that WebContents session.
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .APPROVE_AND_EXPORT_WALLET_RECHARGE_REQUEST,
    async (
      event,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Wallet Recharge Request approval is restricted to the dedicated Control Center renderer.",
        );
      }

      const parentWindow =
        BrowserWindow.fromWebContents(
          event.sender,
        );

      if (
        !parentWindow ||
        parentWindow.isDestroyed()
      ) {
        return failure(
          "The FINORA Control Center window is unavailable for Wallet Recharge approval export.",
        );
      }

      if (
        event.senderFrame !==
          parentWindow.webContents.mainFrame
      ) {
        return failure(
          "FINORA Wallet Recharge Request approval is restricted to the dedicated Control Center main frame.",
        );
      }

      const verifiedRequest =
        takeFinoraVerifiedWalletRechargeRequest(
          event.sender,
        );

      if (!verifiedRequest) {
        return failure(
          "Import and verify a FINORA Wallet Recharge Request before approval.",
        );
      }

      let exportCompleted =
        false;

      try {

        const importEvidence =
          getFinoraVerifiedWalletRechargeRequestFileEvidence(
            event.sender,
          );

        if (
          !importEvidence ||
          importEvidence.requestId !==
            verifiedRequest.requestId
        ) {
          throw new Error(
            "Trusted FINORA Wallet Recharge Request import file evidence is unavailable for approval.",
          );
        }

        const signedBundle =
          await issueFinoraVerifiedWalletRechargeApprovalBundle(
            verifiedRequest,
          );

        const suggestedFileName =
          createFinoraWalletRechargeResultFileName(
            {
              businessCode:
                verifiedRequest.target.businessCode,

              branchCode:
                verifiedRequest.target.branchCode,

              paymentMethod:
                verifiedRequest.paymentMethod,

              amountMinor:
                verifiedRequest.amountMinor,

              requestId:
                verifiedRequest.requestId,
            },
            "DONE",
          );

        const exportResult =
          await exportFinoraControlBundleFile(
            parentWindow,
            signedBundle,
            suggestedFileName,
          );

        if (!exportResult.success) {
          return failure(
            exportResult.error,
          );
        }

        if (exportResult.cancelled) {
          return success({
            cancelled:
              true as const,
          });
        }

        await appendFinoraControlCenterWalletHistory({
          decision:
            "APPROVED",

          ownerId:
            verifiedRequest.target.ownerId,

          businessId:
            verifiedRequest.target.businessId,

          branchId:
            verifiedRequest.target.branchId,

          businessCode:
            verifiedRequest.target.businessCode,

          branchCode:
            verifiedRequest.target.branchCode,

          installationId:
            verifiedRequest.target.installationId,

          bindingKeyId:
            verifiedRequest.target.bindingKeyId,

          fingerprintAlgorithm:
            verifiedRequest.target.fingerprintAlgorithm,

          publicKeyFingerprint:
            verifiedRequest.target.publicKeyFingerprint,

          requestId:
            verifiedRequest.requestId,

          paymentReference:
            verifiedRequest.paymentReference,

          amountMinor:
            verifiedRequest.amountMinor,

          currency:
            verifiedRequest.currency,

          paymentMethod:
            verifiedRequest.paymentMethod,

          paymentSource:
            verifiedRequest.paymentSource,

          requestedAt:
            verifiedRequest.requestedAt,

          decisionAt:
            signedBundle.issuedAt,

          controlBundlePackageId:
            signedBundle.packageId,

          importedRequestFileName:
            importEvidence.fileName,

          importedRequestFilePath:
            importEvidence.filePath,

          exportedResultFileName:
            exportResult.fileName,

          exportedResultFilePath:
            exportResult.filePath,
        });

        clearFinoraVerifiedWalletRechargeRequestFileEvidence(
          event.sender,
          verifiedRequest.requestId,
        );

        exportCompleted =
          true;

        return success({
          cancelled:
            false as const,

          fileName:
            exportResult.fileName,

          bytesWritten:
            exportResult.bytesWritten,

          requestId:
            verifiedRequest.requestId,

          paymentReference:
            verifiedRequest.paymentReference,

          controlBundlePackageId:
            signedBundle.packageId,
        });

      } catch (error) {
        return failure(
          getErrorMessage(
            error,
          ),
        );

      } finally {
        if (
          !exportCompleted &&
          !event.sender.isDestroyed() &&
          !getFinoraVerifiedWalletRechargeRequest(
            event.sender,
          )
        ) {
          rememberFinoraVerifiedWalletRechargeRequest(
            event.sender,
            verifiedRequest,
          );
        }
      }
    },
  );

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .ISSUE_AND_EXPORT_INSTALLATION_ENROLLMENT_RESPONSE,
    async (
      event,
      assignment:
        unknown,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Installation Enrollment Response issuance is restricted to the dedicated Control Center renderer.",
        );
      }

      const parentWindow =
        BrowserWindow.fromWebContents(
          event.sender,
        );

      if (
        !parentWindow ||
        parentWindow.isDestroyed()
      ) {
        return failure(
          "The FINORA Control Center window is unavailable for Installation Enrollment Response export.",
        );
      }

      if (
        event.senderFrame !==
          parentWindow.webContents.mainFrame
      ) {
        return failure(
          "FINORA Installation Enrollment Response issuance is restricted to the dedicated Control Center main frame.",
        );
      }

      if (
        !isInstallationEnrollmentOperatorAssignment(
          assignment,
        )
      ) {
        return failure(
          "A valid FINORA Installation Enrollment operator assignment is required.",
        );
      }

      const verifiedEnrollment =
        takeFinoraVerifiedInstallationEnrollment(
          event.sender,
        );

      if (!verifiedEnrollment) {
        return failure(
          "Open and cryptographically verify an Installation Enrollment Request before issuing its Enrollment Response.",
        );
      }

      let responseExported =
        false;

      try {
        const signedResponse =
          await issueFinoraInstallationEnrollmentResponse({
            verifiedEnrollment,

            assignment,
          });

        const exportResult =
          await exportFinoraInstallationEnrollmentResponseFile(
            parentWindow,
            signedResponse,
          );

        if (!exportResult.success) {
          return failure(
            exportResult.error,
          );
        }

        if (exportResult.cancelled) {
          return success({
            cancelled:
              true as const,
          });
        }

        /*
         * A non-cancelled native export means the signed Enrollment
         * Response now exists outside Control Center.
         *
         * From this point forward the verified Enrollment Request
         * must never be restored merely because registry persistence
         * fails. Reissuing would create a second signed response for
         * an already-exported enrollment operation.
         */
        responseExported =
          true;

        const branchCertificationPublicKey =
          verifiedEnrollment.branchCertificationPublicKey;

        if (
          verifiedEnrollment.requestSchemaVersion !==
            2 ||
          branchCertificationPublicKey ===
            undefined
        ) {
          throw new Error(
            "The exported FINORA Enrollment Response came from a verified request without the required V2 Branch Certification authority. Repair/backfill is required; do not issue another response.",
          );
        }

        await registerFinoraControlCenterBranch({
          identity: {
            ownerId:
              assignment.ownerId,

            businessId:
              assignment.businessId,

            branchId:
              assignment.branchId,

            businessCode:
              assignment.businessCode,

            branchCode:
              assignment.branchCode,

            installation: {
              installationId:
                verifiedEnrollment.deviceBinding.installationId,

              bindingKeyId:
                verifiedEnrollment.deviceBinding.bindingKeyId,

              platform:
                verifiedEnrollment.deviceBinding.platform,

              algorithm:
                verifiedEnrollment.deviceBinding.algorithm,

              publicKeyFormat:
                verifiedEnrollment.deviceBinding.publicKeyFormat,

              publicKey:
                verifiedEnrollment.deviceBinding.publicKey,

              fingerprintAlgorithm:
                verifiedEnrollment.deviceBinding.fingerprintAlgorithm,

              publicKeyFingerprint:
                verifiedEnrollment.deviceBinding.publicKeyFingerprint,

              bindingCreatedAt:
                verifiedEnrollment.deviceBinding.createdAt,
            },
          },

          branchCertificationPublicKey: {
            ...branchCertificationPublicKey,
          },
        });

        return success({
          cancelled:
            false as const,

          fileName:
            exportResult.fileName,

          bytesWritten:
            exportResult.bytesWritten,

          responseId:
            exportResult.responseId,

          requestId:
            exportResult.requestId,

          installationId:
            exportResult.installationId,
        });

      } catch (error) {

        if (responseExported) {
          const registryError =
            error instanceof Error
              ? error.message
              : "Unknown Branch Registry persistence failure.";

          return failure(
            `The FINORA Installation Enrollment Response was exported successfully, but automatic Branch Registry registration failed. Do not issue another Enrollment Response for this request. Repair/backfill the Branch Registry from authentic enrollment evidence. Registry error: ${registryError}`,
          );
        }

        return failure(
          error instanceof Error
            ? error.message
            : "Unable to issue and export the FINORA Installation Enrollment Response.",
        );

      } finally {

        /*
         * The verified request is consumed permanently only
         * after a successful response export.
         *
         * On cancellation/failure, restore it only when no
         * newer verified request has already replaced it.
         */
        if (
          !responseExported &&
          !event.sender.isDestroyed() &&
          getFinoraVerifiedInstallationEnrollment(
            event.sender,
          ) ===
            undefined
        ) {
          rememberFinoraVerifiedInstallationEnrollment(
            event.sender,
            verifiedEnrollment,
          );
        }
      }
    },
  );

  // ----------------------------------------------------------
  // ----------------------------------------------------------
  // VERIFIED WALLET RECHARGE REQUEST
  //
  // Renderer supplies ZERO target / financial authority args.
  // The main-process verified Request session is consumed before
  // async issuance/export and restored only on cancel/failure
  // when no newer verified Request has replaced it.
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .DECLINE_AND_EXPORT_WALLET_RECHARGE_REQUEST,
    async (
      event,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Wallet Recharge decline is restricted to the dedicated Control Center renderer.",
        );
      }

      const parentWindow =
        BrowserWindow.fromWebContents(
          event.sender,
        );

      if (
        !parentWindow ||
        parentWindow.isDestroyed()
      ) {
        return failure(
          "The FINORA Control Center window is not available for Wallet Recharge decline export.",
        );
      }

      if (
        event.senderFrame !==
          parentWindow.webContents.mainFrame
      ) {
        return failure(
          "FINORA Wallet Recharge decline is restricted to the trusted Control Center main frame.",
        );
      }

      const verifiedRequest =
        takeFinoraVerifiedWalletRechargeRequest(
          event.sender,
        );

      if (!verifiedRequest) {
        return failure(
          "Import and cryptographically verify a FINORA Wallet Recharge Request before declining it.",
        );
      }

      let exportCompleted =
        false;

      try {

        const importEvidence =
          getFinoraVerifiedWalletRechargeRequestFileEvidence(
            event.sender,
          );

        if (
          !importEvidence ||
          importEvidence.requestId !==
            verifiedRequest.requestId
        ) {
          throw new Error(
            "Trusted FINORA Wallet Recharge Request import file evidence is unavailable for decline.",
          );
        }

        const signedBundle =
          await issueFinoraVerifiedWalletRechargeDeclineBundle(
            verifiedRequest,
          );

        const suggestedFileName =
          createFinoraWalletRechargeResultFileName(
            {
              businessCode:
                verifiedRequest.target.businessCode,

              branchCode:
                verifiedRequest.target.branchCode,

              paymentMethod:
                verifiedRequest.paymentMethod,

              amountMinor:
                verifiedRequest.amountMinor,

              requestId:
                verifiedRequest.requestId,
            },
            "NOT",
          );

        const exportResult =
          await exportFinoraControlBundleFile(
            parentWindow,
            signedBundle,
            suggestedFileName,
          );

        if (!exportResult.success) {
          return failure(
            exportResult.error ??
              "Unable to export the signed FINORA Wallet Recharge decline.",
          );
        }

        if (exportResult.cancelled) {
          return {
            success:
              true,

            data: {
              cancelled:
                true,
            },
          };
        }

        await appendFinoraControlCenterWalletHistory({
          decision:
            "DECLINED",

          ownerId:
            verifiedRequest.target.ownerId,

          businessId:
            verifiedRequest.target.businessId,

          branchId:
            verifiedRequest.target.branchId,

          businessCode:
            verifiedRequest.target.businessCode,

          branchCode:
            verifiedRequest.target.branchCode,

          installationId:
            verifiedRequest.target.installationId,

          bindingKeyId:
            verifiedRequest.target.bindingKeyId,

          fingerprintAlgorithm:
            verifiedRequest.target.fingerprintAlgorithm,

          publicKeyFingerprint:
            verifiedRequest.target.publicKeyFingerprint,

          requestId:
            verifiedRequest.requestId,

          paymentReference:
            verifiedRequest.paymentReference,

          amountMinor:
            verifiedRequest.amountMinor,

          currency:
            verifiedRequest.currency,

          paymentMethod:
            verifiedRequest.paymentMethod,

          paymentSource:
            verifiedRequest.paymentSource,

          requestedAt:
            verifiedRequest.requestedAt,

          decisionAt:
            signedBundle.issuedAt,

          controlBundlePackageId:
            signedBundle.packageId,

          importedRequestFileName:
            importEvidence.fileName,

          importedRequestFilePath:
            importEvidence.filePath,

          exportedResultFileName:
            exportResult.fileName,

          exportedResultFilePath:
            exportResult.filePath,
        });

        clearFinoraVerifiedWalletRechargeRequestFileEvidence(
          event.sender,
          verifiedRequest.requestId,
        );

        exportCompleted =
          true;

        return {
          success:
            true,

          data: {
            cancelled:
              false,

            fileName:
              exportResult.fileName,

            bytesWritten:
              exportResult.bytesWritten,

            requestId:
              verifiedRequest.requestId,

            paymentReference:
              verifiedRequest.paymentReference,

            controlBundlePackageId:
              signedBundle.packageId,
          },
        };

      } catch (error) {

        return failure(
          error instanceof Error
            ? error.message
            : "Unable to decline and export the FINORA Wallet Recharge Request.",
        );

      } finally {

        if (
          !exportCompleted &&
          !event.sender.isDestroyed() &&
          getFinoraVerifiedWalletRechargeRequest(
            event.sender,
          ) ===
            undefined
        ) {
          rememberFinoraVerifiedWalletRechargeRequest(
            event.sender,
            verifiedRequest,
          );
        }
      }
    },
  );

  // ----------------------------------------------------------  // BRANCH ACTIVATION
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.ISSUE_BRANCH_ACTIVATION,
    async (
      event,
      request:
        unknown,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Branch Activation issuance is restricted to the dedicated Control Center renderer.",
        );
      }

      if (
        !isBaseIssuanceRequest(
          request,
        )
      ) {
        return failure(
          "A valid FINORA Branch Activation issuance request is required.",
        );
      }

      const authorizedRequest =
        request as
          IssueFinoraBranchActivationRequest;

      return executePrivileged(
        async () => {
          await authorizeFinoraControlCenterRegistryBoundIssuanceTarget(
            authorizedRequest.target,
          );

          return issueFinoraBranchActivationPackage(
            authorizedRequest,
          );
        },
      );
    },
  );

  // ----------------------------------------------------------
  // BRANCH ACCESS
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.ISSUE_BRANCH_ACCESS,
    async (
      event,
      request:
        unknown,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Branch Access issuance is restricted to the dedicated Control Center renderer.",
        );
      }

      if (
        !isBaseIssuanceRequest(
          request,
        )
      ) {
        return failure(
          "A valid FINORA Branch Access issuance request is required.",
        );
      }

      const authorizedRequest =
        request as
          IssueFinoraBranchAccessRequest;

      return executePrivileged(
        async () => {
          await authorizeFinoraControlCenterRegistryBoundIssuanceTarget(
            authorizedRequest.target,
          );

          const signedPackage =
            await issueFinoraBranchAccessPackage(
              authorizedRequest,
            );

          const signedPayload =
            signedPackage.payload as
              Record<string, unknown>;

          const rawAccessGrant =
            signedPayload.accessGrant;

          if (
            rawAccessGrant !== undefined &&
            typeof rawAccessGrant === "object" &&
            rawAccessGrant !== null &&
            !Array.isArray(
              rawAccessGrant,
            )
          ) {
            const accessGrant =
              rawAccessGrant as {
                grantId: string;
                userId: string;
                accessType:
                  | "REGISTERED"
                  | "DEMO";
                administrativeStatus:
                  | "ACTIVE"
                  | "SUSPENDED"
                  | "REVOKED";
                storageMode:
                  | "LOCAL"
                  | "USB";
                deviceAccessPolicy?: "PORTABLE_USB";
                validity: {
                  validFrom: string;
                  validUntil: string;
                };
                createdAt: string;
              };

            await updateFinoraControlCenterBranchAccessSummary({
              ownerId:
                authorizedRequest.target.ownerId,

              businessId:
                authorizedRequest.target.businessId,

              branchId:
                authorizedRequest.target.branchId,

              access: {
                grantId:
                  accessGrant.grantId,

                userId:
                  accessGrant.userId,

                grantCreatedAt:
                  accessGrant.createdAt,

                accessType:
                  accessGrant.accessType,

                administrativeStatus:
                  accessGrant.administrativeStatus,

                storageMode:
                  accessGrant.storageMode,
                ...(
                  accessGrant.deviceAccessPolicy === undefined
                    ? {}
                    : { deviceAccessPolicy: accessGrant.deviceAccessPolicy }
                ),

                validFrom:
                  accessGrant.validity.validFrom,

                validUntil:
                  accessGrant.validity.validUntil,

                sourcePackageId:
                  signedPackage.packageId,
              },
            });
          }

          return signedPackage;
        },
      );
    },
  );
  // ----------------------------------------------------------
  // BRANCH3 TEMPORARY FIRST-LOGIN CREDENTIAL
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .ISSUE_TEMPORARY_CREDENTIAL,
    async (
      event,
      request:
        unknown,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA temporary credential provisioning is restricted to the dedicated Control Center renderer.",
        );
      }

      if (
        !request ||
        typeof request !==
          "object" ||
        Array.isArray(request)
      ) {
        return failure(
          "A valid temporary credential provisioning request is required.",
        );
      }

      const candidate =
        request as Record<
          string,
          unknown
        >;

      if (
        candidate.credentialLifecycle !==
          "TEMPORARY_FIRST_LOGIN"
      ) {
        return failure(
          "Temporary credentials are restricted to TEMPORARY_FIRST_LOGIN.",
        );
      }

      const requiredFields = [
        "installationId",
        "bindingKeyId",
        "fingerprintAlgorithm",
        "publicKeyFingerprint",
        "credentialAuthorizationId",
        "credentialUserId",
        "credentialUsername",
        "credentialFullName",
        "credentialRole",
        "storageMode",
        "dataContext",
        "deviceAccessPolicy",
      ];

      for (
        const field of requiredFields
      ) {
        const value =
          candidate[field];

        if (
          typeof value !==
            "string" ||
          value.trim().length ===
            0
        ) {
          return failure(
            `Temporary credential provisioning field is missing: ${field}.`,
          );
        }
      }

      if (
        candidate.fingerprintAlgorithm !==
          "SHA-256"
      ) {
        return failure(
          "Unsupported recipient fingerprint algorithm.",
        );
      }

      if (
        candidate.storageMode !==
          "PORTABLE_USB"
      ) {
        return failure(
          "Temporary first-login provisioning requires PORTABLE_USB.",
        );
      }

      if (
        candidate.dataContext !==
          "REAL"
      ) {
        return failure(
          "Temporary first-login provisioning is restricted to REAL owner provisioning.",
        );
      }

      if (
        candidate.deviceAccessPolicy !==
          "PORTABLE_USB"
      ) {
        return failure(
          "Temporary first-login provisioning requires PORTABLE_USB device access.",
        );
      }

      try {

        const {
          provisionFinoraTemporaryFirstLoginCredential,
        } =
          await import(
            "./finoraBranchTemporaryCredentialProvisioner.js"
          );



        const provisioningRequest =
          candidate as unknown as
            Parameters<
              typeof provisionFinoraTemporaryFirstLoginCredential
            >[0];

        const result =
          await provisionFinoraTemporaryFirstLoginCredential(
            provisioningRequest,
          );

        if (
          !result ||
          typeof result !==
            "object"
        ) {
          return failure(
            "Temporary credential provisioning returned an invalid result.",
          );
        }

        if (
          result.credentialChangeRequired !==
            true ||
          result.credentialLifecycle !==
            "TEMPORARY_FIRST_LOGIN" ||
          typeof result.password !==
            "string" ||
          typeof result.securityCode !==
            "string"
        ) {
          return failure(
            "Temporary credential provisioning returned an invalid lifecycle result.",
          );
        }

        return {
          success:
            true,

          data: {
            temporaryPassword:
              result.password,

            temporarySecurityCode:
              result.securityCode,

            credentialChangeRequired:
              true,

            credentialLifecycle:
              "TEMPORARY_FIRST_LOGIN",
          },
        };

      } catch (error) {

        return failure(
          error instanceof Error
            ? error.message
            : "Unable to provision temporary FINORA credentials.",
        );

      }
    },
  );

  // ----------------------------------------------------------
  // BRANCH DEVICE REVOCATION
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.ISSUE_BRANCH_DEVICE_REVOCATION,
    async (
      event,
      request:
        unknown,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Branch Device Revocation issuance is restricted to the dedicated Control Center renderer.",
        );
      }

      if (
        !isBaseIssuanceRequest(
          request,
        )
      ) {
        return failure(
          "A valid FINORA Branch Device Revocation issuance request is required.",
        );
      }

      const authorizedRequest =
        request as
          IssueFinoraBranchDeviceRevocationRequest;

      return executePrivileged(
        async () => {
          await authorizeFinoraControlCenterRegistryBoundIssuanceTarget(
            authorizedRequest.target,
          );

          return issueFinoraBranchDeviceRevocationPackage(
            authorizedRequest,
          );
        },
      );
    },
  );

  // ----------------------------------------------------------
  // STORAGE ENTITLEMENT
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.ISSUE_STORAGE_ENTITLEMENT,
    async (
      event,
      request:
        unknown,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Storage Entitlement issuance is restricted to the dedicated Control Center renderer.",
        );
      }

      if (
        !isBaseIssuanceRequest(
          request,
        )
      ) {
        return failure(
          "A valid FINORA Storage Entitlement issuance request is required.",
        );
      }

      const authorizedRequest =
        request as
          IssueFinoraStorageEntitlementRequest;

      return executePrivileged(
        async () => {
          await authorizeFinoraControlCenterRegistryBoundIssuanceTarget(
            authorizedRequest.target,
          );

          return issueFinoraStorageEntitlementPackage(
            authorizedRequest,
          );
        },
      );
    },
  );

  // ----------------------------------------------------------
  // PORTABLE STORAGE ENTITLEMENT
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.ISSUE_PORTABLE_STORAGE_ENTITLEMENT,
    async (
      event,
      request:
        unknown,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Portable Storage Entitlement issuance is restricted to the dedicated Control Center renderer.",
        );
      }

      if (
        !isBaseIssuanceRequest(
          request,
        )
      ) {
        return failure(
          "A valid FINORA Portable Storage Entitlement issuance request is required.",
        );
      }

      const authorizedRequest =
        request as
          IssueFinoraStorageEntitlementRequest;

      return executePrivileged(
        async () => {
          await authorizeFinoraControlCenterRegistryBoundIssuanceTarget(
            authorizedRequest.target,
          );

          return issueFinoraPortableStorageEntitlementPackage(
            authorizedRequest,
          );
        },
      );
    },
  );

  // ----------------------------------------------------------
  // BUSINESS PROFILE
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.ISSUE_BUSINESS_PROFILE,
    async (
      event,
      request:
        unknown,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Business Profile issuance is restricted to the dedicated Control Center renderer.",
        );
      }

      if (
        !isBaseIssuanceRequest(
          request,
        )
      ) {
        return failure(
          "A valid FINORA Business Profile issuance request is required.",
        );
      }

      const authorizedRequest =
        request as
          IssueFinoraBusinessProfileRequest;

      return executePrivileged(
        async () => {
          await authorizeFinoraControlCenterRegistryBoundIssuanceTarget(
            authorizedRequest.target,
          );

          return issueFinoraBusinessProfilePackage(
            authorizedRequest,
          );
        },
      );
    },
  );

  // ----------------------------------------------------------
  // PRICING POLICY
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.ISSUE_PRICING_POLICY,
    async (
      event,
      request:
        unknown,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Pricing Policy issuance is restricted to the dedicated Control Center renderer.",
        );
      }

      if (
        !isBaseIssuanceRequest(
          request,
        )
      ) {
        return failure(
          "A valid FINORA Pricing Policy issuance request is required.",
        );
      }

      const authorizedRequest =
        request as
          IssueFinoraPricingPolicyRequest;

      return executePrivileged(
        async () => {
          await authorizeFinoraControlCenterRegistryBoundIssuanceTarget(
            authorizedRequest.target,
          );

          return issueFinoraPricingPolicyPackage(
            authorizedRequest,
          );
        },
      );
    },
  );

  // ----------------------------------------------------------
  // WALLET RECHARGE
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS.ISSUE_WALLET_RECHARGE,
    async (
      event,
      request:
        unknown,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Wallet Recharge issuance is restricted to the dedicated Control Center renderer.",
        );
      }

      if (
        !isBaseIssuanceRequest(
          request,
        )
      ) {
        return failure(
          "A valid FINORA Wallet Recharge issuance request is required.",
        );
      }

      const authorizedRequest =
        request as
          IssueFinoraWalletRechargeRequest;

      return executePrivileged(
        async () => {
          await authorizeFinoraControlCenterRegistryBoundIssuanceTarget(
            authorizedRequest.target,
          );

          return issueFinoraWalletRechargePackage(
            authorizedRequest,
          );
        },
      );
    },
  );

  // ----------------------------------------------------------
  // CONTROL BUNDLE
  //
  // The renderer supplies only the issuance draft.
  //
  // Main process:
  // 1. verifies the exact privileged Control Center mainFrame,
  // 2. resolves that sender's BrowserWindow,
  // 3. reserves/signs the CONTROL_BUNDLE,
  // 4. opens the native Save dialog,
  // 5. writes the signed .finora file.
  //
  // Save cancellation may consume a reserved issuance sequence.
  // Issuance-ledger gaps are permitted by the current contract.
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .ISSUE_AND_EXPORT_CONTROL_BUNDLE,
    async (
      event,
      request:
        unknown,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Control Bundle export is restricted to the dedicated Control Center renderer.",
        );
      }

      if (
        !isControlBundleIssuanceRequest(
          request,
        )
      ) {
        return failure(
          "A valid FINORA Control Bundle issuance request is required.",
        );
      }

      const parentWindow =
        BrowserWindow.fromWebContents(
          event.sender,
        );

      if (
        !parentWindow ||
        parentWindow.isDestroyed()
      ) {
        return failure(
          "The FINORA Control Center window is not available for bundle export.",
        );
      }

      return executePrivileged(
        async () => {

          const signedBundle =
            await issueFinoraControlBundlePackage(
              request as
                IssueFinoraControlBundleRequest,
            );

          const exportResult =
            await exportFinoraControlBundleFile(
              parentWindow,
              signedBundle,
            );

          if (!exportResult.success) {
            throw new Error(
              exportResult.error,
            );
          }

          return exportResult;
        },
      );
    },
  );

  // ----------------------------------------------------------
  // ADMIN AUTHORITY RECOVERY
  //
  // Security Code is a one-shot main-process input only.
  // No filesystem path or private signing material is returned.
  // ----------------------------------------------------------

  // ----------------------------------------------------------
  // PORTABLE STATE WINDOWS EXPORT
  //
  // Native Save dialog owns targetPath.
  // Renderer supplies Transfer Code only.
  // Service targetPath is deliberately stripped from response.
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .EXPORT_PORTABLE_STATE,
    async (
      event,
      request:
        unknown,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {

        return failure(
          "FINORA Portable State export is restricted to the dedicated Control Center renderer.",
        );
      }


      const parentWindow =
        BrowserWindow.fromWebContents(
          event.sender,
        );


      if (
        !parentWindow ||
        parentWindow.isDestroyed() ||
        parentWindow.webContents !==
          event.sender ||
        event.senderFrame !==
          parentWindow.webContents.mainFrame
      ) {

        return failure(
          "FINORA Portable State export is restricted to the dedicated Control Center main frame.",
        );
      }


      if (
        !isRecord(
          request,
        )
      ) {

        return failure(
          "A valid FINORA Portable State export request is required.",
        );
      }


      const requestKeys =
        Object.keys(
          request,
        ).sort();


      if (
        requestKeys.length !==
          1 ||
        requestKeys[0] !==
          "transferCode"
      ) {

        return failure(
          "FINORA Portable State export request contains unsupported fields.",
        );
      }


      const transferCode =
        request.transferCode;


      if (
        typeof transferCode !==
          "string"
      ) {

        return failure(
          "A valid FINORA Portable State Transfer Code is required.",
        );
      }


      const transferCodeLength =
        Array.from(
          transferCode,
        ).length;


      if (
        transferCodeLength <
          12 ||
        transferCodeLength >
          128 ||
        transferCode.trim() !==
          transferCode ||
        /[\u0000-\u001F\u007F]/u.test(
          transferCode,
        )
      ) {

        return failure(
          "A valid FINORA Portable State Transfer Code is required.",
        );
      }


      return executePrivileged(
        async () => {

          const now =
            new Date();


          const two =
            (
              value:
                number,
            ) =>
              String(
                value,
              ).padStart(
                2,
                "0",
              );


          const stamp =
            two(
              now.getDate(),
            ) +
            "-" +
            two(
              now.getMonth() +
                1,
            ) +
            "-" +
            String(
              now.getFullYear(),
            ) +
            "_" +
            two(
              now.getHours(),
            ) +
            "-" +
            two(
              now.getMinutes(),
            );


          const selection =
            await dialog.showSaveDialog(
              parentWindow,
              {
                title:
                  "Export FINORA Portable State",

                defaultPath:
                  `FINORA_Developer_Laptop_to_Android_${stamp}.finora`,

                buttonLabel:
                  "Export .finora",

                filters: [
                  {
                    name:
                      "FINORA Portable State",

                    extensions: [
                      "finora",
                    ],
                  },
                ],

                properties: [
                  "showOverwriteConfirmation",
                  "createDirectory",
                ],
              },
            );


          if (
            selection.canceled ||
            !selection.filePath
          ) {

            return {
              status:
                "CANCELLED" as const,
            };
          }


          let targetPath =
            selection.filePath;


          if (
            !targetPath
              .toLowerCase()
              .endsWith(
                ".finora",
              )
          ) {

            targetPath +=
              ".finora";
          }


          const exported =
            await exportFinoraControlCenterPortableStateToPath({
              targetPath,
              transferCode,
            });


          return {
            status:
              exported.status,

            bytes:
              exported.bytes,

            stateGeneration:
              exported.stateGeneration,

            payloadSha256:
              exported.payloadSha256,

            parentPayloadSha256:
              exported.parentPayloadSha256,

            transferBundleSha256:
              exported.transferBundleSha256,
          };
        },
      );
    },
  );

  // ----------------------------------------------------------
  // PORTABLE STATE WINDOWS IMPORT
  //
  // Native Open dialog owns sourcePath.
  // Renderer supplies Transfer Code only.
  // Verified lineage is adopted before operational history merge.
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .IMPORT_PORTABLE_STATE,
    async (
      event,
      request:
        unknown,
    ) => {

      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Portable State import is restricted to the dedicated Control Center renderer.",
        );
      }


      const parentWindow =
        BrowserWindow.fromWebContents(
          event.sender,
        );


      if (
        !parentWindow ||
        parentWindow.isDestroyed() ||
        parentWindow.webContents !==
          event.sender ||
        event.senderFrame !==
          parentWindow.webContents.mainFrame
      ) {
        return failure(
          "FINORA Portable State import is restricted to the dedicated Control Center main frame.",
        );
      }


      if (!isRecord(request)) {
        return failure(
          "A valid FINORA Portable State import request is required.",
        );
      }


      const requestKeys =
        Object.keys(
          request,
        ).sort();


      if (
        requestKeys.length !==
          1 ||
        requestKeys[0] !==
          "transferCode"
      ) {
        return failure(
          "FINORA Portable State import request contains unsupported fields.",
        );
      }


      const transferCode =
        request.transferCode;


      if (
        typeof transferCode !==
          "string"
      ) {
        return failure(
          "A valid FINORA Portable State Transfer Code is required.",
        );
      }


      const transferCodeLength =
        Array.from(
          transferCode,
        ).length;


      if (
        transferCodeLength <
          12 ||
        transferCodeLength >
          128 ||
        transferCode.trim() !==
          transferCode ||
        /[\u0000-\u001F\u007F]/u.test(
          transferCode,
        )
      ) {
        return failure(
          "A valid FINORA Portable State Transfer Code is required.",
        );
      }


      return executePrivileged(
        async () => {

          const selection =
            await dialog.showOpenDialog(
              parentWindow,
              {
                title:
                  "Import FINORA Portable State",

                buttonLabel:
                  "Import .finora",

                filters: [
                  {
                    name:
                      "FINORA Portable State",

                    extensions: [
                      "finora",
                    ],
                  },
                ],

                properties: [
                  "openFile",
                ],
              },
            );


          if (
            selection.canceled ||
            selection.filePaths.length !==
              1
          ) {
            return {
              status:
                "CANCELLED" as const,
            };
          }


          const serializedTransfer =
            await readFile(
              selection.filePaths[0],
              "utf8",
            );


          const transferBundle =
            parseFinoraControlCenterPortableStateTransferBundleV1(
              serializedTransfer,
            );


          const serializedEnvelope =
            await decryptFinoraControlCenterPortableStateTransferBundleV1(
              transferBundle,
              transferCode,
            );


          let parsedEnvelope:
            unknown;

          try {
            parsedEnvelope =
              JSON.parse(
                serializedEnvelope,
              );
          } catch {
            throw new Error(
              "FINORA Portable State decrypted envelope contains invalid JSON.",
            );
          }


          if (
            typeof parsedEnvelope !==
              "object" ||
            parsedEnvelope ===
              null ||
            Array.isArray(
              parsedEnvelope,
            )
          ) {
            throw new Error(
              "FINORA Portable State envelope is invalid.",
            );
          }


          const envelope =
            parsedEnvelope as
              FinoraControlCenterPortableStateEnvelope;


          if (
            envelope.format !==
              FINORA_CONTROL_CENTER_PORTABLE_STATE_FORMAT ||
            envelope.schemaVersion !==
              FINORA_CONTROL_CENTER_PORTABLE_STATE_SCHEMA_VERSION ||
            envelope.payload?.format !==
              FINORA_CONTROL_CENTER_PORTABLE_STATE_FORMAT ||
            envelope.payload?.schemaVersion !==
              FINORA_CONTROL_CENTER_PORTABLE_STATE_SCHEMA_VERSION
          ) {
            throw new Error(
              "FINORA Portable State envelope format or schemaVersion is invalid.",
            );
          }


          const canonicalPayload =
            canonicalizeFinoraControlCenterValue(
              envelope.payload,
            );


          const expectedPayloadSha256 =
            createFinoraControlCenterSha256(
              canonicalPayload,
            );


          if (
            envelope.payloadSha256 !==
              expectedPayloadSha256
          ) {
            throw new Error(
              "FINORA Portable State envelope payload digest is invalid.",
            );
          }


          const identity =
            await getFinoraControlCenterPublicIdentity();


          if (
            envelope.payload.issuerId !==
              identity.issuerId ||
            envelope.payload.signingKeyId !==
              identity.signingKeyId
          ) {
            throw new Error(
              "FINORA Portable State envelope does not match the current signing authority.",
            );
          }


          const signatureValid =
            verifyFinoraControlCenterCanonicalSignature(
              canonicalPayload,
              envelope.signatureBase64,
              identity.publicKeySpkiDerBase64,
            );


          if (!signatureValid) {
            throw new Error(
              "FINORA Portable State envelope signature is invalid.",
            );
          }


          const adoption =
            await adoptFinoraControlCenterPortableStateImportedHead({
              issuerId:
                envelope.payload.issuerId,

              generation:
                envelope.payload.stateGeneration,

              payloadSha256:
                envelope.payloadSha256,

              parentPayloadSha256:
                envelope.payload.parentPayloadSha256,
            });


          await advanceFinoraControlCenterPortableStateGenerationFloor(
            envelope.payload.issuerId,
            envelope.payload.stateGeneration,
          );


          await mergeFinoraControlCenterWalletHistory(
            envelope.payload.walletHistory.records,
          );


          return {
            status:
              adoption.status,

            stateGeneration:
              envelope.payload.stateGeneration,

            payloadSha256:
              envelope.payloadSha256,

            parentPayloadSha256:
              envelope.payload.parentPayloadSha256,
          };
        },
      );
    },
  );


  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .EXPORT_ADMIN_AUTHORITY_RECOVERY,
    async (
      event,
      securityCode:
        unknown,
    ) => {
      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Admin Authority Recovery export is restricted to the dedicated Control Center renderer.",
        );
      }

      const parentWindow =
        BrowserWindow.fromWebContents(
          event.sender,
        );

      if (
        !parentWindow ||
        parentWindow.isDestroyed() ||
        parentWindow.webContents !==
          event.sender ||
        event.senderFrame !==
          parentWindow.webContents.mainFrame
      ) {
        return failure(
          "FINORA Admin Authority Recovery export is restricted to the dedicated Control Center main frame.",
        );
      }

      if (
        !isFinoraControlCenterAdminSecurityCodeInput(
          securityCode,
        )
      ) {
        return failure(
          "A valid FINORA Control Center Admin Security Code is required.",
        );
      }

      return executePrivileged(
        () =>
          exportFinoraControlCenterAdminAuthorityRecovery(
            securityCode,
          ),
      );
    },
  );

  // ----------------------------------------------------------
  // ADMIN AUTHORITY RECOVERY
  //
  // Native file selection happens inside privileged transport.
  // Renderer supplies no path and no file bytes.
  // ----------------------------------------------------------

  registerFinoraDeveloperProtectedControlCenterHandler(
    FINORA_CONTROL_CENTER_IPC_CHANNELS
      .IMPORT_AND_RECOVER_ADMIN_AUTHORITY,
    async (
      event,
      securityCode:
        unknown,
    ) => {
      if (
        !isTrustedFinoraControlCenterRenderer(
          event.senderFrame,
        )
      ) {
        return failure(
          "FINORA Admin Authority Recovery import is restricted to the dedicated Control Center renderer.",
        );
      }

      const parentWindow =
        BrowserWindow.fromWebContents(
          event.sender,
        );

      if (
        !parentWindow ||
        parentWindow.isDestroyed() ||
        parentWindow.webContents !==
          event.sender ||
        event.senderFrame !==
          parentWindow.webContents.mainFrame
      ) {
        return failure(
          "FINORA Admin Authority Recovery import is restricted to the dedicated Control Center main frame.",
        );
      }

      if (
        !isFinoraControlCenterAdminSecurityCodeInput(
          securityCode,
        )
      ) {
        return failure(
          "A valid FINORA Control Center Admin Security Code is required.",
        );
      }

      return executePrivileged(
        () =>
          importAndRecoverFinoraControlCenterAdminAuthority(
            securityCode,
          ),
      );
    },
  );
}

// ============================================================
// END
// ============================================================
