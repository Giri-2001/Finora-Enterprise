import type {
  FinoraServerDirectoryPage,
  FinoraServerDirectoryQuery,
} from "./finoraServerBranchDirectoryClient.js";
// ============================================================
// FINORA ENTERPRISE OS
//
// CONTROL CENTER
// DEDICATED PRIVILEGED PRELOAD
//
// RESPONSIBILITY:
//
// - Expose the narrow Control Center renderer bridge
// - Read safe public signing trust identity
// - Invoke purpose-specific issuance IPC operations
//
// SECURITY:
//
// - Dedicated Control Center BrowserWindow preload only.
// - No generic signer.
// - No private-key material.
// - No signing-key vault.
// - No filesystem API.
// - No packageId / sequence / root issuedAt authority.
// - No operational FINORA renderer bridge reuse.
// ============================================================

import {
  contextBridge,
  ipcRenderer,
} from "electron";
import type {
  resolveFinoraDeveloperControlCenterBootstrapState,
} from "./finoraDeveloperControlCenterBootstrapAuthority.js";

import type {
  readFinoraDeveloperControlCenterSecuritySessionState,
  unlockFinoraDeveloperControlCenter,
} from "./finoraDeveloperControlCenterSecurityAuthority.js";

import type {
  FinoraDeveloperSecurityCodeRecoveryEnrollmentResult,
} from "./finoraDeveloperControlCenterSecurityCodeRecoveryEnrollmentAuthority.js";

import type {
  FinoraControlCenterBranchRegistry,
} from "./finoraControlCenterBranchRegistry.types.js";

// ============================================================
// IPC CHANNELS
//
// Duplicated intentionally instead of importing the main-process
// IPC module. The preload must not load main-process handler code.
// ============================================================

