import ServerWalletPage from "../pages/wallet/ServerWalletPage";
import { endFinoraServerWalletAccess } from "../services/wallet/finoraServerWalletExit";
import {
  requireBusinessContext,
} from "../services/business/businessContextService";

import {
  resolveCollectionCreateWalletEntryGate,
  resolveLoanCreateWalletEntryGate,
  type FinoraWalletEntryGateResult,
} from "../services/wallet/walletEntryGateService";

import {
  subscribeWalletBalanceUpdates,
} from "../services/wallet/walletBalanceEvent";

import {
  finoraError,
} from "../components/common/dialog/finoraDialog.service";
import { getFinoraLoginSessionBridge } from "../services/auth/loginSessionBridge";
// ============================================================
// FINORA ENTERPRISE OS
//
// V2 APPLICATION ENTRY
//
// RESPONSIBILITY:
//
// - Render the FINORA V2 application
// - Manage authentication lifecycle for V2
// - Establish Business Context after successful authentication
// - Establish REAL / DEMO data context after authentication
// - Clear Business Context during logout
// - Manage top-level page navigation
// - Maintain FINORA navigation history
// - Preserve current page across browser/app refresh
// - Route Reception departments to their V2 pages
// - Open / close Loan Studio from Loans Office
// - Enforce authenticated session inactivity protection
//
// IMPORTANT:
//
// - Storage initialization is handled by
//   app/renderer/v2/main.tsx before React mounts.
// - This file does NOT initialize storage.
// - This file does NOT access localStorage.
// - This file does NOT access filesystem.
// - This file does NOT use Electron IPC.
// - Authentication implementation remains inside authStore.
// - Business Context is established explicitly after authentication.
// - BusinessContextProvider remains independent from authStore.
//
// THEME CONTRACT:
//
// - All visual colours come from FINORA Theme Engine.
// - No local colour palette is defined here.
//
// RESPONSIVE CONTRACT:
//
// - Responsive dimensions come from Responsive Engine.
// - No local responsive dimensions are defined here.
//
// NAVIGATION:
//
// - Top-level FINORA pages are owned here.
// - Navigation history is maintained separately from
//   React page rendering.
// - Browser History API is used only to survive refresh.
// - Domain repositories and storage remain untouched.
//
// VERSION : 2.4
// STATUS  : Production
// ============================================================

// ============================================================
// IMPORTS
// ============================================================

import { useEffect, useState } from "react";

import type { CSSProperties, ReactNode } from "react";


import AppShell from "../layouts/AppShell";

import ReceptionPage from "../pages/reception";

import DashboardPage from "../pages/dashboard/DashboardPage";

import CustomersPage from "../pages/customers/CustomersPage";

import CustomerDepartmentPage from "../pages/customers/CustomerDepartmentPage";

import LoansPage from "../pages/loans/LoansPage";

import CollectionStudioPage from "../components/collections/collectionStudio/CollectionStudioPage";

import CollectionsOffice from "../pages/collections/CollectionsOffice";

import AccountsOffice from "../pages/accounts/AccountsOffice";

import ReportsPage from "../pages/reports/ReportsPage";

import NotificationsPage from "../pages/notifications/NotificationsPage";

import SettingsPage from "../pages/settings/SettingsPage";

import WalletPage from "../pages/wallet/WalletPage";

import LoanStudio from "../components/customers/office/CustomerOffice/components/LoanStudio";

import Login from "../pages/auth/Login";

import {
  scheduledLoanNotificationSchedulerLifecycle,
} from "../services/notifications/scheduler/scheduledLoanNotificationSchedulerLifecycle";

import {
  notificationDeliveryLifecycle,
} from "../services/notifications/delivery/productionNotificationDeliveryRuntime";

import {
  notificationCenterService,
} from "../services/notifications/center/notificationCenterService";

import {
  notificationDataChangeMatchesScope,
  subscribeNotificationDataChanged,
} from "../services/notifications/notificationDataChangeSignal";

import BranchActivationRequired from "../pages/auth/BranchActivationRequired";
import {
  getFinoraActivationControlBridge,
} from "../services/activation/activationControlBridge";

import {
  getFinoraWalletControlBundleImportBridge,
} from "../services/wallet/finoraWalletRechargeRequestBridge";

import {
  evaluateAuthoritativeFinoraBranchAccess,
  hasActiveFinoraStorageEntitlement,
  loadFinoraPortableBusinessProfile,
  loadFinoraBranchActivation,
  loadFinoraInstallationIdentity,
} from "../services/activation/activationService";
import {
  getSession,
  invalidateSession,
  logout,
  persistRevalidatedSessionSnapshot,
} from "../store/authStore";

import { storageManager } from "../storage/storageManager";

import { StorageMode } from "../storage/storage.types";

import {
  BusinessContextProvider,
  useBusinessContext,
} from "../context/BusinessContext";

import type { AuthSession } from "../components/auth/types";

import type { DepartmentId } from "../pages/reception/types";

import SessionGuard from "../components/auth/SessionGuard";

import { useTheme } from "../themes/provider";

import { useResponsive } from "../utils/responsive";

import FinoraDialogHost from "../components/common/dialog/FinoraDialogHost";

import FinoraProcessingHost from "../components/common/feedback/FinoraProcessingHost";

// ============================================================
// AUTHENTICATED STORAGE MODE
//
// Login persists the selected storage adapter in sessionStorage.
//
// This must be restored before any authenticated page can read
// repositories after Ctrl + R / renderer refresh.
// ============================================================

const FINORA_STORAGE_MODE_SESSION_KEY = "FINORA_STORAGE_MODE";

function getAuthenticatedStorageMode():
  StorageMode | null {

  try {
    const storedMode =
      window.sessionStorage.getItem(
        FINORA_STORAGE_MODE_SESSION_KEY,
      );

    if (storedMode === StorageMode.LOCAL) {
      return StorageMode.LOCAL;
    }

    if (storedMode === StorageMode.USB) {
      return StorageMode.USB;
    }

    return null;
  } catch (error) {
    console.error(
      "FINORA STORAGE MODE RESTORE READ FAILED:",
      error,
    );

    return null;
  }
}

// ============================================================
// TYPES
// ============================================================

type Page =
  | "reception"
  | "dashboard"
  | "customers"
  | "customerDepartment"
  | "loans"
  | "collections"
  | "accounts"
  | "reports"
  | "notifications"
  | "settings"
  | "wallet";

// ============================================================
// CONSTANTS
// ============================================================

const DEFAULT_PAGE: Page = "reception";

const NAVIGATION_STATE_KEY = "finora-navigation";

const NAVIGATION_EVENT = "finora-navigation-change";

const LOANS_GLOBAL_BACK_EVENT = "FINORA_V2_LOANS_GLOBAL_BACK";

// ============================================================
// CUSTOMER WIZARD NAVIGATION EVENTS
// ============================================================
//
// Customer Wizard remains a nested workflow inside
// Customer Department.
//
// It is intentionally NOT added to the top-level Page type.
//
// These events create a small navigation bridge between:
//
// App.tsx
//     ->
// CustomerDepartment
//     ->
// CustomerWizard
//
// This allows the single GlobalHeader Back button to close
// the Wizard before popping the top-level navigation history.
// ============================================================

const CUSTOMER_WIZARD_OPEN_EVENT = "FINORA_CUSTOMER_WIZARD_OPEN";

const CUSTOMER_WIZARD_CLOSE_EVENT = "FINORA_CUSTOMER_WIZARD_CLOSE";

const CUSTOMER_WIZARD_GLOBAL_BACK_EVENT = "FINORA_CUSTOMER_WIZARD_GLOBAL_BACK";

const CUSTOMER_DEPARTMENT_REFRESH_EVENT =
  "FINORA_V2_CUSTOMER_DEPARTMENT_REFRESH";

// ============================================================
// LOAN STUDIO NAVIGATION EVENTS
// ============================================================
//
// Loans Office owns the Create New Loan button.
//
// Loans Office intentionally does NOT own Loan Studio state.
//
// The bridge is:
//
// Loans Office
//     ->
// FINORA_V2_OPEN_LOAN_STUDIO
//     ->
// App.tsx
//     ->
// Loan Studio
//
// This keeps Loan Studio as the single existing workflow and
// avoids creating a second Loan Studio implementation.
// ============================================================

const LOAN_STUDIO_OPEN_EVENT = "FINORA_V2_OPEN_LOAN_STUDIO";

const LOAN_WORKFLOW_COMPLETED_EVENT =
  "FINORA_V2_LOAN_WORKFLOW_COMPLETED";

const COLLECTION_STUDIO_OPEN_EVENT = "FINORA_V2_OPEN_COLLECTION_STUDIO";

// ============================================================
// NAVIGATION STATE
// ============================================================
//
// This state is intentionally stored in browser history
// rather than localStorage.
//
// Reason:
//
// - Ctrl + R must preserve the active page.
// - FINORA should not create another application storage
//   responsibility just for UI navigation.
// - Browser refresh naturally restores history.state.
// ============================================================

interface NavigationState {
  page: Page;

  stack: Page[];
}

// ============================================================
// PAGE VALIDATION
// ============================================================

function isValidPage(value: unknown): value is Page {
  return (
    value === "reception" ||
    value === "dashboard" ||
    value === "customers" ||
    value === "customerDepartment" ||
    value === "loans" ||
    value === "collections" ||
    value === "accounts" ||
    value === "reports" ||
    value === "notifications" ||
    value === "settings" ||
    value === "wallet"
  );
}

// ============================================================
// DEFAULT NAVIGATION STATE
// ============================================================

function createDefaultNavigationState(): NavigationState {
  return {
    page: DEFAULT_PAGE,

    stack: [],
  };
}

// ============================================================
// READ BROWSER NAVIGATION STATE
// ============================================================

function readNavigationState(): NavigationState {
  const state = window.history.state;

  if (!state || state[NAVIGATION_STATE_KEY] === undefined) {
    return createDefaultNavigationState();
  }

  const navigation = state[NAVIGATION_STATE_KEY] as Partial<NavigationState>;

  if (!isValidPage(navigation.page)) {
    return createDefaultNavigationState();
  }

  const stack = Array.isArray(navigation.stack)
    ? navigation.stack.filter(isValidPage)
    : [];

  return {
    page: navigation.page,

    stack,
  };
}

// ============================================================
// WRITE BROWSER NAVIGATION STATE
// ============================================================

function writeNavigationState(
  navigation: NavigationState,

  replace = false,
): void {
  const state = {
    ...window.history.state,

    [NAVIGATION_STATE_KEY]: navigation,
  };

  if (replace) {
    window.history.replaceState(
      state,

      "",

      window.location.href,
    );

    return;
  }

  window.history.pushState(
    state,

    "",

    window.location.href,
  );
}

