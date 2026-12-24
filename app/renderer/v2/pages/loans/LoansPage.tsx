import { isNativeCustomerPlatform as isGoldNativePlatform } from "../../storage/adapters/paisaruleCloudCustomerTransport.D521";

import {
  matchesGoldResumeScope,
  type GoldStudioResumeHint,
} from "../../components/customers/office/CustomerOffice/components/GoldCloudLoanStudioContract.T4R19G2F";

import {
  openVerifiedGoldContinuation,
} from "../../storage/adapters/paisaruleGoldLoanContinuation.T4R19G2A";
import {
  startFinoraProcessing,
  stopFinoraProcessing,
} from "../../components/common/feedback/finoraProcessing.service";

// ============================================================
// FINORA ENTERPRISE OS™
//
// V2 LOANS OFFICE™
//
// ROUTE ENTRY
//
// RESPONSIBILITY:
// - Open the V2 Loans Office
// - Listen for Standard Loan Studio event
// - Listen for Gold Loan Studio event
// - Keep Standard Loan workflow untouched
// - Open dedicated Gold Loan Step 1
// - Load authoritative Customer Hub customers for Gold Loan
// - Prepare Gold Storage view boundary
// - Validate / normalize Gold Step 1 through Gold Loan Service
// - Hand Gold Loan into existing Loan Studio at Step 2
//
// IMPORTANT:
// - NEVER import ../../../pages/loans/Loans
// - NEVER use the V1 Loans page
// - Loans.tsx owns the Loans Office UI
// - LoanStudio owns Standard Loan creation workflow
// - GoldLoanForm owns Gold Loan Step 1
// - Gold Loan Service owns authoritative Gold Step-1 preparation
// - Existing Loan Studio Steps 2–6 remain production-owned
// - No hardcoded Gold locker/rack capacities
// - No hardcoded Gold storage geometry
// - UI assessed / eligible values are NOT trusted here
//
// VERSION : 2.2
// STATUS  : Gold Loan Step-2 Handoff
// ============================================================

// ============================================================
// IMPORTS
// ============================================================

import {
  finoraError,
} from "../../components/common/dialog/finoraDialog.service";

import { useEffect, useMemo, useRef, useState } from "react";

import {
  createVerifiedLoanCustomerLoader,
} from "../../storage/adapters/paisaruleCloudLoanCustomerBinding.D521";

import {
  getPaisaruleVerifiedNumberingScope,
} from "../../services/business/businessContextService";

import {
  getAuthenticatedStorageMode,
} from "../../components/customers/office/CustomerOffice/components/LoanStudio.helpers";
import Loans from "./Loans";

import { storageManager } from "../../storage/storageManager";

import { StorageMode } from "../../storage/storage.types";

import RejectedLoanApplicationsPage from "./RejectedLoanApplicationsPage";
import CloudRejectedLoanApplicationsPage from "./CloudRejectedLoanApplicationsPage";

import LoanStudio from "../../components/customers/office/CustomerOffice/components/LoanStudio";

import GoldLoanForm from "../../components/gold-loan/GoldLoanForm";

import GoldCloudLoanWorkspace from "../../components/gold-loan/GoldCloudLoanWorkspace.T4R19E";

import type {
  GoldCloudStudioLaunchContract,
} from "../../components/customers/office/CustomerOffice/components/GoldCloudLoanStudioContract.T4R19G2F";

import {
  prepareVerifiedGoldRecoveryLaunch,
} from "../../components/customers/office/CustomerOffice/components/GoldCloudStudioRecoveryLaunch.T4R19G3F";

import {
  loadVerifiedGoldCloudStorage,
} from "../../storage/adapters/paisaruleVerifiedGoldStorageRead.T4R19F";

import type { GoldLoanStepOneFormValue } from "../../components/gold-loan/GoldLoanForm";

import type { LoanCustomerOption } from "../../components/loans/details/LoanCustomerCard";

import {
  clearLoanWorkspaceDraft,
  loadActiveLoanWorkspaceDraft,
  loadLoanWorkspaceDraft,
  saveLoanWorkspaceDraft,
} from "../../components/customers/office/CustomerOffice/components/loanWorkspaceDraft";

import type {
  LoanWorkspaceDraft,
} from "../../components/customers/office/CustomerOffice/components/loanWorkspaceDraft";

import {
  clearCustomerCache,
  hydrateCustomersFromStorage,
} from "../../store/customers/customer.store";

import { buildGoldStorageRoomViews } from "../../services/gold-loan/goldStorageService";

import { loadPersistedGoldStorageState } from "../../services/gold-loan/goldCustodyPersistenceService";

import type { GoldStorageState } from "../../services/gold-loan/goldStorageService";

import { prepareGoldLoanStepTwoHandoff } from "../../services/gold-loan/goldLoanService";

import type {
  GoldLoanStepOneServiceInput,
  GoldLoanStudioStepTwoHandoff,
} from "../../services/gold-loan/goldLoanService";

import {
  requireBusinessContext,
} from "../../services/business/businessContextService";

import {
  resolveLoanCreateWalletEntryGate,
  type FinoraWalletEntryGateResult,
} from "../../services/wallet/walletEntryGateService";

import {
  subscribeWalletBalanceUpdates,
} from "../../services/wallet/walletBalanceEvent";

// ============================================================
// WORKSPACE
// ============================================================

type LoansWorkspace =
  | "LOANS_OFFICE"
  | "STANDARD_LOAN"
  | "GOLD_LOAN_STEP_ONE"
  | "GOLD_CLOUD_STEP_ONE"
  | "GOLD_CLOUD_STUDIO"
  | "GOLD_LOAN_STUDIO"
  | "REJECTED_APPLICATIONS";

const LOANS_WORKSPACE_SESSION_KEY =
  "FINORA_LOANS_ACTIVE_WORKSPACE";

const LOANS_GLOBAL_BACK_EVENT = "FINORA_V2_LOANS_GLOBAL_BACK";

function readLoansWorkspaceSession(): LoansWorkspace | null {
  try {
    const value =
      sessionStorage.getItem(
        LOANS_WORKSPACE_SESSION_KEY,
      );

    if (
      value === "LOANS_OFFICE" ||
      value === "STANDARD_LOAN" ||
      value === "GOLD_LOAN_STEP_ONE" ||
      value === "GOLD_LOAN_STUDIO" ||
      value === "REJECTED_APPLICATIONS"
    ) {
      return value;
    }
  } catch (error) {
    console.error(
      "FINORA LOANS WORKSPACE SESSION READ ERROR:",
      error,
    );
  }

  return null;
}

function writeLoansWorkspaceSession(
  workspace: LoansWorkspace,
): void {
  try {
    sessionStorage.setItem(
      LOANS_WORKSPACE_SESSION_KEY,
      workspace,
    );
  } catch (error) {
    console.error(
      "FINORA LOANS WORKSPACE SESSION WRITE ERROR:",
      error,
    );
  }
}