const CONTROL_CENTER_CHANNELS = {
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
  // FINORA_C8U2_FOUR_PLAN_GET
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
// RESULT CONTRACT
// ============================================================

interface FinoraControlCenterResultSuccess<T> {
  success:
    true;

  data:
    T;
}

interface FinoraControlCenterResultFailure {
  success:
    false;

  error:
    string;
}

type FinoraControlCenterResult<T> =
  | FinoraControlCenterResultSuccess<T>
  | FinoraControlCenterResultFailure;

// ============================================================
// BRANCH REGISTRY VIEW
// ============================================================

export type FinoraControlCenterBranchRegistryView =
  FinoraControlCenterBranchRegistry;


// ============================================================
// HISTORICAL BRANCH BACKFILL VIEW
//
// This is intentionally an operator-facing summary only.
// No raw Enrollment evidence, filesystem path, recipient public
// key, binding fingerprint, or Control Center signing-key
// verification metadata crosses into the renderer.
// ============================================================

export type FinoraControlCenterHistoricalBranchBackfillView =
  | {
      cancelled:
        true;

      cancelledAt:
        "REQUEST" | "RESPONSE";
    }
  | {
      cancelled:
        false;

      created:
        boolean;

      requestFileName:
        string;

      responseFileName:
        string;

      branchId:
        string;

      businessCode:
        string;

      branchCode:
        string;
    };// ============================================================
// TRUST RECORD
// ============================================================

export interface FinoraControlCenterTrustRecordView {
  issuerId:
    string;

  signingKeyId:
    string;

  algorithm:
    "ECDSA_P256_SHA256";

  format:
    "SPKI_DER_BASE64";

  publicKey:
    string;

  fingerprintAlgorithm:
    "SHA-256";

  publicKeyFingerprint:
    string;

  status:
    "ACTIVE";

  validFrom:
    string;

  createdAt:
    string;

  schemaVersion:
    1;
}

// ============================================================
// ISSUANCE REQUEST
// ============================================================

export interface FinoraControlCenterIssuanceTarget {
  ownerId:
    string;

  businessId:
    string;

  branchId:
    string;

  installationId:
    string;

  bindingKeyId:
    string;

  fingerprintAlgorithm:
    "SHA-256";

  publicKeyFingerprint:
    string;
}

export interface FinoraControlCenterIssuanceRequest {
  target:
    FinoraControlCenterIssuanceTarget;

  payload:
    Record<string, unknown>;

  packageValidity?:
    Record<string, unknown>;
}

export type FinoraControlCenterSignedPackageView =
  Record<string, unknown>;

export interface FinoraControlCenterBundleIssuanceRequest {
  target:
    FinoraControlCenterIssuanceTarget;

  payload:
    Record<string, unknown>;
}

export type FinoraControlBundleExportView =
  | {
      cancelled:
        true;
    }
  | {
      cancelled:
        false;

      fileName:
        string;

      bytesWritten:
        number;
    };

// ============================================================
// VERIFIED INSTALLATION ENROLLMENT VIEW
// ============================================================

export type FinoraControlCenterBranchCertificationRotationOpenView =
  | {
      cancelled:
        true;
    }
  | {
      cancelled:
        false;

      fileName:
        string;

      bytesRead:
        number;

      requestId:
        string;

      ownerId:
        string;

      businessId:
        string;

      branchId:
        string;

      requestingInstallationId:
        string;

      requestedAt:
        string;

      previousCertificationKeyId:
        string;

      replacementCertificationKeyId:
        string;
    };

export type FinoraControlCenterBranchCertificationRotationExportView =
  | {
      cancelled:
        true;
    }
  | {
      cancelled:
        false;

      fileName:
        string;

      bytesWritten:
        number;

      packageId:
        string;

      requestId:
        string;

      sequence:
        number;

      registryUpdated:
        boolean;
    };
export type FinoraControlCenterEnrollmentOpenView =
  | {
      cancelled:
        true;
    }
  | {
      cancelled:
        false;

      fileName:
        string;

      bytesRead:
        number;

      requestId:
        string;

      requestedAt:
        string;

      installationId:
        string;

      bindingKeyId:
        string;

      fingerprintAlgorithm:
        "SHA-256";

      publicKeyFingerprint:
        string;
    };

// ============================================================
// VERIFIED WALLET RECHARGE REQUEST VIEW
// ============================================================

export type FinoraControlCenterWalletRechargeRequestOpenView =
  | {
      cancelled:
        true;
    }
  | {
      cancelled:
        false;

      fileName:
        string;

      bytesRead:
        number;

      requestId:
        string;

      paymentReference:
        string;

      ownerId:
        string;

      businessId:
        string;

      branchId:
        string;

      businessCode:
        string;

      branchCode:
        string;

      installationId:
        string;

      bindingKeyId:
        string;

      fingerprintAlgorithm:
        "SHA-256";

      publicKeyFingerprint:
        string;

      amountMinor:
        number;

      currency:
        "INR";

      paymentMethod:
        string;

      paymentSource:
        string;

      requestedAt:
        string;
    };

// ============================================================
// INSTALLATION ENROLLMENT RESPONSE OPERATOR ASSIGNMENT
// ============================================================

// ============================================================
// WALLET RECHARGE REQUEST APPROVAL EXPORT VIEW
// ============================================================

export type FinoraControlCenterWalletRechargeRequestApprovalExportView =
  | {
      cancelled:
        true;
    }
  | {
      cancelled:
        false;

      fileName:
        string;

      bytesWritten:
        number;

      requestId:
        string;

      paymentReference:
        string;

      controlBundlePackageId:
        string;
    };

export interface FinoraControlCenterEnrollmentOperatorAssignment {
  ownerId:
    string;

  businessId:
    string;

  branchId:
    string;

  businessCode:
    string;

  branchCode:
    string;
}

export type FinoraControlCenterEnrollmentResponseExportView =
  | {
      cancelled:
        true;
    }
  | {
      cancelled:
        false;

      fileName:
        string;

      bytesWritten:
        number;

      responseId:
        string;

      requestId:
        string;

      installationId:
        string;
    };

// ============================================================
// BRIDGE CONTRACT
// ============================================================

export type FinoraControlCenterAdminAuthorityRecoveryExportView =
  | {
      success:
        true;

      cancelled:
        false;

      status:
        "EXPORTED";

      issuerId:
        string;

      signingKeyId:
        string;

      fileName:
        string;

      bytes:
        number;
    }
  | {
      success:
        false;

      cancelled:
        true;
    }
  | {
      success:
        false;

      cancelled:
        false;

      error:
        string;
    };

export type FinoraControlCenterAdminAuthorityRecoveryImportView =
  | {
      success:
        true;

      cancelled:
        false;

      status:
        "RESTORED";

      issuerId:
        string;

      signingKeyId:
        string;

      createdAt:
        string;

      retainedSigningKeyCount:
        number;

      fileName:
        string;

      bytes:
        number;
    }
  | {
      success:
        false;

      cancelled:
        true;
    }
  | {
      success:
        false;

      cancelled:
        false;

      errorCode?:
        string;

      error:
        string;
    };

export interface FinoraControlCenterProvisioningResumeView {
  ownerId:
    string;

  businessId:
    string;

  branchId:
    string;

  ownerName:
    string;

  businessName:
    string;

  branchName:
    string;

  userId:
    string;

  username:
    string;

  updatedAt:
    string;

  schemaVersion:
    1;
}

export interface FinoraControlCenterProvisioningResumeInput {
  ownerId:
    string;

  businessId:
    string;

  branchId:
    string;

  ownerName:
    string;

  businessName:
    string;

  branchName:
    string;

  userId:
    string;

  username:
    string;
}
// FINORA_P295_LIVE_WALLET_PRELOAD
// No administrative credentials are exposed in these response types.
export interface FinoraServerLiveWalletRecordView {
  owner_id: string;
  owner_name: string;
  owner_mobile?: string;
  business_id: string;
  business_name: string;
  branch_id: string;
  branch_name: string;
  wallet_id: string;
  balance_inr: string;
  wallet_status: string;
  wallet_updated_at: string;
}

export interface FinoraServerLiveWalletPageView {
  ok: true;
  source: "POSTGRESQL_WALLETS";
  wallets: FinoraServerLiveWalletRecordView[];
  limit: number;
  offset: number;
  hasMore: boolean;
}
// FINORA_P1_590U_SAFE
export interface FinoraServerPendingRechargeRecordView {
  requestId: string;
  amountInr: string;
  paymentMethod: string;
  status: "PENDING";
  createdAt: string;
  walletId: string;
  balanceInr: string;
  walletStatus: string;
  branchId: string;
  branchName: string;
  branchStatus: string;
  businessId: string;
  businessName: string;
  ownerId: string;
  ownerName: string;
}
export interface FinoraServerPendingRechargePageView {
  ok: true;
  source: "POSTGRESQL_RECHARGE_REQUESTS";
  requests: FinoraServerPendingRechargeRecordView[];
  limit: number;
  offset: number;
  hasMore: boolean;
}

/* FINORA_P1_742C_HISTORY_BRIDGE */
export type FinoraServerRechargeHistoryStatusView =
  "ALL" | "APPROVED" | "DECLINED";

export interface FinoraServerRechargeHistoryRecordView {
  requestId: string;
  amountInr: string;
  paymentMethod: string;
  status: "APPROVED" | "DECLINED";
  createdAt: string;
  decidedAt: string;
  decidedByActor: string | null;
  declineReason: string | null;
  verifiedPaymentReference: string | null;
  walletId: string;
  balanceInr: string;
  walletStatus: string;
  branchId: string;
  branchName: string;
  branchStatus: string;
  businessId: string;
  businessName: string;
  ownerId: string;
  ownerName: string;
  ownerMobile: string | null;
}

export interface FinoraServerRechargeHistoryPageView {
  ok: true;
  source: "POSTGRESQL_RECHARGE_REQUESTS";
  requests: FinoraServerRechargeHistoryRecordView[];
  status: FinoraServerRechargeHistoryStatusView;
  limit: number;
  offset: number;
  hasMore: boolean;
  totalCount?: number;
}
// FINORA_P1_591D_DECISION_PRELOAD
export type FinoraServerRechargeDecisionInputView =
  | {
      requestId: string;
      decision: "APPROVE";
      paymentVerified: true;
      paymentReference: string;
    }
  | {
      requestId: string;
      decision: "DECLINE";
      reason: string;
    };

export interface FinoraServerRechargeDecisionResultView {
  ok: true;
  source: "POSTGRESQL_RECHARGE_REQUESTS";
  request: {
    requestId: string;
    walletId: string;
    amountInr: string;
    status: "APPROVED" | "DECLINED";
    decidedAt: string;
  };
  replayed: boolean;
}

export interface FinoraServerProvisionOwnerInput {
  ownerName: string;
  mobile: string;
  aadhaar?: string;
  aadhaarConsent?: boolean;
  businessName: string;
  branchName: string;
  username: string;
  validFrom: string;
  validUntil: string;
  openingWalletBalance: number;
  // FINORA_P1_758BN_OWNER_KEY
  requestKey?: string;
}

export interface FinoraServerProvisionOwnerView {
  ok: true;
  owner: {
    ownerId: string;
    ownerName: string;
    mobile: string;
    aadhaar: {
      masked: string;
      last4: string;
      kycStatus: string;
      consentAt: string | null;
      verifiedAt: string | null;
    } | null;
  };
  business: {
    businessId: string;
    businessName: string;
  };
  branch: {
    branchId: string;
    branchName: string;
    storageMode: "USB";
    status: string;
  };
  credentials: {
    userId: string;
    username: string;
    temporaryPassword: string;
    temporarySecurityCode: string;
    mustChangePassword: boolean;
    mustChangeSecurityCode: boolean;
  };
  subscription: {
    subscriptionId: string;
    validFrom: string;
    validUntil: string;
    remainingDays: number;
    status: string;
  };
  wallet: {
    walletId: string;
    balanceInr: number;
  };
}

export interface FinoraControlCenterBranchDirectoryMetadataView {
  ownerId:
    string;

  businessId:
    string;

  branchId:
    string;

  ownerName?:
    string;

  businessName?:
    string;

  branchName?:
    string;

  lastSource:
    | "OPERATOR_CONFIRMED"
    | "BRANCH_ACCESS_ISSUANCE"
    | "BUSINESS_PROFILE_ISSUANCE";

  updatedAt:
    string;

  schemaVersion:
    1;
}
export interface FinoraControlCenterWalletHistoryView {
  historyId:
    string;

  decision:
    | "APPROVED"
    | "DECLINED";

  ownerId:
    string;

  businessId:
    string;

  branchId:
    string;

  businessCode:
    string;

  branchCode:
    string;

  installationId:
    string;

  bindingKeyId:
    string;

  fingerprintAlgorithm:
    string;

  publicKeyFingerprint:
    string;

  requestId:
    string;

  paymentReference:
    string;

  amountMinor:
    number;

  currency:
    string;

  paymentMethod:
    string;

  paymentSource:
    string;

  requestedAt:
    string;

  decisionAt:
    string;

  recordedAt:
    string;

  controlBundlePackageId:
    string;

  importedRequestFileName:
    string;

  importedRequestFilePath:
    string;

  exportedResultFileName:
    string;

  exportedResultFilePath:
    string;

  schemaVersion:
    1;
}
export interface FinoraControlCenterIncomePricingInput {
  customerCreateFee:
    number;

  loanDisbursementFee:
    number;

  collectionBelow25000Fee:
    number;

  collection25000To50000Fee:
    number;

  collectionAbove50000Fee:
    number;

  subscription1MonthFee?: number;
  subscription3MonthFee?: number;
  subscription6MonthFee?: number;
  subscription12MonthFee?: number;

  pricingNoticeTitle?: string;
  pricingNoticeMessage?: string;
}

export interface FinoraControlCenterIncomePricingView
  extends FinoraControlCenterIncomePricingInput {

  source:
    | "MANDATORY_DEFAULT"
    | "CONTROL_CENTER";

  revision:
    number;

  updatedAt?:
    string;

  schemaVersion:
    1;
}
export interface FinoraControlCenterBranchPricingScope {
  ownerId:
    string;

  businessId:
    string;

  branchId:
    string;
}

export interface FinoraControlCenterBranchPricingInput
  extends FinoraControlCenterBranchPricingScope {

  customerCreateFee?:
    number | null;

  loanDisbursementFee?:
    number | null;

  collectionBelow25000Fee?:
    number | null;

  collection25000To50000Fee?:
    number | null;

  collectionAbove50000Fee?:
    number | null;
}

export interface FinoraControlCenterBranchPricingView
  extends FinoraControlCenterBranchPricingScope {

  customerCreateFee?:
    number;

  loanDisbursementFee?:
    number;

  collectionBelow25000Fee?:
    number;

  collection25000To50000Fee?:
    number;

  collectionAbove50000Fee?:
    number;

  revision:
    number;

  updatedAt:
    string;

  schemaVersion:
    1;
}
export type FinoraDeveloperControlCenterBootstrapStateView =
  Awaited<
    ReturnType<
      typeof resolveFinoraDeveloperControlCenterBootstrapState
    >
  >;

export type FinoraDeveloperControlCenterSecuritySessionView =
  ReturnType<
    typeof readFinoraDeveloperControlCenterSecuritySessionState
  >;

export type FinoraDeveloperControlCenterUnlockView =
  Awaited<
    ReturnType<
      typeof unlockFinoraDeveloperControlCenter
    >
  >;

export interface FinoraDeveloperControlCenterSecurityStateView {
  bootstrapStatus:
    FinoraDeveloperControlCenterBootstrapStateView["status"];

  authorityPresent:
    boolean;

  securityCodeConfigured:
    boolean;

  session:
    FinoraDeveloperControlCenterSecuritySessionView;
}

export interface FinoraDeveloperControlCenterSecurityCodeInitializationRequest {
  adminRecoverySecurityCode:
    string;

  newDeveloperSecurityCode:
    string;
}

export type FinoraDeveloperControlCenterSecurityCodeInitializationView =
  FinoraDeveloperSecurityCodeRecoveryEnrollmentResult;

export interface FinoraDeveloperControlCenterLockView {
  locked:
    true;

  session:
    FinoraDeveloperControlCenterSecuritySessionView;
}

export interface FinoraDeveloperControlCenterSecurityCodeChangeRequest {
  oldSecurityCode:
    string;

  newDeveloperSecurityCode:
    string;
}

// ============================================================
// DEVELOPER SECURITY BRIDGE
// ============================================================

export interface FinoraControlCenterBridge {
  exportPortableState?:
    (
      input: {
        readonly transferCode:
          string;
      },
    ) =>
      Promise<
        FinoraControlCenterResult<
          | {
              readonly status:
                "CANCELLED";
            }
          | {
              readonly status:
                "EXPORTED";

              readonly bytes:
                number;

              readonly stateGeneration:
                number;

              readonly payloadSha256:
                string;

              readonly parentPayloadSha256:
                string | null;

              readonly transferBundleSha256:
                string;
            }
        >
      >;
  importPortableState?:
    (
      input: {
        readonly transferCode:
          string;
      },
    ) =>
      Promise<
        FinoraControlCenterResult<{
          readonly status:
            | "ADOPTED"
            | "ALREADY_ADOPTED"
            | "CANCELLED";

          readonly stateGeneration?:
            number;

          readonly payloadSha256?:
            string;

          readonly parentPayloadSha256?:
            string | null;
        }>
      >;

  getDeveloperSecurityState:
    () =>
      Promise<
        FinoraControlCenterResult<
          FinoraDeveloperControlCenterSecurityStateView
        >
      >;

  initializeDeveloperSecurityCodeFromAdminRecovery:
    (
      request:
        FinoraDeveloperControlCenterSecurityCodeInitializationRequest,
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraDeveloperControlCenterSecurityCodeInitializationView
        >
      >;

  unlockDeveloperControlCenter:
    (
      securityCode:
        string,
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraDeveloperControlCenterUnlockView
        >
      >;

  lockDeveloperControlCenter:
    () =>
      Promise<
        FinoraControlCenterResult<
          FinoraDeveloperControlCenterLockView
        >
      >;

  changeDeveloperSecurityCode:
    (
      request:
        FinoraDeveloperControlCenterSecurityCodeChangeRequest,
    ) =>
      Promise<
        FinoraControlCenterResult<
          boolean
        >
      >;

  getTrustRecord:
    () =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterTrustRecordView
        >
      >;

  // FINORA_P567L - Read-only server pricing.
  getServerEffectivePricing:
    (identity: {
      ownerId: string;
      businessId: string;
      branchId: string;
    }) => Promise<
      FinoraControlCenterResult<{
        branch: {
          ownerId: string;
          businessId: string;
          branchId: string;
          ownerName: string;
          businessName: string;
          branchName: string;
          status: string;
        };
        pricing: Record<string, {
          chargeCode: string;
          priceKind: string;
          amount: number;
          source: "GLOBAL" | "BRANCH_OVERRIDE";
          pricingRevisionId?: string | null;
          updatedAt?: string | null;
        }>;
        complete: boolean;
        missingChargeCodes: string[];
      }>
    >;
    // FINORA_P1_594G2_DASHBOARD
  getServerDashboard:
    (query?: { page?: number; size?: number; month?: string }) => Promise<
      FinoraControlCenterResult<
        import("./finoraServerDashboardClient").FinoraServerDashboardView
      >
    >;
  // FINORA_C8U2_FOUR_PLAN_GET
  // Optional until the Android native bridge is implemented.
  getServerFourPlanPricing?:
    (request: {
      scope: "GLOBAL" | "BRANCH";
      branchId: string | null;
    }) => Promise<
      FinoraControlCenterResult<
        import("./finoraFourPlanPricingResponseContract.js").FinoraFourPlanPricingView
      >
    >;

  // FINORA_C8_X42_AL_SAVE_PRELOAD
  saveServerFourPlanPricing?:
    (
      payload: import("./finoraFourPlanPricingSaveClient.js").FinoraPricingSavePayload,
    ) => Promise<
      FinoraControlCenterResult<
        import("./finoraFourPlanPricingSaveClient.js").FinoraPricingSaveResult
      >
    >;
  // PAISARULE_C5_T2_R13_G3
  reviewRegistrationApplication:
    (input: {
      registrationIntentId: string;
      decision: "APPROVED" | "REJECTED";
      reason?: string;
    }) => Promise<
      FinoraControlCenterResult<{
        registrationIntentId: string;
        status: "APPROVED" | "REJECTED";
        reviewedAt: string;
      }>
    >;
  // PAISARULE_C5_T2_R13_I5
  getRegistrationReviewHistory:
    (input: {
      status: "ALL" | "PENDING" | "APPROVED" | "REJECTED";
      limit: number;
    }) => Promise<
      FinoraControlCenterResult<{
        applications: unknown[];
        count: number;
        status: "ALL" | "PENDING" | "APPROVED" | "REJECTED";
      }>
    >;
  // PAISARULE_R97_PIN_BRIDGE
  verifyPaisaruleAdminPin:
    (pin: string) => Promise<{ success: boolean }>;

  disconnectPaisaruleAdmin:
    () => Promise<{ success: boolean }>;
  getPendingRegistrationApplications:
    () => Promise<
      FinoraControlCenterResult<{
        applications: unknown[];
      }>
    >;
getServerBranchDirectory:
    (
      query?: FinoraServerDirectoryQuery,
    ) => Promise<
      FinoraControlCenterResult<FinoraServerDirectoryPage>
    >;
  getBranchRegistry:
    () =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterBranchRegistryView | undefined
        >
      >;

  deleteBranchRegistryRecord:
    (
      request: {
        ownerId:
          string;
        businessId:
          string;
        branchId:
          string;
        confirmationText:
          string;
      },
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterBranchRegistryView
        >
      >;

  getDeletedBranchRestoreBin:
    () =>
      Promise<
        FinoraControlCenterResult<
          Array<{
            deletedAt:
              string;
            originalIndex:
              number;
            record:
              FinoraControlCenterBranchRegistryView["branches"][number];
          }>
        >
      >;

  restoreBranchRegistryRecord:
    (
      request: {
        ownerId:
          string;
        businessId:
          string;
        branchId:
          string;
      },
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterBranchRegistryView
        >
      >;



  getBranchDirectoryMetadata:
    () =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterBranchDirectoryMetadataView[]
        >
      >;

  getProvisioningResume:
    (
      scope: {
        ownerId: string;
        businessId: string;
        branchId: string;
      },
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterProvisioningResumeView | undefined
        >
      >;

  upsertProvisioningResume:
    (
      input:
        FinoraControlCenterProvisioningResumeInput,
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterProvisioningResumeView
        >
      >;

  hasServerAdminCredential:
    () =>
      Promise<
        FinoraControlCenterResult<boolean>
      >;

  configureServerAdminCredential:
    (apiKey: string) =>
      Promise<
        FinoraControlCenterResult<boolean>
      >;

  verifyServerAdminCredential:
    () =>
      Promise<
        FinoraControlCenterResult<boolean>
      >;

  disconnectServerAdminCredential:
    () =>
      Promise<
        FinoraControlCenterResult<boolean>
      >;

  provisionServerOwner:
    (input: FinoraServerProvisionOwnerInput) =>
      Promise<
        FinoraControlCenterResult<FinoraServerProvisionOwnerView>
      >;
  getServerLiveWallets:
    (input: { limit: number; offset: number }) =>
      Promise<
        FinoraControlCenterResult<FinoraServerLiveWalletPageView>
      >;
  getServerPendingRecharges:
    (input: { limit: number; offset: number }) =>
      Promise<
        FinoraControlCenterResult<FinoraServerPendingRechargePageView>
      >;
  getServerRechargeHistory:
    (input: {
      limit: number;
      offset: number;
      status: FinoraServerRechargeHistoryStatusView;
      search?: string;
    }) =>
      Promise<
        FinoraControlCenterResult<FinoraServerRechargeHistoryPageView>
      >;
  decideServerWalletRecharge:
    (input: FinoraServerRechargeDecisionInputView) =>
      Promise<
        FinoraControlCenterResult<FinoraServerRechargeDecisionResultView>
      >;

  getFinoraIncomePricing:
    () =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterIncomePricingView
        >
      >;

  updateFinoraIncomePricing:
    (
      input:
        FinoraControlCenterIncomePricingInput,
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterIncomePricingView
        >
      >;
  getFinoraBranchPricing:
    (
      scope:
        FinoraControlCenterBranchPricingScope,
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterBranchPricingView | undefined
        >
      >;

  updateFinoraBranchPricing:
    (
      input:
        FinoraControlCenterBranchPricingInput,
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterBranchPricingView | undefined
        >
      >;

  getWalletHistory:
    () =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterWalletHistoryView[]
        >
      >;

  backfillHistoricalEnrollmentBranch:
    () =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterHistoricalBranchBackfillView
        >
      >;
  openBranchCertificationRotationRequest:
    () =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterBranchCertificationRotationOpenView
        >
      >;

  issueAndExportBranchCertificationRotation:
    () =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterBranchCertificationRotationExportView
        >
      >;
  openInstallationEnrollmentRequest:
    () =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterEnrollmentOpenView
        >
      >;

  openWalletRechargeRequest:
    () =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterWalletRechargeRequestOpenView
        >
      >;

  approveAndExportWalletRechargeRequest:
    () =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterWalletRechargeRequestApprovalExportView
        >
      >;

  declineAndExportWalletRechargeRequest:
    () =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterWalletRechargeRequestApprovalExportView
        >
      >;
  issueAndExportInstallationEnrollmentResponse:
    (
      assignment:
        FinoraControlCenterEnrollmentOperatorAssignment,
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterEnrollmentResponseExportView
        >
      >;

  issueBranchActivation:
    (
      request:
        FinoraControlCenterIssuanceRequest,
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterSignedPackageView
        >
      >;

  issueBranchAccess:
    (
      request:
        FinoraControlCenterIssuanceRequest,
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterSignedPackageView
        >
      >;
  issueTemporaryCredential:
    (
      request:
        Record<string, unknown>,
    ) =>
      Promise<
        FinoraControlCenterResult<{
          temporaryPassword:
            string;

          temporarySecurityCode:
            string;

          credentialChangeRequired:
            true;

          credentialLifecycle:
            "TEMPORARY_FIRST_LOGIN";
        }>
      >;

  issueBranchDeviceRevocation:
    (
      request:
        FinoraControlCenterIssuanceRequest,
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterSignedPackageView
        >
      >;

  issueStorageEntitlement:
    (
      request:
        FinoraControlCenterIssuanceRequest,
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterSignedPackageView
        >
      >;

  issuePortableStorageEntitlement:
    (
      request:
        FinoraControlCenterIssuanceRequest,
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterSignedPackageView
        >
      >;

  issueBusinessProfile:
    (
      request:
        FinoraControlCenterIssuanceRequest,
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterSignedPackageView
        >
      >;

  issuePricingPolicy:
    (
      request:
        FinoraControlCenterIssuanceRequest,
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterSignedPackageView
        >
      >;

  issueWalletRecharge:
    (
      request:
        FinoraControlCenterIssuanceRequest,
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterSignedPackageView
        >
      >;

  issueAndExportControlBundle:
    (
      request:
        FinoraControlCenterBundleIssuanceRequest,
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlBundleExportView
        >
      >;

  exportAdminAuthorityRecovery:
    (
      securityCode:
        string,
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterAdminAuthorityRecoveryExportView
        >
      >;

  importAndRecoverAdminAuthority:
    (
      securityCode:
        string,
    ) =>
      Promise<
        FinoraControlCenterResult<
          FinoraControlCenterAdminAuthorityRecoveryImportView
        >
      >;
}

// ============================================================
// BRIDGE
// ============================================================

const controlCenterBridge:
  FinoraControlCenterBridge = {

    exportPortableState:
    (
      input,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS
          .EXPORT_PORTABLE_STATE,
        input,
      ) as Promise<
        FinoraControlCenterResult<
          | {
              readonly status:
                "CANCELLED";
            }
          | {
              readonly status:
                "EXPORTED";

              readonly bytes:
                number;

              readonly stateGeneration:
                number;

              readonly payloadSha256:
                string;

              readonly parentPayloadSha256:
                string | null;

              readonly transferBundleSha256:
                string;
            }
        >
      >,

    importPortableState:
    (
      input,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS
          .IMPORT_PORTABLE_STATE,
        input,
      ) as Promise<
        FinoraControlCenterResult<{
          readonly status:
            | "ADOPTED"
            | "ALREADY_ADOPTED"
            | "CANCELLED";

          readonly stateGeneration?:
            number;

          readonly payloadSha256?:
            string;

          readonly parentPayloadSha256?:
            string | null;
        }>
      >,

  getDeveloperSecurityState:
    () =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS
          .GET_DEVELOPER_SECURITY_STATE,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraDeveloperControlCenterSecurityStateView
        >
      >,

  initializeDeveloperSecurityCodeFromAdminRecovery:
    (
      request,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS
          .INITIALIZE_DEVELOPER_SECURITY_CODE_FROM_ADMIN_RECOVERY,
        request,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraDeveloperControlCenterSecurityCodeInitializationView
        >
      >,

  unlockDeveloperControlCenter:
    (
      securityCode,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS
          .UNLOCK_DEVELOPER_CONTROL_CENTER,
        securityCode,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraDeveloperControlCenterUnlockView
        >
      >,

  lockDeveloperControlCenter:
    () =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS
          .LOCK_DEVELOPER_CONTROL_CENTER,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraDeveloperControlCenterLockView
        >
      >,

  changeDeveloperSecurityCode:
    (
      request,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS
          .CHANGE_DEVELOPER_SECURITY_CODE,
        request,
      ) as Promise<
        FinoraControlCenterResult<
          boolean
        >
      >,

  getTrustRecord:
    () =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.GET_TRUST_RECORD,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterTrustRecordView
        >
      >,

  // FINORA_P567L - Read-only pricing IPC bridge.
  getServerEffectivePricing:
    (identity) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.GET_SERVER_EFFECTIVE_PRICING,
        identity,
      ) as Promise<
        FinoraControlCenterResult<{
          branch: {
            ownerId: string;
            businessId: string;
            branchId: string;
            ownerName: string;
            businessName: string;
            branchName: string;
            status: string;
          };
          pricing: Record<string, {
            chargeCode: string;
            priceKind: string;
            amount: number;
            source: "GLOBAL" | "BRANCH_OVERRIDE";
            pricingRevisionId?: string | null;
            updatedAt?: string | null;
          }>;
          complete: boolean;
          missingChargeCodes: string[];
        }>
      >,
    // FINORA_P1_594G2_DASHBOARD
  getServerDashboard:
    (query) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.GET_SERVER_DASHBOARD,
        query,
      ) as Promise<
        FinoraControlCenterResult<
          import("./finoraServerDashboardClient").FinoraServerDashboardView
        >
      >,
  // FINORA_C8U2_FOUR_PLAN_GET
  getServerFourPlanPricing:
    (request) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.GET_SERVER_FOUR_PLAN_PRICING,
        request,
      ) as Promise<
        FinoraControlCenterResult<
          import("./finoraFourPlanPricingResponseContract.js").FinoraFourPlanPricingView
        >
      >,

  // FINORA_C8_X42_AL_SAVE_PRELOAD
  saveServerFourPlanPricing:
    (payload) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.SAVE_SERVER_FOUR_PLAN_PRICING,
        payload,
      ) as Promise<
        FinoraControlCenterResult<
          import("./finoraFourPlanPricingSaveClient.js").FinoraPricingSaveResult
        >
      >,
  // PAISARULE_C5_T2_R13_G3
  reviewRegistrationApplication:
    (input) =>
      ipcRenderer.invoke(
        "finora:control-center:review-registration-application",
        input,
      ) as Promise<
        FinoraControlCenterResult<{
          registrationIntentId: string;
          status: "APPROVED" | "REJECTED";
          reviewedAt: string;
        }>
      >,
  // PAISARULE_C5_T2_R13_I5
  getRegistrationReviewHistory:
    (input) =>
      ipcRenderer.invoke(
        "finora:control-center:get-registration-review-history",
        input,
      ) as Promise<
        FinoraControlCenterResult<{
          applications: unknown[];
          count: number;
          status: "ALL" | "PENDING" | "APPROVED" | "REJECTED";
        }>
      >,
  // PAISARULE_R97_PIN_BRIDGE
  verifyPaisaruleAdminPin:
    (pin) =>
      ipcRenderer.invoke(
        "paisarule:admin:verify-pin",
        pin
      ) as Promise<{ success: boolean }>,

  disconnectPaisaruleAdmin:
    () =>
      ipcRenderer.invoke(
        "paisarule:admin:disconnect"
      ) as Promise<{ success: boolean }>,
  getPendingRegistrationApplications:
    () =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.GET_PENDING_REGISTRATION_APPLICATIONS,
      ) as Promise<
        FinoraControlCenterResult<{
          applications: unknown[];
        }>
      >,
getServerBranchDirectory:
    (query) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.GET_SERVER_BRANCH_DIRECTORY,
        query,
      ) as Promise<
        FinoraControlCenterResult<FinoraServerDirectoryPage>
      >,
  getBranchRegistry:
    () =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.GET_BRANCH_REGISTRY,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterBranchRegistryView | undefined
        >
      >,

  deleteBranchRegistryRecord:
    (
      request,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.DELETE_BRANCH_REGISTRY_RECORD,
        request,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterBranchRegistryView
        >
      >,

  getDeletedBranchRestoreBin:
    () =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.GET_DELETED_BRANCH_RESTORE_BIN,
      ),

  restoreBranchRegistryRecord:
    (
      request,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.RESTORE_BRANCH_REGISTRY_RECORD,
        request,
      ),



  getBranchDirectoryMetadata:
    () =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.GET_BRANCH_DIRECTORY_METADATA,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterBranchDirectoryMetadataView[]
        >
      >,

  getProvisioningResume:
    (
      scope,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.GET_PROVISIONING_RESUME,
        scope,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterProvisioningResumeView | undefined
        >
      >,

  upsertProvisioningResume:
    (
      input,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.UPSERT_PROVISIONING_RESUME,
        input,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterProvisioningResumeView
        >
      >,

  hasServerAdminCredential:
    () =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.HAS_SERVER_ADMIN_CREDENTIAL,
      ) as Promise<
        FinoraControlCenterResult<boolean>
      >,

  configureServerAdminCredential:
    (apiKey) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.CONFIGURE_SERVER_ADMIN_CREDENTIAL,
        apiKey,
      ) as Promise<
        FinoraControlCenterResult<boolean>
      >,

  verifyServerAdminCredential:
    () =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.VERIFY_SERVER_ADMIN_CREDENTIAL,
      ) as Promise<
        FinoraControlCenterResult<boolean>
      >,

  disconnectServerAdminCredential:
    () =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.DISCONNECT_SERVER_ADMIN_CREDENTIAL,
      ) as Promise<
        FinoraControlCenterResult<boolean>
      >,

  getServerLiveWallets:
    (input) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.GET_SERVER_LIVE_WALLETS,
        input,
      ) as Promise<
        FinoraControlCenterResult<FinoraServerLiveWalletPageView>
      >,
  getServerPendingRecharges:
    (input) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.GET_SERVER_PENDING_RECHARGES,
        input,
      ) as Promise<
        FinoraControlCenterResult<FinoraServerPendingRechargePageView>
      >,
  getServerRechargeHistory:
    (input) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.GET_SERVER_RECHARGE_HISTORY,
        input,
      ) as Promise<
        FinoraControlCenterResult<FinoraServerRechargeHistoryPageView>
      >,
  decideServerWalletRecharge:
    (input) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.DECIDE_SERVER_WALLET_RECHARGE,
        input,
      ) as Promise<
        FinoraControlCenterResult<FinoraServerRechargeDecisionResultView>
      >,
  provisionServerOwner:
    (input) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.PROVISION_SERVER_OWNER,
        input,
      ) as Promise<
        FinoraControlCenterResult<FinoraServerProvisionOwnerView>
      >,

  getFinoraIncomePricing:
    () =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.GET_FINORA_INCOME_PRICING,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterIncomePricingView
        >
      >,

  updateFinoraIncomePricing:
    (
      input,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.UPDATE_FINORA_INCOME_PRICING,
        input,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterIncomePricingView
        >
      >,
  getFinoraBranchPricing:
    (
      scope,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.GET_FINORA_BRANCH_PRICING,
        scope,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterBranchPricingView | undefined
        >
      >,

  updateFinoraBranchPricing:
    (
      input,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.UPDATE_FINORA_BRANCH_PRICING,
        input,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterBranchPricingView | undefined
        >
      >,

  getWalletHistory:
    () =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.GET_WALLET_HISTORY,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterWalletHistoryView[]
        >
      >,

  backfillHistoricalEnrollmentBranch:
    () =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS
          .BACKFILL_HISTORICAL_ENROLLMENT_BRANCH,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterHistoricalBranchBackfillView
        >
      >,
  openBranchCertificationRotationRequest:
    () =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS
          .OPEN_BRANCH_CERTIFICATION_ROTATION_REQUEST,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterBranchCertificationRotationOpenView
        >
      >,

  issueAndExportBranchCertificationRotation:
    () =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS
          .ISSUE_AND_EXPORT_BRANCH_CERTIFICATION_ROTATION,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterBranchCertificationRotationExportView
        >
      >,
  openInstallationEnrollmentRequest:
    () =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS
          .OPEN_INSTALLATION_ENROLLMENT_REQUEST,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterEnrollmentOpenView
        >
      >,

  openWalletRechargeRequest:
    () =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS
          .OPEN_WALLET_RECHARGE_REQUEST,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterWalletRechargeRequestOpenView
        >
      >,

  approveAndExportWalletRechargeRequest:
    () =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS
          .APPROVE_AND_EXPORT_WALLET_RECHARGE_REQUEST,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterWalletRechargeRequestApprovalExportView
        >
      >,

  declineAndExportWalletRechargeRequest:
    () =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS
          .DECLINE_AND_EXPORT_WALLET_RECHARGE_REQUEST,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterWalletRechargeRequestApprovalExportView
        >
      >,
  issueAndExportInstallationEnrollmentResponse:
    (
      assignment,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS
          .ISSUE_AND_EXPORT_INSTALLATION_ENROLLMENT_RESPONSE,
        assignment,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterEnrollmentResponseExportView
        >
      >,

  issueBranchActivation:
    (
      request,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.ISSUE_BRANCH_ACTIVATION,
        request,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterSignedPackageView
        >
      >,

  issueBranchAccess:
    (
      request,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.ISSUE_BRANCH_ACCESS,
        request,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterSignedPackageView
        >
      >,
  issueTemporaryCredential:
    (
      request,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS
          .ISSUE_TEMPORARY_CREDENTIAL,
        request,
      ) as Promise<
        FinoraControlCenterResult<{
          temporaryPassword:
            string;

          temporarySecurityCode:
            string;

          credentialChangeRequired:
            true;

          credentialLifecycle:
            "TEMPORARY_FIRST_LOGIN";
        }>
      >,

  issueBranchDeviceRevocation:
    (
      request,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.ISSUE_BRANCH_DEVICE_REVOCATION,
        request,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterSignedPackageView
        >
      >,

  issueStorageEntitlement:
    (
      request,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.ISSUE_STORAGE_ENTITLEMENT,
        request,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterSignedPackageView
        >
      >,

  issuePortableStorageEntitlement:
    (
      request,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.ISSUE_PORTABLE_STORAGE_ENTITLEMENT,
        request,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterSignedPackageView
        >
      >,

  issueBusinessProfile:
    (
      request,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.ISSUE_BUSINESS_PROFILE,
        request,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterSignedPackageView
        >
      >,

  issuePricingPolicy:
    (
      request,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.ISSUE_PRICING_POLICY,
        request,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterSignedPackageView
        >
      >,

  issueWalletRecharge:
    (
      request,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS.ISSUE_WALLET_RECHARGE,
        request,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterSignedPackageView
        >
      >,

  issueAndExportControlBundle:
    (
      request,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS
          .ISSUE_AND_EXPORT_CONTROL_BUNDLE,
        request,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlBundleExportView
        >
      >,

  exportAdminAuthorityRecovery:
    (
      securityCode,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS
          .EXPORT_ADMIN_AUTHORITY_RECOVERY,
        securityCode,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterAdminAuthorityRecoveryExportView
        >
      >,

  importAndRecoverAdminAuthority:
    (
      securityCode,
    ) =>
      ipcRenderer.invoke(
        CONTROL_CENTER_CHANNELS
          .IMPORT_AND_RECOVER_ADMIN_AUTHORITY,
        securityCode,
      ) as Promise<
        FinoraControlCenterResult<
          FinoraControlCenterAdminAuthorityRecoveryImportView
        >
      >,
};

// ============================================================
// EXPOSE
// ============================================================

contextBridge.exposeInMainWorld(
  "finoraControlCenter",
  controlCenterBridge,
);

// ============================================================
// END
// ============================================================