// ============================================================
// CONTEXT LOADING SCREEN
// ============================================================
//
// IMPORTANT:
//
// This screen does NOT own visual tokens.
//
// Theme:
//   useTheme()
//
// Responsive:
//   useResponsive()
//
// Therefore the loading screen remains fully compatible
// with every FINORA registered theme and viewport profile.
// ============================================================

function ContextLoadingScreen() {
  const { theme } = useTheme();

  const { tokens } = useResponsive();

  const loadingStyle: CSSProperties = {
    width: "100%",

    height: "100%",

    minWidth: 0,

    minHeight: 0,

    display: "flex",

    alignItems: "center",

    justifyContent: "center",

    padding: `${tokens.spacing.page}px`,

    boxSizing: "border-box",

    background: theme.colors.background.page,

    color: theme.colors.text.primary,

    fontFamily: "Segoe UI, sans-serif",
  };

  const contentStyle: CSSProperties = {
    maxWidth: "100%",

    textAlign: "center",
  };

  const titleStyle: CSSProperties = {
    margin: 0,

    fontSize: `${tokens.typography.heading}px`,

    lineHeight: tokens.lineHeight.heading,

    fontWeight: 700,

    letterSpacing: ".5px",

    color: theme.colors.text.primary,
  };

  const messageStyle: CSSProperties = {
    marginTop: `${tokens.spacing.small}px`,

    marginBottom: 0,

    fontSize: `${tokens.typography.body}px`,

    lineHeight: tokens.lineHeight.body,

    color: theme.colors.text.secondary,
  };

  return (
    <div style={loadingStyle}>
      <div style={contentStyle}>
        <div style={titleStyle}>PAISARULE</div>

        <div style={messageStyle}>Establishing secure business context...</div>
      </div>
    </div>
  );
}

// ============================================================
// BUSINESS CONTEXT ERROR SCREEN
// ============================================================
//
// Theme and responsive geometry are resolved centrally.
//
// No hard-coded palette.
// No local breakpoint values.
// No local responsive dimensions.
// ============================================================

function BusinessContextErrorScreen({
  message,

  onReturn,
}: {
  message: string;

  onReturn(): void;
}) {
  const { theme } = useTheme();

  const { tokens } = useResponsive();

  const rootStyle: CSSProperties = {
    width: "100%",

    height: "100%",

    minWidth: 0,

    minHeight: 0,

    display: "flex",

    alignItems: "center",

    justifyContent: "center",

    padding: `${tokens.spacing.page}px`,

    boxSizing: "border-box",

    background: theme.colors.background.page,

    color: theme.colors.text.primary,

    fontFamily: "Segoe UI, sans-serif",
  };

  const cardStyle: CSSProperties = {
    width: "100%",

    maxWidth: `${tokens.card.maxWidth}px`,

    padding: `${tokens.card.padding}px`,

    borderRadius: `${tokens.card.radius}px`,

    background: theme.components.card.background,

    border: `${tokens.border.width}px solid ${theme.components.card.border}`,

    boxShadow: theme.components.card.shadow,

    boxSizing: "border-box",

    textAlign: "center",
  };

  const titleStyle: CSSProperties = {
    margin: 0,

    marginBottom: `${tokens.spacing.small}px`,

    fontSize: `${tokens.typography.heading}px`,

    lineHeight: tokens.lineHeight.heading,

    fontWeight: 700,

    color: theme.typography.heading,
  };

  const messageStyle: CSSProperties = {
    margin: 0,

    marginBottom: `${tokens.spacing.medium}px`,

    fontSize: `${tokens.typography.body}px`,

    lineHeight: tokens.lineHeight.body,

    color: theme.typography.body,
  };

  const buttonStyle: CSSProperties = {
    minWidth: `${tokens.button.minHeight}px`,

    height: `${tokens.button.height}px`,

    padding: `0 ${tokens.button.paddingX}px`,

    borderRadius: `${tokens.button.radius}px`,

    border: `${tokens.border.width}px solid ${
      theme.components.button.primaryBackground
    }`,

    background: theme.components.button.primaryBackground,

    color: theme.components.button.primaryText,

    cursor: "pointer",

    fontSize: `${tokens.button.fontSize}px`,

    fontWeight: 600,

    boxSizing: "border-box",
  };

  return (
    <div style={rootStyle}>
      <div style={cardStyle}>
        <h2 style={titleStyle}>FINORA Business Context Error</h2>

        <p style={messageStyle}>{message}</p>

        <button type="button" onClick={onReturn} style={buttonStyle}>
          Return to Login
        </button>
      </div>
    </div>
  );
}

// ============================================================
// GLOBAL BRANCH ACTIVATION GATE
// ============================================================
//
// STARTUP ORDER:
//
// App Start
//   ->
// Secure Installation Identity
//   ->
// Branch Activation
//   ->
// Existing Login / Authenticated Application
//
// IMPORTANT:
//
// AuthenticatedApplication is not mounted until FINORA branch
// activation is securely confirmed ACTIVE.
// ============================================================

type ActivationGateState =
  | "CHECKING"
  | "ACTIVE"
  | "REQUIRED";