function readGoldLoanHandoffFromDraft(
  draft: LoanWorkspaceDraft | null,
): GoldLoanStudioStepTwoHandoff | null {
  if (
    !draft ||
    draft.mode !== "GOLD"
  ) {
    return null;
  }

  const value =
    draft.payload.goldLoanHandoff;

  if (
    typeof value !== "object" ||
    value === null
  ) {
    return null;
  }

  const handoff =
    value as Partial<GoldLoanStudioStepTwoHandoff>;

  if (
    handoff.entryMode !== "GOLD" ||
    handoff.targetStep !== 2 ||
    typeof handoff.loanAmount !== "number" ||
    !Number.isFinite(handoff.loanAmount) ||
    typeof handoff.customer !== "object" ||
    handoff.customer === null ||
    typeof handoff.goldStepOne !== "object" ||
    handoff.goldStepOne === null
  ) {
    return null;
  }

  const customer =
    handoff.customer as unknown as Record<string, unknown>;

  if (
    typeof customer.customerId !== "string" ||
    !customer.customerId.trim() ||
    typeof customer.customerName !== "string" ||
    !customer.customerName.trim()
  ) {
    return null;
  }

  return handoff as GoldLoanStudioStepTwoHandoff;
}

function resolveInitialLoansWorkspace(
  draft: LoanWorkspaceDraft | null,
  goldHandoff: GoldLoanStudioStepTwoHandoff | null,
): LoansWorkspace {
  const explicitSessionWorkspace =
    readLoansWorkspaceSession();

  /*
   * An explicit return to Loans Office must win over
   * persisted Loan draft restoration.
   *
   * Draft data remains preserved and can be reopened
   * through the intended resume workflow.
   */
  if (explicitSessionWorkspace === "LOANS_OFFICE") {
    return "LOANS_OFFICE";
  }

  if (!draft) {
    const sessionWorkspace =
      readLoansWorkspaceSession();

    /*
     * Page/workspace restoration is intentionally separate
     * from Loan workspace draft persistence.
     *
     * STANDARD_LOAN can safely reopen without a Loan draft.
     * GOLD Step 1 can also reopen independently.
     *
     * GOLD_LOAN_STUDIO requires its authoritative handoff,
     * so it must never be restored from session state alone.
     */
    if (
      sessionWorkspace === "GOLD_LOAN_STEP_ONE" ||
      sessionWorkspace === "REJECTED_APPLICATIONS"
    ) {
      return sessionWorkspace;
    }

    return "LOANS_OFFICE";
  }

  if (draft.mode === "STANDARD") {
    return "STANDARD_LOAN";
  }

  if (
    draft.mode === "GOLD" &&
    draft.step === 1
  ) {
    return "GOLD_LOAN_STEP_ONE";
  }

  if (
    draft.mode === "GOLD" &&
    draft.step >= 2 &&
    goldHandoff
  ) {
    return "GOLD_LOAN_STUDIO";
  }

  return "LOANS_OFFICE";
}

// ============================================================
// EVENTS
// ============================================================

const OPEN_GOLD_LOAN_EVENT = "FINORA_V2_OPEN_GOLD_LOAN_STUDIO";

const OPEN_REJECTED_APPLICATIONS_EVENT =
  "FINORA_V2_OPEN_REJECTED_LOAN_APPLICATIONS";

// ============================================================
// GOLD CONFIGURATION DEFAULTS
//
// IMPORTANT:
//
// 0 intentionally means:
//
// - Do not invent current Gold market rate.
// - Do not hardcode an LTV policy.
//
// User enters the value until Gold Settings becomes the
// authoritative configuration source.
// ============================================================

const GOLD_DEFAULT_MARKET_RATE_PER_GRAM = 0;

const GOLD_DEFAULT_MAX_LTV_PERCENTAGE = 0;

// ============================================================
// EMPTY GOLD STORAGE STATE
//
// IMPORTANT:
//
// This is NOT a hardcoded physical Locker Room.
//
// Until Gold Storage Settings is configured:
//
// rooms   = []
// lockers = []
// racks   = []
//
// FINORA therefore never invents a physical location.
//
// Gold Settings / persistence becomes authoritative later
// without changing GoldLoanForm.
// ============================================================

function createEmptyGoldStorageState(): GoldStorageState {
  const now = new Date().toISOString();

  return {
    settings: {
      rooms: [],

      lockers: [],

      racks: [],

      updatedAt: now,

      updatedBy: "SYSTEM",
    },

    allocations: [],

    relocationAudits: [],
  };
}

// ============================================================
// CUSTOMER OPTIONS
// ============================================================

async function loadGoldLoanCustomers(
  authenticatedCloud = false,
): Promise<LoanCustomerOption[]> {

  if (
    authenticatedCloud ||
    getAuthenticatedStorageMode() === "CLOUD"
  ) {

    if (!getPaisaruleVerifiedNumberingScope()) {
      throw Error("GOLD_LOAN_CLOUD_SCOPE_REQUIRED");
    }

    const loader =
      createVerifiedLoanCustomerLoader();

    try {

      const options = await loader.load();

      return options.map(option => ({
        ...option,

        photo:
          loader.getPhotoReference(
            option.customerId,
          ) || undefined,
      }));

    } finally {

      loader.invalidate();
    }
  }

  // Legacy compatibility only.
  // Never used by the authenticated Cloud branch.
  // ----------------------------------------------------------
  // FORCE AUTHORITATIVE CUSTOMER REFRESH
  // ----------------------------------------------------------

  clearCustomerCache();

  const customers = await hydrateCustomersFromStorage();

  // ----------------------------------------------------------
  // SAME CUSTOMER FILTER / MAPPING USED BY LOAN STUDIO
  // ----------------------------------------------------------

  return customers
    .filter(
      (customer) =>
        customer.identity.isDeleted !== true &&
        customer.internal.isArchived !== true,
    )
    .map(
      (customer): LoanCustomerOption => ({
        customerId: customer.identity.customerId,

        customerName: customer.basic.fullName,

        phoneNumber: customer.basic.mobileNumber,

        photo: customer.photo,
      }),
    );
}

// ============================================================
// GOLD FORM → DOMAIN SERVICE INPUT
//
// IMPORTANT:
//
// GoldLoanForm contains display values such as:
//
// assessed
// eligible
// locationCode
//
// Those values are intentionally NOT forwarded.
//
// goldLoanService recalculates:
//
// - item valuation
// - assessed value
// - eligible amount
// - LTV validation
//
// before creating the Step-2 handoff.
// ============================================================

