


import type { CustomerProfile } from "../../../types/customers";

// ============================================================
// FINORA ENTERPRISE OS™
//
// CUSTOMER DEPARTMENT™
//
// DIGITAL FINANCE OFFICE
//
// MODULE  : Customer
// LAYER   : UI / Department
// VERSION : 2.1
// STATUS  : Production
//
// RESPONSIBILITY:
//
// - Render the Customer Department workspace
// - Display Customer Office through CustomerOfficeController
// - Open Customer Wizard for create/edit operations
// - Read Customer data through the Customer Store boundary
// - Restore the authenticated V2 storage mode after renderer
//   reloads
// - Hydrate Customer data from the selected storage before
//   rendering Customer Office
// - Clear stale in-memory Customer cache when storage context
//   changes
// - Load related Office data asynchronously
// - Refresh Customer Office when related FINORA data changes
// - Bridge nested Customer Wizard navigation to the global
//   FINORA application header
//
// IMPORTANT:
//
// - No direct repository access.
// - No direct service access.
// - No direct localStorage access.
// - Customer persistence remains below the Store layer.
// - Loan / Collection data loading remains below their
//   respective service/repository boundaries.
// - Existing Customer Hub / Wizard behavior is preserved.
// - Storage mode comes from the authenticated login session.
// - No LOCAL fallback when the authenticated session is USB.
// - No USB fallback when the authenticated session is LOCAL.
//
// ============================================================

// ============================================================
// IMPORTS
// ============================================================

import { useCallback, useEffect, useState } from "react";

import StudioLayout from "../../common/layout/StudioLayout";
import GlobalLoadingOverlay from "../../common/feedback/GlobalLoadingOverlay";

import CustomerOfficeController from "../office/CustomerOfficeController";

import CustomerWizard from "../wizard/CustomerWizard";

import {
  getCustomers,
  hydrateCustomersFromStorage,
  hydrateCustomers,
  clearCustomerCache,
} from "../../../store/customers/customer.store";

import customerOfficeMapper, { mapCloudCustomerIdentity, readWebsiteCloudCustomerFinance } from "../office/CustomerOfficeController/mappers/customerOfficeMapper";

import type { OfficeCustomer } from "../office/CustomerOffice/types";

import { storageManager } from "../../../storage/storageManager";
import { isNativeCustomerPlatform, readNativeCustomerOwnerSession, subscribeNativeCustomerSession } from "../../../storage/adapters/paisaruleCloudCustomerTransport.D521";

import { StorageMode } from "../../../storage/storage.types";

import {
  getBusinessContext,
  getPaisaruleVerifiedNumberingScope, requireBusinessContext,
} from "../../../services/business/businessContextService";

import {
  resolveCustomerCreateWalletEntryGate,
  type FinoraWalletEntryGateResult,
} from "../../../services/wallet/walletEntryGateService";

// ============================================================
// CONSTANTS
// ============================================================

const STORAGE_MODE_SESSION_KEY = "FINORA_STORAGE_MODE";

const CUSTOMER_DEPARTMENT_REFRESH_EVENT =
  "FINORA_V2_CUSTOMER_DEPARTMENT_REFRESH";

// ============================================================
// CUSTOMER WIZARD NAVIGATION EVENTS
// ============================================================
//
// Customer Wizard is a nested workflow inside Customer
// Department.
//
// App.tsx owns the GlobalHeader Back button.
//
// CustomerDepartment owns the actual Wizard state.
//
// These events create the controlled bridge between the two.
//
// Flow:
//
// Customer Department
//        ↓
// Customer Wizard
//        ↓
// Global Header Back
//        ↓
// CustomerDepartment closes Wizard
//        ↓
// Customer Department
//
// ============================================================

const CUSTOMER_WIZARD_OPEN_EVENT = "FINORA_CUSTOMER_WIZARD_OPEN";

const CUSTOMER_WIZARD_CLOSE_EVENT = "FINORA_CUSTOMER_WIZARD_CLOSE";

const CUSTOMER_WIZARD_GLOBAL_BACK_EVENT = "FINORA_CUSTOMER_WIZARD_GLOBAL_BACK";

// ============================================================
// STORAGE MODE RESOLVER
// ============================================================

function getAuthenticatedStorageMode(): StorageMode {
  try {
    const storedMode = window.sessionStorage.getItem(STORAGE_MODE_SESSION_KEY);

    if (storedMode === StorageMode.USB) {
      return StorageMode.USB;
    }

    if (storedMode === StorageMode.CLOUD) {
      return StorageMode.CLOUD;
    }

    return StorageMode.LOCAL;
  } catch {
    // --------------------------------------------------------
    // A missing session mode means there is no persisted
    // renderer-session selection.
    //
    // Login normally writes this value before entering the
    // application.
    //
    // LOCAL is the safe application default here.
    // --------------------------------------------------------

    return StorageMode.LOCAL;
  }
}