function BranchActivationGate({
  children,
  forceRequired = false,
  onForceRequiredResolved,
}: {
  children: ReactNode;
  forceRequired?: boolean;
  onForceRequiredResolved?:
    () => void;
}) {
  const [state, setState] =
    useState<ActivationGateState>(
      "CHECKING",
    );

  const [
    manualProvisioningPending,
    setManualProvisioningPending,
  ] = useState<boolean>(
    forceRequired,
  );

  const [message, setMessage] =
    useState<string>(
      "Checking secure PAISARULE branch activation...",
    );

  const [retryNonce, setRetryNonce] =
    useState<number>(
      0,
    );

  const [enrollmentExporting, setEnrollmentExporting] =
    useState<boolean>(
      false,
    );

  const [enrollmentExportMessage, setEnrollmentExportMessage] =
    useState<string>(
      "",
    );

  const [enrollmentImporting, setEnrollmentImporting] =
    useState<boolean>(
      false,
    );

  const [enrollmentImportMessage, setEnrollmentImportMessage] =
    useState<string>(
      "",
    );

  const [controlBundleImporting, setControlBundleImporting] =
    useState<boolean>(
      false,
    );

  const [controlBundleImportMessage, setControlBundleImportMessage] =
    useState<string>(
      "",
    );

  const [
    credentialAuthorizationImporting,
    setCredentialAuthorizationImporting,
  ] = useState<boolean>(false);

  const [
    credentialAuthorizationImportMessage,
    setCredentialAuthorizationImportMessage,
  ] = useState<string>("");

  const [
    pricingUpdateImporting,
    setPricingUpdateImporting,
  ] = useState<boolean>(false);

  const [
    pricingUpdateImportMessage,
    setPricingUpdateImportMessage,
  ] = useState<string>("");

  useEffect(() => {
    let active = true;

    async function verifyActivation():
      Promise<void> {

      if (
        manualProvisioningPending
      ) {

        if (active) {
          setState(
            "REQUIRED",
          );

          setMessage(
            "Set up this device for a new PAISARULE branch.",
          );
        }

        return;
      }

      if (active) {
        setState(
          "CHECKING",
        );

        setMessage(
          "Checking secure PAISARULE branch activation...",
        );
      }

      const installationResult =
        await loadFinoraInstallationIdentity();

      if (!active) {
        return;
      }

      if (!installationResult.success) {
        setState(
          "REQUIRED",
        );

        setMessage(
          installationResult.error ??
            "PAISARULE secure installation identity could not be verified.",
        );

        return;
      }

      const installation =
        installationResult.data;

      if (!installation) {
        setState(
          "REQUIRED",
        );

        setMessage(
          "This PAISARULE installation has not yet been provisioned for a registered business branch.",
        );

        return;
      }

      const activationResult =
        await loadFinoraBranchActivation(
          installation.ownerId,
          installation.businessId,
          installation.branchId,
        );

      if (!active) {
        return;
      }

      if (!activationResult.success) {
        setState(
          "REQUIRED",
        );

        setMessage(
          activationResult.error ??
            "PAISARULE branch activation could not be verified.",
        );

        return;
      }

      const activation =
        activationResult.data;

      if (
        !activation ||
        activation.status !== "ACTIVE"
      ) {
        setState(
          "REQUIRED",
        );

        if (!activation) {
          setMessage(
            "This PAISARULE installation does not have an active branch activation.",
          );

          return;
        }

        setMessage(
          `PAISARULE branch activation status is ${activation.status}. An ACTIVE branch activation is required before signing in.`,
        );

        return;
      }

      const controlBridge =
        getFinoraActivationControlBridge();

      const hasRecipientTrust =
        controlBridge?.hasRecipientTrust;

      if (
        typeof hasRecipientTrust ===
          "function"
      ) {
        const recipientTrustResult =
          await hasRecipientTrust();

        if (!active) {
          return;
        }

        if (
          !recipientTrustResult.success ||
          recipientTrustResult.data !== true
        ) {
          setState(
            "REQUIRED",
          );

          setMessage(
            recipientTrustResult.success
              ? "PAISARULE recipient trust must be bootstrapped before signed Control Bundles can be imported."
              : recipientTrustResult.error ??
                  "PAISARULE recipient trust could not be verified.",
          );

          return;
        }
      }

      setState(
        "ACTIVE",
      );

      setMessage(
        "",
      );
    }

    void verifyActivation();

    return () => {
      active = false;
    };
  }, [
    manualProvisioningPending,
    retryNonce,
  ]);

  useEffect(() => {
    if (
      forceRequired &&
      state === "ACTIVE"
    ) {
      onForceRequiredResolved?.();
    }
  }, [
    forceRequired,
    onForceRequiredResolved,
    state,
  ]);

  function handleRetry(): void {
    setManualProvisioningPending(
      false,
    );

    setRetryNonce(
      (current) =>
        current + 1,
    );
  }

  async function handleExportEnrollmentRequest():
    Promise<void> {

    if (enrollmentExporting) {
      return;
    }

    setEnrollmentExporting(
      true,
    );

    setEnrollmentExportMessage(
      "",
    );

    try {
      const controlBridge =
        getFinoraActivationControlBridge();

      const exportEnrollmentRequest =
        controlBridge
          ?.exportInstallationEnrollmentRequest;

      if (
        typeof exportEnrollmentRequest !==
          "function"
      ) {
        setEnrollmentExportMessage(
          "PAISARULE Installation Enrollment Request export is unavailable in this application build.",
        );

        return;
      }

      const result =
        await exportEnrollmentRequest();

      if (!result.success) {
        setEnrollmentExportMessage(
          result.error ??
            "Unable to export the PAISARULE Installation Enrollment Request.",
        );

        return;
      }

      if (result.cancelled) {
        setEnrollmentExportMessage(
          "Installation Enrollment Request export was cancelled.",
        );

        return;
      }

      setEnrollmentExportMessage(
        "Enrollment Request saved as " + result.fileName + ". Transfer this .finora file to PAISARULE Control Center for approval.",
      );
    } catch (error) {
      setEnrollmentExportMessage(
        error instanceof Error
          ? error.message
          : "Unable to export the PAISARULE Installation Enrollment Request.",
      );
    } finally {
      setEnrollmentExporting(
        false,
      );
    }
  }

  async function handleImportEnrollmentResponse():
    Promise<void> {

    if (
      enrollmentImporting ||
      enrollmentExporting
    ) {
      return;
    }

    setEnrollmentImporting(
      true,
    );

    setEnrollmentImportMessage(
      "",
    );

    try {
      const controlBridge =
        getFinoraActivationControlBridge();

      const bootstrapPinnedTrust =
        controlBridge
          ?.bootstrapPinnedRecipientOperationalTrust;

      const importEnrollmentResponse =
        controlBridge
          ?.importInstallationEnrollmentResponse;

      if (
        typeof importEnrollmentResponse !==
          "function"
      ) {
        setEnrollmentImportMessage(
          "PAISARULE trusted Installation Enrollment Response import is unavailable in this application build.",
        );

        return;
      }

      /*
       * Android exposes release-pinned native trust bootstrap.
       * Electron performs enrollment-response verification in
       * the hardened main-process import path using the pinned
       * Control Center fingerprint supplied below.
       */
      if (
        typeof bootstrapPinnedTrust ===
          "function"
      ) {
        const trustResult =
          await bootstrapPinnedTrust();

        const trustAlreadyEstablished =
          trustResult.error
            ?.toLowerCase()
            .includes(
              "already bootstrapped",
            ) === true;

        if (
          !trustResult.success &&
          !trustAlreadyEstablished
        ) {
          setEnrollmentImportMessage(
            trustResult.error ??
              "Unable to initialize PAISARULE release-pinned Control Center trust.",
          );

          return;
        }
      }

      const result =
        await importEnrollmentResponse(
          "6384c74dcf2f1a9232ece849bea73f10adf8ef5b2614837e5647de2f135b7e81",
        );

      if (!result.success) {
        setEnrollmentImportMessage(
          result.error ??
            "Unable to import the PAISARULE Installation Enrollment Response.",
        );

        return;
      }

      if (result.cancelled) {
        setEnrollmentImportMessage(
          "Installation Enrollment Response import was cancelled.",
        );

        return;
      }

      setEnrollmentImportMessage(
        "Enrollment Response verified and installation trust established for " +
          result.businessCode +
          " / " +
          result.branchCode +
          ". Continue with the signed PAISARULE Control Bundle, then check activation.",
      );

      handleRetry();

    } catch (error) {
      setEnrollmentImportMessage(
        error instanceof Error
          ? error.message
          : "Unable to import the PAISARULE Installation Enrollment Response.",
      );

    } finally {
      setEnrollmentImporting(
        false,
      );
    }
  }

  async function handleImportControlBundle():
    Promise<void> {

    if (
      controlBundleImporting ||
      enrollmentImporting ||
      enrollmentExporting
    ) {
      return;
    }

    setControlBundleImporting(
      true,
    );

    setControlBundleImportMessage(
      "",
    );

    try {
      const importControlBundle =
        getFinoraWalletControlBundleImportBridge()?.importControlBundle;

      if (
        typeof importControlBundle !==
          "function"
      ) {
        setControlBundleImportMessage(
          "PAISARULE Control Bundle import is unavailable in this application build.",
        );

        return;
      }

      const result =
        await importControlBundle();

      if (!result.success) {
        setControlBundleImportMessage(
          result.error ??
            "Unable to import the PAISARULE Control Bundle.",
        );

        return;
      }

      if (result.cancelled) {
        setControlBundleImportMessage(
          "PAISARULE Control Bundle import was cancelled.",
        );

        return;
      }

      setControlBundleImportMessage(
        "PAISARULE Control Bundle " +
          result.fileName +
          " was verified and applied. Rechecking branch activation.",
      );

      /*
       * The authoritative main-process importer owns signature,
       * recipient-trust, target, sequence and domain application.
       *
       * Renderer only asks the activation gate to re-read the
       * resulting authoritative state.
       */
      handleRetry();

    } catch (error) {
      setControlBundleImportMessage(
        error instanceof Error
          ? error.message
          : "Unable to import the PAISARULE Control Bundle.",
      );

    } finally {
      setControlBundleImporting(
        false,
      );
    }
  }
  async function handleImportCredentialAuthorization():
    Promise<void> {

    if (
      credentialAuthorizationImporting ||
      pricingUpdateImporting ||
      controlBundleImporting ||
      enrollmentImporting ||
      enrollmentExporting
    ) {
      return;
    }

    setCredentialAuthorizationImporting(true);
    setCredentialAuthorizationImportMessage("");

    try {
      const fn =
        getFinoraActivationControlBridge()
          ?.importCredentialAuthorization;

      if (typeof fn !== "function") {
        setCredentialAuthorizationImportMessage(
          "FINORA Credential Authorization import is unavailable in this application build.",
        );
        return;
      }

      const result =
        await fn();

      if (!result.success) {
        setCredentialAuthorizationImportMessage(
          result.error ??
            "Unable to import FINORA Credential Authorization.",
        );
        return;
      }

      if (result.cancelled) {
        setCredentialAuthorizationImportMessage(
          "FINORA Credential Authorization import was cancelled.",
        );
        return;
      }

      setCredentialAuthorizationImportMessage(
        `PAISARULE Credential Authorization ${String(result.fileName ?? "")} was verified and applied.`,
      );
    }
    catch (error) {
      setCredentialAuthorizationImportMessage(
        error instanceof Error
          ? error.message
          : "Unable to import FINORA Credential Authorization.",
      );
    }
    finally {
      setCredentialAuthorizationImporting(false);
    }
  }

  async function handleImportPricingUpdate():
    Promise<void> {

    if (
      credentialAuthorizationImporting ||
      pricingUpdateImporting ||
      controlBundleImporting ||
      enrollmentImporting ||
      enrollmentExporting
    ) {
      return;
    }

    setPricingUpdateImporting(true);
    setPricingUpdateImportMessage("");

    try {
      const fn =
        getFinoraActivationControlBridge()
          ?.importPricingUpdate;

      if (typeof fn !== "function") {
        setPricingUpdateImportMessage(
          "FINORA Pricing Update import is unavailable in this application build.",
        );
        return;
      }

      const result =
        await fn();

      if (!result.success) {
        setPricingUpdateImportMessage(
          result.error ??
            "Unable to import FINORA Pricing Update.",
        );
        return;
      }

      if (result.cancelled) {
        setPricingUpdateImportMessage(
          "FINORA Pricing Update import was cancelled.",
        );
        return;
      }

      setPricingUpdateImportMessage(
        `PAISARULE Pricing Update ${String(result.fileName ?? "")} was verified and applied.`,
      );
    }
    catch (error) {
      setPricingUpdateImportMessage(
        error instanceof Error
          ? error.message
          : "Unable to import FINORA Pricing Update.",
      );
    }
    finally {
      setPricingUpdateImporting(false);
    }
  }



  if (state === "CHECKING") {
    return (
      <ContextLoadingScreen />
    );
  }

  if (state === "REQUIRED") {
    return (
      <BranchActivationRequired
        message={message}
        onRetry={handleRetry}
        onExportEnrollmentRequest={
          handleExportEnrollmentRequest
        }
        onImportEnrollmentResponse={
          handleImportEnrollmentResponse
        }
        onImportControlBundle={
          handleImportControlBundle
        }
        onImportCredentialAuthorization={
          handleImportCredentialAuthorization
        }
        onImportPricingUpdate={
          handleImportPricingUpdate
        }
        enrollmentExporting={
          enrollmentExporting
        }
        enrollmentExportMessage={
          enrollmentExportMessage
        }
        enrollmentImporting={
          enrollmentImporting
        }
        enrollmentImportMessage={
          enrollmentImportMessage
        }
        controlBundleImporting={
          controlBundleImporting
        }
        controlBundleImportMessage={
          controlBundleImportMessage
        }
        credentialAuthorizationImporting={
          credentialAuthorizationImporting
        }
        credentialAuthorizationImportMessage={
          credentialAuthorizationImportMessage
        }
        pricingUpdateImporting={
          pricingUpdateImporting
        }
        pricingUpdateImportMessage={
          pricingUpdateImportMessage
        }
      />
    );
  }

  return children;
}

// ============================================================
// AUTHENTICATED APPLICATION
// ============================================================

const FINORA_LOGIN_KICKOUT_STAGE =
  "FINORA_LOGIN_KICKOUT_STAGE";