function buildGoldStepOneServiceInput(
  value: GoldLoanStepOneFormValue,
): GoldLoanStepOneServiceInput {
  return {
    customer: {
      customerId: value.customer.customerId,

      customerName: value.customer.customerName,

      phoneNumber: value.customer.phoneNumber ?? "",

      photo: value.customer.photo,
    },

    items: value.items,

    roomId: value.roomId,

    lockerId: value.lockerId,

    rackId: value.rackId,

    bagNumber: value.bagNumber,

    packetReference: value.packetReference,

    sealReference: value.sealReference,

    maxLtvPercentage: value.maxLtvPercentage,

    requestedAmount: value.requestedAmount,

    sanctionedAmount: value.sanctionedAmount,

    valuerName: value.valuerName,

    valuerLicenseNumber: value.valuerLicenseNumber,

    valuationDate: value.valuationDate,

    valuationRemarks: value.valuationRemarks,
  };
}

// ============================================================
// COMPONENT
// ============================================================

export default function LoansPage(_props: {
  authenticatedCloud?: boolean;
  resumeGoldHint?: GoldStudioResumeHint | null;
  onConsumeGoldResumeHint?(hint: GoldStudioResumeHint): void;
} = {}) {
  const cloudStandardLoanMode =
    _props.authenticatedCloud === true;

  function canEnterCloudStandardLoan(): boolean {

    if (!cloudStandardLoanMode) {
      return false;
    }

    try {

      const scope =
        getPaisaruleVerifiedNumberingScope();

      if (
        !scope ||
        !storageManager.isInitialized() ||
        storageManager.getStorageMode() !== StorageMode.CLOUD
      ) {
        return false;
      }

      const context =
        requireBusinessContext();

      const configuration =
        storageManager.getConfiguration();

      return (
        context.dataContext === "REAL" &&
        context.ownerId === scope.ownerId &&
        context.businessId === scope.businessId &&
        context.branchId === scope.branchId &&
        configuration.ownerId === scope.ownerId &&
        configuration.businessId === scope.businessId &&
        configuration.branchId === scope.branchId
      );

    } catch {
      return false;
    }
  }

  function getCloudLoanEntryFailureReason(): string {
    const prefix = "Verified PAISARULE Owner Cloud session is required.";

    try {
      if (!cloudStandardLoanMode) {
        return prefix + " [CLOUD_MODE_REQUIRED]";
      }

      const scope = getPaisaruleVerifiedNumberingScope();

      if (!scope) {
        return prefix + " [NUMBERING_SCOPE_REQUIRED]";
      }

      if (!storageManager.isInitialized()) {
        return prefix + " [STORAGE_NOT_INITIALIZED]";
      }

      if (storageManager.getStorageMode() !== StorageMode.CLOUD) {
        return prefix + " [CLOUD_STORAGE_REQUIRED]";
      }

      const context = requireBusinessContext();
      const configuration = storageManager.getConfiguration();

      if (context.dataContext !== "REAL") {
        return prefix + " [REAL_CONTEXT_REQUIRED]";
      }

      if (context.ownerId !== scope.ownerId) {
        return prefix + " [CONTEXT_OWNER_MISMATCH]";
      }

      if (context.businessId !== scope.businessId) {
        return prefix + " [CONTEXT_BUSINESS_MISMATCH]";
      }

      if (context.branchId !== scope.branchId) {
        return prefix + " [CONTEXT_BRANCH_MISMATCH]";
      }

      if (configuration.ownerId !== scope.ownerId) {
        return prefix + " [STORAGE_OWNER_MISMATCH]";
      }

      if (configuration.businessId !== scope.businessId) {
        return prefix + " [STORAGE_BUSINESS_MISMATCH]";
      }

      if (configuration.branchId !== scope.branchId) {
        return prefix + " [STORAGE_BRANCH_MISMATCH]";
      }

      return prefix + " [AUTHORIZATION_STATE_CHANGED]";
    } catch {
      return prefix + " [CONTEXT_READ_FAILED]";
    }
  }

  const cloudStandardLoanEntryAllowed =
    canEnterCloudStandardLoan();

  // ==========================================================
  // ACTIVE WORKSPACE
  // ==========================================================

  const initialActiveLoanDraft =
    useMemo(
      () =>
        cloudStandardLoanMode ? null : loadActiveLoanWorkspaceDraft(),
      [],
    );

  const initialGoldLoanHandoff =
    useMemo(
      () =>
        readGoldLoanHandoffFromDraft(
          initialActiveLoanDraft,
        ),
      [initialActiveLoanDraft],
    );

  const [
    loanCreateGate,
    setLoanCreateGate,
  ] = useState<FinoraWalletEntryGateResult | null>(
    null,
  );

const [goldResumeHint, setGoldResumeHint] =
    useState<GoldStudioResumeHint | null>(() => {
      const hint = _props.resumeGoldHint;
      const scope = getPaisaruleVerifiedNumberingScope();

      if (
        !hint ||
        !scope ||
        !canEnterCloudStandardLoan() ||
        !matchesGoldResumeScope(hint, scope)
      ) return null;

      return hint;
    });

  useEffect(() => {
    if (_props.resumeGoldHint) {
      _props.onConsumeGoldResumeHint?.(
        _props.resumeGoldHint
      );
    }
  }, [_props.resumeGoldHint, _props.onConsumeGoldResumeHint]);

  const [workspace, setWorkspace] =
    useState<LoansWorkspace>(
      () =>
        cloudStandardLoanMode
          ? (() : LoansWorkspace => {

              // PAISARULE_R88H13T21

              if (goldResumeHint && cloudStandardLoanEntryAllowed) {
                return "GOLD_CLOUD_STEP_ONE";
              }

              if(!cloudStandardLoanEntryAllowed){
                return "LOANS_OFFICE";
              }

              try{

                const scope=getPaisaruleVerifiedNumberingScope();

                if(!scope)return "LOANS_OFFICE";

                const key=JSON.stringify([
                  scope.ownerId,
                  scope.businessId,
                  scope.branchId
                ]);

                const raw=sessionStorage.getItem(
                  LOANS_WORKSPACE_SESSION_KEY
                );

                const stored=raw ? JSON.parse(raw) : null;

                if(
                  stored?.scope===key &&
                  stored?.workspace==="REJECTED_APPLICATIONS"
                ){
                  return "REJECTED_APPLICATIONS";
                }

              }catch{
                // Invalid session navigation is ignored.
              }

              return "LOANS_OFFICE";

            })()
          : resolveInitialLoansWorkspace(
          initialActiveLoanDraft,
          initialGoldLoanHandoff,
        ),
    );


  useEffect(() => {
    if (cloudStandardLoanMode) return;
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
            setLoanCreateGate(null);
          }

          return;
        }

        const gateResult =
          await resolveLoanCreateWalletEntryGate({
            ownerId,
            businessId,
            branchId,
          });

        if (active) {
          setLoanCreateGate(
            gateResult,
          );
        }
      } catch (error) {
        console.error(
          "[FINORA LOANS] Unable to resolve Loan Wallet Entry Gate:",
          error,
        );

        if (active) {
          setLoanCreateGate(null);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (cloudStandardLoanMode) return;
    const unsubscribe =
      subscribeWalletBalanceUpdates(() => {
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
              return;
            }

            const gateResult =
              await resolveLoanCreateWalletEntryGate({
                ownerId,
                businessId,
                branchId,
              });

            setLoanCreateGate(
              gateResult,
            );
          } catch (error) {
            console.error(
              "[FINORA LOANS] Unable to refresh Loan Wallet Entry Gate:",
              error,
            );
          }
        })();
      });

    return unsubscribe;
  }, []);
  // ==========================================================
  // GOLD CUSTOMER OPTIONS
  // ==========================================================

  const [goldCustomerOptions, setGoldCustomerOptions] = useState<
    LoanCustomerOption[]
  >([]);

  // ==========================================================
  // GOLD STEP-2 HANDOFF
  //
  // This state exists only between:
  //
  // Gold Step 1
  //       ↓
  // shared Loan Studio Step 2–6
  // ==========================================================

  const [goldLoanHandoff, setGoldLoanHandoff] =
    useState<GoldLoanStudioStepTwoHandoff | null>(
      initialGoldLoanHandoff,
    );

  // PAISARULE T4R19-G3J-B1
  const [goldCloudLaunch, setGoldCloudLaunch] =
    useState<{
      continuation: GoldCloudStudioLaunchContract;
      customerName: string;
      phoneNumber: string;
      scopeKey: string;
    } | null>(null);

  const goldCloudLaunchEpoch = useRef(0);

  useEffect(() => {
    return () => {
      goldCloudLaunchEpoch.current += 1;
    };
  }, []);

  // ==========================================================
  // GOLD STORAGE STATE
  //
  // Gold Storage state is loaded from authoritative persistence
  // whenever Gold Step 1 opens.
  //
  // State includes:
  //
  // - persisted Storage Settings
  // - custody allocations
  // - relocation audits
  //
  // Rack occupancy is therefore derived from real persisted
  // OCCUPIED allocations rather than temporary empty arrays.
  // ==========================================================

  const [goldStorageState, setGoldStorageState] = useState<GoldStorageState>(
    createEmptyGoldStorageState,
  );

  // ==========================================================
  // GOLD ROOM DIGITAL TWIN
  // ==========================================================

  const goldRooms = useMemo(
    () =>
      buildGoldStorageRoomViews(
        goldStorageState.settings,

        goldStorageState.allocations,
      ),
    [goldStorageState],
  );

  // ==========================================================
  // OPEN WORKSPACE EVENTS
  // ==========================================================

  useEffect(() => {

    if (!cloudStandardLoanMode) {
      return;
    }

    function openCloudStandardLoan(): void {

      if (!canEnterCloudStandardLoan()) {

        void finoraError(
          "Verified PAISARULE Owner Cloud session is required."
        );

        return;
      }

      if (workspace !== "LOANS_OFFICE") {
        return;
      }

      setGoldLoanHandoff(null);

      writeLoansWorkspaceSession(
        "STANDARD_LOAN"
      );

      setWorkspace(
        "STANDARD_LOAN"
      );
    }

    window.addEventListener(
      "FINORA_V2_OPEN_LOAN_STUDIO",
      openCloudStandardLoan
    );

    return () => {

      window.removeEventListener(
        "FINORA_V2_OPEN_LOAN_STUDIO",
        openCloudStandardLoan
      );
    };

  }, [
    cloudStandardLoanMode,
    workspace
  ]);

  useEffect(() => {
    function handleOpenGoldLoanStudio(): void {

      if (cloudStandardLoanMode) {
        if (!canEnterCloudStandardLoan()) {
          void finoraError(
            "Verified PAISARULE Owner Cloud session is required."
          );

          return;
        }

        if (workspace !== "LOANS_OFFICE") {
          return;
        }

        setGoldLoanHandoff(null);
        goldCloudLaunchEpoch.current += 1;
        setGoldCloudLaunch(null);
        setWorkspace("GOLD_CLOUD_STEP_ONE");

        return;
      }
      void (async () => {
        const processingToken = startFinoraProcessing("Loading Gold Loan Application...");
        let processingStopped = false;
        const finishProcessing = () => {
          if (!processingStopped) {
            processingStopped = true;
            stopFinoraProcessing(processingToken);
          }
        };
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
            finishProcessing();
            void finoraError(
              "Unable to verify FINORA commercial access.",
            );
            return;
          }

          const gateResult =
            await resolveLoanCreateWalletEntryGate({
              ownerId,
              businessId,
              branchId,
            });

          setLoanCreateGate(gateResult);

          if (!gateResult.canEnter) {
            finishProcessing();
            void finoraError(
              gateResult.message ??
                "An ACTIVE PAISARULE subscription is required.",
            );
            return;
          }

          setGoldLoanHandoff(null);

          writeLoansWorkspaceSession(
            "GOLD_LOAN_STEP_ONE",
          );

          setWorkspace(
            "GOLD_LOAN_STEP_ONE",
          );
        } catch (error) {
          console.error(
            "[FINORA LOANS] Unable to authorize Gold Loan entry:",
            error,
          );

          finishProcessing();
          void finoraError(
            "Unable to verify FINORA commercial access.",
          );
        } finally {
          finishProcessing();
        }
      })();
    }

    function handleOpenRejectedApplications(): void {

      if (cloudStandardLoanMode) {

        if (!canEnterCloudStandardLoan()) {

          void finoraError(
            "Verified PAISARULE Owner Cloud session is required."
          );

          return;
        }

        try{

          const scope=getPaisaruleVerifiedNumberingScope();

          if(scope){

            sessionStorage.setItem(
              LOANS_WORKSPACE_SESSION_KEY,
              JSON.stringify({
                scope:JSON.stringify([
                  scope.ownerId,
                  scope.businessId,
                  scope.branchId
                ]),
                workspace:"REJECTED_APPLICATIONS"
              })
            );
          }

        }catch{
          // Navigation storage is optional.
        }

        setWorkspace("REJECTED_APPLICATIONS");

        return;
      }
      void (async () => {
        const processingToken = startFinoraProcessing("Loading Rejected Loan Application...");
        let processingStopped = false;
        const finishProcessing = () => {
          if (!processingStopped) {
            processingStopped = true;
            stopFinoraProcessing(processingToken);
          }
        };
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
            finishProcessing();
            void finoraError(
              "Unable to verify FINORA commercial access.",
            );
            return;
          }

          const gateResult =
            await resolveLoanCreateWalletEntryGate({
              ownerId,
              businessId,
              branchId,
            });

          setLoanCreateGate(gateResult);

          if (!gateResult.canEnter) {
            finishProcessing();
            void finoraError(
              gateResult.message ??
                "An ACTIVE PAISARULE subscription is required.",
            );
            return;
          }

          writeLoansWorkspaceSession(
            "REJECTED_APPLICATIONS",
          );

          setWorkspace(
            "REJECTED_APPLICATIONS",
          );
        } catch (error) {
          console.error(
            "[FINORA LOANS] Unable to authorize Rejected Applications entry:",
            error,
          );

          finishProcessing();
          void finoraError(
            "Unable to verify FINORA commercial access.",
          );
        } finally {
          finishProcessing();
        }
      })();
    }