// ============================================================
// COMPONENT
// ============================================================

interface CustomerDepartmentProps {
  authenticatedCloud?: boolean;
  companyName?: string;

  branchName?: string;

  customerCreateGate?: FinoraWalletEntryGateResult | null;
}


export default function CustomerDepartment({
  authenticatedCloud: websiteAuthenticatedCloud = false,
  companyName,

  branchName,

  customerCreateGate,
}: CustomerDepartmentProps) {
  const nativeCustomerRead = isNativeCustomerPlatform();
  const authenticatedCloud = websiteAuthenticatedCloud || nativeCustomerRead;
  const [nativeNames, setNativeNames] = useState<{scopeKey:string;businessName:string;branchName:string} | null>(null);
  // Same server-verified identity source as Customer Step 1.
  // Never reuse a name from a different authenticated scope.
  const cardContext = getBusinessContext();
  const cardOwnerId = cardContext?.ownerId?.trim() ?? "";
  const cardBusinessId = cardContext?.businessId?.trim() ?? "";
  const cardBranchId = cardContext?.branchId?.trim() ?? "";

  const cardScopeKey = JSON.stringify([
    cardOwnerId,
    cardBusinessId,
    cardBranchId,
  ]);

  const [verifiedCardBusiness, setVerifiedCardBusiness] = useState<{
    scopeKey: string;
    businessName: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    setVerifiedCardBusiness(null);

    if (authenticatedCloud) {
      return () => { active = false; };
    }

    if (!cardOwnerId || !cardBusinessId || !cardBranchId) {
      return () => { active = false; };
    }

    void (async () => {
      try {
        const { loadFinoraServerSettingsIdentity } = await import(
          "../../../services/business/finoraServerSettingsIdentity"
        );

        const result = await loadFinoraServerSettingsIdentity({
          ownerId: cardOwnerId,
          businessId: cardBusinessId,
          branchId: cardBranchId,
        });

        if (!active || !result.success) return;

        const businessName = result.data.businessName.trim();
        if (!businessName) return;

        setVerifiedCardBusiness({ scopeKey: cardScopeKey, businessName });
      } catch {
        // No unverified or hardcoded business-name fallback.
      }
    })();

    return () => { active = false; };
  }, [cardScopeKey, authenticatedCloud]);

  const resolvedCardCompanyName = authenticatedCloud
    ? (nativeCustomerRead && nativeNames?.scopeKey === cardScopeKey ? nativeNames.businessName : companyName ?? "")
    :
    verifiedCardBusiness?.scopeKey === cardScopeKey
      ? verifiedCardBusiness.businessName
      : "";

  // ==========================================================
  // CUSTOMER WIZARD STATE
  // ==========================================================

  const [showCustomerWizard, setShowCustomerWizard] = useState(false);

  const [savedCustomerSelection, setSavedCustomerSelection] =
    useState<{
      scopeKey: string;
      customerId: string;
    } | null>(null);

  const clearSavedCustomerSelection = useCallback(() => {
    setSavedCustomerSelection(null);
  }, []);

  // ==========================================================
  // EDITING CUSTOMER
  // ==========================================================

  const [editingCustomer, setEditingCustomer] = useState<
    OfficeCustomer | undefined
  >(undefined);

  // ==========================================================
  // CUSTOMER OFFICE DATA
  // ==========================================================

  const [customers, setCustomers] = useState<OfficeCustomer[]>([]);
  const [nativeFinanceStatus, setNativeFinanceStatus] = useState("");

  const [verifiedCustomerFinance, setVerifiedCustomerFinance] =
    useState<{ scopeKey: string; revision: number } | null>(null);

  // PAISARULE R98-R13-V
  // Identity-only Cloud view until authoritative finance reads exist.
  const [cloudIdentity, setCloudIdentity] = useState<{
    scopeKey: string;
    revision: number;
    profiles: CustomerProfile[];
    activeCustomerCount?: number;
  } | null>(null);




  // ==========================================================
  // CUSTOMER OFFICE LOADING
  // ==========================================================

  const [customersLoading, setCustomersLoading] = useState(true);

  // ==========================================================
  // CUSTOMER OFFICE ERROR
  // ==========================================================

  const [customerLoadError, setCustomerLoadError] = useState<
    string | undefined
  >(undefined);

  // ==========================================================
  // CUSTOMER DATA VERSION
  //
  // Used to trigger a fresh Office data load whenever an
  // external FINORA data event is received.
  // ==========================================================

  const [customerDataVersion, setCustomerDataVersion] = useState(0);

  // ==========================================================
  // FINORA DATA UPDATE LISTENER
  // ==========================================================

  useEffect(() => {
    function handleLoanUpdate(): void {
      setCustomerDataVersion((previous) => previous + 1);
    }

    function handleCustomerDepartmentRefresh(): void {
      setCustomerDataVersion((previous) => previous + 1);
    }

    window.addEventListener(
      "FINORA_LOAN_UPDATED",
      handleLoanUpdate,
    );

    window.addEventListener(
      CUSTOMER_DEPARTMENT_REFRESH_EVENT,
      handleCustomerDepartmentRefresh,
    );

    return () => {
      window.removeEventListener(
        "FINORA_LOAN_UPDATED",
        handleLoanUpdate,
      );

      window.removeEventListener(
        CUSTOMER_DEPARTMENT_REFRESH_EVENT,
        handleCustomerDepartmentRefresh,
      );
    };
  }, []);

  // ==========================================================
  // GLOBAL CUSTOMER WIZARD BACK
  // ==========================================================
  //
  // App.tsx owns the single GlobalHeader Back button.
  //
  // When the Customer Wizard is open, App.tsx sends:
  //
  // FINORA_CUSTOMER_WIZARD_GLOBAL_BACK
  //
  // This component closes the nested Wizard and returns to
  // Customer Office.
  //
  // IMPORTANT:
  //
  // - Does NOT touch Wizard Step state directly.
  // - Does NOT modify CustomerWizard internals.
  // - Does NOT modify Customer persistence.
  // - Does NOT modify top-level App navigation.
  //
  // ==========================================================

  useEffect(() => {
    function handleGlobalWizardBack(): void {
      if (!showCustomerWizard) {
        return;
      }

      setEditingCustomer(undefined);

      setShowCustomerWizard(false);

      // ------------------------------------------------------
      // Force Customer Office to reload after returning from
      // Customer Wizard.
      // ------------------------------------------------------

      setCustomerDataVersion((previous) => previous + 1);

      // ------------------------------------------------------
      // Tell App.tsx that the nested Wizard is now closed.
      // ------------------------------------------------------

      window.dispatchEvent(new CustomEvent(CUSTOMER_WIZARD_CLOSE_EVENT));
    }

    window.addEventListener(
      CUSTOMER_WIZARD_GLOBAL_BACK_EVENT,
      handleGlobalWizardBack,
    );

    return () => {
      window.removeEventListener(
        CUSTOMER_WIZARD_GLOBAL_BACK_EVENT,
        handleGlobalWizardBack,
      );
    };
  }, [showCustomerWizard]);

  // ==========================================================
  // LOAD CUSTOMER OFFICE DATA
  //
  // IMPORTANT:
  //
  // The authenticated login selects:
  //
  // LOCAL -> localStorageAdapter
  // USB   -> usbStorageAdapter
  // CLOUD -> cloudStorageAdapter
  //
  // The selected mode is persisted in sessionStorage so a
  // renderer reload does not silently reset StorageManager
  // back to its constructor default.
  //
  // Customer cache is cleared BEFORE fresh hydration so the
  // previous storage session can never remain visible.
  // ==========================================================

  const [nativeWizardAuthority, setNativeWizardAuthority] =
    useState<Readonly<{
      ownerId: string;
      businessId: string;
      branchId: string;
      binding: string;
      revision: number;
    }> | null>(null);

  useEffect(() => {
    let cancelled = false;
    let nativeBinding: string | undefined;
    let ownedNativeRevision: number | undefined;
    let unsubscribeNative: (()=>void) | undefined;
    let nativeRevoked = false;

    function clearOwnedNativeScope(): void {
      if (ownedNativeRevision !== undefined &&
          ownedNativeRevision === storageManager.getLifecycleRevision()) {
        storageManager.clearAuthenticatedCloud();
        clearCustomerCache();
      }
      ownedNativeRevision = undefined;
    }

    async function loadCustomerOffice(): Promise<void> {
      // PAISARULE TASK3 R37N8D6J
      // Native-only timing. No identity or business data logged.
      const nativeNavigationStarted =
        nativeCustomerRead ? performance.now() : 0;

      let nativeNavigationPrevious = nativeNavigationStarted;

      function nativeNavigationTiming(stage: string): void {
        if (!nativeCustomerRead || cancelled || nativeRevoked) return;

        try {
          const now = performance.now();

          console.info(
            "[PAISARULE_NATIVE_CUSTOMER_PERF]",
            stage,
            "stageMs=" + Math.round(now - nativeNavigationPrevious),
            "totalMs=" + Math.round(now - nativeNavigationStarted)
          );

          nativeNavigationPrevious = now;
        } catch {
          // Diagnostics must never affect business execution.
        }
      }
      try {
        setCustomersLoading(true);
        setNativeFinanceStatus("");
        setVerifiedCustomerFinance(null);
        setCloudIdentity(null);
        setNativeWizardAuthority(null);

        setCustomerLoadError(undefined);

        // ----------------------------------------------------
        // RESTORE AUTHENTICATED STORAGE MODE
        // ----------------------------------------------------

        if (authenticatedCloud) {

          if (nativeCustomerRead) {
            setNativeNames(null);
            const session = await readNativeCustomerOwnerSession();
            nativeNavigationTiming("OWNER_SESSION");
            if (cancelled) return;
            const context = requireBusinessContext();
            if (session.ownerId !== context.ownerId || session.businessId !== context.businessId ||
                session.branchId !== context.branchId ||
                JSON.stringify([session.ownerId,session.businessId,session.branchId]) !== cardScopeKey) {
              throw Error("Cloud business context mismatch.");
            }

            nativeBinding = session.binding;

            unsubscribeNative = subscribeNativeCustomerSession((raw) => {
              if (cancelled || !raw || typeof raw !== "object") return;
              const event = raw as Record<string,unknown>;
              if (event.binding !== session.binding ||
                  !["SESSION_REVOKED","SESSION_REVALIDATION_REQUIRED"].includes(String(event.status))) return;
              nativeRevoked = true;
              setVerifiedCustomerFinance(null);
              setNativeWizardAuthority(null);
              setShowCustomerWizard(false);
              setEditingCustomer(undefined);
              clearOwnedNativeScope();
              clearCustomerCache();
              setCloudIdentity(null);
              setCustomers([]);
              setNativeNames(null);
              setCustomerLoadError("Customer session changed. Reload Customers.");
              setCustomersLoading(false);
            });

            if (cancelled || nativeRevoked) return;
            const sharedScope = getPaisaruleVerifiedNumberingScope();
            const sharedConfiguration = storageManager.getConfiguration();

            if (
              !sharedScope ||
              !storageManager.isInitialized() ||
              storageManager.getStorageMode() !== StorageMode.CLOUD ||
              sharedScope.ownerId !== session.ownerId ||
              sharedScope.businessId !== session.businessId ||
              sharedScope.branchId !== session.branchId ||
              sharedScope.binding !== session.binding ||
              sharedConfiguration.ownerId !== session.ownerId ||
              sharedConfiguration.businessId !== session.businessId ||
              sharedConfiguration.branchId !== session.branchId
            ) {
              throw Error("Verified shared Owner Cloud session unavailable.");
            }

            // Reception owns the authenticated Cloud lifecycle.
            // Customers must not replace or clear that shared session.
            ownedNativeRevision = undefined;
            const activated = { success: true };
            nativeNavigationTiming("STORAGE_ACTIVATION");
            if (cancelled || nativeRevoked) {
              clearOwnedNativeScope();
              return;
            }
            if (!activated.success) throw Error("Authenticated Native Customer storage unavailable.");
            const businessName = typeof session.businessName === "string" ? session.businessName.trim() : "";
            const verifiedBranch = typeof session.branchName === "string" ? session.branchName.trim() : "";
            if (!businessName || !verifiedBranch || businessName.length > 256 || verifiedBranch.length > 256) throw Error("Native Customer identity unavailable.");
            setNativeNames({scopeKey:cardScopeKey,businessName,branchName:verifiedBranch});
          }

          if (
            !storageManager.isInitialized() ||
            storageManager.getStorageMode() !== StorageMode.CLOUD
          ) {
            throw new Error("Authenticated Cloud storage unavailable.");
          }

          const revision =
            storageManager.getLifecycleRevision();

          const scope =
            requireBusinessContext();

          const configuration =
            storageManager.getConfiguration();

          if (
            configuration.ownerId !== scope.ownerId ||
            configuration.businessId !== scope.businessId ||
            configuration.branchId !== scope.branchId
          ) {
            throw new Error("Cloud business context mismatch.");
          }

          clearCustomerCache();

          const result = await storageManager.getAll<CustomerProfile>({
            entity: "CUSTOMER"
          });
          nativeNavigationTiming("CUSTOMER_LIST_READ");

          if (cancelled || nativeRevoked) return;

          if (
            !result.success ||
            !Array.isArray(result.data) ||
            revision !== storageManager.getLifecycleRevision()
          ) {
            throw new Error("Cloud Customer read unavailable.");
          }

          // PAISARULE R98-R13-U
          // Only authenticated, scope-matched Cloud profiles.

          const profiles = result.data;
          const seenCustomerIds = new Set<string>();

          for (const profile of profiles) {
            const customerId = profile?.identity?.customerId;

            if (
              typeof customerId !== "string" ||
              !customerId.trim() ||
              seenCustomerIds.has(customerId) ||
              profile.identity.businessId !== scope.businessId ||
              profile.identity.branchId !== scope.branchId ||
              !profile.basic ||
              !profile.internal ||
              !profile.address?.currentAddress
            ) {
              throw new Error("Invalid Cloud Customer profile.");
            }

            seenCustomerIds.add(customerId);

            const photo = profile.photo;

            if (
              photo &&
              !/^\/owner\/storage\/customers\/media\/original\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(photo)
            ) {
              throw new Error("Invalid Cloud Customer photo reference.");
            }
          }

          if (
            cancelled ||
            revision !== storageManager.getLifecycleRevision() ||
            storageManager.getStorageMode() !== StorageMode.CLOUD
          ) {
            throw new Error("Cloud Customer context changed.");
          }

          const finalScope = requireBusinessContext();

          if (
            finalScope.ownerId !== scope.ownerId ||
            finalScope.businessId !== scope.businessId ||
            finalScope.branchId !== scope.branchId
          ) {
            throw new Error("Cloud Customer scope changed.");
          }

          // No persistence, financial reads or fake zero balances.
          let mappedCustomers: OfficeCustomer[] =
            mapCloudCustomerIdentity(profiles);

          let verifiedFinanceRead = false;

          // Keep the original identity-only view if
          // financial reads are temporarily unavailable.
          if (
            cancelled ||
            nativeRevoked ||
            revision !== storageManager.getLifecycleRevision() ||
            storageManager.getStorageMode() !== StorageMode.CLOUD
          ) {
            return;
          }

          const expressScope = requireBusinessContext();

          if (
            expressScope.ownerId !== scope.ownerId ||
            expressScope.businessId !== scope.businessId ||
            expressScope.branchId !== scope.branchId
          ) {
            throw Error("CLOUD_CUSTOMER_EXPRESS_SCOPE_CHANGED");
          }

          if (nativeCustomerRead) hydrateCustomers(profiles);

          setVerifiedCustomerFinance(null);
          setCustomers(mappedCustomers);

          setCloudIdentity({
            scopeKey: cardScopeKey,
            revision,
            activeCustomerCount: result.activeCustomerCount,
            profiles: profiles.filter(
              (profile) =>
                !profile.identity.isDeleted &&
                !profile.internal.isDeleted &&
                !profile.internal.isArchived
            ),
          });

          if (nativeCustomerRead) {

            if (
              !nativeBinding ||
              typeof finalScope.ownerId !== "string" ||
              !finalScope.ownerId ||
              typeof finalScope.businessId !== "string" ||
              !finalScope.businessId ||
              typeof finalScope.branchId !== "string" ||
              !finalScope.branchId
            ) {
              throw Error("Native Customer session unavailable.");
            }

            setNativeWizardAuthority(Object.freeze({
              ownerId: finalScope.ownerId,
              businessId: finalScope.businessId,
              branchId: finalScope.branchId,
              binding: nativeBinding,
              revision
            }));
          }

          setCustomersLoading(false);

          // Continue the original verified financial read.
          // Financial values remain unavailable until success.

          async function assertNativeCustomerFinanceAuthority(): Promise<void> {
            if (
              !nativeCustomerRead ||
              !nativeBinding ||
              cancelled ||
              nativeRevoked ||
              revision !== storageManager.getLifecycleRevision() ||
              storageManager.getStorageMode() !== StorageMode.CLOUD ||
              storageManager.getDataContext() !== "REAL"
            ) {
              throw Error("NATIVE_CUSTOMER_FINANCE_SCOPE_REQUIRED");
            }

            const session = await readNativeCustomerOwnerSession();
            const current = requireBusinessContext();
            const verified = getPaisaruleVerifiedNumberingScope();
            const config = storageManager.getConfiguration();

            if (
              cancelled ||
              nativeRevoked ||
              revision !== storageManager.getLifecycleRevision() ||
              storageManager.getStorageMode() !== StorageMode.CLOUD ||
              storageManager.getDataContext() !== "REAL" ||
              session.binding !== nativeBinding ||
              session.ownerId !== scope.ownerId ||
              session.businessId !== scope.businessId ||
              session.branchId !== scope.branchId ||
              current.ownerId !== scope.ownerId ||
              current.businessId !== scope.businessId ||
              current.branchId !== scope.branchId ||
              config.ownerId !== scope.ownerId ||
              config.businessId !== scope.businessId ||
              config.branchId !== scope.branchId ||
              !verified ||
              verified.binding !== nativeBinding ||
              verified.ownerId !== scope.ownerId ||
              verified.businessId !== scope.businessId ||
              verified.branchId !== scope.branchId
            ) {
              throw Error("NATIVE_CUSTOMER_FINANCE_SCOPE_CHANGED");
            }
          }

          if (nativeCustomerRead || websiteAuthenticatedCloud) {
            try {

              mappedCustomers =
                await readWebsiteCloudCustomerFinance(
                  profiles,
                  nativeCustomerRead
                    ? assertNativeCustomerFinanceAuthority
                    : undefined
                );

              verifiedFinanceRead = true;

            } catch (error) {
              // No false zero balances or local fallback.
              if (nativeCustomerRead && !cancelled && !nativeRevoked) {
                const code = error instanceof Error ? error.message : "";

                const allowed = [
                  "NATIVE_CUSTOMER_FINANCE_SCOPE_REQUIRED",
                  "NATIVE_CUSTOMER_FINANCE_SCOPE_CHANGED",
                  "VERIFIED_ACCOUNTS_SCOPE_REQUIRED",
                  "ACCOUNTS_CLOUD_SCOPE_CHANGED",
                  "CLOUD_PORTFOLIO_UNAVAILABLE",
                  "INVALID_PORTFOLIO_RESPONSE",
                  "CLOUD_COLLECTION_LIST_UNAVAILABLE",
                  "CLOUD_COLLECTION_RECORD_INVALID",
                  "AUTHENTICATED_COLLECTION_SCOPE_REQUIRED",
                  "REPORT_COLLECTION_RECORD_INVALID",
                  "REPORT_COLLECTION_STATUS_INVALID",
                  "UNVERIFIED_CUSTOMER_OUTSTANDING",
                  "CUSTOMER_FINANCIAL_SUMMARY_UNAVAILABLE"
                ];

                setNativeFinanceStatus(
                  allowed.includes(code)
                    ? code
                    : "FINANCE_READ_UNAVAILABLE"
                );
              }
            }
          }

          if (
            cancelled ||
            nativeRevoked ||
            revision !== storageManager.getLifecycleRevision() ||
            storageManager.getStorageMode() !== StorageMode.CLOUD
          ) {
            return;
          }

          const financeScope = requireBusinessContext();

          if (
            financeScope.ownerId !== scope.ownerId ||
            financeScope.businessId !== scope.businessId ||
            financeScope.branchId !== scope.branchId
          ) {
            throw Error("CLOUD_CUSTOMER_FINANCE_SCOPE_CHANGED");
          }

          if (!nativeCustomerRead) hydrateCustomers(profiles);

          setVerifiedCustomerFinance(
            verifiedFinanceRead
              ? { scopeKey: cardScopeKey, revision }
              : null
          );

          setCustomers(mappedCustomers);



          setCloudIdentity({
            scopeKey: cardScopeKey,
            revision,
            activeCustomerCount: result.activeCustomerCount,
            profiles: profiles.filter(
              (profile) =>
                !profile.identity.isDeleted &&
                !profile.internal.isDeleted &&
                !profile.internal.isArchived
            ),
          });


          return;
        }

        const storageMode = getAuthenticatedStorageMode();

        const storageActivated =
          await storageManager.selectStorageMode(storageMode);

        if (!storageActivated.success) {
          throw new Error(
            storageActivated.error ??
              `Unable to restore FINORA ${storageMode} storage.`,
          );
        }

        if (cancelled) {
          return;
        }

        // ----------------------------------------------------
        // CLEAR OLD RAM CACHE
        //
        // This does NOT delete persistent records.
        // ----------------------------------------------------

        clearCustomerCache();

        // ----------------------------------------------------
        // HYDRATE CUSTOMER STORE FROM ACTIVE STORAGE
        // ----------------------------------------------------

        await hydrateCustomersFromStorage();

        if (cancelled) {
          return;
        }

        // ----------------------------------------------------
        // READ FRESH STORE CACHE
        // ----------------------------------------------------

        const customerProfiles = getCustomers();

        // ----------------------------------------------------
        // MAP CUSTOMER DOMAIN → CUSTOMER OFFICE
        // ----------------------------------------------------

        const mappedCustomers = await customerOfficeMapper(customerProfiles);

        if (cancelled) {
          return;
        }

        setCustomers(mappedCustomers);
      } catch (error) {
        if (cancelled || nativeRevoked) {
          return;
        }
        if (nativeCustomerRead) clearOwnedNativeScope();

        console.error("FINORA CUSTOMER OFFICE LOAD ERROR:", error);

        setCustomers([]);

        setCustomerLoadError("Unable to load customer office data.");
      } finally {
        if (!cancelled) {
          setCustomersLoading(false);
        }
      }
    }

    void loadCustomerOffice();

    return () => {
      cancelled = true;
      unsubscribeNative?.();
      if (nativeCustomerRead) clearOwnedNativeScope();
    };
  }, [customerDataVersion, authenticatedCloud, nativeCustomerRead, cardScopeKey]);

  // ==========================================================
  // OPEN CUSTOMER WIZARD
  // ==========================================================

  const nativeWizardReady =
    nativeCustomerRead &&
    authenticatedCloud &&
    nativeWizardAuthority !== null &&
    cloudIdentity !== null &&
    cloudIdentity.scopeKey === cardScopeKey &&
    cloudIdentity.revision === nativeWizardAuthority.revision &&
    storageManager.isInitialized() &&
    storageManager.getStorageMode() === StorageMode.CLOUD &&
    storageManager.getDataContext() === "REAL" &&
    nativeWizardAuthority.revision ===
      storageManager.getLifecycleRevision() &&
    JSON.stringify([
      nativeWizardAuthority.ownerId,
      nativeWizardAuthority.businessId,
      nativeWizardAuthority.branchId
    ]) === cardScopeKey;

  const handleOpenCustomerWizard = useCallback(() => {
    if (nativeCustomerRead && (
      !nativeWizardReady ||
      nativeWizardAuthority?.revision !== storageManager.getLifecycleRevision()
    )) return;
    if (authenticatedCloud) {
      if (
        !storageManager.isInitialized() ||
        storageManager.getStorageMode() !== StorageMode.CLOUD
      ) {
        return;
      }

      requireBusinessContext();

      setEditingCustomer(undefined);
      setShowCustomerWizard(true);

      window.dispatchEvent(
        new CustomEvent(CUSTOMER_WIZARD_OPEN_EVENT)
      );

      return;
    }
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
          window.alert(
            "Unable to verify PAISARULE commercial access.",
          );
          return;
        }

        const gateResult =
          await resolveCustomerCreateWalletEntryGate({
            ownerId,
            businessId,
            branchId,
          });


        if (!gateResult.canEnter) {
          window.alert(
            gateResult.message ??
              "An ACTIVE PAISARULE subscription is required.",
          );
          return;
        }

        setEditingCustomer(undefined);

        setShowCustomerWizard(true);

        window.dispatchEvent(
          new CustomEvent(
            CUSTOMER_WIZARD_OPEN_EVENT,
          ),
        );
      } catch (error) {
        console.error(
          "[PAISARULE CUSTOMER] Unable to authorize Customer entry:",
          error,
        );

        window.alert(
          "Unable to verify PAISARULE commercial access.",
        );
      }
    })();
  }, [nativeWizardReady, nativeWizardAuthority, authenticatedCloud,nativeCustomerRead]);

  // ==========================================================
  // OPEN CUSTOMER WIZARD — EDIT MODE
  // ==========================================================

  const handleEditCustomer = useCallback((customer: OfficeCustomer) => {
    if (nativeCustomerRead && (
      !nativeWizardReady ||
      nativeWizardAuthority?.revision !== storageManager.getLifecycleRevision()
    )) return;
    if (authenticatedCloud) {
      if (
        !storageManager.isInitialized() ||
        storageManager.getStorageMode() !== StorageMode.CLOUD ||
        cloudIdentity === null ||
        cloudIdentity.scopeKey !== cardScopeKey ||
        cloudIdentity.revision !==
          storageManager.getLifecycleRevision()
      ) {
        return;
      }

      const scope = requireBusinessContext();

      if (
        JSON.stringify([
          scope.ownerId,
          scope.businessId,
          scope.branchId
        ]) !== cardScopeKey ||
        !cloudIdentity.profiles.some(
          profile => profile.identity.customerId === customer.id
        ) ||
        !customers.some(
          item => item.id === customer.id
        )
      ) {
        return;
      }
    }
    setEditingCustomer(customer);

    setShowCustomerWizard(true);

    // ----------------------------------------------------
    // Tell App.tsx that the nested Customer Wizard is open.
    // ----------------------------------------------------

    window.dispatchEvent(new CustomEvent(CUSTOMER_WIZARD_OPEN_EVENT));
  }, [nativeWizardReady, nativeWizardAuthority,
    authenticatedCloud,
    nativeCustomerRead,
    cardScopeKey,
    cloudIdentity,
    customers
  ]);

  // ==========================================================
  // BACK TO CUSTOMERS HUB
  // ==========================================================
  //
  // This is the existing Customer Wizard footer navigation.
  //
  // It remains independent from the GlobalHeader Back button.
  //
  // ==========================================================

  const handleBackToCustomersHub = useCallback((customerId?: string) => {

    setSavedCustomerSelection(
      customerId
        ? {scopeKey: cardScopeKey, customerId}
        : null
    );
    setEditingCustomer(undefined);

    setShowCustomerWizard(false);

    // ------------------------------------------------------
    // Force Customer Office to reload after returning from
    // Customer Wizard.
    // ------------------------------------------------------

    setCustomerDataVersion((previous) => previous + 1);

    // ------------------------------------------------------
    // Tell App.tsx that the nested Wizard is now closed.
    // ------------------------------------------------------

    window.dispatchEvent(new CustomEvent(CUSTOMER_WIZARD_CLOSE_EVENT));
  }, [cardScopeKey]);

  // ==========================================================
  // RENDER
  // ==========================================================

  return (
    <StudioLayout department="Customers Hub" allowScroll={false}>
      {/* ====================================================
          CUSTOMER OFFICE / CUSTOMER WIZARD
          ==================================================== */}

      {showCustomerWizard && (!nativeCustomerRead || nativeWizardReady) ? (
        <CustomerWizard
          key={nativeCustomerRead
            ? nativeWizardAuthority?.binding + ":" + nativeWizardAuthority?.revision
            : undefined}
          nativeExpectedScope={nativeCustomerRead
            ? nativeWizardAuthority ?? undefined
            : undefined}
          authenticatedCloud={authenticatedCloud}
          editCustomer={editingCustomer}
          onBackToCustomersHub={handleBackToCustomersHub}
        />
      ) : (
        <>
          {nativeCustomerRead && nativeFinanceStatus && !customersLoading && (
            <small role="status" style={{padding:"4px 12px"}}>
              Financial summary unavailable: {nativeFinanceStatus}
            </small>
          )}
          {customersLoading ? null : customerLoadError ? (
            <div>{customerLoadError}</div>
          ) : authenticatedCloud ? (
            cloudIdentity !== null &&
            cloudIdentity.scopeKey === cardScopeKey &&
            storageManager.isInitialized() &&
            cloudIdentity.revision ===
              storageManager.getLifecycleRevision() &&
            storageManager.getStorageMode() === StorageMode.CLOUD ? (
              <CustomerOfficeController
                key={cardScopeKey + ":" + cloudIdentity.revision}
                cloudActiveCustomerCount={cloudIdentity.activeCustomerCount}
                customers={customers}
                companyName={resolvedCardCompanyName}
                branchName={nativeCustomerRead && nativeNames?.scopeKey === cardScopeKey ? nativeNames.branchName : branchName}
                financialDataAvailable={
                  verifiedCustomerFinance !== null &&
                  verifiedCustomerFinance.scopeKey === cardScopeKey &&
                  verifiedCustomerFinance.revision === cloudIdentity.revision &&
                  verifiedCustomerFinance.revision ===
                    storageManager.getLifecycleRevision()
                }
                initialCustomerId={
                  savedCustomerSelection?.scopeKey === cardScopeKey
                    ? savedCustomerSelection.customerId
                    : undefined
                }
                onInitialCustomerSelected={clearSavedCustomerSelection}
                addCustomerDisabled={nativeCustomerRead && !nativeWizardReady}
                addCustomerTitle={nativeCustomerRead && !nativeWizardReady ? "Customer session unavailable" : "Add Customer"}
                onOpenCustomerWizard={handleOpenCustomerWizard}
                onEditCustomer={handleEditCustomer}
              />
            ) : (
              <div role="status">
                Customer session changed. Reload Customers.
              </div>
            )
          ) : (
            <CustomerOfficeController
              customers={customers}
              companyName={resolvedCardCompanyName}
              branchName={branchName}
              addCustomerDisabled={!authenticatedCloud && !customerCreateGate?.canEnter}
              addCustomerTitle={
                authenticatedCloud
                  ? "Add Customer"
                  : customerCreateGate?.canEnter
                  ? "Add Customer"
                  : customerCreateGate?.message ??
                    "An ACTIVE PAISARULE subscription is required."
              }
              onOpenCustomerWizard={handleOpenCustomerWizard}
              onEditCustomer={handleEditCustomer}
            />
          )}

          {/* ==================================================
              LOADING STATE
              ==================================================

              Customer Office owns the visual presentation.
              Keep this DOM node lightweight and hidden.
          ================================================== */}

          {customersLoading && (
            <GlobalLoadingOverlay message="Loading PAISARULE Customers..." />
          )}
        </>
      )}
    </StudioLayout>
  );
}

// ============================================================
// END
// ============================================================