function AuthenticatedApplication() {
  const { context, setContext, setServerReceptionContext, clearContext } = useBusinessContext();

  const { theme } = useTheme();
  /*
   * STARTUP LOGIN GATE
   *
   * A persisted renderer session must never automatically open
   * the ERP after a fresh application start.
   *
   * Successful Login calls handleLogin(), which reads the new
   * authoritative main-process session and enters the ERP.
   */
  const [session, setSession] =
    useState<AuthSession | null>(
      () =>
        getSession(),
    );

  const [contextReady, setContextReady] = useState<boolean>(false);

  const [contextError, setContextError] = useState<string | null>(null);

  /*
   * POST-LOGIN REJECTION REASON
   *
   * Keep authentication/context rejection separate from contextError.
   * contextError may legitimately reset when session becomes null,
   * but the Login screen must still show why the authenticated session
   * was rejected.
   */
  const [
    loginRejectionError,
    setLoginRejectionError,
  ] = useState<string | null>(null);

  // ==========================================================
  // ESTABLISH BUSINESS CONTEXT
  // ==========================================================

  useEffect(() => {
    let active = true;

    async function establishContext(): Promise<void> {
      // FINORA_P1_721X_STARTUP_TRACE
      console.info("FINORA_DIAG APP_CONTEXT_EFFECT_START");
      // FINORA_P1_710I_USB_SESSION_PRESERVE
      // Never clear a newly verified USB session during post-login
      // context initialization. Main-process authorization remains required.
      // The existing rejection/logout paths revoke invalid sessions.
      if (!session) {
        storageManager.setAuthenticatedSessionId(undefined);
        if (active) {
          await clearContext();

          setContextReady(true);

          setContextError(null);
        }

        return;
      }

      // ======================================================
      // MAIN-PROCESS LOGIN SESSION REVALIDATION
      //
      // SECURITY:
      //
      // finora_session in localStorage is only a renderer
      // snapshot. Its identity, role, scope and data context
      // are not trusted until the opaque sessionId is accepted
      // by Electron main-process session authority.
      //
      // Full Electron restart destroys the main in-memory
      // authority. Therefore any stale persisted renderer
      // session fails closed and returns to Login.
      //
      // Business Date is intentionally preserved from the
      // renderer ERP session and is never supplied as security
      // time to the main authority.
      // ======================================================

      console.info("FINORA_DIAG SESSION_PRESENT");
      const currentSessionId =
        session.sessionId;

      async function rejectUnverifiedSession(
        reason:
          string,
      ): Promise<void> {
        console.warn(
          "FINORA LOGIN SESSION REVALIDATION DENIED:",
          reason,
        );

        if (currentSessionId) {
          try {
            await getFinoraLoginSessionBridge()
              ?.invalidate({
                sessionId:
                  currentSessionId,
              });
          }
          catch {
            // Best-effort main-session cleanup only.
          }
        }

        invalidateSession();

        try {
          window.sessionStorage.removeItem(
            FINORA_STORAGE_MODE_SESSION_KEY,
          );
        }
        catch (storageSessionError) {
          console.error(
            "FINORA STORAGE MODE SESSION CLEAR FAILED:",
            storageSessionError,
          );
        }

        await clearContext();

        if (!active) {
          return;
        }

        setSession(
          null,
        );

        setContextReady(
          true,
        );

        setContextError(reason);
        setLoginRejectionError(reason);

        window.sessionStorage.setItem(
          FINORA_LOGIN_KICKOUT_STAGE,
          `SECURE_SESSION_REJECT: ${reason}`,
        );
      }

      if (!session.sessionId) {
        await rejectUnverifiedSession(
          "The persisted PAISARULE session does not contain a secure session ID.",
        );

        return;
      }

      const legacyValidateLoginSession =
        getFinoraLoginSessionBridge()?.validate;

      // FINORA_P1_710Q_SERVER_AUTHORITY
      // A 64-hex Reception Session belongs to Electron Main's
      // server authority, never the legacy login-session store.
      const validateLoginSession: typeof legacyValidateLoginSession =
        /^[a-f0-9]{64}$/.test(session.sessionId)
          ? async (request) => {
              const {
                validateFinoraServerGuardSession,
              } = await import(
                "../services/auth/finoraServerReceptionGuardLifecycle"
              );

              const checked =
                await validateFinoraServerGuardSession(
                  request.sessionId
                );

              type LegacyResponse = Awaited<
                ReturnType<
                  NonNullable<typeof legacyValidateLoginSession>
                >
              >;

              if (
                !checked.success ||
                checked.data.sessionId !== request.sessionId ||
                checked.data.dataContext !== "REAL" ||
                checked.data.storageMode !== "USB"
              ) {
                return {
                  success: false,
                  errorCode: checked.success
                    ? "SERVER_SESSION_SCOPE_MISMATCH"
                    : checked.errorCode,
                } as LegacyResponse;
              }

              // Map an independently validated Main principal
              // into the existing App context initialization.
              return {
                success: true,
                data: checked.data,
              } as unknown as LegacyResponse;
            }
          : legacyValidateLoginSession;

      if (
        typeof validateLoginSession !==
          "function"
      ) {
        await rejectUnverifiedSession(
          "PAISARULE secure login-session validation is unavailable in this application build.",
        );

        return;
      }

      let validationResult:
        Awaited<
          ReturnType<
            typeof validateLoginSession
          >
        > | undefined;

// FINORA RENDERER RELOAD SESSION RETRY
//
// Ctrl+R recreates only the renderer. The main-process
// authenticated session remains authoritative.
// A transient IPC/navigation race must therefore not
// invalidate an otherwise valid authenticated session.
// Explicit validation denial below still fails closed.
for (let attempt = 0; attempt < 3; attempt += 1) {
  try {
    validationResult =
      await validateLoginSession({
        sessionId:
          session.sessionId,
      });

    break;
  }
  catch {
    if (attempt < 2) {
      await new Promise<void>(
        (resolve) =>
          window.setTimeout(resolve, 150),
      );
    }
  }
}

if (!validationResult) {
  setContextReady(false);

  setContextError(
    "PAISARULE secure session could not be revalidated after renderer reload. Please retry the reload.",
  );

  return;
}
      if (!active) {
        return;
      }

      // FINORA FRESH APP STALE SESSION CLEANUP
      //
      // Ctrl+R keeps the Electron main process alive, so a valid
      // main-process session remains available and revalidates.
      // A full app restart intentionally loses that in-memory
      // session. In that specific SESSION_NOT_FOUND case, clear
      // only the stale renderer snapshot and show a clean Login.
      if (
        !validationResult.success &&
        (
          validationResult.errorCode === "SESSION_NOT_FOUND" ||
          (
            /^[a-f0-9]{64}$/.test(session.sessionId) &&
            validationResult.errorCode === "SERVER_SESSION_REQUIRED"
          )
        )
      ) {
        invalidateSession();

        try {
          window.sessionStorage.removeItem(
            FINORA_STORAGE_MODE_SESSION_KEY,
          );

          window.sessionStorage.removeItem(
            FINORA_LOGIN_KICKOUT_STAGE,
          );
        }
        catch {
          // Session cleanup is best-effort only.
        }

        await clearContext();

        if (!active) {
          return;
        }

        setSession(null);
        setContextReady(true);
        setContextError(null);
        setLoginRejectionError(null);

        return;
      }

      console.info(
        validationResult.success
          ? "FINORA_DIAG SESSION_REVALIDATION_PASS"
          : "FINORA_DIAG SESSION_REVALIDATION_FAIL"
      );
      if (
        !validationResult.success
      ) {
        await rejectUnverifiedSession(
          "SESSION_VALIDATION_FAILED [" +
            String(validationResult.errorCode ?? "UNKNOWN") +
            "]. " +
            (validationResult.error ??
              "The persisted PAISARULE login session is no longer valid."),
        );

        return;
      }

      const authoritativeSession =
        validationResult.data;

      if (
        authoritativeSession.sessionId !==
          session.sessionId
      ) {
        await rejectUnverifiedSession(
          "FINORA secure login-session identity mismatch.",
        );

        return;
      }

      // FINORA_P1_718J_VERIFIED_SERVER_RECEPTION
      // A 64-hex ID alone never grants access. The existing
      // Main validation above must have succeeded first.
      const serverReceptionAuthorized =
        /^[a-f0-9]{64}$/.test(session.sessionId) &&
        validationResult.success === true &&
        authoritativeSession.sessionId === session.sessionId &&
        authoritativeSession.dataContext === "REAL" &&
        authoritativeSession.storageMode === "USB" &&
        authoritativeSession.role === "OWNER";

      // FINORA AUTHORITATIVE STORAGE RESTORE
      //
      // Renderer sessionStorage is convenience state only.
      // After main-process session validation succeeds, restore
      // LOCAL/USB from the authoritative session so renderer
      // reload cannot incorrectly kick a valid owner to Login.
      try {
        window.sessionStorage.setItem(
          FINORA_STORAGE_MODE_SESSION_KEY,
          authoritativeSession.storageMode,
        );
      }
      catch (storageSessionError) {
        console.error(
          "FINORA AUTHORITATIVE STORAGE MODE RESTORE FAILED:",
          storageSessionError,
        );
      }
      storageManager.setAuthenticatedSessionId(
        authoritativeSession.sessionId,
      );

      const revalidatedSession:
        AuthSession = {
        userId:
          authoritativeSession.userId,

        username:
          authoritativeSession.username,

        fullName:
          authoritativeSession.fullName,

        role:
          authoritativeSession.role,

        loginTime:
          authoritativeSession.loginTime,

        businessDate:
          session.businessDate,

        sessionId:
          authoritativeSession.sessionId,

        lastActivity:
          authoritativeSession.lastActivity,

        ownerId:
          authoritativeSession.ownerId,

        businessId:
          authoritativeSession.businessId,

        branchId:
          authoritativeSession.branchId,

        dataContext:
          authoritativeSession.dataContext,

        ...(
          authoritativeSession.demoId ===
            undefined
            ? {}
            : {
                demoId:
                  authoritativeSession.demoId,
              }
        ),
      };

      const persistedRevalidatedSession =
        persistRevalidatedSessionSnapshot(
          revalidatedSession,
        );

      if (!persistedRevalidatedSession) {
        await rejectUnverifiedSession(
          "The authoritative PAISARULE login session could not be reconciled with the renderer session.",
        );

        return;
      }

      // FINORA SESSION REVALIDATION STABILITY
      //
      // validateFinoraBranchLoginSession() refreshes authoritative
      // lastActivity on every successful validation. lastActivity is
      // therefore intentionally excluded from equality below.
      // Identity, role, branch scope and data context remain exact.
      // The refreshed authoritative snapshot is still persisted.
      const rendererSnapshotMatchesAuthority =
        session.userId ===
          persistedRevalidatedSession.userId &&
        session.username ===
          persistedRevalidatedSession.username &&
        session.fullName ===
          persistedRevalidatedSession.fullName &&
        session.role ===
          persistedRevalidatedSession.role &&
        session.loginTime ===
          persistedRevalidatedSession.loginTime &&
        session.businessDate ===
          persistedRevalidatedSession.businessDate &&
        session.sessionId ===
          persistedRevalidatedSession.sessionId &&
        session.ownerId ===
          persistedRevalidatedSession.ownerId &&
        session.businessId ===
          persistedRevalidatedSession.businessId &&
        session.branchId ===
          persistedRevalidatedSession.branchId &&
        session.dataContext ===
          persistedRevalidatedSession.dataContext &&
        session.demoId ===
          persistedRevalidatedSession.demoId;

      console.info(
        rendererSnapshotMatchesAuthority
          ? "FINORA_DIAG SESSION_SNAPSHOT_MATCH"
          : "FINORA_DIAG SESSION_SNAPSHOT_RECONCILE"
      );
      if (
        !rendererSnapshotMatchesAuthority
      ) {
        setContextReady(
          false,
        );

        setContextError(
          null,
        );

        setSession(
          persistedRevalidatedSession,
        );

        return;
      }

      if (
        !session.userId ||
        !session.ownerId ||
        !session.businessId ||
        !session.branchId
      ) {
        if (active) {
          await clearContext();

          setContextReady(false);

          setContextError(
            "The authenticated user does not have a complete FINORA business context.",
          );
        }

        return;
      }

      if (session.dataContext === "DEMO" && !session.demoId) {
        if (active) {
          await clearContext();

          setContextReady(false);

          setContextError(
            "The authenticated DEMO session does not contain a valid Demo ID.",
          );
        }

        return;
      }

      if (active) {
        setContextReady(false);

        setContextError(null);
      }

      // ======================================================
      // SIGNED BRANCH ACCESS GRANT
      //
      // This check occurs AFTER credential/session identity is
      // available but BEFORE storage selection or BusinessContext
      // can expose branch data.
      //
      // Trusted runtime/system time is used by the evaluator.
      // FINORA Business Date is deliberately not involved.
      //
      // COMMERCIAL EXPIRY POLICY:
      //
      // DEMO EXPIRED:
      //   deny authenticated access completely.
      //
      // REGISTERED EXPIRED:
      //   retain read-only application access.
      //   Revenue writes are denied by Phase 5 write guards.
      // ======================================================

      async function denyAuthenticatedBranchAccess(
        reason: string,
      ): Promise<void> {

        console.warn(
          "FINORA AUTHENTICATED BRANCH ACCESS DENIED:",
          reason,
        );

        invalidateSession();

        try {
          window.sessionStorage.removeItem(
            FINORA_STORAGE_MODE_SESSION_KEY,
          );
        } catch (storageSessionError) {
          console.error(
            "FINORA STORAGE MODE SESSION CLEAR FAILED:",
            storageSessionError,
          );
        }

        await clearContext();

        if (!active) {
          return;
        }

        setSession(null);

        setContextReady(true);

        setContextError(reason);
        setLoginRejectionError(reason);

        window.sessionStorage.setItem(
          FINORA_LOGIN_KICKOUT_STAGE,
          `SECURE_SESSION_REJECT: ${reason}`,
        );
      }

      if (!serverReceptionAuthorized) {
      const accessAuthorityResult =
        await evaluateAuthoritativeFinoraBranchAccess(
          session.userId,
          session.ownerId,
          session.businessId,
          session.branchId,
        );

      if (!active) {
        return;
      }

      if (
        !accessAuthorityResult.success ||
        !accessAuthorityResult.data
      ) {
        await denyAuthenticatedBranchAccess(
          accessAuthorityResult.error ??
            "Unable to resolve authoritative FINORA Branch Access.",
        );

        return;
      }

      const accessDecision =
        accessAuthorityResult.data;

      const accessGrant =
        accessDecision.grant;

      if (!accessGrant) {
        await denyAuthenticatedBranchAccess(
          accessDecision.reason,
        );

        return;
      }

      const grantIdentityMatches =
        accessGrant.userId ===
          session.userId &&
        accessGrant.ownerId ===
          session.ownerId &&
        accessGrant.businessId ===
          session.businessId &&
        accessGrant.branchId ===
          session.branchId;

      const grantContextMatches =
        session.dataContext ===
          "DEMO"
          ? (
              accessGrant.accessType ===
                "DEMO" &&
              accessGrant.demoId ===
                session.demoId
            )
          : (
              accessGrant.accessType ===
                "REGISTERED" &&
              session.demoId ===
                undefined
            );

      if (
        !grantIdentityMatches ||
        !grantContextMatches
      ) {
        await denyAuthenticatedBranchAccess(
          "The authenticated FINORA session does not match its signed Branch Access Grant.",
        );

        return;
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
        await denyAuthenticatedBranchAccess(
          accessDecision.reason,
        );

        return;
      }
      // Legacy registration state is handled by access authority.
      // Server subscription eligibility remains enforced separately.

      // Legacy registration storage entitlement stays mandatory.
      const legacyStorageMode =
        authoritativeSession.storageMode;

      if (accessGrant.storageMode !== legacyStorageMode) {
        await denyAuthenticatedBranchAccess(
          "PAISARULE signed Branch Access storage entitlement mismatch."
        );
        return;
      }
      }

      // ======================================================
      // RESTORE AUTHENTICATED STORAGE MODE
      //
      // StorageManager defaults to USB after renderer reload.
      //
      // Therefore LOCAL / USB must be restored from the
      // authenticated login session BEFORE repositories or
      // Business Context can expose application data.
      //
      // SECURITY:
      //
      // Revalidate the selected per-user storage entitlement
      // before restoring storage or exposing business data.
      // Suspended/revoked entitlement must invalidate an
      // already-persisted authenticated session.
      // ======================================================

      const storageMode =
        getAuthenticatedStorageMode();

      if (!storageMode) {
        console.warn(
          "FINORA AUTHENTICATED STORAGE MODE INVALID OR MISSING.",
        );

        invalidateSession();

        try {
          window.sessionStorage.removeItem(
            FINORA_STORAGE_MODE_SESSION_KEY,
          );
        } catch (storageSessionError) {
          console.error(
            "FINORA STORAGE MODE SESSION CLEAR FAILED:",
            storageSessionError,
          );
        }

        await clearContext();

        if (!active) {
          return;
        }

        setSession(null);

        setContextReady(true);

        setContextError("Authenticated PAISARULE storage mode is missing or invalid.");
        setLoginRejectionError(
          "Authenticated PAISARULE storage mode is missing or invalid.",
        );

        window.sessionStorage.setItem(
          FINORA_LOGIN_KICKOUT_STAGE,
          "STORAGE_MODE_MISSING",
        );

        return;
      }

      const entitlementStorageMode =
        storageMode === StorageMode.USB
          ? "USB"
          : "LOCAL";

      if (
        serverReceptionAuthorized &&
        authoritativeSession.storageMode !== entitlementStorageMode
      ) {
        await denyAuthenticatedBranchAccess(
          "Server Reception storage authority mismatch."
        );
        return;
      }
      /*
       * MAIN-PROCESS SESSION AUTHORITY OWNS STORAGE ENTITLEMENT.
       *
       * At this point the opaque PAISARULE login session has already been
       * revalidated by Electron main. The main login/session authority
       * verifies the signed Branch Access Grant, exact branch scope and
       * logical LOCAL/USB storage entitlement.
       *
       * Do not call hasActiveFinoraStorageEntitlement() again here:
       * that helper additionally enforces the historical native
       * installation binding and can reject a valid USB login after the
       * main-process authority has already authenticated it.
       *
       * Renderer continues to verify that the signed Branch Access
       * storage mode matches the authenticated selected storage mode.
       */

      console.info("FINORA_DIAG STORAGE_SELECTION_START");
      const storageResult =
        await storageManager.selectStorageMode(
          storageMode,
        );
      console.info(
        storageResult.success
          ? "FINORA_DIAG STORAGE_SELECTION_PASS"
          : "FINORA_DIAG STORAGE_SELECTION_FAIL"
      );

      if (!active) {
        return;
      }

      if (!storageResult.success) {
        // Show the actual failure; never unlock Reception.
        setContextReady(true);

        setContextError(
          storageResult.error ??
            "Unable to restore the authenticated PAISARULE storage mode.",
        );

        return;
      }

      // ======================================================
      // AUTHORITATIVE SIGNED BUSINESS / BRANCH PROFILE
      //
      // Storage selection has succeeded, but branch data must
      // not become active until the exact provisioned profile
      // is available for this authenticated scope.
      // ======================================================

      const businessProfileResult = serverReceptionAuthorized
        ? null
        :
        await loadFinoraPortableBusinessProfile(
          session.sessionId,
        );

      if (!active) {
        return;
      }

      if (
        !serverReceptionAuthorized &&
        (!businessProfileResult?.success ||
        !businessProfileResult?.data)
      ) {
        setContextReady(false);

        setContextError(
          businessProfileResult?.error ??
            "The signed FINORA Business Profile is required for this branch.",
        );

        return;
      }

      const businessProfile =
        businessProfileResult?.data;

      // ======================================================
      // LEGACY USB TENANT-SCOPE MIGRATION
      //
      // finora-electron.d.ts deliberately keeps `usb` opaque.
      // USBStorageAdapter owns its existing narrow bridge
      // contract. This lifecycle needs only one additional
      // operation, so it narrows that opaque value locally.
      //
      // SECURITY:
      //
      // - Main-validated session controls USB/REAL gate.
      // - Renderer sends only opaque sessionId.
      // - Tenant IDs are re-resolved in Electron main.
      // - LOCAL and DEMO never invoke this migration.
      // - Non-Electron runtimes have no window.finora USB
      //   bridge and therefore do not enter this Electron path.
      // ======================================================

      if (
        authoritativeSession.storageMode ===
          "USB" &&
        authoritativeSession.dataContext ===
          "REAL"
      ) {
        type LegacyTenantMigrationResult =
          | {
              success:
                true;

              data: {
                migratedRecordCount:
                  number;

                totalRecordCount:
                  number;

                alreadyScoped:
                  boolean;
              };
            }
          | {
              success:
                false;

              error:
                string;
            };

        type LegacyTenantMigrationBridge = {
          migrateLegacyTenantScope?:
            (
              request: {
                sessionId:
                  string;
              },
            ) =>
              Promise<
                LegacyTenantMigrationResult
              >;
        };

        const opaqueUsbBridge =
          window.finora?.usb;

        const migrationBridge =
          (
            opaqueUsbBridge &&
            typeof opaqueUsbBridge ===
              "object"
          )
            ? (
                opaqueUsbBridge as
                  LegacyTenantMigrationBridge
              )
            : undefined;

        const migrateLegacyTenantScope =
          migrationBridge
            ?.migrateLegacyTenantScope;

        if (
          migrationBridge &&
          typeof migrateLegacyTenantScope !==
            "function"
        ) {
          setContextReady(false);

          setContextError(
            "PAISARULE legacy USB tenant-scope migration capability is unavailable.",
          );

          return;
        }

        if (
          typeof migrateLegacyTenantScope ===
          "function"
        ) {
          const migrationResult =
            await migrateLegacyTenantScope({
              sessionId:
                authoritativeSession.sessionId,
            });

          if (!active) {
            return;
          }

          if (!migrationResult.success) {
            setContextReady(false);

            setContextError(
              migrationResult.error ||
                "Unable to establish the authenticated PAISARULE USB tenant scope.",
            );

            return;
          }
        }
      }

      // ======================================================
      // ESTABLISH BUSINESS / DATA CONTEXT
      // ======================================================

      console.info("FINORA_DIAG BUSINESS_CONTEXT_START");
      const result = serverReceptionAuthorized
        ? await setServerReceptionContext({
            ownerId: authoritativeSession.ownerId,
            businessId: authoritativeSession.businessId,
            branchId: authoritativeSession.branchId,
          })
        : await setContext({
        ownerId: session.ownerId,

        businessId: session.businessId,

        branchId: session.branchId,

        dataContext: session.dataContext,

        demoId: session.demoId,

        businessProfile,
      });

      if (!active) {
        return;
      }

      console.info(
        result.success
          ? "FINORA_DIAG BUSINESS_CONTEXT_PASS"
          : "FINORA_DIAG BUSINESS_CONTEXT_FAIL"
      );
      if (!result.success) {
        // Render the error screen, not an infinite spinner.
        setContextReady(true);

        setContextError(
          result.error ?? "Unable to establish FINORA business context.",
        );

        return;
      }

            // FINORA_P1_711Q_POST_CONTEXT_BIND
      // setContext clears the USB session binding.
      // Rebind only after independent Electron Main validation.
      if (
        authoritativeSession.storageMode === "USB" &&
        authoritativeSession.dataContext === "REAL"
      ) {
        const { validateFinoraServerGuardSession } =
          await import(
            "../services/auth/finoraServerReceptionGuardLifecycle"
          );

        const verified =
          await validateFinoraServerGuardSession(
            authoritativeSession.sessionId
          );

        if (!active) return;

        if (
          !verified.success ||
          verified.data.sessionId !== authoritativeSession.sessionId ||
          verified.data.userId !== authoritativeSession.userId ||
          verified.data.username !== authoritativeSession.username ||
          verified.data.ownerId !== authoritativeSession.ownerId ||
          verified.data.businessId !== authoritativeSession.businessId ||
          verified.data.branchId !== authoritativeSession.branchId ||
          verified.data.storageMode !== "USB" ||
          verified.data.dataContext !== "REAL"
        ) {
          storageManager.setAuthenticatedSessionId(undefined);
          setContextReady(false);
          setContextError(
            "PAISARULE server-verified USB session handoff failed."
          );
          return;
        }

        storageManager.setAuthenticatedSessionId(
          authoritativeSession.sessionId
        );
      }

      if (!active) return;

console.info("FINORA_DIAG RECEPTION_CONTEXT_READY");
setContextReady(true);

      setContextError(null);
    }

    void establishContext().catch(() => {
      console.error("FINORA_DIAG CONTEXT_UNHANDLED_FAILURE");
      if (active) {
        setContextError("Secure business context initialization failed.");
        setContextReady(true);
      }
    });

    return () => {
      active = false;
    };
  // FINORA_P1_721Z2_RECONCILIATION
  }, [session, setContext, setServerReceptionContext, clearContext]);

  // ==========================================================
  // LOGIN
  // ==========================================================

  // FINORA_P1_736U_FRESH_LOGIN_RECOVERY
  // Clear stale rejection UI only after a new login session exists.
  // Reception authorization remains subject to server revalidation.
  function handleLogin(): void {
    const nextSession = getSession();

    if (!nextSession?.sessionId) {
      return;
    }

    try {
      window.sessionStorage.removeItem(
        FINORA_LOGIN_KICKOUT_STAGE,
      );
    } catch {
      // Session storage cleanup must not grant authentication.
    }

    setLoginRejectionError(null);
    setContextError(null);
    setContextReady(false);
    setSession(nextSession);
  }

  // ==========================================================
  // LOGOUT
  // ==========================================================

  async function handleLogout():
    Promise<void> {
    // FINORA_P1_697J_WINDOWS_ACCOUNT_LOGOUT
    // Only the Electron Main Process can clear its private Wallet token.
    // Never pass the token to the renderer.
    try {
      const accountHost = window as Window & {
        finoraAccountSession?: {
          logout: () => Promise<{
            success: boolean;
            localCleared: boolean;
            serverRevoked: boolean;
            errorCode?: string;
          }>;
        };
      };

      if (accountHost.finoraAccountSession?.logout) {
        const exit = await accountHost.finoraAccountSession.logout();

        if (exit.localCleared !== true) {
          console.warn(
            "[FINORA LOGOUT] Account Session cleanup not confirmed"
          );
        }
      }
    } catch {
      console.warn(
        "[FINORA LOGOUT] Account Session bridge unavailable"
      );
    }

    // FINORA_P1_695L_ANDROID_LOGOUT
    // Clear the native Android Wallet bearer before any
    // renderer/session invalidation. Never expose the bearer.
    try {
      const {
        Capacitor,
        registerPlugin,
      } = await import("@capacitor/core");

      if (
        Capacitor.isNativePlatform() &&
        Capacitor.getPlatform() === "android"
      ) {
        const nativeControl = registerPlugin<{
          clearServerWalletSession(): Promise<{
            success: boolean;
            localCleared?: boolean;
            serverRevoked?: boolean;
            errorCode?: string;
          }>;
        }>("FinoraControl");

        const nativeExit =
          await nativeControl.clearServerWalletSession();

        if (nativeExit?.localCleared !== true) {
          setContextError(
            "Unable to clear Android Wallet access. Please retry Logout.",
          );
          return;
        }

        if (nativeExit.serverRevoked !== true) {
          console.warn(
            "FINORA Android Wallet cleared locally; server revocation unconfirmed.",
          );
        }
      }
    } catch {
      setContextError(
        "Unable to securely end Android Wallet access. Please retry Logout.",
      );
      return;
    }
    // FINORA_P551C: revoke before business invalidation clears the token.
    const walletExit = await endFinoraServerWalletAccess();
    if (
      walletExit.serverStatus !== "BRIDGE_UNAVAILABLE" &&
      !walletExit.localCleared
    ) {
      setContextError(
        "Unable to clear wallet access. Please try Logout again.",
      );
      return;
    }

    if (
      walletExit.localCleared &&
      walletExit.serverStatus !== "REVOKED" &&
      walletExit.serverStatus !== "NO_LOCAL_SESSION"
    ) {
      console.warn("FINORA wallet access cleared locally; server revocation unconfirmed.");
    }

    const currentSessionId =
      session?.sessionId;

    // --------------------------------------------------------
    // MAIN-PROCESS SESSION INVALIDATION
    //
    // Explicit Logout revokes the opaque main-process session
    // before the renderer removes its local snapshot.
    // --------------------------------------------------------

    async function completeMainSessionLogout():
      Promise<boolean> {
      if (!currentSessionId) {
        return true;
      }

      const invalidateLoginSession =
        getFinoraLoginSessionBridge()
          ?.invalidate;

      if (
        typeof invalidateLoginSession !==
          "function"
      ) {
        console.warn(
          "FINORA MAIN LOGIN SESSION INVALIDATION IS UNAVAILABLE.",
        );

        setContextError(
          "FINORA could not securely end the active login session. Please try Logout again.",
        );

        return false;
      }

      try {
        const invalidationResult =
          await invalidateLoginSession({
            sessionId:
              currentSessionId,
          });

        if (!invalidationResult.success) {
          console.warn(
            "FINORA MAIN LOGIN SESSION INVALIDATION DENIED:",
            invalidationResult.errorCode,
            invalidationResult.error,
          );

          setContextError(
            "FINORA could not securely end the active login session. Please try Logout again.",
          );

          return false;
        }

        // invalidated=false means the bearer was already
        // absent in main-process authority. The secure
        // postcondition is therefore already satisfied.

        return true;
      }
      catch (mainLogoutError) {
        console.warn(
          "FINORA MAIN LOGIN SESSION INVALIDATION FAILED:",
          mainLogoutError,
        );

        setContextError(
          "FINORA could not securely end the active login session. Please try Logout again.",
        );

        return false;
      }
    }

    const mainSessionLogoutComplete =
      await completeMainSessionLogout();

    if (!mainSessionLogoutComplete) {
      return;
    }

    // Existing renderer logout preserves the explicit user
    // LOGOUT audit and removes the persisted session snapshot.

    logout();

    await clearContext();

    setSession(
      null,
    );

    setContextReady(
      true,
    );

    setContextError(
      null,
    );

    const navigation =
      createDefaultNavigationState();

    writeNavigationState(
      navigation,
      true,
    );
  }

  // ==========================================================
  // AUTHENTICATION GATE
  // ==========================================================

  if (!session) {
    return (
      <>
                        {/* FINORA LOGIN KICKOUT DIAGNOSTIC */}
        {window.sessionStorage.getItem(
          FINORA_LOGIN_KICKOUT_STAGE,
        ) && (
          <div
            role="alert"
            style={{
              position: "fixed",
              top: "16px",
              left: "50%",
              transform: "translateX(-50%)",
              zIndex: 100000,
              width: "min(900px, calc(100% - 32px))",
              padding: "12px 16px",
              border: "2px solid #b91c1c",
              borderRadius: "10px",
              background: "#fff",
              color: "#991b1b",
              fontFamily: "Inter, sans-serif",
              fontSize: "14px",
              fontWeight: 700,
            }}
          >
            {window.sessionStorage.getItem(
              FINORA_LOGIN_KICKOUT_STAGE,
            )}
          </div>
        )}
        {/* FINORA POST LOGIN REJECTION ALERT */}
        {(loginRejectionError || contextError) && (
          <div
            role="alert"
            style={{
              position: "fixed",
              top: "16px",
              left: "50%",
              transform: "translateX(-50%)",
              zIndex: 99999,
              width: "min(760px, calc(100% - 32px))",
              padding: "12px 16px",
              border: "1px solid rgba(220, 38, 38, 0.45)",
              borderRadius: "10px",
              background: "#fff",
              color: "#991b1b",
              boxShadow: "0 8px 24px rgba(0,0,0,0.15)",
              fontFamily: "Inter, sans-serif",
              fontSize: "13px",
              lineHeight: 1.5,
            }}
          >
            {loginRejectionError || contextError}
          </div>
        )}

        <Login onLogin={handleLogin} />
      </>
    );
  }

  // ==========================================================
  // BUSINESS CONTEXT ERROR
  // ==========================================================

  if (contextError) {
    return (
      <BusinessContextErrorScreen
        message={contextError}
        onReturn={handleLogout}
      />
    );
  }

  // ==========================================================
  // CONTEXT INITIALIZATION
  // ==========================================================

  if (!contextReady || !context) {
    return <ContextLoadingScreen />;
  }

  // ==========================================================
  // AUTHENTICATED APPLICATION
  // ==========================================================

  return (
    <AuthenticatedV2Application session={session} onLogout={handleLogout} />
  );
}