window.addEventListener(
      OPEN_GOLD_LOAN_EVENT,

      handleOpenGoldLoanStudio,
    );

    window.addEventListener(
      OPEN_REJECTED_APPLICATIONS_EVENT,

      handleOpenRejectedApplications,
    );

    return () => {
window.removeEventListener(
        OPEN_GOLD_LOAN_EVENT,

        handleOpenGoldLoanStudio,
      );

      window.removeEventListener(
        OPEN_REJECTED_APPLICATIONS_EVENT,

        handleOpenRejectedApplications,
      );
    };
  }, [loanCreateGate, workspace, cloudStandardLoanMode]);

  // ==========================================================
  // LOAN WORKFLOW COMPLETION
  // ==========================================================

  useEffect(() => {
    function handleLoanWorkflowCompleted(): void {
      const completedDraft = cloudStandardLoanMode ? null : loadActiveLoanWorkspaceDraft();

      if (completedDraft) {
        clearLoanWorkspaceDraft(
          completedDraft.mode,
        );
      }

      setGoldLoanHandoff(
        null,
      );

      writeLoansWorkspaceSession(
        "LOANS_OFFICE",
      );

      setWorkspace(
        "LOANS_OFFICE",
      );
    }

    window.addEventListener(
      "FINORA_V2_LOAN_WORKFLOW_COMPLETED",

      handleLoanWorkflowCompleted,
    );

    return () => {
      window.removeEventListener(
        "FINORA_V2_LOAN_WORKFLOW_COMPLETED",

        handleLoanWorkflowCompleted,
      );
    };
  }, []);


  // ==========================================================
  // GLOBAL APP BACK -> LOANS OFFICE
  // ==========================================================

  useEffect(() => {
    function handleLoansGlobalBack(event: Event): void {
      if (workspace === "LOANS_OFFICE") {
        return;
      }

      event.preventDefault();

      if (workspace === "GOLD_CLOUD_STUDIO") {
        handleCloseGoldLoan();
        return;
      }

      if (workspace === "GOLD_CLOUD_STEP_ONE") {
        window.dispatchEvent(
          new Event("PAISARULE_GOLD_CLOUD_BACK")
        );

        return;
      }

      setGoldLoanHandoff(null);

      writeLoansWorkspaceSession(
        "LOANS_OFFICE",
      );

      setWorkspace(
        "LOANS_OFFICE",
      );
    }

    window.addEventListener(
      LOANS_GLOBAL_BACK_EVENT,
      handleLoansGlobalBack,
    );

    return () => {
      window.removeEventListener(
        LOANS_GLOBAL_BACK_EVENT,
        handleLoansGlobalBack,
      );
    };
  }, [workspace]);

  // ==========================================================
  // LOAD GOLD STEP-1 WORKSPACE DATA
  //
  // Gold Step 1 requires:
  //
  // - authoritative Customer Hub customers
  // - persisted Gold Storage Settings
  //
  // IMPORTANT:
  //
  // Customer hydration restores the authenticated Storage Mode
  // first. Gold Storage Settings are loaded only after that
  // storage boundary is ready.
  //
  // Allocations and relocation audits remain empty until
  // persistent custody is introduced in Step 27.
  // ==========================================================

  useEffect(() => {
    if (workspace !== "GOLD_LOAN_STEP_ONE") {
      return;
    }


    let cancelled = false;

    async function hydrateGoldLoanWorkspace(): Promise<void> {
      try {
        // ------------------------------------------------------
        // 1. RESTORE STORAGE MODE + LOAD CUSTOMERS
        // ------------------------------------------------------

        const customerOptions = await loadGoldLoanCustomers(
          _props.authenticatedCloud === true,
        );

        if (cancelled) {
          return;
        }

        setGoldCustomerOptions(customerOptions);

        // ------------------------------------------------------
        // 2. LOAD AUTHORITATIVE PERSISTED GOLD STORAGE STATE
        //
        // Includes:
        //
        // - Storage Settings
        // - Custody Allocations
        // - Relocation Audits
        //
        // Customer hydration above executes first so the active
        // FINORA storage boundary is already ready.
        // ------------------------------------------------------

        const storageStateResult = await loadPersistedGoldStorageState();

        if (cancelled) {
          return;
        }

        if (!storageStateResult.success || !storageStateResult.state) {
          console.error(
            "FINORA GOLD STORAGE STATE HYDRATION ERROR:",
            storageStateResult.error,
          );

          setGoldStorageState(createEmptyGoldStorageState());

          void finoraError(
            storageStateResult.error ??
              "Unable to load Gold Storage custody state.",
          );

          return;
        }

        // ------------------------------------------------------
        // 3. AUTHORITATIVE PERSISTED STORAGE STATE
        //
        // No physical geometry is invented here.
        //
        // If Gold Storage has never been configured, the
        // persistence service returns an empty settings state.
        //
        // Existing persisted allocations and relocation audits
        // are hydrated through the same service.
        // ------------------------------------------------------

        setGoldStorageState(storageStateResult.state);
      } catch (error) {
        console.error("FINORA GOLD LOAN WORKSPACE HYDRATION ERROR:", error);

        if (cancelled) {
          return;
        }

        setGoldCustomerOptions([]);

        setGoldStorageState(createEmptyGoldStorageState());

        void finoraError(
          error instanceof Error
            ? error.message
            : "Unable to prepare Gold Loan Step 1.",
        );
      }
    }

    void hydrateGoldLoanWorkspace();

    return () => {
      cancelled = true;
    };
  }, [workspace, goldLoanHandoff]);

  // ==========================================================
  // REJECTED APPLICATIONS NAVIGATION
  // ==========================================================

  function handleCloseRejectedApplications(): void {
    writeLoansWorkspaceSession(
      "LOANS_OFFICE",
    );

    setWorkspace(
      "LOANS_OFFICE",
    );
  }

  function handleRejectedApplicationReopened(): void {
    const reopenedDraft =
      loadActiveLoanWorkspaceDraft();

    if (!reopenedDraft) {
      void finoraError(
        "The reopened Loan workspace could not be loaded.",
      );

      return;
    }

    if (
      reopenedDraft.mode === "STANDARD"
    ) {
      setGoldLoanHandoff(
        null,
      );

      writeLoansWorkspaceSession(
        "STANDARD_LOAN",
      );

      setWorkspace(
        "STANDARD_LOAN",
      );

      return;
    }

    const reopenedGoldHandoff =
      readGoldLoanHandoffFromDraft(
        reopenedDraft,
      );

    if (!reopenedGoldHandoff) {
      void finoraError(
        "The reopened Gold Loan Step 1 snapshot is incomplete.",
      );

      return;
    }

    setGoldLoanHandoff(
      reopenedGoldHandoff,
    );

    writeLoansWorkspaceSession(
      "GOLD_LOAN_STEP_ONE",
    );

    setWorkspace(
      "GOLD_LOAN_STEP_ONE",
    );
  }

  // ==========================================================
  // BACK TO LOANS OFFICE
  // ==========================================================

  function handleCloseGoldLoan(): void {
    setGoldResumeHint(null);
    goldCloudLaunchEpoch.current += 1;
    setGoldCloudLaunch(null);
    setGoldLoanHandoff(null);

    writeLoansWorkspaceSession("LOANS_OFFICE");
    setWorkspace("LOANS_OFFICE");
  }

  // ==========================================================
  // GOLD STEP-1 COMPLETE
  //
  // GoldLoanForm
  //      ↓
  // map UI form → domain service input
  //      ↓
  // authoritative recalculation + validation
  //      ↓
  // GoldLoanStudioStepTwoHandoff
  //      ↓
  // existing Loan Studio Step 2
  // ==========================================================

  function handleGoldStepOneComplete(value: GoldLoanStepOneFormValue): void {

    if (
      _props.authenticatedCloud === true ||
      getAuthenticatedStorageMode() === "CLOUD"
    ) {

      // Gold final Cloud persistence is not released yet.
      // Prevent the existing legacy handoff from persisting
      // Cloud Customer data before Cloud draft integration.

      void finoraError(
        "Cloud Gold Loan draft synchronization is not available yet.",
      );

      return;
    }

    const serviceInput = buildGoldStepOneServiceInput(value);

    const result = prepareGoldLoanStepTwoHandoff(serviceInput);

    // --------------------------------------------------------
    // DOMAIN VALIDATION FAILED
    // --------------------------------------------------------

    if (!result.success || !result.handoff) {
      console.error("PAISARULE GOLD LOAN STEP-1 HANDOFF ERROR:", {
        error: result.error,

        validation: result.preparation.validation,
      });

      void finoraError(
        result.error ??
          "Unable to continue Gold Loan. Please review Gold Step 1.",
      );

      return;
    }

    // --------------------------------------------------------
    // AUTHORITATIVE HANDOFF
    // --------------------------------------------------------

    const existingGoldDraft =
      loadLoanWorkspaceDraft(
        "GOLD",
      );

    saveLoanWorkspaceDraft({
      version: 1,

      mode: "GOLD",

      step: 2,

      savedAt:
        new Date().toISOString(),

      payload: {
        ...(existingGoldDraft?.payload ?? {}),

        goldLoanHandoff:
          result.handoff,
      },
    });

    setGoldLoanHandoff(
      result.handoff,
    );

    writeLoansWorkspaceSession("GOLD_LOAN_STUDIO");
    setWorkspace(
      "GOLD_LOAN_STUDIO",
    );
  }

  // ==========================================================
  // RETURN TO GOLD STEP 1
  //
  // Keep the authoritative handoff alive while reopening
  // GoldLoanForm so the completed Step-1 data remains editable.
  // ==========================================================

  function handleEditGoldStepOne(): void {
    if (!goldLoanHandoff) {
      return;
    }

    writeLoansWorkspaceSession("GOLD_LOAN_STEP_ONE");
    setWorkspace("GOLD_LOAN_STEP_ONE");
  }

  const goldStepOneInitialCustomer: LoanCustomerOption | undefined =
    goldLoanHandoff
      ? (
          goldCustomerOptions.find(
            (customer) =>
              customer.customerId ===
              goldLoanHandoff.goldStepOne.customer.customerId,
          ) ?? {
            customerId:
              goldLoanHandoff.customer.customerId,

            customerName:
              goldLoanHandoff.customer.customerName,

            phoneNumber:
              goldLoanHandoff.customer.phoneNumber,
          }
        )
      : undefined;

  const goldStepOneInitialValue: GoldLoanStepOneFormValue | undefined =
    goldLoanHandoff && goldStepOneInitialCustomer
      ? {
          customer: goldStepOneInitialCustomer,

          items: goldLoanHandoff.goldStepOne.items,

          roomId: goldLoanHandoff.goldStepOne.custody.roomId,

          lockerId: goldLoanHandoff.goldStepOne.custody.lockerId,

          rackId: goldLoanHandoff.goldStepOne.custody.rackId,

          bagNumber: String(
            goldLoanHandoff.goldStepOne.custody.bagNumber,
          ),

          packetReference:
            goldLoanHandoff.goldStepOne.custody.packetReference,

          sealReference:
            goldLoanHandoff.goldStepOne.custody.sealReference,

          maxLtvPercentage:
            goldLoanHandoff.goldStepOne.valuation.maxLtvPercentage,

          assessedValue:
            goldLoanHandoff.goldStepOne.valuation.assessedValue,

          eligibleAmount:
            goldLoanHandoff.goldStepOne.valuation.eligibleAmount,

          requestedAmount:
            goldLoanHandoff.goldStepOne.amounts.requestedAmount,

          sanctionedAmount:
            goldLoanHandoff.goldStepOne.amounts.sanctionedAmount,

          valuerName:
            goldLoanHandoff.goldStepOne.valuer.name,

          valuerLicenseNumber:
            goldLoanHandoff.goldStepOne.valuer.licenseNumber,

          valuationDate:
            goldLoanHandoff.goldStepOne.valuer.valuationDate,

          valuationRemarks:
            goldLoanHandoff.goldStepOne.valuer.remarks,

          locationCode: "",
        }
      : undefined;

  // ==========================================================
  // REJECTED LOAN APPLICATIONS
  // ==========================================================

  if (
    workspace ===
    "REJECTED_APPLICATIONS"
  ) {
    if (cloudStandardLoanMode) {

      if (!canEnterCloudStandardLoan()) {
        return (
          <section role="status">
            Verified PAISARULE Owner Cloud session is required.
          </section>
        );
      }

      return (
        <CloudRejectedLoanApplicationsPage
          onBack={handleCloseRejectedApplications}
        />
      );
    }

    return (
      <RejectedLoanApplicationsPage
        onBack={
          handleCloseRejectedApplications
        }
        onReopenComplete={
          handleRejectedApplicationReopened
        }
      />
    );
  }

  // ==========================================================
  // STANDARD LOAN STUDIO
  //
  // Existing production workflow remains unchanged.
  // ==========================================================

  if (workspace === "STANDARD_LOAN") {

    if (
      cloudStandardLoanMode &&
      !canEnterCloudStandardLoan()
    ) {

      return (
        <section role="status">
          Verified PAISARULE Owner Cloud session is required.
        </section>
      );
    }
    return <LoanStudio />;
  }

  // ==========================================================
  // GOLD LOAN — KEEP-ALIVE STEP 1 ↔ STEP 2–6
  //
  // LoanStudio remains mounted after the first Gold handoff.
  // Step-1 editing only hides it, preserving all Step 2–6 data.
  // ==========================================================

  if (
    goldLoanHandoff &&
    (
      workspace === "GOLD_LOAN_STUDIO" ||
      workspace === "GOLD_LOAN_STEP_ONE"
    )
  ) {
    return (
      <>
        <div
          style={{
            display:
              workspace === "GOLD_LOAN_STUDIO"
                ? "contents"
                : "none",
          }}
        >
          <LoanStudio
            entryMode={goldLoanHandoff.entryMode}
            initialStep={goldLoanHandoff.targetStep}
            customerId={goldLoanHandoff.customer.customerId}
            customerName={goldLoanHandoff.customer.customerName}
            phoneNumber={goldLoanHandoff.customer.phoneNumber}
            initialLoanAmount={goldLoanHandoff.loanAmount}
            goldStepOne={goldLoanHandoff.goldStepOne}
            onGoldStepOneDetails={handleEditGoldStepOne}
          />
        </div>

        {workspace === "GOLD_LOAN_STEP_ONE" ? (
          <GoldLoanForm
            customerOptions={goldCustomerOptions}
            rooms={goldRooms}
            defaultMarketRatePerGram={GOLD_DEFAULT_MARKET_RATE_PER_GRAM}
            defaultMaxLtvPercentage={GOLD_DEFAULT_MAX_LTV_PERCENTAGE}
            initialValue={goldStepOneInitialValue}
            onBack={handleCloseGoldLoan}
            onContinue={handleGoldStepOneComplete}
          />
        ) : null}
      </>
    );
  }

  // ==========================================================
  // GOLD LOAN — INITIAL STEP 1
  //
  // First launch only. No LoanStudio draft exists yet.
  // ==========================================================

  // PAISARULE T4R19-G3J-B1
  if (workspace === "GOLD_CLOUD_STUDIO") {
    const current =
      getPaisaruleVerifiedNumberingScope();

    if (
      !goldCloudLaunch ||
      !current ||
      !canEnterCloudStandardLoan() ||
      JSON.stringify([
        current.ownerId,
        current.businessId,
        current.branchId,
        current.binding,
        current.revision,
      ]) !== goldCloudLaunch.scopeKey
    ) {
      return (
        <section role="status">
          Verified PAISARULE Owner Cloud session is required.
        </section>
      );
    }

    const launch =
      goldCloudLaunch.continuation;

    return (
      <LoanStudio
        key={launch.identity.draftId}
        entryMode="GOLD"
        initialStep={launch.initialStep}
        customerId={launch.customerId}
        customerName={goldCloudLaunch.customerName}
        phoneNumber={goldCloudLaunch.phoneNumber}
        initialLoanAmount={launch.initialLoanAmount}
        goldStepOne={launch.goldStepOne}
        goldCloudContinuation={launch}
      />
    );
  }

  if (workspace === "GOLD_CLOUD_STEP_ONE") {
    if (!canEnterCloudStandardLoan()) {
      return (
        <section role="status">
          Verified PAISARULE Owner Cloud session is required.
        </section>
      );
    }

    return (
      <GoldCloudLoanWorkspace
        resumeHint={goldResumeHint}
        onResumeHintConsumed={() => setGoldResumeHint(null)}
        loadData={async () => {
          const before =
            getPaisaruleVerifiedNumberingScope();

          if (!before || !canEnterCloudStandardLoan()) {
            throw Error("GOLD_CLOUD_SCOPE_REQUIRED");
          }

          const scopeKey = JSON.stringify([
            before.ownerId,
            before.businessId,
            before.branchId,
            before.binding,
            before.revision,
          ]);

          function assertCurrentScope(): void {
            const current =
              getPaisaruleVerifiedNumberingScope();

            if (
              !current ||
              !canEnterCloudStandardLoan() ||
              JSON.stringify([
                current.ownerId,
                current.businessId,
                current.branchId,
                current.binding,
                current.revision,
              ]) !== scopeKey
            ) {
              throw Error("GOLD_WORKSPACE_SCOPE_CHANGED");
            }
          }

          assertCurrentScope();

          // PAISARULE G1-E3-C5E: independent verified reads.
          const [customerOptions, storage] = await (
              isGoldNativePlatform()
                ? (async () => {
                    assertCurrentScope();
                    const options = await loadGoldLoanCustomers(true);
                    assertCurrentScope();
                    const snapshot = await loadVerifiedGoldCloudStorage();
                    assertCurrentScope();
                    return [options, snapshot] as const;
                  })()
                : Promise.all([
                    (async () => {
                      const options = await loadGoldLoanCustomers(true);
                      assertCurrentScope();
                      return options;
                    })(),
                    (async () => {
                      const snapshot = await loadVerifiedGoldCloudStorage();
                      assertCurrentScope();
                      return snapshot;
                    })()
                  ])
            );

          assertCurrentScope();

          return {
            customerOptions,
            rooms: storage.rooms,
          };
        }}

        onBack={handleCloseGoldLoan}

        onRecover={async recovered => {
          const before =
            getPaisaruleVerifiedNumberingScope();

          if (!before || !canEnterCloudStandardLoan()) {
            throw Error("GOLD_RECOVERY_SCOPE_REQUIRED");
          }

          const epoch = ++goldCloudLaunchEpoch.current;

          const scopeKey = JSON.stringify([
            before.ownerId,
            before.businessId,
            before.branchId,
            before.binding,
            before.revision,
          ]);

          const customers =
            await loadGoldLoanCustomers(true);

          const current =
            getPaisaruleVerifiedNumberingScope();

          if (
            goldCloudLaunchEpoch.current !== epoch ||
            !current ||
            !canEnterCloudStandardLoan() ||
            JSON.stringify([
              current.ownerId,
              current.businessId,
              current.branchId,
              current.binding,
              current.revision,
            ]) !== scopeKey
          ) {
            throw Error("GOLD_RECOVERY_LAUNCH_SCOPE_CHANGED");
          }

          const matches = customers.filter(
            customer =>
              customer.customerId ===
                recovered.identity.customerId
          );

          if (matches.length !== 1) {
            throw Error("GOLD_RECOVERY_CUSTOMER_NOT_VERIFIED");
          }

          const customer = matches[0];

          const verified =
            prepareVerifiedGoldRecoveryLaunch(
              recovered,
              {
                customerId: customer.customerId,
                customerName: customer.customerName,
                phoneNumber: customer.phoneNumber ?? "",
              }
            );

          if (
            verified.continuation.identity.draftId !==
              recovered.identity.draftId ||
            verified.continuation.identity.revision !==
              recovered.identity.revision ||
            verified.continuation.customerId !==
              recovered.identity.customerId ||
            verified.continuation.initialStep !==
              recovered.currentStep ||
            verified.continuation.initialLoanAmount !==
              recovered.identity.sanctionedAmount
          ) {
            throw Error("GOLD_RECOVERED_STUDIO_IDENTITY_CHANGED");
          }

          setGoldCloudLaunch({
            continuation: verified.continuation,
            customerName: verified.customerName,
            phoneNumber: verified.phoneNumber,
            scopeKey,
          });

          setWorkspace("GOLD_CLOUD_STUDIO");
        }}

        onContinue={async (value, draft) => {
          const before =
            getPaisaruleVerifiedNumberingScope();

          if (!before || !canEnterCloudStandardLoan()) {
            throw Error("GOLD_CLOUD_SCOPE_REQUIRED");
          }

          const epoch = ++goldCloudLaunchEpoch.current;

          const scopeKey = JSON.stringify([
            before.ownerId,
            before.businessId,
            before.branchId,
            before.binding,
            before.revision,
          ]);

          const input =
            buildGoldStepOneServiceInput(value);

          const prepared =
            prepareGoldLoanStepTwoHandoff(input);

          if (!prepared.success || !prepared.handoff) {
            await finoraError(
              prepared.error ??
                "Please review Gold Loan Step 1."
            );

            return;
          }

          const confirmed =
            await openVerifiedGoldContinuation({
              draftId: draft.draftId,
              revision: draft.revision,
              customerId: value.customer.customerId,
              sanctionedAmount: Number(value.sanctionedAmount),
            });

          const current =
            getPaisaruleVerifiedNumberingScope();

          if (
            goldCloudLaunchEpoch.current !== epoch ||
            !current ||
            !canEnterCloudStandardLoan() ||
            JSON.stringify([
              current.ownerId,
              current.businessId,
              current.branchId,
              current.binding,
              current.revision,
            ]) !== scopeKey ||
            confirmed.identity.draftId !== draft.draftId ||
            confirmed.identity.revision !== draft.revision ||
            confirmed.identity.customerId !== input.customer.customerId ||
            confirmed.identity.sanctionedAmount !== input.sanctionedAmount
          ) {
            throw Error("GOLD_RUNTIME_CONTINUATION_CHANGED");
          }

          // Rebuild the handoff from confirmed Cloud draft inputs.
          // UI-derived valuation totals are not authoritative.

          const stepOne = confirmed.stepOne;

          if (
            !stepOne ||
            stepOne.selectedCustomerId !==
              confirmed.identity.customerId ||
            Number(stepOne.sanctionedAmount) !==
              confirmed.identity.sanctionedAmount ||
            !stepOne.selectedRoomId ||
            !stepOne.selectedLockerId ||
            !stepOne.selectedRackId
          ) {
            throw Error("GOLD_FRESH_SNAPSHOT_MISMATCH");
          }

          const verified =
            prepareGoldLoanStepTwoHandoff({
              customer: input.customer,
              items: stepOne.items,
              roomId: stepOne.selectedRoomId,
              lockerId: stepOne.selectedLockerId,
              rackId: stepOne.selectedRackId,
              bagNumber: stepOne.bagNumber,
              packetReference: stepOne.packetReference,
              sealReference: stepOne.sealReference,
              maxLtvPercentage: stepOne.maxLtvPercentage,
              requestedAmount: stepOne.requestedAmount,
              sanctionedAmount: stepOne.sanctionedAmount,
              valuerName: stepOne.valuerName,
              valuerLicenseNumber: stepOne.valuerLicenseNumber,
              valuationDate: stepOne.valuationDate,
              valuationRemarks: stepOne.valuationRemarks,
            });

          if (
            !verified.success ||
            !verified.handoff ||
            verified.handoff.entryMode !== "GOLD" ||
            verified.handoff.targetStep !== 2 ||
            verified.handoff.customer.customerId !==
              confirmed.identity.customerId ||
            verified.handoff.loanAmount !==
              confirmed.identity.sanctionedAmount
          ) {
            throw Error("GOLD_FRESH_DOMAIN_VALIDATION_FAILED");
          }

          const launch: GoldCloudStudioLaunchContract =
            Object.freeze({
              identity: Object.freeze({
                ...confirmed.identity,
              }),
              entryMode: "GOLD",
              initialStep: 2,
              initialLoanAmount: confirmed.identity.sanctionedAmount,
              customerId: confirmed.identity.customerId,
              goldStepOne: verified.handoff.goldStepOne,
            });

          setGoldCloudLaunch({
            continuation: launch,
            customerName: verified.handoff.customer.customerName,
            phoneNumber: verified.handoff.customer.phoneNumber,
            scopeKey,
          });

          setWorkspace("GOLD_CLOUD_STUDIO");
        }}
      />
    );
  }

  if (workspace === "GOLD_LOAN_STEP_ONE") {
    return (
      <GoldLoanForm
        customerOptions={goldCustomerOptions}
        rooms={goldRooms}
        defaultMarketRatePerGram={GOLD_DEFAULT_MARKET_RATE_PER_GRAM}
        defaultMaxLtvPercentage={GOLD_DEFAULT_MAX_LTV_PERCENTAGE}
        onBack={handleCloseGoldLoan}
        onContinue={handleGoldStepOneComplete}
      />
    );
  }

  // ==========================================================
  // DEFENSIVE GOLD HANDOFF FALLBACK
  //
  // GOLD_LOAN_STUDIO should never exist without its handoff.
  // If state ever becomes inconsistent, return safely to
  // Loans Office rather than mounting an incomplete LoanStudio.
  // ==========================================================

  if (workspace === "GOLD_LOAN_STUDIO") {
    return <Loans
      loanCreateDisabled={cloudStandardLoanMode ? !cloudStandardLoanEntryAllowed : !loanCreateGate?.canEnter}
      loanCreateTitle={
        cloudStandardLoanMode ? (cloudStandardLoanEntryAllowed ? undefined : getCloudLoanEntryFailureReason()) : loanCreateGate?.canEnter
          ? undefined
          : loanCreateGate?.message ??
            "An ACTIVE PAISARULE subscription is required."
      }
    />;
  }

  // ==========================================================
  // LOANS OFFICE
  // ==========================================================

  return <Loans
      loanCreateDisabled={cloudStandardLoanMode ? !cloudStandardLoanEntryAllowed : !loanCreateGate?.canEnter}
      loanCreateTitle={
        cloudStandardLoanMode ? (cloudStandardLoanEntryAllowed ? undefined : getCloudLoanEntryFailureReason()) : loanCreateGate?.canEnter
          ? undefined
          : loanCreateGate?.message ??
            "An ACTIVE PAISARULE subscription is required."
      }
    />;
}

// ============================================================
// END
// ============================================================