// ============================================================
// AUTHENTICATED V2 APPLICATION
// ============================================================

interface AuthenticatedV2ApplicationProps {
  session: AuthSession;

  onLogout(): void;
}

function AuthenticatedV2Application({
  session,

  onLogout,
}: AuthenticatedV2ApplicationProps) {
  // ==========================================================
  // INITIAL NAVIGATION
  // ==========================================================

  const [navigation, setNavigation] = useState<NavigationState>(() => {
    const current = readNavigationState();

    writeNavigationState(current, true);

    return current;
  });

  const page = navigation.page;

  // ==========================================================
  // CURRENT PAGE REFRESH
  // ==========================================================

  const [pageRefreshKey, setPageRefreshKey] = useState<number>(0);

  function allowCloudLoanNavigation(): boolean {
    try {
      const query = new Event(
        "PAISARULE_CLOUD_LOAN_EXIT_QUERY_D521",
        { cancelable: true },
      );

      if (window.dispatchEvent(query)) {
        return true;
      }

      return window.confirm(
        "Your latest Loan Application changes have not been confirmed by Cloud Save. Leaving now may lose unsaved changes. Your last confirmed Cloud Draft remains available. Leave this page?",
      );
    } catch {
      return false;
    }
  }

  function handleGuardedOwnerLogout(): void {
    if (!allowCloudLoanNavigation()) {
      return;
    }

    onLogout();
  }

  function handleRefreshCurrentPage(): void {
    if (!allowCloudLoanNavigation()) {
      return;
    }
    if (page === "customerDepartment") {
      window.dispatchEvent(
        new CustomEvent(
          CUSTOMER_DEPARTMENT_REFRESH_EVENT,
        ),
      );

      return;
    }

    // PAISARULE_C129_R19_COLLECTION_BRAND_EVENT
    // Keep the active Collections workspace mounted.
    // The workspace listener will refresh data without navigation.
    if (page === "collections" && collectionStudioOpen) {
      window.dispatchEvent(
        new CustomEvent("PAISARULE_COLLECTION_BRAND_REFRESH"),
      );
      return;
    }

    setPageRefreshKey(
      (currentKey) => currentKey + 1,
    );
  }

  // ==========================================================
  // OWNER NOTIFICATION UNREAD COUNT
  // ==========================================================

  const [
    notificationUnreadCount,
    setNotificationUnreadCount,
  ] = useState<number>(0);

  // ==========================================================
  // OWNER NOTIFICATION UNREAD LIFECYCLE
  //
  // The authenticated App boundary owns the authoritative
  // Owner / Business / Branch scope.
  //
  // Initial load reads persisted Owner unread state.
  // Notification-domain changes refresh only the matching
  // authenticated scope.
  //
  // Delivery-only changes do not affect the global unread badge.
  // ==========================================================

  useEffect(() => {
    let active =
      true;

    let loadGeneration =
      0;

    const notificationScope = {
      ownerId:
        session.ownerId ?? "",

      businessId:
        session.businessId ?? "",

      branchId:
        session.branchId ?? "",
    };

    setNotificationUnreadCount(
      0,
    );

    if (
      !notificationScope.ownerId ||
      !notificationScope.businessId ||
      !notificationScope.branchId
    ) {
      return () => {
        active =
          false;
      };
    }

    async function refreshUnreadCount():
      Promise<void> {
      const generation =
        ++loadGeneration;

      const result =
        await notificationCenterService
          .loadUnreadCount(
            notificationScope,
          );

      if (
        !active ||
        generation !==
          loadGeneration
      ) {
        return;
      }

      if (!result.success) {
        console.warn(
          "FINORA Notification unread count refresh failed:",
          result.error,
        );

        return;
      }

      setNotificationUnreadCount(
        result.count,
      );
    }

    const unsubscribe =
      subscribeNotificationDataChanged(
        (detail) => {
          if (
            detail.resource !==
              "NOTIFICATION" ||
            !notificationDataChangeMatchesScope(
              detail,

              notificationScope,
            )
          ) {
            return;
          }

          void refreshUnreadCount();
        },
      );

    void refreshUnreadCount();

    return () => {
      active =
        false;

      loadGeneration +=
        1;

      unsubscribe();
    };
  }, [
    session.ownerId,
    session.businessId,
    session.branchId,
  ]);
  // ==========================================================
  // SCHEDULED NOTIFICATION LIFECYCLE
  //
  // AuthenticatedV2Application mounts only after:
  //
  // - authenticated session validation
  // - storage mode restoration
  // - storage entitlement validation
  // - Business / Data Context establishment
  //
  // Therefore this is the stable application boundary for the
  // scheduled Notification lifecycle.
  //
  // Page navigation does not remount this component.
  // Logout / authenticated scope replacement stops the lifecycle.
  // ==========================================================

  useEffect(() => {
    const notificationScope = {
      ownerId:
        session.ownerId ?? "",

      businessId:
        session.businessId ?? "",

      branchId:
        session.branchId ?? "",
    };

    scheduledLoanNotificationSchedulerLifecycle.start({
      scope:
        notificationScope,
    });

    notificationDeliveryLifecycle.start({
      scope:
        notificationScope,
    });

    return () => {
      scheduledLoanNotificationSchedulerLifecycle.stop();

      notificationDeliveryLifecycle.stop();
    };
  }, [
    session.ownerId,
    session.businessId,
    session.branchId,
  ]);

  // ==========================================================
  // CUSTOMER WIZARD NAVIGATION STATE
  // ==========================================================

  const [customerWizardOpen, setCustomerWizardOpen] = useState<boolean>(false);

  // ==========================================================
  // LOAN STUDIO NAVIGATION STATE
  // ==========================================================

  const [loanStudioOpen, setLoanStudioOpen] = useState<boolean>(false);

  const [collectionStudioOpen, setCollectionStudioOpen] =
    useState<boolean>(false);

  const [
    collectionCreateGate,
    setCollectionCreateGate,
  ] = useState<FinoraWalletEntryGateResult | null>(
    null,
  );

  // ==========================================================
  useEffect(() => {
    let active = true;

    void (async () => {
      try {
        const context =
          requireBusinessContext();

        const ownerId =
          context.ownerId?.trim() ?? "";

        const businessId =
          context.businessId?.trim() ?? "";

        const branchId =
          context.branchId?.trim() ?? "";

        if (
          !ownerId ||
          !businessId ||
          !branchId
        ) {
          if (active) {
            setCollectionCreateGate(null);
          }

          return;
        }

        const gate =
          await resolveCollectionCreateWalletEntryGate({
            ownerId,
            businessId,
            branchId,
          });

        if (active) {
          setCollectionCreateGate(gate);
        }
      } catch (error) {
        console.error(
          "[FINORA APP] Unable to resolve Collection Wallet Entry Gate:",
          error,
        );

        if (active) {
          setCollectionCreateGate(null);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return subscribeWalletBalanceUpdates(() => {
      void (async () => {
        try {
          const context =
            requireBusinessContext();

          const ownerId =
            context.ownerId?.trim() ?? "";

          const businessId =
            context.businessId?.trim() ?? "";

          const branchId =
            context.branchId?.trim() ?? "";

          if (
            !ownerId ||
            !businessId ||
            !branchId
          ) {
            setCollectionCreateGate(null);

            return;
          }

          const gate =
            await resolveCollectionCreateWalletEntryGate({
              ownerId,
              businessId,
              branchId,
            });

          setCollectionCreateGate(gate);
        } catch (error) {
          console.error(
            "[FINORA APP] Unable to refresh Collection Wallet Entry Gate:",
            error,
          );

          setCollectionCreateGate(null);
        }
      })();
    });
  }, []);
  // CUSTOMER WIZARD NAVIGATION BRIDGE
  // ==========================================================

  useEffect(() => {
    function handleWizardOpen(): void {
      setCustomerWizardOpen(true);
    }

    function handleWizardClose(): void {
      setCustomerWizardOpen(false);
    }

    window.addEventListener(
      CUSTOMER_WIZARD_OPEN_EVENT,

      handleWizardOpen,
    );

    window.addEventListener(
      CUSTOMER_WIZARD_CLOSE_EVENT,

      handleWizardClose,
    );

    return () => {
      window.removeEventListener(
        CUSTOMER_WIZARD_OPEN_EVENT,

        handleWizardOpen,
      );

      window.removeEventListener(
        CUSTOMER_WIZARD_CLOSE_EVENT,

        handleWizardClose,
      );
    };
  }, []);

  // ==========================================================
  // LOAN STUDIO NAVIGATION BRIDGE
  // ==========================================================

  useEffect(() => {
    function handleLoanStudioOpen(): void {
      void (async () => {
        try {
          const context =
            requireBusinessContext();

          const ownerId =
            context.ownerId?.trim() ?? "";

          const businessId =
            context.businessId?.trim() ?? "";

          const branchId =
            context.branchId?.trim() ?? "";

          if (
            !ownerId ||
            !businessId ||
            !branchId
          ) {
            void finoraError(
              "An ACTIVE PAISARULE subscription is required.",
            );

            return;
          }

          const gateResult =
            await resolveLoanCreateWalletEntryGate({
              ownerId,
              businessId,
              branchId,
            });

          if (!gateResult.canEnter) {
            void finoraError(
              gateResult.message ??
                "An ACTIVE PAISARULE subscription is required.",
            );

            return;
          }

          setLoanStudioOpen(true);
        } catch (error) {
          console.error(
            "[FINORA APP] Unable to resolve Loan Wallet Entry Gate:",
            error,
          );

          void finoraError(
            "An ACTIVE PAISARULE subscription is required.",
          );
        }
      })();
    }

    function handleLoanWorkflowCompleted(): void {
      try {
        sessionStorage.setItem(
          "FINORA_LOANS_ACTIVE_WORKSPACE",

          "LOANS_OFFICE",
        );
      } catch (error) {
        console.error(
          "FINORA LOANS WORKSPACE SESSION RESET ERROR:",
          error,
        );
      }

      setLoanStudioOpen(
        false,
      );
    }

    window.addEventListener(
      LOAN_STUDIO_OPEN_EVENT,

      handleLoanStudioOpen,
    );

    window.addEventListener(
      LOAN_WORKFLOW_COMPLETED_EVENT,

      handleLoanWorkflowCompleted,
    );

    return () => {
      window.removeEventListener(
        LOAN_STUDIO_OPEN_EVENT,

        handleLoanStudioOpen,
      );

      window.removeEventListener(
        LOAN_WORKFLOW_COMPLETED_EVENT,

        handleLoanWorkflowCompleted,
      );
    };
  }, []);

  useEffect(() => {
    function handleCollectionStudioOpen(): void {
      void (async () => {
        try {
          const context =
            requireBusinessContext();

          const ownerId =
            context.ownerId?.trim() ?? "";

          const businessId =
            context.businessId?.trim() ?? "";

          const branchId =
            context.branchId?.trim() ?? "";

          if (!ownerId || !businessId || !branchId) {
            void finoraError(
              "Unable to verify FINORA commercial access.",
            );
            return;
          }

          const gateResult =
            await resolveCollectionCreateWalletEntryGate({
              ownerId,
              businessId,
              branchId,
            });

          setCollectionCreateGate(gateResult);

          if (!gateResult.canEnter) {
            void finoraError(
              gateResult.message ??
                "An ACTIVE PAISARULE subscription is required.",
            );
            return;
          }

          setCollectionStudioOpen(true);
        } catch (error) {
          console.error(
            "[FINORA APP] Unable to authorize Collection entry:",
            error,
          );

          void finoraError(
            "Unable to verify FINORA commercial access.",
          );
        }
      })();
    }

    window.addEventListener(
      COLLECTION_STUDIO_OPEN_EVENT,
      handleCollectionStudioOpen,
    );

    return () => {
      window.removeEventListener(
        COLLECTION_STUDIO_OPEN_EVENT,
        handleCollectionStudioOpen,
      );
    };
  }, []);

  // ==========================================================
  // NAVIGATION CHANGE EVENT
  // ==========================================================

  useEffect(() => {
    function handlePopState(): void {
      const next = readNavigationState();

      setNavigation(next);

      setLoanStudioOpen(false);

      setCollectionStudioOpen(false);

      window.dispatchEvent(new CustomEvent(NAVIGATION_EVENT));
    }

    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, []);

  // ==========================================================
  // TOP-LEVEL NAVIGATION
  // ==========================================================

  function handleNavigate(nextPage: Page): void {
    if (!isValidPage(nextPage)) {
      return;
    }

    if (!allowCloudLoanNavigation()) {
      return;
    }

    // FINORA_R190_C_NAVIGATION_CLEANUP
    // Clear temporary receipt workspace selection on department change.
    window.sessionStorage.removeItem("finora:receipt-page:loans");
    window.sessionStorage.removeItem("finora:receipt-page:collections");

    // FINORA_C82_A6_LOANS_OFFICE_LANDING
    // A fresh department entry must open Loans Office.
    // Preserve all saved Standard/Gold Loan drafts.
    if (nextPage === "loans" && navigation.page !== "loans") {
      window.sessionStorage.setItem(
        "FINORA_LOANS_ACTIVE_WORKSPACE",
        "LOANS_OFFICE",
      );
    }

    setLoanStudioOpen(false);

    setCollectionStudioOpen(false);

    if (nextPage === navigation.page) {
      return;
    }

    const nextNavigation: NavigationState = {
      page: nextPage,

      stack: [...navigation.stack, navigation.page],
    };

    writeNavigationState(nextNavigation);

    setNavigation(nextNavigation);

    window.dispatchEvent(new CustomEvent(NAVIGATION_EVENT));
  }

  // ==========================================================
  // BACK NAVIGATION
  // ==========================================================

  function handleBack(): void {
    if (!allowCloudLoanNavigation()) {
      return;
    }
    // FINORA_R191_B_RECEIPT_BACK
    // Receipt workspaces are subpages of their Office.
    // Handle them BEFORE generic navigation history.
    // Clearing the workspace key + remounting the current
    // page returns to its parent Office without navigating
    // through Reception.

    if (
      page === "loans" &&
      window.sessionStorage.getItem(
        "finora:receipt-page:loans",
      ) === "1"
    ) {
      window.sessionStorage.removeItem(
        "finora:receipt-page:loans",
      );

      setPageRefreshKey(
        (currentKey) => currentKey + 1,
      );

      return;
    }

    if (
      page === "collections" &&
      window.sessionStorage.getItem(
        "finora:receipt-page:collections",
      ) === "1"
    ) {
      window.sessionStorage.removeItem(
        "finora:receipt-page:collections",
      );

      setPageRefreshKey(
        (currentKey) => currentKey + 1,
      );

      return;
    }
    // ========================================================
    // LOAN STUDIO FIRST
    // ========================================================

    if (loanStudioOpen) {
      setLoanStudioOpen(false);

      return;
    }

    if (collectionStudioOpen) {
      setCollectionStudioOpen(false);

      return;
    }


    // ========================================================
    // LOANS NESTED WORKSPACE
    // ========================================================

    if (page === "loans") {
      const loansBackEvent = new CustomEvent(
        LOANS_GLOBAL_BACK_EVENT,
        {
          cancelable: true,
        },
      );

      const continueTopLevelBack =
        window.dispatchEvent(
          loansBackEvent,
        );

      if (!continueTopLevelBack) {
        return;
      }
    }

    // ========================================================
    // CUSTOMER WIZARD SECOND
    // ========================================================

    if (customerWizardOpen) {
      window.dispatchEvent(new CustomEvent(CUSTOMER_WIZARD_GLOBAL_BACK_EVENT));

      return;
    }

    // ========================================================
    // NORMAL TOP-LEVEL BACK
    // ========================================================

    if (navigation.stack.length === 0) {
      return;
    }

    const previousPage = navigation.stack[navigation.stack.length - 1];

    const remainingStack = navigation.stack.slice(0, -1);

    const nextNavigation: NavigationState = {
      page: previousPage,

      stack: remainingStack,
    };

    writeNavigationState(
      nextNavigation,

      true,
    );

    setNavigation(nextNavigation);

    window.dispatchEvent(new CustomEvent(NAVIGATION_EVENT));
  }

  // ==========================================================
  // RECEPTION NAVIGATION
  // ==========================================================

  function handleReceptionNavigation(department: DepartmentId): void {
    switch (department) {
      case "customers":
        handleNavigate("customerDepartment");

        break;

      case "loans":
        handleNavigate("loans");

        break;

      case "collections":
        handleNavigate("collections");

        break;

      case "reports":
        handleNavigate("reports");

        break;

      case "accounts":
        handleNavigate("accounts");

        break;

      case "settings":
        handleNavigate("settings");

        break;

      default:
        break;
    }
  }

  // ==========================================================
  // RENDER
  // ==========================================================

  return (
    <SessionGuard>
      <AppShell
        page={page}
          pageRefreshKey={pageRefreshKey}
          constrainPageToViewport={
            page === "loans" && loanStudioOpen
          }
        onNavigate={handleNavigate}
        onBack={handleBack}
        canGoBack={
          loanStudioOpen ||
          collectionStudioOpen ||
          customerWizardOpen ||
          navigation.stack.length > 0
        }
          onRefreshCurrentPage={handleRefreshCurrentPage}
        onLogout={handleGuardedOwnerLogout}
        notificationUnreadCount={notificationUnreadCount}
        onNotificationsClick={() => {
          handleNavigate("notifications");
        }}
          onWalletClick={() => {
            handleNavigate("wallet");
          }}
      >
        {/* ==================================================
            RECEPTION
        ================================================== */}

        {page === "reception" && (
          <ReceptionPage onNavigate={handleReceptionNavigation} />
        )}

        {/* ==================================================
            DASHBOARD
        ================================================== */}

        {page === "dashboard" && <DashboardPage />}

        {/* ==================================================
            CUSTOMERS
        ================================================== */}

        {page === "customers" && <CustomersPage />}

        {/* ==================================================
            CUSTOMER DEPARTMENT
        ================================================== */}

        {page === "customerDepartment" && (
          <CustomerDepartmentPage
            businessId={session.businessId ?? ""}
          />
        )}

        {/* ==================================================
            LOANS
        ================================================== */}

        {page === "loans" && !loanStudioOpen && <LoansPage />}

        {page === "loans" && loanStudioOpen && <LoanStudio />}

        {/* ==================================================
            COLLECTIONS
        ================================================== */}

        {page === "collections" && !collectionStudioOpen && (
          <CollectionsOffice
            collectionCreateDisabled={!collectionCreateGate?.canEnter}
            collectionCreateTitle={
              collectionCreateGate?.canEnter
                ? undefined
                : collectionCreateGate?.message ??
                  "An ACTIVE PAISARULE subscription is required."
            }
          />
        )}

        {page === "collections" && collectionStudioOpen && (
          <CollectionStudioPage />
        )}

        {/* ==================================================
            ACCOUNTS
        ================================================== */}

        {page === "accounts" && <AccountsOffice />}

        {/* ==================================================
    REPORTS
================================================== */}

        {page === "reports" && <ReportsPage />}

        {/* ==================================================
            NOTIFICATIONS
        ================================================== */}

        {page === "notifications" && (
          <NotificationsPage
            scope={{
              ownerId: session.ownerId ?? "",
              businessId: session.businessId ?? "",
              branchId: session.branchId ?? "",
            }}
          />
        )}

        {/* ==================================================
            SETTINGS
        ================================================== */}

        {page === "settings" && <SettingsPage />}

        {/* ==================================================
            PAISARULE WALLET
        ================================================== */}

        {page === "wallet" && (
          session.dataContext === "DEMO" ? (
          <WalletPage
            scope={{
              ownerId: session.ownerId ?? "",
              businessId: session.businessId ?? "",
              branchId: session.branchId ?? "",
            }}
          />
          ) : session.role === "OWNER" ? (
            <ServerWalletPage
              key={JSON.stringify([
                session.userId, session.ownerId,
                session.businessId, session.branchId, session.sessionId,
              ])}
              username={session.username}
            />
          ) : (
            <p role="status">Server wallet access requires an Owner account.</p>
          )
        )}
      </AppShell>
    </SessionGuard>
  );
}

// ============================================================
// ROOT V2 APPLICATION
// ============================================================

export default function App() {
  const [provisioningMode, setProvisioningMode] =
    useState<boolean>(
      false,
    );

  const application = (
    <BusinessContextProvider>
      <AuthenticatedApplication />

      <FinoraProcessingHost />

      <FinoraDialogHost />
    </BusinessContextProvider>
  );
  /*
   * PORTABLE_USB LOGIN ARCHITECTURE
   *
   * Normal startup must reach Login without forcing the physical
   * installation's currently stored branch through BranchActivationGate.
   *
   * Electron main-process login authority resolves the authenticated
   * credential's exact owner / business / branch scope and verifies the
   * signed Branch Access Grant plus logical storage entitlement.
   *
   * PORTABLE_USB therefore supports multiple independently authorized
   * branches from the same physical FINORA laptop.
   *
   * Explicit device/new-branch provisioning keeps the legacy
   * BranchActivationGate workflow.
   */
  if (provisioningMode) {
    return (
      <BranchActivationGate
        key="PROVISIONING"
        forceRequired
        onForceRequiredResolved={() => {
          setProvisioningMode(
            false,
          );
        }}
      >
        {application}
      </BranchActivationGate>
    );
  }

  return application;
}

// ============================================================
// END
// ============================================================




