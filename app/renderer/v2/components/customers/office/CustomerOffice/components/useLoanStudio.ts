import { isNativeCustomerPlatform as isStandardLoanNativePlatform } from "../../../../../storage/adapters/paisaruleCloudCustomerTransport.D521";

import {
  GOLD_STUDIO_RESUME_QUERY,
  goldResumeScopeKey,
  type GoldStudioResumeHint,
} from "./GoldCloudLoanStudioContract.T4R19G2F";

// ============================================================
// FINORA ENTERPRISE OSâ„¢
// LOAN STUDIO STATE / BUSINESS ENGINE
//
// RESPONSIBILITY:
// - Own all Loan Studio state.
// - Own customer hydration and selection.
// - Own financial calculations.
// - Own repayment schedule generation.
// - Own approval / persistence workflow.
// - Own Step 3 document evidence state.
// - Own Step 4 guarantor verification state.
// - Attach Step 3 documents to the final persisted Loan.
// - Persist guarantor verification metadata.
// - Own reset workflow.
// - Accept Standard / Gold Loan launch context.
// - Allow Gold Loan to enter shared workflow at Step 2.
// - Preload Gold sanctioned principal into existing loanAmount.
//
// IMPORTANT:
// - No JSX.
// - No inline styles.
// - No responsive layout logic.
// - Existing service/store/schedule connections are preserved.
// - Documents remain owned by Loan Studio until approval.
// - On loan creation, document metadata is linked to the
//   created loan + active customer.
// - STANDARD Loan behaviour remains backward compatible.
// - GOLD entry only changes INITIAL launch state.
// - Existing Steps 2â€“6 remain authoritative.
//
// FINANCIAL PERSISTENCE RULE:
//
// - totalPayable is the gross contractual payable.
// - advanceDeduction is applied by the schedule engine.
// - The persisted Loan.outstanding MUST represent the amount
//   that is actually collectible through the persisted schedule.
// - Therefore the persisted schedule total is authoritative.
// - Collection outstanding and EMI schedule must always remain
//   mathematically aligned.
//
// GUARANTOR VERIFICATION RULE:
//
// - Verification Status default = pending.
// - Identity Verification default = aadhaar.
// - Both values are controlled by Loan Studio.
// - Step navigation must preserve the selected values.
// - Approved Loan records persist both values.
// - Workspace reset restores both defaults.
//
// GOLD ENTRY RULE:
//
// STANDARD:
//
// <LoanStudio />
//
// Ã¢â€ â€™ Step 1
// Ã¢â€ â€™ empty principal
// Ã¢â€ â€™ existing workflow unchanged
//
// GOLD:
//
// <LoanStudio
//   entryMode="GOLD"
//   initialStep={2}
//   initialLoanAmount={sanctionedAmount}
//   goldStepOne={preparedGoldStepOne}
// />
//
// Ã¢â€ â€™ Step 2
// Ã¢â€ â€™ sanctioned Gold principal preloaded
// Ã¢â€ â€™ Gold Step-1 snapshot remains available to shared workflow
//
// VERSION : 2.6
// STATUS  : Production + Gold Entry Foundation
// ============================================================

import { useEffect, useMemo, useRef, useState } from "react";

import {
  useGoldCloudStudioPersistence,
} from "./useGoldCloudStudioPersistence.T4R19G2G";

import {
  prepareCloudLoanDocument,
  uploadPreparedCloudLoanDocument,
} from "../../../../../storage/adapters/paisaruleCloudLoanDocuments.D521";
import { recoverCloudLoanDocuments } from "../../../../../storage/adapters/paisaruleCloudLoanDocuments.D521";

import {
  downloadCloudLoanOriginal as downloadCloudDraftPreview,
} from "../../../../../storage/adapters/paisaruleCloudLoanDraftPreview.D521";

import {
  createCloudLoanFinalApproval,
} from "../../../../../storage/adapters/paisaruleCloudLoanFinalApproval.D521";

import {
  createVerifiedLoanDraftTransport,
} from "../../../../../storage/adapters/paisaruleCloudLoanDraftBinding.D521";

import {
  createCloudLoanAutosave,
} from "../../../../../storage/adapters/paisaruleCloudLoanAutosave.D521";

import {
  createAuthenticatedLoanDraftController,
} from "../../../../../storage/adapters/paisaruleAuthenticatedLoanDraftController.D521";

import {
  createCloudLoanExplicitSave,
  sameLoanDraftPayload,
} from "../../../../../storage/adapters/paisaruleCloudLoanExplicitSave.D521";

import type {
  LoanDraftStep,
} from "../../../../../storage/adapters/paisaruleCloudLoanDraftTransport.D521";

import {
  createVerifiedLoanCustomerLoader,
} from "../../../../../storage/adapters/paisaruleCloudLoanCustomerBinding.D521";

import {
  getPaisaruleVerifiedNumberingScope,
} from "../../../../../services/business/businessContextService";

import type { LoanCustomerOption } from "../../../../loans/details/LoanCustomerCard";

import type { DocumentsStudioItem } from "../../../../loans/documents/DocumentsStudio";

import type { EMICalculationMode } from "../../../../loans/repayment/EMIConfiguration";

import { generateSchedule } from "../../../../loans/schedule/schedule.helpers";

import { buildLoan } from "../../../../../services/loan/loanBuilder";

import {
  previewNextLoanNumber,
  reserveNextLoanNumber,
} from "../../../../../services/numbering/loanSequenceService";

import {
  authorizeFinoraCommercialWrite,
} from "../../../../../services/activation/finoraCommercialWriteGuard";


import {
  createLoan,
  fetchLoans,
  hasExistingLoan,
  rollbackCreatedLoan,
} from "../../../../../services/loan/loanService";

import {
  createRejectedLoanApplication,
  createRejectedLoanApplicationIdentity,
} from "../../../../../services/loan-applications/rejectedLoanApplicationService";

import {
  archiveRejectedLoanDocuments,
} from "../../../../../services/loan-applications/rejectedLoanDocumentService";

import { buildGoldLoanStorageAllocationRequest } from "../../../../../services/gold-loan/goldLoanService";

import { allocatePersistedGoldStorage } from "../../../../../services/gold-loan/goldCustodyPersistenceService";



import {
  getSession,
  updateSessionBusinessDate,
} from "../../../../../store/authStore";

import {
  getCurrentLocalBusinessDate,
  resolveBusinessDate,
} from "../../../../../services/business/businessDateService";

import {
  getCustomers,
  hydrateCustomersFromStorage,
  clearCustomerCache,
} from "../../../../../store/customers/customer.store";

import { storageManager } from "../../../../../storage/storageManager";

import type { LoanReviewData } from "../../../../loans/review/types";

import type { LoanStudioProps } from "./LoanStudio.types";

import {
  finoraError,
  finoraSuccess,
  finoraWarning,
} from "../../../../common/dialog/finoraDialog.service";

import {
  startFinoraProcessing,
  stopFinoraProcessing,
} from "../../../../common/feedback/finoraProcessing.service";

import {
  clearLoanWorkspaceDraft,
  loadActiveLoanWorkspaceDraft,
  loadLoanWorkspaceDraft,
  saveLoanWorkspaceDraft,
  type LoanWorkspaceDraftStep,
} from "./loanWorkspaceDraft";

import {
  clearLoanDocumentDrafts,
  loadLoanDocumentDraft,
  saveLoanDocumentDraft,
} from "./loanDocumentDraftStore";

import {
  getAuthenticatedStorageMode,
  parseNumericValue,
  normalizeLoanType,
  getLoanTypeLabel,
} from "./LoanStudio.helpers";

/* ============================================================
   INITIAL LOAN AMOUNT
============================================================ */

function resolveInitialLoanAmount(value?: number): string {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    return "";
  }

  return String(value);
}
/* ============================================================
   COLLECTION DATE HELPERS

   INPUT:
   DD-MM only.

   EMI TABLE / STORAGE:
   Full dated dueDate values remain unchanged.

   Example MONTHLY:
   03-11
   -> 03-11-2026
   -> 03-12-2026
   -> 03-01-2027
============================================================ */

function resolveCollectionDateParts(
  value: string,
): { day: number; month: number } | undefined {
  const normalized =
    String(value ?? "").trim();

  const ddMmMatch =
    /^(\d{2})-(\d{2})$/.exec(normalized);

  if (ddMmMatch) {
    const day =
      Number(ddMmMatch[1]);

    const month =
      Number(ddMmMatch[2]);

    if (
      month < 1 ||
      month > 12 ||
      day < 1
    ) {
      return undefined;
    }

    const maximumDay =
      new Date(
        Date.UTC(
          2000,
          month,
          0,
        ),
      ).getUTCDate();

    if (day > maximumDay) {
      return undefined;
    }

    return {
      day,
      month,
    };
  }

  /*
   * Backward compatibility:
   * an older draft may contain YYYY-MM-DD.
   */
  const isoMatch =
    /^(\d{4})-(\d{2})-(\d{2})/.exec(normalized);

  if (!isoMatch) {
    return undefined;
  }

  const day =
    Number(isoMatch[3]);

  const month =
    Number(isoMatch[2]);

  if (
    month < 1 ||
    month > 12 ||
    day < 1
  ) {
    return undefined;
  }

  const maximumDay =
    new Date(
      Date.UTC(
        2000,
        month,
        0,
      ),
    ).getUTCDate();

  if (day > maximumDay) {
    return undefined;
  }

  return {
    day,
    month,
  };
}

function getCollectionMonthMaximumDay(
  year: number,
  monthIndex: number,
): number {
  return new Date(
    Date.UTC(
      year,
      monthIndex + 1,
      0,
    ),
  ).getUTCDate();
}

function buildCollectionDueDate(
  year: number,
  monthIndex: number,
  requestedDay: number,
): Date {
  const safeDay =
    Math.min(
      requestedDay,
      getCollectionMonthMaximumDay(
        year,
        monthIndex,
      ),
    );

  return new Date(
    Date.UTC(
      year,
      monthIndex,
      safeDay,
      0,
      0,
      0,
      0,
    ),
  );
}

function resolveFirstCollectionDate(
  collectionDateInput: string,
  loanDate: Date,
): Date | undefined {
  const parts =
    resolveCollectionDateParts(
      collectionDateInput,
    );

  if (!parts) {
    return undefined;
  }

  const loanYear =
    loanDate.getUTCFullYear();

  const loanTimestamp =
    loanDate.getTime();

  const candidates = [
    buildCollectionDueDate(
      loanYear - 1,
      parts.month - 1,
      parts.day,
    ),

    buildCollectionDueDate(
      loanYear,
      parts.month - 1,
      parts.day,
    ),

    buildCollectionDueDate(
      loanYear + 1,
      parts.month - 1,
      parts.day,
    ),
  ];

  return candidates.reduce(
    (nearest, candidate) => {
      const nearestDistance =
        Math.abs(
          nearest.getTime() -
          loanTimestamp,
        );

      const candidateDistance =
        Math.abs(
          candidate.getTime() -
          loanTimestamp,
        );

      return candidateDistance <
        nearestDistance
        ? candidate
        : nearest;
    },
  );
}

function applyCollectionDatePattern<
  T extends { dueDate: string },
>(
  schedule: T[],
  collectionDateInput: string,
  loanDate: Date,
  repaymentType: string,
): T[] {
  const firstDueDate =
    resolveFirstCollectionDate(
      collectionDateInput,
      loanDate,
    );

  const parts =
    resolveCollectionDateParts(
      collectionDateInput,
    );

  if (
    !firstDueDate ||
    !parts
  ) {
    return schedule;
  }

  const firstYear =
    firstDueDate.getUTCFullYear();

  const firstMonth =
    firstDueDate.getUTCMonth();

  return schedule.map(
    (installment, index) => {
      if (repaymentType === "YEARLY") {
        return {
          ...installment,

          dueDate:
            buildCollectionDueDate(
              firstYear + index,
              firstMonth,
              parts.day,
            ).toISOString(),
        };
      }

      const absoluteMonth =
        firstMonth + index;

      const year =
        firstYear +
        Math.floor(
          absoluteMonth / 12,
        );

      const monthIndex =
        absoluteMonth % 12;

      return {
        ...installment,

        dueDate:
          buildCollectionDueDate(
            year,
            monthIndex,
            parts.day,
          ).toISOString(),
      };
    },
  );
}

/* ============================================================
   DOCUMENT HELPERS
============================================================ */

async function resolveDocumentDataUrl(
  item: DocumentsStudioItem,
): Promise<string | undefined> {
  if (item.dataUrl) {
    return item.dataUrl;
  }

  if (!item.url) {
    return undefined;
  }

  try {
    const response = await fetch(item.url);

    if (!response.ok) {
      return undefined;
    }

    const blob = await response.blob();

    return await new Promise<string | undefined>((resolve) => {
      const reader = new FileReader();

      reader.onload = () => {
        const result = reader.result;

        resolve(typeof result === "string" ? result : undefined);
      };

      reader.onerror = () => {
        resolve(undefined);
      };

      reader.readAsDataURL(blob);
    });
  } catch (error) {
    console.error("FINORA DOCUMENT DATA URL RESOLUTION ERROR:", error);

    return undefined;
  }
}

async function prepareLoanDocuments(
  documents: DocumentsStudioItem[],
  customerId: string,
  loanId: string,
): Promise<DocumentsStudioItem[]> {
  if (documents.length === 0) {
    return [];
  }

  const storageMode = getAuthenticatedStorageMode();

  const persistenceMode =
    storageMode === "USB" ? "usb" : storageMode === "CLOUD" ? "cloud" : "local";

  return Promise.all(
    documents.map(async (document) => {
      const dataUrl = await resolveDocumentDataUrl(document);

      return {
        ...document,

        customerId,

        loanId,

        storageKey: `FINORA/loans/${loanId}/documents/${document.id}`,

        dataUrl,

        persistenceMode,

        persisted: true,
      };
    }),
  );
}

/* ============================================================
   HOOK
============================================================ */

const CLOUD_LOAN_RECOVERY_STRING_FIELDS = [
  "loanAmount",
  "interest",
  "processingFee",
  "advanceDeduction",
  "penaltyType",
  "penaltyValue",
  "lateFee",
  "emiCalculation",
  "firstInstallmentDate",
  "repaymentType",
  "duration",
  "durationType",
  "guarantorName",
  "guarantorPhone",
  "guarantorOccupation",
  "guarantorAddress",
  "guarantorRelationship",
  "guarantorVerificationStatus",
  "guarantorIdentityVerification",
  "purpose",
  "remarks",
  "paymentMode",
  "transactionStatus",
  "disbursementSavedAt",
] as const;

type CloudLoanRecoveryStringField =
  typeof CLOUD_LOAN_RECOVERY_STRING_FIELDS[number];

type CloudLoanRecoveryFields =
  Record<CloudLoanRecoveryStringField, string>;

function validateCloudLoanRecoveryPayload(
  raw: unknown,
  today: string,
  isValidDate: (value: string) => boolean,
): CloudLoanRecoveryFields & {
  customerId: string;
  loanBusinessDate: string;
} {

  if (
    typeof raw !== "object" ||
    raw === null ||
    Array.isArray(raw)
  ) {
    throw Error("INVALID_CLOUD_RECOVERY_PAYLOAD");
  }

  const payload = raw as Record<string, unknown>;

  const allowedKeys = new Set<string>([
    ...CLOUD_LOAN_RECOVERY_STRING_FIELDS,
    "schemaVersion",
    "customerId",
    "loanBusinessDate",
    "documents",
    "disbursementDraftStatus",
  ]);

  if (
    Object.keys(payload).length !== allowedKeys.size ||
    Object.keys(payload).some(
      key => !allowedKeys.has(key)
    )
  ) {
    throw Error("UNSUPPORTED_CLOUD_RECOVERY_FIELDS");
  }

  if (payload.schemaVersion !== 1) {
    throw Error("UNSUPPORTED_CLOUD_DRAFT_VERSION");
  }

  if (
    typeof payload.customerId !== "string" ||
    !/^PAISA-CUS-(?!000000$)[0-9]{6}$/
      .test(payload.customerId)
  ) {
    throw Error("INVALID_RECOVERY_CUSTOMER_ID");
  }

  if (
    typeof payload.loanBusinessDate !== "string" ||
    !isValidDate(payload.loanBusinessDate) ||
    payload.loanBusinessDate > today
  ) {
    throw Error("INVALID_RECOVERED_LOAN_DATE");
  }

  if (
    !Array.isArray(payload.documents) ||
    payload.documents.length > 1000
  ) {
    throw Error("INVALID_RECOVERED_DOCUMENT_MANIFEST");
  }

  const recoveredManifestIds = new Set<string>();

  for (const item of payload.documents) {

    if (
      !item ||
      typeof item !== "object" ||
      Array.isArray(item) ||
      Object.keys(item).length !== 1 ||
      typeof item.mediaId !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(item.mediaId) ||
      recoveredManifestIds.has(item.mediaId)
    ) {

      throw Error("INVALID_RECOVERED_DOCUMENT_IDENTITY");
    }

    recoveredManifestIds.add(item.mediaId);
  }

  if (payload.disbursementDraftStatus !== "Draft") {
    throw Error("INVALID_RECOVERED_DRAFT_STATUS");
  }

  const fields = {} as CloudLoanRecoveryFields;

  for (
    const key of CLOUD_LOAN_RECOVERY_STRING_FIELDS
  ) {

    const value = payload[key];

    if (typeof value !== "string") {
      throw Error("INVALID_RECOVERED_FIELD:"+key);
    }

    fields[key] = value;
  }

  // Reuse the original repayment synchronization rule.

  const expectedRepaymentType =
    fields.durationType === "months"
      ? "MONTHLY"
      : fields.durationType === "years"
        ? "YEARLY"
        : "";

  if (
    !["","months","years"].includes(
      fields.durationType
    ) ||
    fields.repaymentType !== expectedRepaymentType
  ) {
    throw Error("INVALID_RECOVERED_REPAYMENT");
  }

  if (
    !["cash","cheque","bank","upi"].includes(
      fields.paymentMode
    )
  ) {
    throw Error("INVALID_RECOVERED_PAYMENT_MODE");
  }

  return {
    ...fields,
    customerId: payload.customerId,
    loanBusinessDate: payload.loanBusinessDate,
  };
}

export function useLoanStudio({
  customerName,
  customerId,
  phoneNumber,
  entryMode = "STANDARD",
  initialStep,
  initialLoanAmount,
  goldStepOne,
  onGoldStepOneDetails,
  goldCloudContinuation,
}: LoanStudioProps) {

  // PAISARULE T4R19-G2H
  // Existing authenticated Gold draft lifecycle.
  // Standard and legacy callers do not open this session.
  const goldCloudPersistence =
    useGoldCloudStudioPersistence(
      entryMode === "GOLD" &&
      requiresCloudLoanWorkspace()
        ? goldCloudContinuation
        : undefined
    );
  /* ==========================================================
     INITIAL LAUNCH CONTEXT

     STANDARD:
       default Step = 1

     GOLD:
       default Step = 2

     Explicit initialStep always wins.
  ========================================================== */

  const resolvedInitialStep = initialStep ?? (entryMode === "GOLD" ? 2 : 1);

  const resolvedInitialLoanAmount = resolveInitialLoanAmount(initialLoanAmount);

  const authenticatedSession =
    getSession();

  const activeBusinessDate =
    resolveBusinessDate(
      authenticatedSession
        ?.businessDate,
    ) ?? "";

  const [
    loanBusinessDate,
    setLoanBusinessDate,
  ] = useState(
    activeBusinessDate,
  );

  // PAISARULE T143 - Trusted Loan Date authority.
  const cloudLoanDateMode = requiresCloudLoanWorkspace();

  function readLoanDateScopeKey(): string {

    const scope =
      getPaisaruleVerifiedNumberingScope();

    return scope
      ? JSON.stringify([
          scope.ownerId,
          scope.businessId,
          scope.branchId,
          scope.binding,
          scope.revision,
        ])
      : "";
  }

  const loanDateScopeKey = cloudLoanDateMode
    ? readLoanDateScopeKey()
    : "";

  const trustedLoanDateRef = useRef<{
    key: string;
    date: string;
    expiresAt: number;
  } | null>(null);

  const [trustedLoanDateState, setTrustedLoanDateState] =
    useState<{ key: string; date: string } | null>(null);

  function isPermittedLoanDate(
    value: string,
    maximum: string,
  ): boolean {

    if (
      !maximum ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      value < "2026-01-01" ||
      value > maximum
    ) {
      return false;
    }

    const parsed =
      new Date(value + "T00:00:00.000Z");

    return (
      Number.isFinite(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value
    );
  }

  function getTrustedLoanToday(): string {

    if (!cloudLoanDateMode) {
      return getCurrentLocalBusinessDate();
    }

    const current = trustedLoanDateRef.current;

    if (
      !current ||
      !current.key ||
      current.key !== readLoanDateScopeKey() ||
      performance.now() >= current.expiresAt
    ) {
      return "";
    }

    return current.date;
  }

  useEffect(() => {

    if (!cloudLoanDateMode || !loanDateScopeKey) {
      trustedLoanDateRef.current = null;
      setTrustedLoanDateState(null);
      return;
    }

    let stopped = false;

    let request: AbortController | null = null;

    let expiryTimer: number | undefined;

    const scopeKey = loanDateScopeKey;

    const clearAuthority = () => {

      trustedLoanDateRef.current = null;

      if (!stopped) {
        setTrustedLoanDateState(null);
      }
    };

    clearAuthority();

    async function refreshLoanDate(): Promise<void> {

      if (
        stopped ||
        request ||
        readLoanDateScopeKey() !== scopeKey
      ) {
        return;
      }

      const controller = new AbortController();

      request = controller;

      try {

        const transport =
          createVerifiedLoanDraftTransport();

        const date =
          await transport.getServerBusinessDate(
            controller.signal
          );

        if (
          stopped ||
          controller.signal.aborted ||
          readLoanDateScopeKey() !== scopeKey
        ) {
          return;
        }

        if (!isPermittedLoanDate(date, date)) {
          throw Error("INVALID_TRUSTED_LOAN_DATE");
        }

        trustedLoanDateRef.current = {
          key: scopeKey,
          date,
          expiresAt: performance.now() + 60000,
        };

        setTrustedLoanDateState({
          key: scopeKey,
          date,
        });

        if (expiryTimer !== undefined) {
          window.clearTimeout(expiryTimer);
        }

        expiryTimer = window.setTimeout(() => {

          if (
            !stopped &&
            !getTrustedLoanToday()
          ) {
            clearAuthority();
          }

        }, 60000);

      } catch {

        if (!stopped) {
          clearAuthority();
        }

      } finally {

        if (request === controller) {
          request = null;
        }
      }
    }

    void refreshLoanDate();

    const timer = window.setInterval(() => {
      void refreshLoanDate();
    }, 30000);

    const refreshOnReturn = () => {

      if (!getTrustedLoanToday()) {
        clearAuthority();
      }

      void refreshLoanDate();
    };

    window.addEventListener("focus", refreshOnReturn);

    document.addEventListener(
      "visibilitychange",
      refreshOnReturn
    );

    return () => {

      stopped = true;

      request?.abort();

      window.clearInterval(timer);

      if (expiryTimer !== undefined) {
        window.clearTimeout(expiryTimer);
      }

      window.removeEventListener(
        "focus",
        refreshOnReturn
      );

      document.removeEventListener(
        "visibilitychange",
        refreshOnReturn
      );

      trustedLoanDateRef.current = null;
    };

  }, [cloudLoanDateMode, loanDateScopeKey]);

  const trustedLoanToday =
    trustedLoanDateState?.key === loanDateScopeKey
      ? trustedLoanDateState?.date ?? ""
      : "";

  useEffect(() => {

    if (!cloudLoanDateMode) {
      return;
    }

    const maximum = getTrustedLoanToday();

    const valid =
      isPermittedLoanDate(
        loanBusinessDate,
        maximum
      );

    window.dispatchEvent(
      new CustomEvent(
        "PAISARULE_LOAN_BUSINESS_DATE_CHANGED",
        {
          detail: {
            businessDate: valid
              ? loanBusinessDate
              : undefined,
            serverBusinessDate: maximum,
          },
        }
      )
    );

    return () => {

      window.dispatchEvent(
        new CustomEvent(
          "PAISARULE_LOAN_BUSINESS_DATE_CHANGED",
          { detail: {} }
        )
      );
    };

  }, [
    cloudLoanDateMode,
    loanDateScopeKey,
    trustedLoanToday,
    loanBusinessDate,
  ]);

  function handleLoanBusinessDateChange(
    nextDate: string,
  ): void {

    const resolvedDate =
      resolveBusinessDate(nextDate);

    if (!resolvedDate) {
      return;
    }

    const maximum = getTrustedLoanToday();

    if (
      !isPermittedLoanDate(
        resolvedDate,
        maximum
      )
    ) {

      void finoraWarning(
        maximum
          ? "Loan Date must be between 01/01/2026 and today."
          : "Server Date is unavailable. Please reconnect."
      );

      return;
    }

    if (!cloudLoanDateMode) {

      const updatedSession =
        updateSessionBusinessDate(resolvedDate);

      if (!updatedSession) {
        return;
      }
    }

    setLoanBusinessDate(resolvedDate);
  }

  const isGoldLoan = entryMode === "GOLD";

  const draftMode =
    isGoldLoan
      ? "GOLD"
      : "STANDARD";

  function requiresCloudLoanWorkspace(): boolean {

    return (
      getAuthenticatedStorageMode() === "CLOUD" ||
      (
        typeof window !== "undefined" &&
        window.location.origin === "https://paisarule.com"
      )
    );
  }

  const initialWorkspaceDraft =
    useMemo(
      () => {
        if (requiresCloudLoanWorkspace()) {
          return null;
        }

        const activeDraft =
          loadActiveLoanWorkspaceDraft();

        if (
          activeDraft?.mode !== draftMode
        ) {
          return null;
        }

        /*
         * Steps 5 and 6 are terminal-stage workflow screens.
         * They must never auto-reopen after leaving/reloading Loans.
         */
        if (activeDraft.step >= 5) {
          clearLoanWorkspaceDraft(draftMode);

          return null;
        }

        return activeDraft;
      },
      [draftMode],
    );

  const initialDraftPayload =
    initialWorkspaceDraft?.payload ?? {};

  function readInitialDraftString(
    key: string,
    fallback = "",
  ): string {
    const value =
      initialDraftPayload[key];

    return typeof value === "string"
      ? value
      : fallback;
  }

  function readInitialDraftCustomer():
    LoanCustomerOption | undefined {
    const value =
      initialDraftPayload.selectedCustomer;

    if (
      typeof value !== "object" ||
      value === null
    ) {
      return undefined;
    }

    const customer =
      value as Record<string, unknown>;

    const restoredCustomerId =
      typeof customer.customerId === "string"
        ? customer.customerId
        : "";

    const restoredCustomerName =
      typeof customer.customerName === "string"
        ? customer.customerName
        : "";

    if (
      !restoredCustomerId ||
      !restoredCustomerName
    ) {
      return undefined;
    }

    return {
      customerId:
        restoredCustomerId,

      customerName:
        restoredCustomerName,

      phoneNumber:
        typeof customer.phoneNumber === "string"
          ? customer.phoneNumber
          : "",

      photo:
        typeof customer.photo === "string"
          ? customer.photo
          : undefined,
    };
  }

  function readInitialDraftDocuments():
    DocumentsStudioItem[] {
    const value =
      initialDraftPayload.documents;

    if (!Array.isArray(value)) {
      return [];
    }

    return value
      .filter(
        (item): item is DocumentsStudioItem =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as DocumentsStudioItem).id === "string" &&
          typeof (item as DocumentsStudioItem).categoryId === "string" &&
          typeof (item as DocumentsStudioItem).name === "string",
      )
      .map((item) => ({
        ...item,

        url:
          item.dataUrl ||
          (
            typeof item.url === "string" &&
            !item.url.startsWith("blob:")
              ? item.url
              : ""
          ),
      }));
  }

  const initialDraftCustomerRef =
    useRef<LoanCustomerOption | undefined>(
      readInitialDraftCustomer(),
    );

  const initialDraftDocumentsRef =
    useRef<DocumentsStudioItem[]>(
      readInitialDraftDocuments(),
    );

  const initialDraftCustomer =
    initialDraftCustomerRef.current;

  const initialDraftDocuments =
    initialDraftDocumentsRef.current;

  const restoredDocumentsCustomerIdRef =
    useRef(
      initialDraftCustomer?.customerId ?? "",
    );

  const skipInitialGoldPrincipalSyncRef =
    useRef(
      isGoldLoan &&
      initialWorkspaceDraft !== null,
    );

  const suppressNextDraftAutosaveRef =
    useRef(false);

  /*
   * Successful completion / Reject is a terminal workspace
   * boundary. Resetting controlled state must never recreate
   * the just-cleared Loan draft through autosave.
   */
  const suppressLoanWorkspaceAutosaveRef =
    useRef(false);

  /* ==========================================================
     CUSTOMER HYDRATION
  ========================================================== */

  const [customers, setCustomers] = useState<ReturnType<typeof getCustomers>>(
    [],
  );

  const [cloudLoanCustomerOptions, setCloudLoanCustomerOptions] =
    useState<LoanCustomerOption[]>([]);

  const cloudLoanCustomerLoader = useMemo(
    () => createVerifiedLoanCustomerLoader(),
    [],
  );

  const cloudCustomerScope =
    getPaisaruleVerifiedNumberingScope();

  const cloudCustomerScopeKey = cloudCustomerScope
    ? JSON.stringify([
        cloudCustomerScope.ownerId,
        cloudCustomerScope.businessId,
        cloudCustomerScope.branchId,
        cloudCustomerScope.binding,
        cloudCustomerScope.revision,
      ])
    : "";

  const [loadedCloudCustomerScopeKey, setLoadedCloudCustomerScopeKey] =
    useState("");

  const cloudCustomerMode =
    requiresCloudLoanWorkspace();

  useEffect(() => {
    let cancelled = false;

    setCloudLoanCustomerOptions([]);
    setLoadedCloudCustomerScopeKey("");

    async function loadLoanCustomers(): Promise<void> {
      try {

        if (cloudCustomerMode) {

          setCustomers([]);

          if (!cloudCustomerScopeKey) {
            cloudLoanCustomerLoader.invalidate();
            return;
          }

          const options =
            await cloudLoanCustomerLoader.load();

          if (cancelled) {
            return;
          }

          setCloudLoanCustomerOptions(
            options.map(option => ({
              ...option,
            })),
          );

          setLoadedCloudCustomerScopeKey(
            cloudCustomerScopeKey,
          );

          return;
        }
        if (!storageManager.isInitialized()) {
          const storageMode = getAuthenticatedStorageMode();

          const storageActivated =
            await storageManager.selectStorageMode(storageMode);

          if (!storageActivated.success) {
            throw new Error(
              storageActivated.error ??
                `Unable to restore FINORA ${storageMode} storage.`,
            );
          }
        }

        if (cancelled) {
          return;
        }

        clearCustomerCache();

        const hydratedCustomers = await hydrateCustomersFromStorage();

        if (cancelled) {
          return;
        }

        setCustomers(hydratedCustomers);
      } catch (error) {
        console.error("FINORA LOAN CUSTOMER HYDRATION ERROR:", error);

        if (!cancelled) {
          setCustomers([]);
          setCloudLoanCustomerOptions([]);
          setLoadedCloudCustomerScopeKey("");
          if (cloudCustomerMode) {
            setCloudRecoveryState("ERROR");
          }
        }
      }
    }

    void loadLoanCustomers();

    return () => {
      cancelled = true;
      cloudLoanCustomerLoader.invalidate();
    };
  }, [
    cloudCustomerMode,
    cloudCustomerScopeKey,
    cloudLoanCustomerLoader,
  ]);

  /* ==========================================================
     CUSTOMER SELECTION
  ========================================================== */

  const [selectedCustomer, setSelectedCustomer] = useState<
    LoanCustomerOption | undefined
  >(
    initialDraftCustomer ??
      (
        customerId && customerName
          ? {
              customerId,
              customerName,
              phoneNumber,
            }
          : undefined
      ),
  );

  useEffect(() => {
    if (cloudCustomerMode) {

      if (
        !cloudCustomerScopeKey ||
        cloudCustomerScopeKey !== loadedCloudCustomerScopeKey
      ) {
        return;
      }

      const requestedId =
        initialDraftCustomer?.customerId ?? customerId;

      if (requestedId) {
        setSelectedCustomer(
          cloudLoanCustomerOptions.find(
            option => option.customerId === requestedId,
          ),
        );
      }

      return;
    }

    if (initialDraftCustomer) {
      return;
    }

    if (customerId && customerName) {
      const matchingCustomer = customers.find(
        (customer) => customer.identity.customerId === customerId,
      );

      setSelectedCustomer({
        customerId,

        customerName,

        phoneNumber,

        photo: matchingCustomer?.photo,
      });
    }
  }, [
    customerId,
    customerName,
    phoneNumber,
    customers,
    initialDraftCustomer,
    cloudCustomerMode,
    cloudCustomerScopeKey,
    loadedCloudCustomerScopeKey,
    cloudLoanCustomerOptions,
  ]);

  /* ==========================================================
     STEP 3 â€” DOCUMENT EVIDENCE
  ========================================================== */

  const [documents, setDocuments] =
    useState<DocumentsStudioItem[]>(
      initialDraftDocuments,
    );

  const hf1DocumentsRef = useRef(documents);
  hf1DocumentsRef.current = documents;

  useEffect(() => {
    const restoredCustomerId =
      restoredDocumentsCustomerIdRef.current;

    if (
      restoredCustomerId &&
      restoredCustomerId ===
        selectedCustomer?.customerId
    ) {
      restoredDocumentsCustomerIdRef.current =
        "";

      return;
    }

    // HF1: A customer selection is not document deletion.
    // Keep Cloud Standard evidence until the server confirms
    // the existing draft transition or the user recovers it.
    if (
      draftMode === "STANDARD" &&
      cloudCustomerMode &&
      requiresCloudLoanWorkspace() &&
      isCurrentCloudRecoveryScope() &&
      cloudRecoveryReady
    ) {
      return;
    }

    setDocuments([]);
  }, [selectedCustomer?.customerId]);

  /*
   * Loan workspace draft keeps document metadata only.
   *
   * Large image / PDF content is restored from IndexedDB.
   */
  useEffect(() => {
    if (requiresCloudLoanWorkspace()) {
      return;
    }

    const draftDocuments =
      initialDraftDocumentsRef.current;

    if (draftDocuments.length === 0) {
      return;
    }

    let cancelled =
      false;

    void (async () => {
      const hydratedDocuments =
        await Promise.all(
          draftDocuments.map(
            async (document) => {
              /*
               * Backward compatibility for any older draft
               * that still contains an inline dataUrl.
               */
              if (document.dataUrl) {
                return {
                  ...document,

                  url:
                    document.dataUrl,
                };
              }

              const dataUrl =
                await loadLoanDocumentDraft(
                  draftMode,
                  document.id,
                );

              if (!dataUrl) {
                return document;
              }

              return {
                ...document,

                dataUrl,

                url:
                  dataUrl,
              };
            },
          ),
        );

      if (cancelled) {
        return;
      }

      setDocuments(
        hydratedDocuments,
      );
    })();

    return () => {
      cancelled =
        true;
    };
  }, [draftMode]);

  /* ==========================================================
     CUSTOMER OPTIONS
  ========================================================== */

  const loanCustomerOptions = useMemo<LoanCustomerOption[]>(
    () => {
      if (cloudCustomerMode) {
        return cloudCustomerScopeKey &&
          cloudCustomerScopeKey === loadedCloudCustomerScopeKey
          ? cloudLoanCustomerOptions
          : [];
      }

      return customers
        .filter(
          (customer) =>
            customer.identity.isDeleted !== true &&
            customer.internal.isArchived !== true,
        )
        .map((customer) => ({
          customerId: customer.identity.customerId,

          customerName: customer.basic.fullName,

          phoneNumber: customer.basic.mobileNumber,

          photo: customer.photo,
        }));
    },
    [
      customers,
      cloudCustomerMode,
      cloudCustomerScopeKey,
      loadedCloudCustomerScopeKey,
      cloudLoanCustomerOptions,
    ],
  );

  /* ==========================================================
     ACTIVE CUSTOMER
  ========================================================== */

  const verifiedCloudSelectedCustomer =
    cloudCustomerMode &&
    cloudCustomerScopeKey &&
    cloudCustomerScopeKey === loadedCloudCustomerScopeKey
      ? cloudLoanCustomerOptions.find(
          option =>
            option.customerId === selectedCustomer?.customerId,
        )
      : undefined;

  const selectedCustomerPhoto = cloudCustomerMode
    ? verifiedCloudSelectedCustomer
      ? cloudLoanCustomerLoader.getPhotoReference(
          verifiedCloudSelectedCustomer.customerId,
        )
      : ""
    : selectedCustomer?.photo;

  const effectiveSelectedCustomer = cloudCustomerMode
    ? verifiedCloudSelectedCustomer
    : selectedCustomer;

  const activeCustomerId =
    effectiveSelectedCustomer?.customerId ?? "";

  const activeCustomerName = effectiveSelectedCustomer?.customerName ?? "";

  const activeCustomerPhone = effectiveSelectedCustomer?.phoneNumber ?? "";

  /* ==========================================================
     LOAN NUMBER PREVIEW

     IMPORTANT:

     - Preview never consumes the per-Customer Loan sequence.
     - Changing Customer reloads the appropriate preview.
     - Final approval still uses reserveNextLoanNumber().
     - Final reserved number remains authoritative.
  ========================================================== */

  const [
    loanNumberPreview,
    setLoanNumberPreview,
  ] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function loadLoanNumberPreview(): Promise<void> {

      if (requiresCloudLoanWorkspace()) {
        setLoanNumberPreview("");
        return;
      }
      if (!activeCustomerId) {
        setLoanNumberPreview("");

        return;
      }

      const result =
        await previewNextLoanNumber(
          activeCustomerId,
        );

      if (cancelled) {
        return;
      }

      if (
        !result.success ||
        !result.data
      ) {
        console.error(
          "FINORA LOAN NUMBER PREVIEW ERROR:",
          result.error,
        );

        setLoanNumberPreview("");

        return;
      }

      setLoanNumberPreview(
        result.data.loanNumber,
      );
    }

    void loadLoanNumberPreview();

    return () => {
      cancelled = true;
    };
  }, [activeCustomerId]);

  /* ==========================================================
     WIZARD

     IMPORTANT:

     This is an INITIAL value only.

     We deliberately do NOT run an effect that repeatedly forces
     Step 2 for Gold loans.

     Therefore normal Step navigation and reset behaviour remain
     under Loan Studio control after mount.
  ========================================================== */

  const [step, setStep] = useState<number>(
    initialWorkspaceDraft
      ? (
          isGoldLoan
            ? Math.max(
                2,
                initialWorkspaceDraft.step,
              )
            : initialWorkspaceDraft.step
        )
      : resolvedInitialStep,
  );

  /* ==========================================================
     LOAN DETAILS

     GOLD:
       initialLoanAmount = sanctioned Gold principal.

     STANDARD:
       remains empty unless explicitly supplied.
  ========================================================== */

  const [loanAmount, setLoanAmount] =
    useState(
      () =>
        readInitialDraftString(
          "loanAmount",
          resolvedInitialLoanAmount,
        ),
    );

  useEffect(() => {
    if (!isGoldLoan) {
      return;
    }

    if (
      skipInitialGoldPrincipalSyncRef.current
    ) {
      skipInitialGoldPrincipalSyncRef.current =
        false;

      return;
    }

    setLoanAmount(resolvedInitialLoanAmount);
  }, [isGoldLoan, resolvedInitialLoanAmount]);

  const [interest, setInterest] = useState(() => readInitialDraftString("interest"));

  const [processingFee, setProcessingFee] = useState(() => readInitialDraftString("processingFee"));

  const [advanceDeduction, setAdvanceDeduction] = useState(() => readInitialDraftString("advanceDeduction"));

  const [penaltyType, setPenaltyType] = useState(() => readInitialDraftString("penaltyType", "Fixed Amount"));

  const [penaltyValue, setPenaltyValue] = useState(() => readInitialDraftString("penaltyValue"));

  const [lateFee, setLateFee] = useState(() => readInitialDraftString("lateFee"));

  /* ==========================================================
     REPAYMENT
  ========================================================== */

  const [emiCalculation, setEMICalculation] =
    useState<EMICalculationMode>(
      () =>
        readInitialDraftString(
          "emiCalculation",
          "interestOnly",
        ) as EMICalculationMode,
    );

  const [firstInstallmentDate, setFirstInstallmentDate] = useState(() => readInitialDraftString("firstInstallmentDate"));

  const [repaymentType, setRepaymentType] = useState(() => readInitialDraftString("repaymentType"));

  const [duration, setDuration] = useState(() => readInitialDraftString("duration"));

  const [durationType, setDurationType] = useState(() => readInitialDraftString("durationType", "months"));

  /* ==========================================================
     STEP 1 Ã¢â€ â€™ STEP 2 REPAYMENT SYNC
  ========================================================== */

  const syncedRepaymentType =
    durationType === "months"
      ? "MONTHLY"
      : durationType === "years"
        ? "YEARLY"
        : "";

  useEffect(() => {
    setRepaymentType(syncedRepaymentType);
  }, [syncedRepaymentType]);

  /* ==========================================================
     GUARANTOR
  ========================================================== */

  const [guarantorName, setGuarantorName] = useState(() => readInitialDraftString("guarantorName"));

  const [guarantorPhone, setGuarantorPhone] = useState(() => readInitialDraftString("guarantorPhone"));

  const [guarantorOccupation, setGuarantorOccupation] = useState(() => readInitialDraftString("guarantorOccupation"));

  const [guarantorAddress, setGuarantorAddress] = useState(() => readInitialDraftString("guarantorAddress"));

  const [guarantorRelationship, setGuarantorRelationship] = useState(() => readInitialDraftString("guarantorRelationship"));

  // ==========================================================
  // GUARANTOR VERIFICATION
  // ==========================================================

  const [guarantorVerificationStatus, setGuarantorVerificationStatus] =
    useState(
      () =>
        readInitialDraftString(
          "guarantorVerificationStatus",
          "pending",
        ),
    );

  const [guarantorIdentityVerification, setGuarantorIdentityVerification] =
    useState(
      () =>
        readInitialDraftString(
          "guarantorIdentityVerification",
          "aadhaar",
        ),
    );

  /* ==========================================================
     NOTES
  ========================================================== */

  const [purpose, setPurpose] = useState(() => readInitialDraftString("purpose"));

  const [remarks, setRemarks] = useState(() => readInitialDraftString("remarks"));

  /* ==========================================================
     APPROVAL
  ========================================================== */

  const [loanApproved, setLoanApproved] = useState(false);

  const [isLoanProcessing, setIsLoanProcessing] =
    useState(false);

  /* ==========================================================
     FINORA GLOBAL LOAN PROCESSING
  ========================================================== */

  useEffect(() => {
    if (!isLoanProcessing) {
      return;
    }

    const processingId =
      startFinoraProcessing(
        "Creating Loan...",
      );

    return () => {
      stopFinoraProcessing(
        processingId,
      );
    };
  }, [isLoanProcessing]);

  const loanStatus = loanApproved ? "Approved" : "Pending Approval";

  /* ==========================================================
     DISBURSEMENT
  ========================================================== */

  /**
   * Disbursement Date is locked to the authenticated ERP
   * Business Date. The Step 6 field remains controlled and
   * cannot override the active session date.
   */
  const disbursementDate =
    loanBusinessDate;


  const [paymentMode, setPaymentMode] = useState(() => readInitialDraftString("paymentMode", "cash"));

  const [transactionStatus, setTransactionStatus] = useState(() => readInitialDraftString("transactionStatus", "pending"));

  const [disbursementSavedAt, setDisbursementSavedAt] = useState(() => readInitialDraftString("disbursementSavedAt", "Not Saved"));

  const [disbursementDraftStatus, setDisbursementDraftStatus] = useState<
    "Draft" | "Completed"
  >(
    () =>
      readInitialDraftString(
        "disbursementDraftStatus",
        "Draft",
      ) as "Draft" | "Completed",
  );

  const [disbursementReceiptNumber, setDisbursementReceiptNumber] = useState(
    () =>
      readInitialDraftString(
        "disbursementReceiptNumber",
        `DIS-${Date.now()}`,
      ),
  );

  /* ==========================================================
     LOAN STATISTICS
  ========================================================== */

  const [loanStatistics, setLoanStatistics] = useState({
    totalLoans: 0,

    activeLoans: 0,

    totalDisbursed: 0,
  });

  // PAISARULE G9-T7:
  // Authoritative Cloud statistics, scoped to the
  // verified Owner session and selected Customer.

  const cloudStatisticsEnabled =
    requiresCloudLoanWorkspace();

  const cloudStatisticsKey =
    cloudStatisticsEnabled &&
    cloudCustomerScopeKey &&
    activeCustomerId
      ? JSON.stringify([
          cloudCustomerScopeKey,
          activeCustomerId
        ])
      : "";

  const [
    cloudStatisticsRefresh,
    setCloudStatisticsRefresh
  ] = useState(0);

  const [
    cloudStatisticsResult,
    setCloudStatisticsResult
  ] = useState<{
    key: string;
    nextLoanNumber?: string | null;
    state: "LOADING" | "READY" | "ERROR";
    values: {
      totalLoans: number;
      activeLoans: number;
      totalDisbursed: number;
    };
  } | null>(null);

  const cloudStatisticsStatus =
    !cloudStatisticsEnabled
      ? "READY"
      : !activeCustomerId
        ? "NO_CUSTOMER"
        : !cloudStatisticsKey ||
          cloudStatisticsResult?.key !== cloudStatisticsKey
          ? "LOADING"
          : cloudStatisticsResult.state;

  useEffect(() => {

    if (!cloudStatisticsEnabled || !cloudStatisticsKey) {

      setCloudStatisticsResult(null);

      return;
    }

    const controller = new AbortController();

    let cancelled = false;

    const requestKey = cloudStatisticsKey;

    const selectedId = activeCustomerId;

    const expectedScope = cloudCustomerScopeKey;

    const empty = {
      totalLoans: 0,
      activeLoans: 0,
      totalDisbursed: 0
    };

    const isCurrent = (): boolean => {

      const scope =
        getPaisaruleVerifiedNumberingScope();

      return !cancelled &&
        !controller.signal.aborted &&
        Boolean(scope) &&
        JSON.stringify([
          scope?.ownerId,
          scope?.businessId,
          scope?.branchId,
          scope?.binding,
          scope?.revision
        ]) === expectedScope;
    };

    setCloudStatisticsResult({
      key: requestKey,
      state: "LOADING",
      values: empty
    });

    async function loadCloudStatistics(): Promise<void> {

      try {

        const transport =
          createVerifiedLoanDraftTransport();

        const seen = new Set<string>();

        let activeLoans = 0;

        let totalDisbursed = 0;

        const pageSize = 7;

        let complete = false;
        let nextLoanNumber: string | null | undefined;

        // A Customer sequence supports at most
        // 999 issued Loan Numbers.

        const maximumPages =
          Math.ceil(999 / pageSize);

        for (
          let page = 1;
          page <= maximumPages;
          page++
        ) {

          if (!isCurrent()) {
            return;
          }

          const response =
            await transport.listCustomerLoans(
              {
                customerId: selectedId,
                page,
                pageSize
              },
              controller.signal
            );

          if (!isCurrent()) {
            return;
          }

          if (
            response.httpStatus !== 200 ||
            response.data.success !== true
          ) {
            throw Error("CLOUD_LOAN_STATISTICS_UNAVAILABLE");
          }

          const history =
            response.data.history as
              Record<string, unknown>;

          if (
            !history ||
            history.customerId !== selectedId ||
            history.page !== page ||
            history.pageSize !== pageSize ||
            typeof history.hasMore !== "boolean" ||
            !Array.isArray(history.loans)
          ) {
            throw Error("INVALID_STATISTICS_HISTORY");
          }

          if (page === 1) {
            const preview = history.nextLoanNumber;
            nextLoanNumber =
              typeof preview === "string"
                ? preview
                : preview === null
                  ? null
                  : undefined;
          }

          for (const raw of history.loans) {

            const loan =
              raw as Record<string, unknown>;

            if (
              typeof loan.id !== "string" ||
              loan.customerId !== selectedId ||
              seen.has(loan.id) ||
              typeof loan.status !== "string" ||
              typeof loan.outstanding !== "number" ||
              !Number.isFinite(loan.outstanding) ||
              typeof loan.netDisbursement !== "number" ||
              !Number.isFinite(loan.netDisbursement) ||
              loan.netDisbursement < 0
            ) {
              throw Error("INVALID_STATISTICS_LOAN");
            }

            seen.add(loan.id);

            const status =
              loan.status.trim().toUpperCase();

            if (
              (status === "ACTIVE" ||
                status === "RUNNING") &&
              loan.outstanding > 0
            ) {

              activeLoans++;
            }

            totalDisbursed += loan.netDisbursement;

            if (
              !Number.isFinite(totalDisbursed) ||
              seen.size > 999
            ) {
              throw Error("STATISTICS_LIMIT_EXCEEDED");
            }
          }

          if (!history.hasMore) {

            complete = true;

            break;
          }
        }

        if (!complete) {

          throw Error("STATISTICS_HISTORY_INCOMPLETE");
        }

        if (isCurrent()) {

          setCloudStatisticsResult({
            key: requestKey,
            state: "READY",
            nextLoanNumber,
            values: {
              totalLoans: seen.size,
              activeLoans,
              totalDisbursed
            }
          });
        }

      } catch {

        if (isCurrent()) {

          setCloudStatisticsResult({
            key: requestKey,
            state: "ERROR",
            values: empty
          });
        }
      }
    }

    void loadCloudStatistics();

    return () => {

      cancelled = true;

      controller.abort();
    };

  }, [
    cloudStatisticsEnabled,
    cloudStatisticsKey,
    cloudCustomerScopeKey,
    activeCustomerId,
    cloudStatisticsRefresh
  ]);
  async function refreshLoanStatistics(): Promise<void> {

    if (requiresCloudLoanWorkspace()) {
      setCloudStatisticsRefresh(value => value + 1);
      return;
    }
    try {
      const normalizedCustomerId = activeCustomerId.trim();

      if (!normalizedCustomerId) {
        setLoanStatistics({
          totalLoans: 0,

          activeLoans: 0,

          totalDisbursed: 0,
        });

        return;
      }

      const loans = await fetchLoans();

      const customerLoans = loans.filter((loan) => {
        const record = loan as unknown as Record<string, unknown>;

        const loanCustomerId = String(record.customerId ?? "").trim();

        return loanCustomerId === normalizedCustomerId;
      });

      const totalLoans = customerLoans.length;

      const activeLoans = customerLoans.filter((loan) => {
        const record = loan as unknown as Record<string, unknown>;

        const status = String(record.status ?? "")
          .trim()
          .toUpperCase();

        const outstanding = Number(record.outstanding ?? 0);

        return (status === "ACTIVE" || status === "RUNNING") && outstanding > 0;
      }).length;

      const totalDisbursed = customerLoans.reduce((total, loan) => {
        const record = loan as unknown as Record<string, unknown>;

        const netValue = Number(record.netDisbursement ?? NaN);

        const amountValue = Number(record.amount ?? 0);

        const disbursedValue = Number.isFinite(netValue)
          ? netValue
          : amountValue;

        return total + (Number.isFinite(disbursedValue) ? disbursedValue : 0);
      }, 0);

      setLoanStatistics({
        totalLoans,

        activeLoans,

        totalDisbursed,
      });
    } catch (error) {
      console.error("FINORA LOAN STATISTICS REFRESH ERROR:", error);
    }
  }

  /* ==========================================================
     INITIAL STATISTICS LOAD
  ========================================================== */

  useEffect(() => {
    let cancelled = false;

    async function loadInitialLoanStatistics(): Promise<void> {

      if (requiresCloudLoanWorkspace()) {
        return;
      }
      try {
        if (!storageManager.isInitialized()) {
          const storageMode = getAuthenticatedStorageMode();

          const storageActivated =
            await storageManager.selectStorageMode(storageMode);

          if (!storageActivated.success) {
            return;
          }
        }

        if (cancelled) {
          return;
        }

        await refreshLoanStatistics();
      } catch (error) {
        console.error("FINORA INITIAL LOAN STATISTICS ERROR:", error);
      }
    }

    void loadInitialLoanStatistics();

    return () => {
      cancelled = true;
    };
  }, [activeCustomerId]);

  /* ==========================================================
     FINANCIAL CALCULATIONS
  ========================================================== */

  const principal = parseNumericValue(loanAmount);

  const interestRate = parseNumericValue(interest);

  const durationValue = Math.max(0, parseNumericValue(duration));

  const monthlyInterestAmount = (principal * interestRate) / 100;

  const interestMonths =
    durationType === "years"
      ? durationValue * 12
      : durationType === "months"
        ? durationValue
        : 0;

  const flatTotalInterest = Math.round(monthlyInterestAmount * interestMonths);

  const flatTotalPayable = Math.round(principal + flatTotalInterest);

  const durationDays =
    durationType === "years"
      ? durationValue * 365
      : durationType === "months"
        ? durationValue * 30
        : 0;

  /* ==========================================================
     REPAYMENT FREQUENCY
  ========================================================== */

  const normalizedRepaymentType = syncedRepaymentType;

  /* ==========================================================
     INSTALLMENT COUNT
  ========================================================== */

  const totalInstallments =
    durationValue <= 0 || !normalizedRepaymentType
      ? 0
      : normalizedRepaymentType === "MONTHLY" ||
          normalizedRepaymentType === "YEARLY"
        ? Math.max(1, Math.round(durationValue))
        : 0;

  /* ==========================================================
     LOAN DATES
  ========================================================== */

  const loanDate =
    new Date(
      `${loanBusinessDate}T00:00:00.000Z`,
    );
  /*
   * Collection Date changes installment due dates only.
   * Existing Loan Date remains the financial calculation baseline.
   */
  const scheduleStartDate =
    new Date(loanDate);

  const maturityDate =
    durationValue > 0 && durationType ? new Date(loanDate) : null;

  if (maturityDate) {
    switch (durationType) {
      case "months":
        maturityDate.setMonth(maturityDate.getMonth() + durationValue);

        break;

      case "years":
        maturityDate.setFullYear(maturityDate.getFullYear() + durationValue);

        break;
    }
  }

  /* ==========================================================
     REPAYMENT SCHEDULE
  ========================================================== */
  const baseSchedule =
    totalInstallments > 0 &&
    (normalizedRepaymentType === "MONTHLY" ||
      normalizedRepaymentType === "YEARLY")
      ? generateSchedule(
          totalInstallments,

          scheduleStartDate,

          normalizedRepaymentType.toLowerCase() as
            | "monthly"
            | "yearly",

          flatTotalPayable,

          flatTotalInterest,

          emiCalculation,

          parseNumericValue(advanceDeduction),
        )
      : [];

  /*
   * IMPORTANT:
   * Collection Date changes ONLY dueDate values.
   *
   * Financial values stay exactly as generated:
   * - installmentAmount
   * - principalAmount
   * - interestAmount
   * - totalInterest
   * - totalPayable
   */
  const schedule =
    firstInstallmentDate
      ? applyCollectionDatePattern(
          baseSchedule,
          firstInstallmentDate,
          loanDate,
          normalizedRepaymentType,
        )
      : baseSchedule;

  /* ==========================================================
     FINAL INTEREST / PAYABLE
  ========================================================== */

  const totalInterest =
    emiCalculation === "reducing"
      ? schedule.reduce(
          (sum, installment) => sum + installment.interestAmount,
          0,
        )
      : flatTotalInterest;

  const totalPayable = Math.round(principal + totalInterest);

  /* ==========================================================
     COLLECTIBLE OUTSTANDING
  ========================================================== */

  const scheduleCollectionTotal =
    schedule.length > 0
      ? Math.round(
          schedule.reduce(
            (sum, installment) =>
              sum + Math.max(0, Number(installment.installmentAmount ?? 0)),
            0,
          ),
        )
      : 0;

  const fallbackCollectibleOutstanding = Math.max(
    0,
    Math.round(totalPayable - parseNumericValue(advanceDeduction)),
  );

  const collectibleOutstanding =
    schedule.length > 0
      ? scheduleCollectionTotal
      : fallbackCollectibleOutstanding;

  /* ==========================================================
     INSTALLMENT AMOUNT
  ========================================================== */

  const installmentAmount =
    schedule.length > 0 ? schedule[0].installmentAmount : 0;

  /* ==========================================================
     NET DISBURSEMENT
  ========================================================== */

  const netDisbursement =
    principal -
    parseNumericValue(processingFee) -
    parseNumericValue(advanceDeduction);

  /* ==========================================================
     LOAN TYPE
  ========================================================== */

  const normalizedLoanType = normalizeLoanType(repaymentType);

  const loanTypeLabel = getLoanTypeLabel(repaymentType);

  /* ==========================================================
     REVIEW DATA
  ========================================================== */

  const reviewData: LoanReviewData & {
    guarantorVerificationStatus: string;

    guarantorIdentityVerification: string;
  } = {
    customerId: activeCustomerId,

    customerName: activeCustomerName || "--",

    phoneNumber: activeCustomerPhone,

    loanAmount: parseNumericValue(loanAmount),

    loanType: normalizedLoanType,

    interestType: emiCalculation,

    interestRate: parseNumericValue(interest),

    repaymentType,

    duration: duration && durationType ? `${duration} ${durationType}` : "",

    processingFee: parseNumericValue(processingFee),

    advanceDeduction: parseNumericValue(advanceDeduction),

    netDisbursement,

    penaltyType,

    penaltyValue: parseNumericValue(penaltyValue),

    guarantorName,

    guarantorPhone,

    guarantorOccupation,

    guarantorVerificationStatus,

    guarantorIdentityVerification,

    totalInstallments,

    installmentAmount,

    paymentMode,

    loanStatus,
  };

  /* ==========================================================
     DRAFT / REJECT
  ========================================================== */

  /* ==========================================================
     DURABLE LOAN WORKSPACE DRAFT

     Draft survives:
     - Back to Loans Office
     - Reload
     - Logout / Login
     - App close / reopen

     Draft is cleared only after:
     - explicit Reject
     - successful Loan creation
  ========================================================== */

  // PAISARULE T4R19-G2I
  // Gold financial fields only.
  // The existing Gold persistence adapter owns draft identity,
  // revision, immutable valuation and custody information.

  function buildCurrentGoldFinancialFields():
    Readonly<Record<string, unknown>> {

    if (
      draftMode !== "GOLD" ||
      !requiresCloudLoanWorkspace() ||
      !goldCloudContinuation ||
      !goldCloudPersistence.ready ||
      !goldCloudPersistence.confirmed ||
      !getPaisaruleVerifiedNumberingScope() ||
      !verifiedCloudSelectedCustomer
    ) {
      throw Error("GOLD_FINANCIAL_SCOPE_REQUIRED");
    }

    const identity = goldCloudContinuation.identity;
    const confirmed = goldCloudPersistence.confirmed;

    if (
      confirmed.draftId !== identity.draftId ||
      verifiedCloudSelectedCustomer.customerId !==
        identity.customerId ||
      !Number.isSafeInteger(confirmed.revision) ||
      confirmed.revision < identity.revision
    ) {
      throw Error("GOLD_FINANCIAL_IDENTITY_CHANGED");
    }

    const amount = String(loanAmount);

    if (
      !/^[0-9]+(?:\.[0-9]{1,2})?$/.test(amount) ||
      !Number.isFinite(Number(amount)) ||
      Number(amount) !== identity.sanctionedAmount
    ) {
      throw Error("GOLD_FINANCIAL_PRINCIPAL_CHANGED");
    }

    const validLoanDate =
      resolveBusinessDate(loanBusinessDate);

    if (
      !validLoanDate ||
      validLoanDate !== loanBusinessDate ||
      !isPermittedLoanDate(
        validLoanDate,
        getTrustedLoanToday()
      )
    ) {
      throw Error("INVALID_GOLD_LOAN_BUSINESS_DATE");
    }

    return Object.freeze({
      loanBusinessDate,
      loanAmount: amount,
      interest,
      processingFee,
      advanceDeduction,
      penaltyType,
      penaltyValue,
      lateFee,
      emiCalculation,
      firstInstallmentDate,
      repaymentType,
      duration,
      durationType,
      guarantorName,
      guarantorPhone,
      guarantorOccupation,
      guarantorAddress,
      guarantorRelationship,
      guarantorVerificationStatus,
      guarantorIdentityVerification,
      purpose,
      remarks,
      paymentMode,
    });
  }

  // PAISARULE T4R19-G2J
  // Explicit, serialized Gold financial save.
  // Existing Gold lifecycle owns transport and revision.
  // No duplicate creation or automatic retry.

  // PAISARULE T4R19-G2K-R1
  // Confirmed Gold financial recovery.
  // No duplicate draft creation or recovery writes.

  const goldHydratedKeyRef = useRef("");

  const [
    goldHydrationState,
    setGoldHydrationState,
  ] = useState<
    "PENDING" | "READY" | "BLOCKED"
  >("PENDING");

  const goldHydrationKey = goldCloudContinuation
    ? JSON.stringify([
        goldCloudContinuation.identity.draftId,
        goldCloudContinuation.identity.revision,
        goldCloudContinuation.identity.customerId,
        goldCloudContinuation.identity.sanctionedAmount,
        goldCloudContinuation.initialStep,
      ])
    : "";

  const goldRecoveryHydrated =
    !!goldHydrationKey &&
    goldHydrationState === "READY" &&
    goldHydratedKeyRef.current === goldHydrationKey;

  useEffect(() => {

    if (
      !goldHydrationKey ||
      draftMode !== "GOLD" ||
      !requiresCloudLoanWorkspace() ||
      !goldCloudContinuation
    ) {
      goldHydratedKeyRef.current = "";
      setGoldHydrationState("PENDING");
      return;
    }

    if (
      goldHydratedKeyRef.current === goldHydrationKey
    ) {
      return;
    }

    if (goldCloudPersistence.status === "BLOCKED") {
      setGoldHydrationState("BLOCKED");
      return;
    }

    if (
      !goldCloudPersistence.ready ||
      !goldCloudPersistence.confirmed
    ) {
      return;
    }

    // Trusted date may still be loading.
    // Wait for existing server date authority.

    const maximum = getTrustedLoanToday();

    if (!maximum) {
      setGoldHydrationState("PENDING");
      return;
    }

    try {

      const snapshot =
        goldCloudPersistence.confirmed;

      const identity =
        goldCloudContinuation.identity;

      if (
        !getPaisaruleVerifiedNumberingScope() ||
        snapshot.draftId !== identity.draftId ||
        snapshot.revision !== identity.revision ||
        snapshot.payload.customerId !== identity.customerId ||
        snapshot.blocked ||
        snapshot.busy
      ) {
        throw Error("GOLD_RECOVERY_IDENTITY_CHANGED");
      }

      const payload = snapshot.payload;

      if (
        snapshot.currentStep < 1 ||
        snapshot.currentStep > 6 ||
        goldCloudContinuation.initialStep !==
          (snapshot.currentStep === 1
            ? 2
            : snapshot.currentStep)
      ) {
        throw Error("GOLD_RECOVERY_STEP_MISMATCH");
      }

      if (
        payload.documents !== undefined &&
        (
          !Array.isArray(payload.documents) ||
          payload.documents.length !== 0
        )
      ) {
        throw Error("GOLD_DOCUMENT_RECOVERY_REQUIRED");
      }

      const allowedFields = [
        "loanBusinessDate",
        "loanAmount",
        "interest",
        "processingFee",
        "advanceDeduction",
        "penaltyType",
        "penaltyValue",
        "lateFee",
        "emiCalculation",
        "firstInstallmentDate",
        "repaymentType",
        "duration",
        "durationType",
        "guarantorName",
        "guarantorPhone",
        "guarantorOccupation",
        "guarantorAddress",
        "guarantorRelationship",
        "guarantorVerificationStatus",
        "guarantorIdentityVerification",
        "purpose",
        "remarks",
        "paymentMode",
      ] as const;

      const values: Record<string, string> =
        Object.create(null);

      for (const field of allowedFields) {

        const value = payload[field];

        if (value === undefined) {
          continue;
        }

        if (
          typeof value !== "string" ||
          value.length > 4096
        ) {
          throw Error("INVALID_GOLD_RECOVERY_FIELD");
        }

        values[field] = value;
      }

      if (
        values.loanAmount !== undefined &&
        (
          !/^[0-9]+(?:\.[0-9]{1,2})?$/.test(
            values.loanAmount
          ) ||
          Number(values.loanAmount) !==
            identity.sanctionedAmount
        )
      ) {
        throw Error("GOLD_RECOVERY_PRINCIPAL_CHANGED");
      }

      values.loanAmount =
        String(identity.sanctionedAmount);

      if (
        values.paymentMode !== undefined &&
        !["cash", "cheque", "bank", "upi"].includes(
          values.paymentMode
        )
      ) {
        throw Error("INVALID_GOLD_RECOVERY_PAYMENT_MODE");
      }


      if (values.loanBusinessDate !== undefined) {

        const validDate =
          resolveBusinessDate(
            values.loanBusinessDate
          );

        if (
          !validDate ||
          validDate !== values.loanBusinessDate ||
          !isPermittedLoanDate(
            validDate,
            maximum
          )
        ) {
          throw Error("INVALID_GOLD_RECOVERY_DATE");
        }
      }

      // Reuse existing repayment synchronization rules.

      if (values.durationType !== undefined) {

        if (
          !["", "months", "years"].includes(
            values.durationType
          )
        ) {
          throw Error("INVALID_GOLD_RECOVERY_DURATION");
        }

        const expectedRepayment =
          values.durationType === "months"
            ? "MONTHLY"
            : values.durationType === "years"
              ? "YEARLY"
              : "";

        if (
          values.repaymentType !== undefined &&
          values.repaymentType !== expectedRepayment
        ) {
          throw Error("INVALID_GOLD_RECOVERY_REPAYMENT");
        }
      }

      if (values.loanBusinessDate !== undefined) {
        setLoanBusinessDate(values.loanBusinessDate as Parameters<typeof setLoanBusinessDate>[0]);
      }

      if (values.loanAmount !== undefined) {
        setLoanAmount(values.loanAmount as Parameters<typeof setLoanAmount>[0]);
      }

      if (values.interest !== undefined) {
        setInterest(values.interest as Parameters<typeof setInterest>[0]);
      }

      if (values.processingFee !== undefined) {
        setProcessingFee(values.processingFee as Parameters<typeof setProcessingFee>[0]);
      }

      if (values.advanceDeduction !== undefined) {
        setAdvanceDeduction(values.advanceDeduction as Parameters<typeof setAdvanceDeduction>[0]);
      }

      if (values.penaltyType !== undefined) {
        setPenaltyType(values.penaltyType as Parameters<typeof setPenaltyType>[0]);
      }

      if (values.penaltyValue !== undefined) {
        setPenaltyValue(values.penaltyValue as Parameters<typeof setPenaltyValue>[0]);
      }

      if (values.lateFee !== undefined) {
        setLateFee(values.lateFee as Parameters<typeof setLateFee>[0]);
      }

      if (values.emiCalculation !== undefined) {
        setEMICalculation(values.emiCalculation as Parameters<typeof setEMICalculation>[0]);
      }

      if (values.firstInstallmentDate !== undefined) {
        setFirstInstallmentDate(values.firstInstallmentDate as Parameters<typeof setFirstInstallmentDate>[0]);
      }

      if (values.repaymentType !== undefined) {
        setRepaymentType(values.repaymentType as Parameters<typeof setRepaymentType>[0]);
      }

      if (values.duration !== undefined) {
        setDuration(values.duration as Parameters<typeof setDuration>[0]);
      }

      if (values.durationType !== undefined) {
        setDurationType(values.durationType as Parameters<typeof setDurationType>[0]);
      }

      if (values.guarantorName !== undefined) {
        setGuarantorName(values.guarantorName as Parameters<typeof setGuarantorName>[0]);
      }

      if (values.guarantorPhone !== undefined) {
        setGuarantorPhone(values.guarantorPhone as Parameters<typeof setGuarantorPhone>[0]);
      }

      if (values.guarantorOccupation !== undefined) {
        setGuarantorOccupation(values.guarantorOccupation as Parameters<typeof setGuarantorOccupation>[0]);
      }

      if (values.guarantorAddress !== undefined) {
        setGuarantorAddress(values.guarantorAddress as Parameters<typeof setGuarantorAddress>[0]);
      }

      if (values.guarantorRelationship !== undefined) {
        setGuarantorRelationship(values.guarantorRelationship as Parameters<typeof setGuarantorRelationship>[0]);
      }

      if (values.guarantorVerificationStatus !== undefined) {
        setGuarantorVerificationStatus(values.guarantorVerificationStatus as Parameters<typeof setGuarantorVerificationStatus>[0]);
      }

      if (values.guarantorIdentityVerification !== undefined) {
        setGuarantorIdentityVerification(values.guarantorIdentityVerification as Parameters<typeof setGuarantorIdentityVerification>[0]);
      }

      if (values.purpose !== undefined) {
        setPurpose(values.purpose as Parameters<typeof setPurpose>[0]);
      }

      if (values.remarks !== undefined) {
        setRemarks(values.remarks as Parameters<typeof setRemarks>[0]);
      }

      if (values.paymentMode !== undefined) {
        setPaymentMode(values.paymentMode as Parameters<typeof setPaymentMode>[0]);
      }

      goldHydratedKeyRef.current =
        goldHydrationKey;

      setGoldHydrationState("READY");

    } catch {

      goldHydratedKeyRef.current = "";
      setGoldHydrationState("BLOCKED");
    }

  }, [
    goldHydrationKey,
    goldCloudPersistence.status,
    goldCloudPersistence.confirmed,
    goldCloudPersistence.ready,
    trustedLoanToday,
    draftMode,
  ]);

  const goldFinancialSaveBusyRef = useRef(false);

  async function persistGoldStudioFinancialFields(
    targetStep: Parameters<
      typeof goldCloudPersistence.save
    >[0]
  ): Promise<boolean> {

    if (
      draftMode !== "GOLD" ||
      !requiresCloudLoanWorkspace() ||
      !goldCloudContinuation ||
      !goldCloudPersistence.ready ||
      !goldCloudPersistence.confirmed ||
      !goldRecoveryHydrated ||
      goldFinancialSaveBusyRef.current ||
      cloudWriteBusyRef.current ||
      cloudFinalBusyRef.current ||
      hasPendingFinalLoan() ||
      documentUploadBusyRef.current
    ) {
      return false;
    }

    // Documents require their own verified integration.
    // Never silently discard an existing document.

    if (documents.length !== 0) {
      return false;
    }

    const before = goldCloudPersistence.confirmed;
    const identity = goldCloudContinuation.identity;

    if (
      !verifiedCloudSelectedCustomer ||
      verifiedCloudSelectedCustomer.customerId !==
        identity.customerId ||
      activeCustomerId !== identity.customerId ||
      before.payload.customerId !== identity.customerId ||
      Number(loanAmount) !== identity.sanctionedAmount ||
      !getTrustedLoanToday() ||
      !isPermittedLoanDate(
        loanBusinessDate,
        getTrustedLoanToday()
      )
    ) {
      return false;
    }

    if (
      before.draftId !== identity.draftId ||
      before.revision < identity.revision ||
      !Number.isInteger(targetStep) ||
      targetStep < 2 ||
      targetStep > 6 ||
      targetStep < before.currentStep ||
      (
        targetStep > before.currentStep + 1 &&
        !(
          before.currentStep === 1 &&
          step === 2 &&
          targetStep === 3
        )
      )
    ) {
      return false;
    }

    const scope = getPaisaruleVerifiedNumberingScope();

    if (!scope) {
      return false;
    }

    const scopeKey = JSON.stringify([
      scope.ownerId,
      scope.businessId,
      scope.branchId,
      scope.binding,
      scope.revision,
    ]);

    function assertGoldFinancialScope(): void {

      const current =
        getPaisaruleVerifiedNumberingScope();

      if (
        !current ||
        !requiresCloudLoanWorkspace() ||
        JSON.stringify([
          current.ownerId,
          current.businessId,
          current.branchId,
          current.binding,
          current.revision,
        ]) !== scopeKey
      ) {
        throw Error(
          "GOLD_FINANCIAL_SAVE_SCOPE_CHANGED"
        );
      }
    }

    goldFinancialSaveBusyRef.current = true;

    try {

      assertGoldFinancialScope();

      const fields =
        buildCurrentGoldFinancialFields();

      const confirmed =
        await goldCloudPersistence.save(
          targetStep,
          fields
        );

      assertGoldFinancialScope();

      if (
        confirmed.draftId !== before.draftId ||
        confirmed.revision <= before.revision ||
        confirmed.currentStep !== targetStep ||
        confirmed.blocked ||
        confirmed.busy
      ) {
        throw Error(
          "GOLD_FINANCIAL_SAVE_NOT_CONFIRMED"
        );
      }

      return true;

    } catch {

      // A failed or uncertain write must never
      // be presented as a confirmed Cloud save.
      // The existing lifecycle blocks uncertain writes.

      return false;

    } finally {

      goldFinancialSaveBusyRef.current = false;
    }
  }

  // PAISARULE T4R19-G2L
  // A financial-only transition primitive.
  // Existing UI validation must run before invoking it.

  async function confirmGoldFinancialTransition(
    targetStep: Parameters<
      typeof goldCloudPersistence.save
    >[0]
  ): Promise<boolean> {

    if (
      draftMode !== "GOLD" ||
      !requiresCloudLoanWorkspace() ||
      !goldRecoveryHydrated ||
      !goldCloudPersistence.ready ||
      !goldCloudPersistence.confirmed ||
      goldFinancialSaveBusyRef.current ||
      !Number.isInteger(step) ||
      step < 2 ||
      step >= 6 ||
      targetStep !== step + 1
    ) {
      return false;
    }

    const before = goldCloudPersistence.confirmed;

    // Step One -> Step Two is handled by the
    // existing verified Gold continuation contract.
    // Do not skip a server-confirmed draft step.

    if (
      !Number.isInteger(before.currentStep) ||
      before.currentStep < 1 ||
      before.currentStep > 6
    ) {
      return false;
    }

    if (
      before.currentStep < step &&
      !(
        before.currentStep === 1 &&
        step === 2 &&
        targetStep === 3
      )
    ) {
      return false;
    }

    // PAISARULE T4R19-G2U-R1
    // UI editing position must not reduce server progress.
    const confirmedTarget = Math.max(
      before.currentStep,
      targetStep
    ) as Parameters<typeof goldCloudPersistence.save>[0];

    return persistGoldStudioFinancialFields(
      confirmedTarget
    );
  }

  function buildCurrentCloudLoanDraftPayload(
    overrides: {
      disbursementSavedAt?: string;
      disbursementDraftStatus?: "Draft" | "Completed";
    } = {},
  ): Record<string, unknown> {

    if (
      !requiresCloudLoanWorkspace() ||
      !cloudCustomerMode ||
      !getPaisaruleVerifiedNumberingScope() ||
      !verifiedCloudSelectedCustomer
    ) {
      throw Error("VERIFIED_LOAN_CUSTOMER_REQUIRED");
    }

    // Gold Step-1 requires its own explicit,
    // validated Cloud custody snapshot contract.

    if (draftMode !== "STANDARD") {
      throw Error("GOLD_CLOUD_DRAFT_NOT_CONNECTED");
    }

    // Do not silently discard documents or report
    // a successful save before media upload exists.

    const transitionSourceCustomerId =
      getHf1ConfirmedDocumentCustomer();

    const verifiedDocumentManifest = hf1DocumentsRef.current.map(document => {
      const item = document as DocumentsStudioItem & {
        mediaId?: string;
        sha256?: string;
      };

      if (item.persisted !== true ||
          item.persistenceMode !== "cloud" ||
          typeof item.mediaId !== "string" ||
          !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(item.mediaId) ||
          typeof item.sha256 !== "string" ||
          !/^[a-f0-9]{64}$/.test(item.sha256) ||           (
             item.customerId !== verifiedCloudSelectedCustomer.customerId &&
             (
               !transitionSourceCustomerId ||
               item.customerId !== transitionSourceCustomerId
             )
           )) {
        throw Error("LOAN_PRIVATE_MEDIA_NOT_VERIFIED");
      }

      return {mediaId: item.mediaId};
    });

    if (new Set(verifiedDocumentManifest.map(item => item.mediaId)).size !== verifiedDocumentManifest.length) {
      throw Error("DUPLICATE_LOAN_DOCUMENT");
    }

    const validLoanDate =
      resolveBusinessDate(loanBusinessDate);

    if (
      !validLoanDate ||
      validLoanDate !== loanBusinessDate ||
      !isPermittedLoanDate(validLoanDate, getTrustedLoanToday())
    ) {
      throw Error("INVALID_CLOUD_LOAN_BUSINESS_DATE");
    }

    return {

      schemaVersion: 1,

      customerId:
        verifiedCloudSelectedCustomer.customerId,

      loanBusinessDate,

      documents: verifiedDocumentManifest,

      loanAmount,

      interest,

      processingFee,

      advanceDeduction,

      penaltyType,

      penaltyValue,

      lateFee,

      emiCalculation,

      firstInstallmentDate,

      repaymentType,

      duration,

      durationType,

      guarantorName,

      guarantorPhone,

      guarantorOccupation,

      guarantorAddress,

      guarantorRelationship,

      guarantorVerificationStatus,

      guarantorIdentityVerification,

      purpose,

      remarks,

      paymentMode,

      transactionStatus,

      disbursementSavedAt:
        overrides.disbursementSavedAt ??
        disbursementSavedAt,

      // Draft synchronization is not disbursement.

      disbursementDraftStatus: "Draft",
    };
  }
  const cloudExplicitSaveRef = useRef<
    ReturnType<typeof createCloudLoanExplicitSave> | null
  >(null);

  const cloudSaveMountedRef = useRef(false);

  const documentUploadBusyRef = useRef(false);
  const [documentUploadBusy, setDocumentUploadBusy] = useState(false);

  const preparedDocumentRequestsRef = useRef(
    new Map<string, Awaited<ReturnType<typeof prepareCloudLoanDocument>>>()
  );

  function getHf1ConfirmedDocumentCustomer(): string | undefined {
    if (
      draftMode !== "STANDARD" ||
      !cloudCustomerMode ||
      !cloudRecoveryReady ||
      !isCurrentCloudRecoveryScope() ||
      documentUploadBusyRef.current ||
      cloudDocumentUploadFailure ||
      cloudRecoveryOperationRef.current ||
      cloudFinalBusyRef.current ||
      hasPendingFinalLoan()
    ) {
      return undefined;
    }

    try {
      const snapshot = cloudExplicitSaveRef.current?.snapshot();
      const draft = snapshot?.draft;
      const items = hf1DocumentsRef.current;

      if (
        !snapshot ||
        !snapshot.synchronized ||
        snapshot.busy ||
        snapshot.recoveryRequired ||
        snapshot.state !== "SYNCED" ||
        !draft ||
        draft.mode !== "STANDARD" ||
        draft.status !== "UNFINISHED" ||
        typeof draft.payload.customerId !== "string" ||
        !/^PAISA-CUS-(?!000000$)\d{6}$/.test(draft.payload.customerId) ||
        !Array.isArray(draft.payload.documents) ||
        draft.payload.documents.length !== items.length ||
        items.length === 0
      ) {
        return undefined;
      }

      const sourceCustomerId = draft.payload.customerId;
      const ids = new Set<string>();

      for (let index = 0; index < items.length; index++) {
        const item = items[index] as DocumentsStudioItem & {
          mediaId?: string;
        };

        const manifestItem = draft.payload.documents[index];

        if (
          !isVerifiedCloudDocument(item, sourceCustomerId) ||
          typeof item.mediaId !== "string" ||
          ids.has(item.mediaId) ||
          !manifestItem ||
          manifestItem.mediaId !== item.mediaId
        ) {
          return undefined;
        }

        ids.add(item.mediaId);
      }

      return sourceCustomerId;

    } catch {
      return undefined;
    }
  }

  function isVerifiedCloudDocument(
    item: DocumentsStudioItem,
    expectedCustomerId = activeCustomerId,
  ): boolean {
    const document = item as DocumentsStudioItem & {
      mediaId?: string;
      sha256?: string;
    };

    return document.persisted === true &&
      document.persistenceMode === "cloud" &&
      typeof document.mediaId === "string" &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(document.mediaId) &&
      typeof document.sha256 === "string" &&
      /^[a-f0-9]{64}$/.test(document.sha256) &&
      typeof expectedCustomerId === "string" &&
      /^PAISA-CUS-(?!000000$)\d{6}$/.test(expectedCustomerId) &&
      document.customerId === expectedCustomerId &&
      typeof document.size === "number" &&
      Number.isSafeInteger(document.size) &&
      document.size >= 1 &&
      document.size <= 8388608 &&
      ["loan", "bonds", "vehicle", "collateral"].includes(document.categoryId) &&
      ["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(
        document.mimeType ?? "",
      );
  }

  const [
    cloudDocumentUploadFailure,
    setCloudDocumentUploadFailure
  ] = useState<{
    scopeKey: string;
    draftId: string;
  } | null>(null);

  const [
    cloudDocumentUploadName,
    setCloudDocumentUploadName
  ] = useState("");

  const [
    cloudDocumentUploadItemId,
    setCloudDocumentUploadItemId
  ] = useState<string | null>(null);

  function canRetryCloudDocumentUpload(): boolean {

    const scope = getPaisaruleVerifiedNumberingScope();

    const snapshot =
      cloudExplicitSaveRef.current?.snapshot();

    if (
      !scope ||
      !cloudDocumentUploadFailure ||
      documentUploadBusy ||
      documentUploadBusyRef.current ||
      !cloudSaveMountedRef.current ||
      !snapshot?.draft ||
      snapshot.state !== "SYNCED" ||
      snapshot.recoveryRequired ||
      snapshot.draft.status !== "UNFINISHED" ||
      snapshot.draft.payload.customerId !== activeCustomerId ||
      snapshot.draft.draftId !== cloudDocumentUploadFailure.draftId
    ) {
      return false;
    }

    const key = JSON.stringify([
      scope.ownerId,
      scope.businessId,
      scope.branchId,
      scope.binding,
      scope.revision
    ]);

    return (
      key === cloudDocumentUploadFailure.scopeKey &&
      documents.some(
        item => !isVerifiedCloudDocument(item) && Boolean(item.dataUrl)
      )
    );
  }

  function retryCloudDocumentUpload(): void {

    if (!canRetryCloudDocumentUpload()) {
      return;
    }

    // Reuse the current in-memory originals and
    // existing prepared request identities.
    // No new selection or silent replacement.
    void uploadCloudDocumentSelection([...documents]);
  }

  async function uploadCloudDocumentSelection(
    nextItems: DocumentsStudioItem[]
  ): Promise<void> {

    if (!requiresCloudLoanWorkspace()) {
      setDocuments(nextItems);
      return;
    }

    if (documentUploadBusyRef.current) {
      return;
    }

    // PAISARULE T122 - Mutually exclusive cloud operations.
    const finalApproval = cloudFinalApprovalRef.current?.snapshot();

    if (
      cloudFinalBusyRef.current ||
      cloudFinalRecoveryRequired ||
      finalApproval?.recoveryRequired ||
      finalApproval?.completed ||
      cloudWriteBusyRef.current ||
      cloudAutosaveRef.current?.snapshot().active
    ) {
      await finoraWarning(
        "Cloud synchronization or Loan approval is in progress. Complete the current operation before uploading documents."
      );
      return;
    }

    const coordinator = cloudExplicitSaveRef.current;
    const snapshot = coordinator?.snapshot();
    const scope = getPaisaruleVerifiedNumberingScope();
    const customerId = activeCustomerId;

    if (
      draftMode !== "STANDARD" ||
      !coordinator ||
      !snapshot?.draft ||
      snapshot.state !== "SYNCED" ||
      snapshot.recoveryRequired ||
      snapshot.draft.status !== "UNFINISHED" ||
      snapshot.draft.payload.customerId !== customerId ||
      !scope ||
      !cloudSaveMountedRef.current ||
      window.location.origin !== "https://paisarule.com"
    ) {
      await finoraWarning(
        "Save the Cloud Loan Draft before uploading documents."
      );
      return;
    }

    const draftId = snapshot.draft.draftId;

    const scopeKey = JSON.stringify([
      scope.ownerId,
      scope.businessId,
      scope.branchId,
      scope.binding,
      scope.revision
    ]);

    function current(): boolean {
      const latest = getPaisaruleVerifiedNumberingScope();

      return Boolean(
        cloudSaveMountedRef.current &&
        cloudExplicitSaveRef.current === coordinator &&
        coordinator?.snapshot().draft?.draftId === draftId &&
        latest &&
        JSON.stringify([
          latest.ownerId,
          latest.businessId,
          latest.branchId,
          latest.binding,
          latest.revision
        ]) === scopeKey
      );
    }

    const removedItems = documents.filter(
      existing => !nextItems.some(
        item => item.id === existing.id
      )
    );

    const renamed = documents.some(existing =>
      nextItems.some(item =>
        item.id === existing.id &&
        item.name !== existing.name
      )
    );

    if (renamed) {

      await finoraWarning(
        "Cloud document renaming is not available yet."
      );

      return;
    }

    if (removedItems.length > 0) {

      if (
        removedItems.length !== 1 ||
        nextItems.length !== documents.length - 1 ||
        nextItems.some(item =>
          !documents.some(existing =>
            existing.id === item.id
          )
        )
      ) {

        await finoraWarning(
          "Remove one document at a time."
        );

        return;
      }

      const removed = removedItems[0] as
        DocumentsStudioItem & {
          mediaId?: string;
        };

      if (
        !isVerifiedCloudDocument(removed) ||
        !removed.mediaId
      ) {

        await finoraWarning(
          "Document removal requires a verified Cloud document."
        );

        return;
      }

      documentUploadBusyRef.current = true;

      setDocumentUploadBusy(true);

      const removing = startFinoraProcessing(
        "Removing Document..."
      );

      try {

        // Synchronize the latest document manifest
        // before removing an already uploaded item.

        const payload =
          buildCurrentCloudLoanDraftPayload();

        const saved = await coordinator.save(
          step as 1 | 2 | 3 | 4 | 5 | 6,
          payload
        );

        if (!saved || !current()) {
          throw Error("DOCUMENT_REMOVE_SAVE_REQUIRED");
        }

        const result =
          await coordinator.removeDocument(
            removed.mediaId
          );

        if (
          !current() ||
          !result.synchronized ||
          !result.draft ||
          result.draft.draftId !== draftId ||
          result.draft.payload.customerId !== customerId ||
          result.recoveryRequired
        ) {
          throw Error("DOCUMENT_REMOVE_NOT_CONFIRMED");
        }

        const remaining =
          result.draft.payload.documents;

        const expectedIds = nextItems.map(item =>
          (item as DocumentsStudioItem & {
            mediaId?: string;
          }).mediaId
        );

        if (
          !Array.isArray(remaining) ||
          remaining.length !== expectedIds.length ||
          remaining.some(item =>
            !expectedIds.includes(item?.mediaId)
          )
        ) {
          throw Error("DOCUMENT_REMOVE_MANIFEST_MISMATCH");
        }

        if (
          removed.url &&
          cloudDraftPreviewUrlsRef.current.has(
            removed.url
          )
        ) {

          URL.revokeObjectURL(removed.url);

          cloudDraftPreviewUrlsRef.current.delete(
            removed.url
          );
        }

        setDocuments(nextItems);

      } catch {

        if (current()) {

          stopFinoraProcessing(removing);

          await finoraWarning(
            "Document removal was not confirmed. Reopen the Cloud draft to verify its saved documents before retrying."
          );
        }

      } finally {

        documentUploadBusyRef.current = false;

        setDocumentUploadBusy(false);

        stopFinoraProcessing(removing);
      }

      return;
    }

    documentUploadBusyRef.current = true;
    setDocumentUploadBusy(true);

    setCloudDocumentUploadFailure(null);

    setCloudDocumentUploadName("");
    setCloudDocumentUploadItemId(null);

    setCloudDocumentUploadProgress(0);

    const result = [...nextItems];

    setDocuments(result);

    try {

      for (let index = 0; index < result.length; index++) {

        if (!current()) {
          throw Error("DOCUMENT_SESSION_CHANGED");
        }

        const item = result[index];

        if (isVerifiedCloudDocument(item)) {
          continue;
        }

        setCloudDocumentUploadItemId(item.id);

        setCloudDocumentUploadName(
          item.originalName || item.name
        );

        setCloudDocumentUploadProgress(0);

        if (!item.dataUrl) {
          throw Error("DOCUMENT_ORIGINAL_REQUIRED");
        }

        const requestKey = JSON.stringify([
          scopeKey, draftId, customerId, item.id
        ]);

        let prepared =
          preparedDocumentRequestsRef.current.get(requestKey);

        if (!prepared) {
          prepared = await prepareCloudLoanDocument({
            draftId,
            customerId,
            categoryId: item.categoryId,
            originalName: item.originalName,
            name: item.name,
            mimeType: item.mimeType,
            size: item.size,
            dataUrl: item.dataUrl
          });

          preparedDocumentRequestsRef.current.set(
            requestKey, prepared
          );
        }

        if (!current()) {
          throw Error("DOCUMENT_SESSION_CHANGED");
        }

        setCloudDocumentUploadProgress(0);

        const verified =
          await uploadPreparedCloudLoanDocument({
            ...prepared,
            scope: {
              ownerId: scope.ownerId,
              businessId: scope.businessId,
              branchId: scope.branchId
            },
            browserBinding: scope.binding,
            async send(route, body, binding) {

              if (!current()) {
                throw Error("DOCUMENT_SESSION_CHANGED");
              }

              return await new Promise<unknown>(
                (resolve, reject) => {

                  if (
                    route !==
                    "/owner/storage/loans/draft/document-upload"
                  ) {
                    reject(Error("INVALID_DOCUMENT_UPLOAD_ROUTE"));
                    return;
                  }

                  const target = new URL(
                    route, window.location.origin
                  );

                  const xhr = new XMLHttpRequest();

                  xhr.open("POST", target.href, true);
                  xhr.timeout = 45000;

                  xhr.setRequestHeader(
                    "Content-Type", "application/json"
                  );

                  xhr.setRequestHeader(
                    "X-Paisarule-Session-Binding",
                    binding
                  );

                  xhr.upload.onprogress = event => {

                    if (!current()) {
                      xhr.abort();
                      return;
                    }

                    if (
                      event.lengthComputable &&
                      event.total > 0
                    ) {
                      const percentage = Math.min(
                        99,
                        Math.floor(
                          event.loaded * 100 / event.total
                        )
                      );

                      setCloudDocumentUploadProgress(
                        previous => Math.max(
                          previous ?? 0,
                          percentage
                        )
                      );
                    }
                  };

                  xhr.upload.onload = () => {
                    if (current()) {
                      setCloudDocumentUploadProgress(99);
                    }
                  };

                  xhr.onload = () => {

                    if (!current()) {
                      reject(Error("DOCUMENT_SESSION_CHANGED"));
                      return;
                    }

                    if (xhr.responseURL !== target.href) {
                      reject(Error("DOCUMENT_UNEXPECTED_RESPONSE_URL"));
                      return;
                    }

                    const text = xhr.responseText;

                    if (text.length > 65536) {
                      reject(Error("DOCUMENT_RESPONSE_TOO_LARGE"));
                      return;
                    }

                    let decoded;

                    try {
                      decoded = JSON.parse(text);
                    } catch {
                      reject(Error("DOCUMENT_INVALID_RESPONSE"));
                      return;
                    }

                    if (
                      xhr.status < 200 ||
                      xhr.status >= 300
                    ) {

                      const code =
                        typeof decoded?.error === "string" &&
                        /^[A-Z0-9_]{1,100}$/.test(decoded.error)
                          ? decoded.error
                          : "DOCUMENT_UPLOAD_FAILED";

                      reject(Error(
                        "HTTP_" + xhr.status + "_" + code
                      ));

                      return;
                    }

                    resolve(decoded);
                  };

                  xhr.onerror = () =>
                    reject(Error("DOCUMENT_NETWORK_ERROR"));

                  xhr.ontimeout = () =>
                    reject(Error("DOCUMENT_UPLOAD_TIMEOUT"));

                  xhr.onabort = () =>
                    reject(Error("DOCUMENT_UPLOAD_ABORTED"));

                  xhr.send(body);
                }
              );
            }
          });

        if (!current()) {
          throw Error("DOCUMENT_SESSION_CHANGED");
        }

        const confirmed: DocumentsStudioItem & {
          mediaId: string;
          sha256: string;
        } = {
          ...item,
          mediaId: verified.metadata.mediaId,
          sha256: verified.metadata.sha256,
          customerId,
          persistenceMode: "cloud",
          persisted: true,
          storageKey: undefined,
          dataUrl: undefined
        };

        result[index] = confirmed;

        preparedDocumentRequestsRef.current.delete(requestKey);

        setDocuments([...result]);

        setCloudDocumentUploadProgress(100);
      }

    } catch (error) {

      if (current()) {

        setCloudDocumentUploadProgress(null);

        setCloudDocumentUploadFailure({
          scopeKey,
          draftId
        });

        const code =
          error instanceof Error &&
          /^[A-Z0-9_]{1,140}$/.test(error.message)
            ? error.message
            : "DOCUMENT_UPLOAD_NOT_CONFIRMED";

        console.warn(
          "[PAISARULE_DOCUMENT_UPLOAD]",
          code
        );

        // The matching thumbnail provides the retry action.
        // Save and approval remain blocked until verification.
      }

    } finally {

      documentUploadBusyRef.current = false;
      setDocumentUploadBusy(false);
    }
  }

  useEffect(() => {

    cloudSaveMountedRef.current = true;

    return () => {

      cloudSaveMountedRef.current = false;

      cloudExplicitSaveRef.current?.close();

      cloudExplicitSaveRef.current = null;
    };

  }, [cloudCustomerScopeKey, draftMode]);

  const latestCloudWorkspaceRef = useRef({
    step,
    build: buildCurrentCloudLoanDraftPayload,
  });

  useEffect(() => {

    latestCloudWorkspaceRef.current = {
      step,
      build: buildCurrentCloudLoanDraftPayload,
    };
  });

  /*
   * D521: Apply a confirmed server draft only.
   * No create/save, localStorage or IndexedDB fallback.
   */

  async function applyConfirmedCloudLoanDraft(): Promise<void> {

    if (
      !requiresCloudLoanWorkspace() ||
      !cloudCustomerMode ||
      draftMode !== "STANDARD" ||
      !cloudSaveMountedRef.current ||
      !cloudCustomerScopeKey ||
      cloudCustomerScopeKey !== loadedCloudCustomerScopeKey
    ) {
      throw Error("CLOUD_RECOVERY_CONTEXT_NOT_READY");
    }

    const coordinator = cloudExplicitSaveRef.current;

    if (!coordinator) {
      throw Error("CLOUD_RECOVERY_COORDINATOR_REQUIRED");
    }

    const snapshot = coordinator.snapshot();

    if (
      snapshot.state !== "SYNCED" ||
      snapshot.recoveryRequired ||
      !snapshot.draft ||
      snapshot.draft.mode !== "STANDARD" ||
      snapshot.draft.status !== "UNFINISHED"
    ) {
      throw Error("SERVER_DRAFT_NOT_CONFIRMED");
    }

    const draft = snapshot.draft;

    if (
      !Number.isInteger(draft.currentStep) ||
      draft.currentStep < 1 ||
      draft.currentStep > 6
    ) {
      throw Error("INVALID_RECOVERED_STEP");
    }

    const recoveryServerDate =
      await createVerifiedLoanDraftTransport()
        .getServerBusinessDate();

    const fields = validateCloudLoanRecoveryPayload(
      draft.payload,
      recoveryServerDate,
      value =>
        resolveBusinessDate(value) === value &&
        isPermittedLoanDate(value, recoveryServerDate),
    );

    const currentScope =
      getPaisaruleVerifiedNumberingScope();

    if (
      !currentScope ||
      JSON.stringify([
        currentScope.ownerId,
        currentScope.businessId,
        currentScope.branchId,
        currentScope.binding,
        currentScope.revision,
      ]) !== cloudCustomerScopeKey
    ) {
      throw Error("CLOUD_RECOVERY_SCOPE_CHANGED");
    }

    const customer = cloudLoanCustomerOptions.find(
      option => option.customerId === fields.customerId,
    );

    if (!customer) {
      throw Error("RECOVERED_CUSTOMER_NOT_AVAILABLE");
    }

    // Validate all fields before mutating UI state.
    // Restore current customer authority, not saved PII.

    // PAISARULE T83 - Recover verified server metadata
    // before applying any recovered workspace fields.

    const recoveryGeneration =
      cloudRecoveryGenerationRef.current;

    const recoveryScopeKey =
      cloudCustomerScopeKey;

    const recoveredDocuments =
      await recoverCloudLoanDocuments({

        draftId: draft.draftId,

        customerId: fields.customerId,

        browserBinding: currentScope.binding,
      });

    const previewUrls = new Set<string>();

    const hydratedDocuments: DocumentsStudioItem[] = [];

    function previewContextCurrent(): boolean {

      if (!coordinator) {
        return false;
      }

      const snapshot = coordinator.snapshot();

      return (
        cloudSaveMountedRef.current &&
        isCurrentCloudRecoveryScope() &&
        isCurrentCloudRecoveryOperation(recoveryGeneration) &&
        cloudExplicitSaveRef.current === coordinator &&
        cloudCustomerScopeKey === recoveryScopeKey &&
        snapshot.state === "SYNCED" &&
        !snapshot.recoveryRequired &&
        snapshot.draft?.draftId === draft.draftId &&
        snapshot.draft?.revision === draft.revision &&
        snapshot.draft?.status === "UNFINISHED"
      );
    }

    try {

      if (
        !previewContextCurrent() ||
        recoveredDocuments.draftId !== draft.draftId ||
        recoveredDocuments.customerId !== fields.customerId ||
        recoveredDocuments.revision !== draft.revision
      ) {
        throw Error("DRAFT_PREVIEW_CONTEXT_CHANGED");
      }

      for (const item of recoveredDocuments.documents) {

        if (!previewContextCurrent()) {
          throw Error("DRAFT_PREVIEW_CONTEXT_CHANGED");
        }

        try {

          const original = await downloadCloudDraftPreview({

            draftId: draft.draftId,

            customerId: fields.customerId,

            mediaId: item.mediaId,

            expectedSha256: item.sha256,

            expectedSize: item.size,

            browserBinding: currentScope.binding,
          });

          if (!previewContextCurrent()) {
            throw Error("DRAFT_PREVIEW_CONTEXT_CHANGED");
          }

          if (
            original.mimeType !== item.mimeType ||
            original.sha256 !== item.sha256 ||
            original.size !== item.size
          ) {
            throw Error("DRAFT_PREVIEW_INTEGRITY_MISMATCH");
          }

          const url = URL.createObjectURL(original.blob);

          previewUrls.add(url);

          cloudDraftPreviewUrlsRef.current.add(url);

          hydratedDocuments.push({
            ...item,
            url,
          });

        } catch {

          if (!previewContextCurrent()) {
            throw Error("DRAFT_PREVIEW_CONTEXT_CHANGED");
          }

          hydratedDocuments.push({
            ...item,
            url: "",
          });
        }
      }

      if (!previewContextCurrent()) {
        throw Error("DRAFT_PREVIEW_CONTEXT_CHANGED");
      }

    } catch (error) {

      for (const url of previewUrls) {
        URL.revokeObjectURL(url);
        cloudDraftPreviewUrlsRef.current.delete(url);
      }

      throw error;
    }

    const confirmedSnapshot =
      coordinator.snapshot();

    if (
      !cloudSaveMountedRef.current ||
      !isCurrentCloudRecoveryScope() ||
      !isCurrentCloudRecoveryOperation(recoveryGeneration) ||
      cloudExplicitSaveRef.current !== coordinator ||
      cloudCustomerScopeKey !== recoveryScopeKey ||
      confirmedSnapshot.state !== "SYNCED" ||
      confirmedSnapshot.recoveryRequired ||
      !confirmedSnapshot.draft ||
      confirmedSnapshot.draft.draftId !== draft.draftId ||
      confirmedSnapshot.draft.revision !== draft.revision ||
      confirmedSnapshot.draft.status !== "UNFINISHED" ||
      recoveredDocuments.draftId !== draft.draftId ||
      recoveredDocuments.customerId !== fields.customerId ||
      recoveredDocuments.revision !== draft.revision
    ) {

      throw Error("CLOUD_DOCUMENT_RECOVERY_CONTEXT_CHANGED");
    }

    const manifest =
      (draft.payload as Record<string, unknown>).documents;

    if (!Array.isArray(manifest)) {

      throw Error("INVALID_RECOVERED_DOCUMENT_MANIFEST");
    }

    const recoveredMediaIds = new Set(
      recoveredDocuments.documents.map(
        item => item.mediaId,
      ),
    );

    if (
      manifest.some(
        item => !recoveredMediaIds.has(item.mediaId),
      ) ||
      recoveredDocuments.manifestSyncRequired !==
        (recoveredDocuments.documents.length !== manifest.length)
    ) {

      throw Error("CLOUD_DOCUMENT_RECOVERY_MANIFEST_MISMATCH");
    }

    // PAISARULE T84 - Protect documents while restoring
    // the confirmed server customer.

    restoredDocumentsCustomerIdRef.current =
      selectedCustomer?.customerId !== customer.customerId
        ? customer.customerId
        : "";

    // Suppress redundant saves only when the recovered
    // manifest already matches the server draft.
    // Unsynced verified uploads require synchronization.

    suppressNextDraftAutosaveRef.current =
      !recoveredDocuments.manifestSyncRequired;

    setSelectedCustomer(customer);

    // Metadata hydration must not invoke the upload handler.
    // The documents already exist in verified cloud storage.

    for (const url of cloudDraftPreviewUrlsRef.current) {

      if (!previewUrls.has(url)) {
        URL.revokeObjectURL(url);
      }
    }

    cloudDraftPreviewUrlsRef.current = previewUrls;

    setDocuments(hydratedDocuments);

    setLoanBusinessDate(fields.loanBusinessDate);

    setLoanAmount(fields.loanAmount);
    setInterest(fields.interest);
    setProcessingFee(fields.processingFee);
    setAdvanceDeduction(fields.advanceDeduction);
    setPenaltyType(fields.penaltyType);
    setPenaltyValue(fields.penaltyValue);
    setLateFee(fields.lateFee);
    setEMICalculation(fields.emiCalculation as EMICalculationMode);
    setFirstInstallmentDate(fields.firstInstallmentDate);
    setRepaymentType(fields.repaymentType);
    setDuration(fields.duration);
    setDurationType(fields.durationType);
    setGuarantorName(fields.guarantorName);
    setGuarantorPhone(fields.guarantorPhone);
    setGuarantorOccupation(fields.guarantorOccupation);
    setGuarantorAddress(fields.guarantorAddress);
    setGuarantorRelationship(fields.guarantorRelationship);
    setGuarantorVerificationStatus(fields.guarantorVerificationStatus);
    setGuarantorIdentityVerification(fields.guarantorIdentityVerification);
    setPurpose(fields.purpose);
    setRemarks(fields.remarks);
    setPaymentMode(fields.paymentMode);
    setTransactionStatus(fields.transactionStatus);
    setDisbursementSavedAt(fields.disbursementSavedAt);

    setLoanApproved(false);
    setDisbursementDraftStatus("Draft");

    // Never reuse an unverified disbursement receipt.
    setDisbursementReceiptNumber("");

    setStep(draft.currentStep);
  }
  const [cloudRecoveryState, setCloudRecoveryState] =
    useState<
      "CHECKING" |
      "EMPTY" |
      "AVAILABLE" |
      "RESUMING" |
      "RESUMED" |
      "RECONCILIATION_REQUIRED" |
      "RECONCILING" |
      "ERROR"
    >("CHECKING");

  const [cloudRecoveryDraftId, setCloudRecoveryDraftId] =
    useState("");

  const [cloudRecoveryDraftIdsF8, setCloudRecoveryDraftIdsF8] =
    useState<string[]>([]);

  const [cloudRecoveryScopeKey, setCloudRecoveryScopeKey] =
    useState("");

  const cloudRecoveryOperationRef = useRef(false);

  const cloudRecoveryGenerationRef = useRef(0);

  const cloudDraftPreviewUrlsRef =
    useRef<Set<string>>(new Set());

  function releaseCloudDraftPreviewUrls(): void {

    for (const url of cloudDraftPreviewUrlsRef.current) {
      URL.revokeObjectURL(url);
    }

    cloudDraftPreviewUrlsRef.current.clear();
  }

  useEffect(() => {

    return () => {
      releaseCloudDraftPreviewUrls();
    };

  }, [cloudCustomerScopeKey]);

  function beginCloudRecoveryOperation(): number {

    cloudRecoveryOperationRef.current = true;

    cloudRecoveryGenerationRef.current += 1;

    return cloudRecoveryGenerationRef.current;
  }

  function isCurrentCloudRecoveryOperation(
    generation: number,
  ): boolean {

    return (
      cloudRecoveryOperationRef.current &&
      cloudRecoveryGenerationRef.current === generation
    );
  }

  function finishCloudRecoveryOperation(
    generation: number,
  ): void {

    if (
      cloudRecoveryGenerationRef.current === generation
    ) {
      cloudRecoveryOperationRef.current = false;
    }
  }

  function invalidateCloudRecoveryOperations(): void {

    cloudRecoveryGenerationRef.current += 1;

    cloudRecoveryOperationRef.current = false;
  }

  const cloudRecoveryEnabled =
    requiresCloudLoanWorkspace() &&
    draftMode === "STANDARD";

  function isCurrentCloudRecoveryScope(): boolean {

    const scope =
      getPaisaruleVerifiedNumberingScope();

    return Boolean(
      cloudSaveMountedRef.current &&
      scope &&
      cloudCustomerScopeKey &&
      JSON.stringify([
        scope.ownerId,
        scope.businessId,
        scope.branchId,
        scope.binding,
        scope.revision,
      ]) === cloudCustomerScopeKey
    );
  }

  async function discoverCloudLoanDraft(): Promise<void> {

    if (
      !cloudRecoveryEnabled ||
      !isCurrentCloudRecoveryScope() ||
      cloudRecoveryOperationRef.current
    ) {
      return;
    }

    const operationGeneration =
      beginCloudRecoveryOperation();

    setCloudRecoveryState("CHECKING");
    setCloudRecoveryDraftId("");
    setCloudRecoveryDraftIdsF8([]);
    setCloudRecoveryScopeKey("");

    let coordinator:
      ReturnType<typeof createCloudLoanExplicitSave> | null =
      null;

    try {

      if (!cloudExplicitSaveRef.current) {

        cloudExplicitSaveRef.current =
          createCloudLoanExplicitSave(
            createAuthenticatedLoanDraftController(),
          );
      }

      coordinator =
        cloudExplicitSaveRef.current;

      const drafts =
        await coordinator.discover();

      if (
        !isCurrentCloudRecoveryOperation(
          operationGeneration
        ) ||
        !isCurrentCloudRecoveryScope() ||
        cloudExplicitSaveRef.current !== coordinator
      ) {
        return;
      }

      const verifiedIdsF8 =
        verifiedStandardDraftIdsF8(drafts);

      setCloudRecoveryDraftIdsF8(verifiedIdsF8);

      setCloudRecoveryDraftId(
        verifiedIdsF8.length === 1
          ? verifiedIdsF8[0]
          : "",
      );

      setCloudRecoveryScopeKey(
        cloudCustomerScopeKey,
      );

      setCloudRecoveryState(
        verifiedIdsF8.length > 0
          ? "AVAILABLE"
          : "EMPTY",
      );

    } catch {

      if (
        isCurrentCloudRecoveryOperation(
          operationGeneration
        ) &&
        isCurrentCloudRecoveryScope() &&
        (
          !coordinator ||
          cloudExplicitSaveRef.current === coordinator
        )
      ) {

        setCloudRecoveryScopeKey(
          cloudCustomerScopeKey,
        );

        setCloudRecoveryState("ERROR");
      }

    } finally {

      finishCloudRecoveryOperation(
        operationGeneration
      );
    }
  }

  useEffect(() => {

    invalidateCloudRecoveryOperations();

    if (isStandardLoanNativePlatform() &&
        cloudRecoveryEnabled &&
        cloudCustomerScopeKey &&
        loadedCloudCustomerScopeKey !== cloudCustomerScopeKey) {
      setCloudRecoveryDraftId("");
      setCloudRecoveryDraftIdsF8([]);
      setCloudRecoveryScopeKey("");
      return () => {
        invalidateCloudRecoveryOperations();
      };
    }

    setCloudRecoveryState("CHECKING");
    setCloudRecoveryDraftId("");
    setCloudRecoveryDraftIdsF8([]);
    setCloudRecoveryScopeKey("");

    if (
      cloudRecoveryEnabled &&
      cloudCustomerScopeKey &&
      (!isStandardLoanNativePlatform() ||
        loadedCloudCustomerScopeKey === cloudCustomerScopeKey)
    ) {

      // Never transfer the previous account's
      // draft fields to the new session.

      resetLoanWorkspace();
      setLoanBusinessDate(activeBusinessDate);
      setDisbursementReceiptNumber("");

      void discoverCloudLoanDraft();
    }

    return () => {

      invalidateCloudRecoveryOperations();
    };

  }, [
    cloudRecoveryEnabled,
    cloudCustomerScopeKey,
    draftMode,
    isStandardLoanNativePlatform()
      ? loadedCloudCustomerScopeKey
      : "",
  ]);

  const [
    cloudDocumentUploadProgress,
    setCloudDocumentUploadProgress
  ] = useState<number | null>(null);

  const cloudRecoveryRenderGenerationF8 =
    cloudRecoveryGenerationRef.current;

  const cloudRecoveryRenderCoordinatorF8 =
    cloudExplicitSaveRef.current;

  function isCurrentRecoveryRenderF8(): boolean {
    return (
      cloudRecoveryRenderCoordinatorF8 !== null &&
      cloudRecoveryGenerationRef.current ===
        cloudRecoveryRenderGenerationF8 &&
      cloudExplicitSaveRef.current ===
        cloudRecoveryRenderCoordinatorF8 &&
      !cloudRecoveryOperationRef.current
    );
  }

  function selectCloudRecoveryDraftF8(
    draftId: string,
  ): void {
    if (
      !isCurrentRecoveryRenderF8() ||
      cloudRecoveryState !== "AVAILABLE" ||
      !isCurrentCloudRecoveryScope() ||
      cloudRecoveryScopeKey !== cloudCustomerScopeKey ||
      cloudRecoveryOperationRef.current ||
      !cloudRecoveryDraftIdsF8.includes(draftId)
    ) {
      return;
    }

    setCloudRecoveryDraftId(draftId);
  }


  function startNewCloudLoanApplicationF8(): void {
    if (
      !isCurrentRecoveryRenderF8() ||
      !cloudRecoveryEnabled ||
      !isCurrentCloudRecoveryScope() ||
      !cloudSaveMountedRef.current ||
      cloudRecoveryOperationRef.current ||
      cloudWriteBusyRef.current ||
      cloudFinalBusyRef.current ||
      cloudRecoveryState !== "AVAILABLE" ||
      !cloudCustomerScopeKey ||
      cloudRecoveryScopeKey !== cloudCustomerScopeKey ||
      loadedCloudCustomerScopeKey !== cloudCustomerScopeKey ||
      cloudRecoveryDraftIdsF8.length === 0
    ) {
      return;
    }

    const previous = cloudExplicitSaveRef.current;

    if (!previous) {
      return;
    }

    const operationGeneration =
      beginCloudRecoveryOperation();

    let fresh:
      ReturnType<typeof createCloudLoanExplicitSave> | null =
      null;

    try {
      const initial = previous.snapshot();

      if (
        initial.busy ||
        initial.recoveryRequired ||
        initial.state !== "EMPTY" ||
        initial.draft ||
        initial.pendingCreateRequestId
      ) {
        return;
      }

      fresh = createCloudLoanExplicitSave(
        createAuthenticatedLoanDraftController(),
        { allowExplicitNewStandardDraft: true },
      );

      const freshState = fresh.snapshot();

      if (
        freshState.busy ||
        freshState.recoveryRequired ||
        freshState.state !== "EMPTY" ||
        freshState.draft ||
        freshState.pendingCreateRequestId ||
        !isCurrentCloudRecoveryOperation(
          operationGeneration
        ) ||
        !isCurrentCloudRecoveryScope() ||
        cloudExplicitSaveRef.current !== previous
      ) {
        return;
      }

      cloudAutosaveRef.current?.cancelPending();

      releaseCloudDraftPreviewUrls();

      previous.close();

      cloudExplicitSaveRef.current = fresh;

      resetLoanWorkspace();

      setCloudRecoveryDraftId("");
      setCloudRecoveryDraftIdsF8([]);

      setCloudRecoveryState("EMPTY");

      fresh = null;
    } catch {
      if (
        isCurrentCloudRecoveryOperation(
          operationGeneration
        ) &&
        isCurrentCloudRecoveryScope()
      ) {
        setCloudRecoveryState("ERROR");
      }
    } finally {
      if (fresh) {
        if (cloudExplicitSaveRef.current === fresh) {
          cloudExplicitSaveRef.current = null;
        }

        fresh.close();
      }

      finishCloudRecoveryOperation(
        operationGeneration
      );
    }
  }

  async function resumeCloudLoanDraft(): Promise<void> {

    if (
      !isCurrentRecoveryRenderF8() ||
      !cloudRecoveryEnabled ||
      !isCurrentCloudRecoveryScope() ||
      cloudRecoveryOperationRef.current ||
      cloudRecoveryState !== "AVAILABLE" ||
      cloudRecoveryScopeKey !== cloudCustomerScopeKey ||
      loadedCloudCustomerScopeKey !== cloudCustomerScopeKey ||
      !cloudRecoveryDraftId ||
      !cloudRecoveryDraftIdsF8.includes(cloudRecoveryDraftId)
    ) {
      return;
    }

    const coordinator =
      cloudExplicitSaveRef.current;

    if (!coordinator) {
      return;
    }

    const operationGeneration =
      beginCloudRecoveryOperation();

    setCloudRecoveryState("RESUMING");

    try {

      await coordinator.resume(
        cloudRecoveryDraftId,
      );

      if (
        !isCurrentCloudRecoveryOperation(
          operationGeneration
        ) ||
        !isCurrentCloudRecoveryScope() ||
        cloudExplicitSaveRef.current !== coordinator
      ) {
        return;
      }

      await applyConfirmedCloudLoanDraft();

      setCloudRecoveryState("RESUMED");

    } catch {

      if (
        isCurrentCloudRecoveryOperation(
          operationGeneration
        ) &&
        isCurrentCloudRecoveryScope() &&
        cloudExplicitSaveRef.current === coordinator
      ) {

        coordinator.close();

        cloudExplicitSaveRef.current = null;

        setCloudRecoveryState("ERROR");
      }

    } finally {

      finishCloudRecoveryOperation(
        operationGeneration
      );
    }
  }

  function markCloudSaveRecoveryRequired(
    coordinator:
      ReturnType<typeof createCloudLoanExplicitSave>,
  ): void {

    if (
      !isCurrentCloudRecoveryScope() ||
      cloudExplicitSaveRef.current !== coordinator
    ) {
      return;
    }

    try {

      const snapshot = coordinator.snapshot();

      if (
        snapshot.recoveryRequired ||
        snapshot.state === "CONFLICT" ||
        snapshot.state === "RECOVERY_REQUIRED"
      ) {

        setCloudRecoveryScopeKey(
          cloudCustomerScopeKey
        );

        setCloudRecoveryState(
          "RECONCILIATION_REQUIRED"
        );
      }

    } catch {

      if (
        isCurrentCloudRecoveryScope() &&
        cloudExplicitSaveRef.current === coordinator
      ) {
        setCloudRecoveryState(
          "RECONCILIATION_REQUIRED"
        );
      }
    }
  }

  async function reconcileCloudLoanDraft(): Promise<void> {

    if (
      !cloudRecoveryEnabled ||
      !isCurrentCloudRecoveryScope() ||
      cloudRecoveryOperationRef.current ||
      cloudRecoveryState !== "RECONCILIATION_REQUIRED" ||
      cloudRecoveryScopeKey !== cloudCustomerScopeKey ||
      loadedCloudCustomerScopeKey !== cloudCustomerScopeKey
    ) {
      return;
    }

    const coordinator =
      cloudExplicitSaveRef.current;

    if (!coordinator) {
      return;
    }

    const operationGeneration =
      beginCloudRecoveryOperation();

    setCloudRecoveryState("RECONCILING");

    try {

      const result =
        await coordinator.reconcile();

      if (
        !isCurrentCloudRecoveryOperation(
          operationGeneration
        ) ||
        !isCurrentCloudRecoveryScope() ||
        cloudExplicitSaveRef.current !== coordinator
      ) {
        return;
      }

      if (
        result.state !== "SYNCED" ||
        result.recoveryRequired ||
        !result.draft
      ) {

        setCloudRecoveryState(
          "RECONCILIATION_REQUIRED"
        );

        return;
      }

      // User explicitly requested reconciliation
      // and accepted the confirmed server version.

      await applyConfirmedCloudLoanDraft();

      setCloudRecoveryState("RESUMED");

    } catch {

      if (
        isCurrentCloudRecoveryOperation(
          operationGeneration
        ) &&
        isCurrentCloudRecoveryScope() &&
        cloudExplicitSaveRef.current === coordinator
      ) {

        setCloudRecoveryState(
          "RECONCILIATION_REQUIRED"
        );
      }

    } finally {

      finishCloudRecoveryOperation(
        operationGeneration
      );
    }
  }

  const cloudRecoveryReady =
    !cloudRecoveryEnabled ||
    (
      Boolean(cloudCustomerScopeKey) &&
      cloudRecoveryScopeKey === cloudCustomerScopeKey &&
      loadedCloudCustomerScopeKey === cloudCustomerScopeKey &&
      (
        cloudRecoveryState === "EMPTY" ||
        cloudRecoveryState === "RESUMED"
      )
    );

  const cloudRecoveryCanResume =
    (cloudRecoveryEnabled &&
    cloudRecoveryState === "AVAILABLE" &&
    Boolean(cloudCustomerScopeKey) &&
    cloudRecoveryScopeKey === cloudCustomerScopeKey &&
    loadedCloudCustomerScopeKey === cloudCustomerScopeKey) &&
    cloudRecoveryDraftIdsF8.includes(cloudRecoveryDraftId);

  const cloudAutosaveRef = useRef<
    ReturnType<typeof createCloudLoanAutosave> | null
  >(null);

  const [cloudAutosaveStatus, setCloudAutosaveStatus] =
    useState<
      "IDLE" |
      "PENDING" |
      "SAVING" |
      "SAVED" |
      "BLOCKED" |
      "CLOSED"
    >("IDLE");

  const cloudWriteBusyRef = useRef(false);

  const cloudFinalApprovalRef = useRef<
    ReturnType<typeof createCloudLoanFinalApproval> | null
  >(null);

  const cloudFinalBusyRef = useRef(false);

  const [
    cloudFinalRecoveryRequired,
    setCloudFinalRecoveryRequired
  ] = useState(false);

  function hasPendingFinalLoan(): boolean {

    const state =
      cloudFinalApprovalRef.current?.snapshot();

    return Boolean(
      state?.busy ||
      state?.recoveryRequired ||
      state?.completed
    );
  }

  useEffect(() => {

    return () => {

      cloudFinalApprovalRef.current?.close();

      cloudFinalApprovalRef.current = null;

      cloudFinalBusyRef.current = false;

      setCloudFinalRecoveryRequired(false);
    };

  }, [cloudCustomerScopeKey, draftMode]);

  const cloudWriteGenerationRef = useRef(0);

  useEffect(() => {

    cloudWriteGenerationRef.current += 1;

    cloudWriteBusyRef.current = false;

    if (
      cloudRecoveryEnabled &&
      cloudCustomerScopeKey
    ) {

      setCloudAutosaveStatus("IDLE");

      const scheduler = createCloudLoanAutosave(
        800,
        next => {

          if (
            cloudAutosaveRef.current === scheduler &&
            isCurrentCloudRecoveryScope()
          ) {
            setCloudAutosaveStatus(next);
          }
        },
      );

      cloudAutosaveRef.current = scheduler;
    }

    return () => {

      cloudWriteGenerationRef.current += 1;

      cloudWriteBusyRef.current = false;

      const previousScheduler =
        cloudAutosaveRef.current;

      cloudAutosaveRef.current = null;

      previousScheduler?.close();
    };

  }, [
    cloudRecoveryEnabled,
    cloudCustomerScopeKey,
    draftMode,
  ]);

  function shouldWarnCloudLoanExit(): boolean {

    const finalState =
      cloudFinalApprovalRef.current?.snapshot();

    if (
      cloudFinalBusyRef.current ||
      finalState?.busy ||
      finalState?.recoveryRequired
    ) {
      return true;
    }

    // PAISARULE T4R19-G3L-B2A
    // Gold owns its own verified later-step persistence.
    // A Standard draft snapshot cannot confirm Gold edits.
    if (
      draftMode === "GOLD" &&
      requiresCloudLoanWorkspace() &&
      goldCloudContinuation
    ) {
      try {
        if (
          !goldRecoveryHydrated ||
          !goldCloudPersistence.ready ||
          !goldCloudPersistence.confirmed ||
          goldFinancialSaveBusyRef.current ||
          cloudWriteBusyRef.current ||
          cloudFinalBusyRef.current ||
          cloudAutosaveRef.current?.snapshot().active ||
          documentUploadBusyRef.current ||
          hasPendingFinalLoan() ||
          documents.length !== 0
        ) {
          return true;
        }

        const confirmed = goldCloudPersistence.confirmed;
        const identity = goldCloudContinuation.identity;

        if (
          confirmed.busy ||
          confirmed.blocked ||
          !getPaisaruleVerifiedNumberingScope() ||
          activeCustomerId !== identity.customerId ||
          !verifiedCloudSelectedCustomer ||
          verifiedCloudSelectedCustomer.customerId !==
            identity.customerId ||
          confirmed.draftId !== identity.draftId ||
          !Number.isSafeInteger(confirmed.revision) ||
          confirmed.revision < identity.revision ||
          !Number.isInteger(step) ||
          step < 2 ||
          step > 6 ||
          !Number.isInteger(confirmed.currentStep) ||
          confirmed.currentStep < step ||
          confirmed.currentStep > 6 ||
          confirmed.payload.customerId !== identity.customerId ||
          Number(confirmed.payload.loanAmount) !==
            identity.sanctionedAmount
        ) {
          return true;
        }

        const fields = buildCurrentGoldFinancialFields();

        const savedFields =
          confirmed.payload as Readonly<Record<string, unknown>>;

        // Every current financial field must exactly match
        // the last confirmed authoritative Cloud payload.
        return Object.keys(fields).some(key =>
          typeof fields[key] !== "string" ||
          savedFields[key] !== fields[key]
        );

      } catch {
        return true;
      }
    }

    if (finalState?.completed) {
      return false;
    }

    if (!cloudRecoveryEnabled) {
      return false;
    }

    // Any in-flight write is not yet confirmed.
    if (
      cloudWriteBusyRef.current ||
      cloudAutosaveRef.current?.snapshot().active
    ) {
      return true;
    }

    if (
      cloudRecoveryState === "RECONCILIATION_REQUIRED" ||
      cloudRecoveryState === "RECONCILING"
    ) {
      return true;
    }

    // Pending uploads are unsaved work.
    // Verified cloud documents are checked by the
    // existing confirmed draft payload comparison.
    if (
      documentUploadBusyRef.current ||
      documents.some(item => !isVerifiedCloudDocument(item))
    ) {
      return true;
    }

    // A recovery-only screen contains no new form edits.
    if (!cloudRecoveryReady) {
      return false;
    }

    // A selected customer is treated conservatively
    // as potentially unsaved workspace input.
    if (!verifiedCloudSelectedCustomer) {
      return false;
    }

    try {

      const snapshot =
        cloudExplicitSaveRef.current?.snapshot();

      if (
        !snapshot ||
        !snapshot.synchronized ||
        snapshot.recoveryRequired ||
        !snapshot.draft ||
        snapshot.draft.currentStep !== step
      ) {
        return true;
      }

      const payload =
        buildCurrentCloudLoanDraftPayload();

      return !sameLoanDraftPayload(
        snapshot.draft.payload,
        payload,
      );

    } catch {

      // Unknown confirmation must not appear safe.
      return true;
    }
  }


  // Capture navigation identity only before transient Cloud teardown.
  useEffect(() => {
    function captureGoldResume(event: Event): void {
      try {
        if (
          draftMode !== "GOLD" ||
          !requiresCloudLoanWorkspace() ||
          !goldCloudContinuation ||
          !goldRecoveryHydrated ||
          !goldCloudPersistence.ready ||
          !goldCloudPersistence.confirmed
        ) return;

        const scope = getPaisaruleVerifiedNumberingScope();
        const snapshot = goldCloudPersistence.confirmed;
        const identity = goldCloudContinuation.identity;

        if (
          !scope ||
          snapshot.draftId !== identity.draftId ||
          snapshot.payload.customerId !== identity.customerId ||
          !Number.isSafeInteger(snapshot.revision) ||
          snapshot.revision < identity.revision ||
          !Number.isInteger(snapshot.currentStep) ||
          snapshot.currentStep < 1 ||
          snapshot.currentStep > 6
        ) return;

        const scopeKey = goldResumeScopeKey(scope);

        if (!scopeKey) return;

        const detail = (
          event as CustomEvent<{
            accept(hint: GoldStudioResumeHint): void;
          }>
        ).detail;

        if (typeof detail?.accept !== "function") return;

        detail.accept(Object.freeze({
          scopeKey,
          draftId: snapshot.draftId,
          revision: snapshot.revision,
          currentStep: snapshot.currentStep,
          clean: !shouldWarnCloudLoanExit(),
        }));

      } catch {
        // No automatic resume without a confirmed identity.
      }
    }

    window.addEventListener(
      GOLD_STUDIO_RESUME_QUERY,
      captureGoldResume
    );

    return () => {
      window.removeEventListener(
        GOLD_STUDIO_RESUME_QUERY,
        captureGoldResume
      );
    };
  });

  function protectCloudLoanExit(
    event: BeforeUnloadEvent,
  ): void {

    if (!shouldWarnCloudLoanExit()) {
      return;
    }

    event.preventDefault();

    event.returnValue = "";
  }

  useEffect(() => {

    if (
      !cloudRecoveryEnabled ||
      typeof window === "undefined"
    ) {
      return;
    }

    // Both exit paths reuse the same live Cloud Draft decision.
    function queryCloudLoanExit(event: Event): void {
      try {
        if (shouldWarnCloudLoanExit()) {
          event.preventDefault();
        }
      } catch {
        event.preventDefault();
      }
    }

    window.addEventListener(
      "PAISARULE_CLOUD_LOAN_EXIT_QUERY_D521",
      queryCloudLoanExit,
    );

    window.addEventListener(
      "beforeunload",
      protectCloudLoanExit,
    );

    return () => {

      window.removeEventListener(
        "PAISARULE_CLOUD_LOAN_EXIT_QUERY_D521",
        queryCloudLoanExit,
      );

      window.removeEventListener(
        "beforeunload",
        protectCloudLoanExit,
      );
    };

  });

  async function persistSerializedCloudLoanDraft(
    overrides: {
      disbursementSavedAt?: string;
      disbursementDraftStatus?: "Draft" | "Completed";
    } = {},
  ): Promise<boolean> {

    if (
      hasPendingFinalLoan() ||
      cloudFinalBusyRef.current ||
      cloudWriteBusyRef.current ||
      !isCurrentCloudRecoveryScope() ||
      !cloudRecoveryReady
    ) {
      return false;
    }

    const generation =
      cloudWriteGenerationRef.current;

    cloudWriteBusyRef.current = true;

    try {

      return await persistExplicitCloudLoanDraft(
        overrides,
        overrides.disbursementSavedAt === undefined,
      );

    } finally {

      if (
        cloudWriteGenerationRef.current === generation
      ) {
        cloudWriteBusyRef.current = false;
      }
    }
  }

  async function persistExplicitCloudLoanDraft(
    overrides: {
      disbursementSavedAt?: string;
      disbursementDraftStatus?: "Draft" | "Completed";
    },
    allowNewerEdits = false,
  ): Promise<boolean> {

    if (
      !cloudRecoveryReady ||
      !isCurrentCloudRecoveryScope() ||
      loadedCloudCustomerScopeKey !== cloudCustomerScopeKey ||
      cloudRecoveryOperationRef.current ||
      !cloudSaveMountedRef.current ||
      !cloudCustomerScopeKey ||
      draftMode !== "STANDARD" ||
      !Number.isInteger(step) ||
      step < 1 ||
      step > 6
    ) {
      return false;
    }

    try {

      const payload =
        buildCurrentCloudLoanDraftPayload(overrides);

      if (!cloudExplicitSaveRef.current) {

        cloudExplicitSaveRef.current =
          createCloudLoanExplicitSave(
            createAuthenticatedLoanDraftController(),
          );
      }

      const coordinator =
        cloudExplicitSaveRef.current;

      const beforeTransition = coordinator.snapshot();
      const previousDocuments = hf1DocumentsRef.current;

      const requiresHf1Refresh =
        previousDocuments.length > 0 &&
        beforeTransition.draft?.payload.customerId !== payload.customerId &&
        getHf1ConfirmedDocumentCustomer() !== undefined;

      const confirmed = await coordinator.save(
        step as LoanDraftStep,
        payload,
      );

      if (!confirmed) {

        markCloudSaveRecoveryRequired(
          coordinator
        );

        return false;
      }

      if (
        !cloudSaveMountedRef.current ||
        cloudExplicitSaveRef.current !== coordinator
      ) {
        return false;
      }

      const currentScope =
        getPaisaruleVerifiedNumberingScope();

      if (
        !currentScope ||
        JSON.stringify([
          currentScope.ownerId,
          currentScope.businessId,
          currentScope.branchId,
          currentScope.binding,
          currentScope.revision,
        ]) !== cloudCustomerScopeKey
      ) {
        return false;
      }

      if (requiresHf1Refresh) {
        const saved = coordinator.snapshot();
        const draft = saved.draft;
        const targetCustomerId = payload.customerId;

        if (
          !saved.synchronized ||
          saved.recoveryRequired ||
          saved.state !== "SYNCED" ||
          !draft ||
          !beforeTransition.draft ||
          draft.mode !== "STANDARD" ||
          draft.status !== "UNFINISHED" ||
          draft.draftId !== beforeTransition.draft.draftId ||
          draft.revision <= beforeTransition.draft.revision ||
          typeof targetCustomerId !== "string" ||
          draft.payload.customerId !== targetCustomerId ||
          !sameLoanDraftPayload(draft.payload,payload) ||
          hf1DocumentsRef.current !== previousDocuments
        ) {
          throw Error("HF1_DOCUMENT_TRANSITION_NOT_CONFIRMED");
        }

        const recovered = await recoverCloudLoanDocuments({
          draftId: draft.draftId,
          customerId: targetCustomerId,
          browserBinding: currentScope.binding,
        });

        const latest = coordinator.snapshot();

        if (
          !cloudSaveMountedRef.current ||
          !isCurrentCloudRecoveryScope() ||
          cloudExplicitSaveRef.current !== coordinator ||
          !latest.synchronized ||
          latest.recoveryRequired ||
          latest.draft?.draftId !== draft.draftId ||
          latest.draft?.revision !== draft.revision ||
          latest.draft?.payload.customerId !== targetCustomerId ||
          hf1DocumentsRef.current !== previousDocuments ||
          recovered.draftId !== draft.draftId ||
          recovered.customerId !== targetCustomerId ||
          recovered.revision !== draft.revision ||
          recovered.manifestSyncRequired ||
          recovered.documents.length !== previousDocuments.length
        ) {
          throw Error("HF1_DOCUMENT_REFRESH_CONTEXT_CHANGED");
        }

        const refreshed: DocumentsStudioItem[] =
          previousDocuments.map(previous => {
            const oldItem = previous as DocumentsStudioItem & {
              mediaId?: string;
              sha256?: string;
            };

            const matches = recovered.documents.filter(
              item => item.mediaId === oldItem.mediaId
            );

            if (matches.length !== 1) {
              throw Error("HF1_DOCUMENT_REFRESH_IDENTITY_MISMATCH");
            }

            const item = matches[0];

            if (
              !isVerifiedCloudDocument(item, targetCustomerId) ||
              item.sha256 !== oldItem.sha256 ||
              item.size !== oldItem.size ||
              item.mimeType !== oldItem.mimeType ||
              item.categoryId !== oldItem.categoryId
            ) {
              throw Error("HF1_DOCUMENT_REFRESH_INTEGRITY_MISMATCH");
            }

            return {
              ...item,
              url: previous.url,
            };
          });

        // Only server-verified metadata can replace the old
        // customer association. No upload or deletion occurs.
        hf1DocumentsRef.current = refreshed;
        setDocuments(refreshed);
      }

      // Automatic persistence confirms the exact submitted
      // snapshot, even if the Owner has since edited the form.
      // The scheduler remains responsible for newer inputs.
      if (allowNewerEdits) {
        return true;
      }

      const latest =
        latestCloudWorkspaceRef.current;

      return latest.step === step &&
        sameLoanDraftPayload(
          latest.build(overrides),
          payload,
        );

    } catch {

      return false;
    }
  }

  async function persistCurrentLoanWorkspaceDraft(
    overrides: {
      disbursementSavedAt?: string;
      disbursementDraftStatus?: "Draft" | "Completed";
    } = {},
  ): Promise<boolean> {

    // D521: Cloud workspace writes must use the
    // authenticated Cloud Loan Draft Controller.
    // Until connected, report persistence failure.
    if (
      cloudCustomerMode ||
      requiresCloudLoanWorkspace()
    ) {
      return false;
    }

    const existingDraft =
      loadLoanWorkspaceDraft(
        draftMode,
      );

    /*
     * Large document content belongs in IndexedDB.
     *
     * Save binary content before publishing the lightweight
     * Loan workspace metadata snapshot into localStorage.
     */
    const documentSaveResults =
      await Promise.all(
        documents.map(
          async (document) => {
            if (!document.dataUrl) {
              return true;
            }

            return saveLoanDocumentDraft(
              draftMode,
              document.id,
              document.dataUrl,
            );
          },
        ),
      );

    if (
      documentSaveResults.some(
        (saved) => !saved,
      )
    ) {
      console.error(
        "FINORA LOAN DOCUMENT DRAFT AUTOSAVE FAILED",
      );

      return false;
    }

    /*
     * Keep workspace JSON lightweight.
     *
     * Never place dataUrl, blob: URLs or data: URLs
     * inside the localStorage Loan draft.
     */
    const safeDocuments =
      documents.map(
        (document) => {
          const {
            dataUrl: _dataUrl,
            ...metadata
          } = document;

          void _dataUrl;

          return {
            ...metadata,

            url:
              typeof document.url === "string" &&
              !document.url.startsWith("blob:") &&
              !document.url.startsWith("data:")
                ? document.url
                : "",
          };
        },
      );

    const safeStep =
      Math.min(
        6,
        Math.max(
          1,
          Math.round(step),
        ),
      ) as LoanWorkspaceDraftStep;

    /*
     * Do not create a completely empty Standard Loan draft
     * merely because the user opened Loan Studio.
     *
     * Once a draft already exists, empty/cleared field changes
     * must still be persisted so stale values do not return.
     */
    const hasMeaningfulWorkspaceData =
      safeStep > 1 ||
      safeDocuments.length > 0 ||
      Boolean(loanAmount) ||
      Boolean(interest) ||
      Boolean(processingFee) ||
      Boolean(advanceDeduction) ||
      Boolean(penaltyValue) ||
      Boolean(lateFee) ||
      Boolean(firstInstallmentDate) ||
      Boolean(duration) ||
      Boolean(guarantorName) ||
      Boolean(guarantorPhone) ||
      Boolean(guarantorOccupation) ||
      Boolean(guarantorAddress) ||
      Boolean(guarantorRelationship) ||
      Boolean(purpose) ||
      Boolean(remarks) ||
      disbursementSavedAt !== "Not Saved" ||
      disbursementDraftStatus !== "Draft";

    /*
     * Customer selection alone is not a Loan draft.
     *
     * Default repayment frequency is also intentionally excluded
     * because Step 1 synchronizes it automatically.
     *
     * When no real Loan work remains, remove any older stale
     * customer-only/default draft so refresh opens a fresh studio.
     */
    if (
      !hasMeaningfulWorkspaceData
    ) {
      if (existingDraft) {
        clearLoanWorkspaceDraft(
          draftMode,
        );
      }

      return true;
    }

    return saveLoanWorkspaceDraft({
      version: 1,

      mode:
        draftMode,

      step:
        safeStep,

      savedAt:
        new Date().toISOString(),

      payload: {
        /*
         * Preserve fields owned by surrounding Gold workflow
         * or future draft schema extensions.
         */
        ...(existingDraft?.payload ?? {}),

        selectedCustomer,

        documents:
          safeDocuments,

        loanAmount,

        interest,

        processingFee,

        advanceDeduction,

        penaltyType,

        penaltyValue,

        lateFee,

        emiCalculation,

        firstInstallmentDate,

        repaymentType,

        duration,

        durationType,

        guarantorName,

        guarantorPhone,

        guarantorOccupation,

        guarantorAddress,

        guarantorRelationship,

        guarantorVerificationStatus,

        guarantorIdentityVerification,

        purpose,

        remarks,

        paymentMode,

        transactionStatus,

        disbursementSavedAt:
          overrides.disbursementSavedAt ??
          disbursementSavedAt,

        disbursementDraftStatus:
          overrides.disbursementDraftStatus ??
          disbursementDraftStatus,

        disbursementReceiptNumber,
      },
    });
  }

  /*
   * Cloud-only draft synchronization.
   *
   * Run after committed React renders.
   * Pending timers are replaced by newer input.
   * Failed writes stop the scheduler.
   */

  useEffect(() => {

    const scheduler =
      cloudAutosaveRef.current;

    if (!scheduler) {
      return;
    }

    if (
      !cloudRecoveryEnabled ||
      !cloudRecoveryReady ||
      !isCurrentCloudRecoveryScope() ||
      cloudRecoveryOperationRef.current ||
      cloudFinalBusyRef.current ||
      hasPendingFinalLoan() ||
      suppressLoanWorkspaceAutosaveRef.current ||
      !verifiedCloudSelectedCustomer
    ) {

      scheduler.cancelPending();

      return;
    }

    if (suppressNextDraftAutosaveRef.current) {

      suppressNextDraftAutosaveRef.current =
        false;

      scheduler.cancelPending();

      try {

        const snapshot =
          cloudExplicitSaveRef.current?.snapshot();

        if (
          snapshot?.synchronized &&
          snapshot.draft &&
          snapshot.draft.currentStep === step
        ) {

          const payload =
            buildCurrentCloudLoanDraftPayload();

          if (
            sameLoanDraftPayload(
              snapshot.draft.payload,
              payload
            )
          ) {

            scheduler.acceptConfirmed(
              JSON.stringify([step,payload])
            );
          }
        }

      } catch {

        // Do not write during recovery hydration.
      }

      return;
    }

    let payload: Record<string, unknown>;

    try {

      payload =
        buildCurrentCloudLoanDraftPayload();

    } catch {

      scheduler.cancelPending();

      return;
    }

    const meaningfulDraft =
      step > 1 ||
      Boolean(loanAmount) ||
      Boolean(interest) ||
      Boolean(processingFee) ||
      Boolean(advanceDeduction) ||
      Boolean(penaltyValue) ||
      Boolean(lateFee) ||
      Boolean(firstInstallmentDate) ||
      Boolean(duration) ||
      Boolean(guarantorName) ||
      Boolean(guarantorPhone) ||
      Boolean(guarantorOccupation) ||
      Boolean(guarantorAddress) ||
      Boolean(guarantorRelationship) ||
      Boolean(purpose) ||
      Boolean(remarks) ||
      disbursementSavedAt !== "Not Saved";

    let existingCloudDraft = false;

    try {

      existingCloudDraft = Boolean(
        cloudExplicitSaveRef.current?.snapshot().draft
      );

    } catch {

      scheduler.cancelPending();

      return;
    }

    if (!meaningfulDraft && !existingCloudDraft) {

      scheduler.cancelPending();

      return;
    }

    const key =
      JSON.stringify([step,payload]);

    const generation =
      cloudWriteGenerationRef.current;

    if (
      cloudWriteBusyRef.current &&
      !scheduler.snapshot().active
    ) {
      return;
    }

    scheduler.schedule(key, async () => {

      if (
        cloudWriteGenerationRef.current !== generation ||
        cloudAutosaveRef.current !== scheduler ||
        !isCurrentCloudRecoveryScope() ||
        cloudRecoveryOperationRef.current
      ) {
        return false;
      }

      const latest =
        latestCloudWorkspaceRef.current;

      try {

        if (
          latest.step !== step ||
          !sameLoanDraftPayload(
            latest.build(),
            payload
          )
        ) {
          return "SUPERSEDED" as const;
        }

      } catch {

        return false;
      }

      return persistSerializedCloudLoanDraft();
    });

  });

  useEffect(() => {

    if (requiresCloudLoanWorkspace()) {
      return;
    }

    if (
      suppressLoanWorkspaceAutosaveRef.current
    ) {
      return;
    }

    if (
      suppressNextDraftAutosaveRef.current
    ) {
      suppressNextDraftAutosaveRef.current =
        false;

      return;
    }

    void persistCurrentLoanWorkspaceDraft();
  }, [
    draftMode,

    step,

    selectedCustomer,

    documents,

    loanAmount,

    interest,

    processingFee,

    advanceDeduction,

    penaltyType,

    penaltyValue,

    lateFee,

    emiCalculation,

    firstInstallmentDate,

    repaymentType,

    duration,

    durationType,

    guarantorName,

    guarantorPhone,

    guarantorOccupation,

    guarantorAddress,

    guarantorRelationship,

    guarantorVerificationStatus,

    guarantorIdentityVerification,

    purpose,

    remarks,

    paymentMode,

    transactionStatus,

    disbursementSavedAt,

    disbursementDraftStatus,

    disbursementReceiptNumber,
  ]);
  async function handleSaveDraft():
    Promise<void> {

    // PAISARULE T4R19-G2L
    // Gold Cloud drafts must never enter the
    // Standard Loan persistence controller.

    if (
      draftMode === "GOLD" &&
      requiresCloudLoanWorkspace()
    ) {

      if (
        !goldCloudContinuation ||
        !goldRecoveryHydrated ||
        !goldCloudPersistence.ready ||
        !goldCloudPersistence.confirmed ||
        goldFinancialSaveBusyRef.current ||
        !Number.isInteger(step) ||
        step < 2 ||
        step > 6
      ) {
        await finoraWarning(
          "Gold Cloud draft is not ready for saving."
        );
        return;
      }

      // PAISARULE T4R19-G2N
      // Save the existing authenticated Gold draft.
      // Document-bearing drafts require verified media integration.

      const confirmedBefore =
        goldCloudPersistence.confirmed;

      if (
        documents.length !== 0 ||
        (
          confirmedBefore.payload.documents !== undefined &&
          (
            !Array.isArray(
              confirmedBefore.payload.documents
            ) ||
            confirmedBefore.payload.documents.length !== 0
          )
        )
      ) {
        await finoraWarning(
          "Gold document synchronization is not available. No draft changes were saved."
        );
        return;
      }

      const targetStep = Math.max(
        step,
        confirmedBefore.currentStep
      ) as Parameters<
        typeof goldCloudPersistence.save
      >[0];

      if (
        targetStep < confirmedBefore.currentStep ||
        targetStep > confirmedBefore.currentStep + 1
      ) {
        await finoraWarning(
          "Gold draft step is not synchronized. Reopen the confirmed Cloud draft."
        );
        return;
      }

      const saved =
        await persistGoldStudioFinancialFields(
          targetStep
        );

      if (!saved) {
        await finoraWarning(
          "Gold Cloud save could not be confirmed. Reopen the draft before retrying."
        );
        return;
      }

      await finoraSuccess(
        "Gold Loan financial draft saved successfully."
      );

      return;
    }


    if (
      requiresCloudLoanWorkspace() &&
      (
        cloudFinalBusyRef.current ||
        hasPendingFinalLoan()
      )
    ) {

      await finoraWarning(
        "Final Loan confirmation is pending. Do not save another draft."
      );

      return;
    }
    let savedAt = "Not Saved";

    const saveOverrides = {
        disbursementDraftStatus: "Draft" as const,
    };

    const cloudSaveRequested =
      requiresCloudLoanWorkspace();

    const saveGeneration =
      cloudWriteGenerationRef.current;

    if (cloudSaveRequested) {

      if (
        !isCurrentCloudRecoveryScope() ||
        !cloudRecoveryReady
      ) {
        return;
      }

      if (
        cloudWriteBusyRef.current ||
        cloudAutosaveRef.current?.snapshot().active
      ) {

        await finoraWarning(
          "Cloud Save is in progress. Please try Save Draft after the current synchronization finishes.",
        );

        return;
      }

      cloudAutosaveRef.current?.cancelPending();
    }

    const saved = cloudSaveRequested
      ? await persistSerializedCloudLoanDraft(saveOverrides)
      : await persistCurrentLoanWorkspaceDraft(saveOverrides);

    if (
      cloudSaveRequested &&
      (
        !cloudSaveMountedRef.current ||
        !isCurrentCloudRecoveryScope() ||
        cloudWriteGenerationRef.current !== saveGeneration
      )
    ) {
      return;
    }

    if (saved && cloudSaveRequested) {
        const confirmedDraft =
            cloudExplicitSaveRef.current?.snapshot().draft;

        const serverTimestamp =
            confirmedDraft?.updatedAt;

        if (
            typeof serverTimestamp === "string" &&
            formatPaisaruleServerTimestamp(
                serverTimestamp
            ) !== "Not available"
        ) {
            savedAt = serverTimestamp;
        }
    }

    console.log("FINORA LOAN SAVE DRAFT", {
      customerId: activeCustomerId,

      entryMode,

      documents: documents.length,

      guarantorVerificationStatus,

      guarantorIdentityVerification,

      savedAt,

      saved,
    });

    if (!saved) {
      await finoraError(
        cloudSaveRequested
          ? "Cloud draft save could not be confirmed. Existing drafts or an unresolved save must be recovered before another Loan is started."
          : "Unable to save the Loan Application draft. Please try again.",
        {
          heading:
            "Draft Save Failed",
        },
      );

      return;
    }

    /*
     * State mirrors the exact values already persisted above.
     * Prevent the state update from performing a duplicate save.
     */
    suppressNextDraftAutosaveRef.current =
      true;

    setDisbursementSavedAt(
      savedAt,
    );

    setDisbursementDraftStatus(
      "Draft",
    );

    const savedAtDisplay =
        formatPaisaruleServerTimestamp(savedAt);

    /*
     * Publish the premium popup while Loan Studio is still mounted.
     * The global App-level host keeps it alive after navigation.
     */
    const confirmation =
      finoraSuccess(
        `Loan Application draft saved successfully.\n\nSaved at: ${savedAtDisplay}`,
        {
          heading:
            "Draft Saved",
        },
      );

    await confirmation;

    if (
      cloudSaveRequested &&
      (
        !cloudSaveMountedRef.current ||
        !isCurrentCloudRecoveryScope() ||
        cloudWriteGenerationRef.current !== saveGeneration
      )
    ) {
      return;
    }

    /*
     * Return only after the successful save is acknowledged.
     * Preserve the unfinished draft and its documents.
     */
    window.dispatchEvent(
      new CustomEvent(
        "FINORA_V2_LOAN_WORKFLOW_COMPLETED",
      ),
    );
  }

  async function handleRejectLoan(
    rejectionReasonInput: string,
  ): Promise<void> {

    if (
      requiresCloudLoanWorkspace() &&
      (
        cloudFinalBusyRef.current ||
        hasPendingFinalLoan()
      )
    ) {
      return;
    }

    if (requiresCloudLoanWorkspace()) {

      const reason =
        String(rejectionReasonInput ?? "").trim();

      if (
        !reason ||
        reason.length > 1000 ||
        reason.includes("\u0000")
      ) {
        await finoraWarning(
          "Enter a valid rejection reason (maximum 1000 characters)."
        );
        return;
      }

      if (transactionStatus !== "pending") {
        await finoraWarning(
          "Only a Pending Loan transaction can be rejected."
        );
        return;
      }

      if (
        draftMode !== "STANDARD" ||
        step !== 6 ||
        !cloudSaveMountedRef.current ||
        !isCurrentCloudRecoveryScope() ||
        !cloudRecoveryReady ||
        !verifiedCloudSelectedCustomer
      ) {
        await finoraWarning(
          "A verified Standard Loan at Step 6 is required."
        );
        return;
      }

      if (
        cloudFinalBusyRef.current ||
        hasPendingFinalLoan() ||
        cloudWriteBusyRef.current ||
        cloudAutosaveRef.current?.snapshot().active ||
        documentUploadBusyRef.current
      ) {
        await finoraWarning(
          "Cloud synchronization is in progress."
        );
        return;
      }

      if (documents.some(item => !isVerifiedCloudDocument(item))) {
        await finoraWarning(
          "Complete document verification before rejecting this application."
        );
        return;
      }

      const generation =
        cloudWriteGenerationRef.current;

      const current = (): boolean =>
        cloudSaveMountedRef.current &&
        cloudWriteGenerationRef.current === generation &&
        isCurrentCloudRecoveryScope();

      cloudFinalBusyRef.current = true;
      cloudAutosaveRef.current?.cancelPending();
      setIsLoanProcessing(true);

      let rejectionSubmitted = false;
      let rejectionConfirmed = false;

      try {

        if (!cloudExplicitSaveRef.current) {

          cloudExplicitSaveRef.current =
            createCloudLoanExplicitSave(
              createAuthenticatedLoanDraftController()
            );
        }

        const coordinator =
          cloudExplicitSaveRef.current;

        const payload =
          buildCurrentCloudLoanDraftPayload();

        const saved =
          await coordinator.save(6, payload);

        if (
          !current() ||
          cloudExplicitSaveRef.current !== coordinator
        ) {
          return;
        }

        if (!saved) {

          markCloudSaveRecoveryRequired(coordinator);

          await finoraError(
            "The Loan Application could not be preserved. Recover the confirmed draft before rejecting."
          );

          return;
        }

        const latest = latestCloudWorkspaceRef.current;

        if (
          latest.step !== 6 ||
          !sameLoanDraftPayload(latest.build(), payload)
        ) {
          await finoraWarning(
            "The application changed during synchronization. Review it before rejecting."
          );
          return;
        }

        const snapshot = coordinator.snapshot();
        const draft = snapshot.draft;

        if (
          !snapshot.synchronized ||
          snapshot.recoveryRequired ||
          !draft ||
          draft.currentStep !== 6 ||
          draft.status !== "UNFINISHED" ||
          draft.payload.customerId !== activeCustomerId
        ) {
          throw Error("LOAN_REJECT_DRAFT_NOT_CONFIRMED");
        }

        const requestId =
          globalThis.crypto.randomUUID();

        const verifiedTransport =
          createVerifiedLoanDraftTransport();

        rejectionSubmitted = true;

        await verifiedTransport.reject({
          draftId: draft.draftId,
          customerId: draft.payload.customerId,
          expectedRevision: draft.revision,
          requestId,
          rejectionReason: reason
        });

        rejectionConfirmed = true;

        if (
          !current() ||
          cloudExplicitSaveRef.current !== coordinator
        ) {
          return;
        }

        // Terminal server state confirmed.
        // Never publish another unfinished draft.

        suppressLoanWorkspaceAutosaveRef.current = true;
        suppressNextDraftAutosaveRef.current = true;

        cloudAutosaveRef.current?.cancelPending();

        setIsLoanProcessing(false);

        await finoraSuccess(
          "Loan Application Rejected and Archived.",
          { heading: "Loan Rejected Successfully" }
        );

        if (
          !current() ||
          cloudExplicitSaveRef.current !== coordinator
        ) {
          return;
        }

        coordinator.close();
        cloudExplicitSaveRef.current = null;

        resetLoanWorkspace();

        window.dispatchEvent(
          new CustomEvent(
            "FINORA_V2_LOAN_WORKFLOW_COMPLETED"
          )
        );

      } catch {

        if (!current()) return;

        setIsLoanProcessing(false);

        if (rejectionSubmitted && !rejectionConfirmed) {

          // An uncertain rejection is never automatically retried.
          // Block further writes in this workspace.

          suppressLoanWorkspaceAutosaveRef.current = true;
          cloudAutosaveRef.current?.cancelPending();

          await finoraError(
            "Loan rejection could not be confirmed. " +
            "Do not approve, save or reject this application again. " +
            "Close the workspace and verify Rejected Applications on the server."
          );

        } else {

          await finoraError(
            "Cloud Loan rejection could not be completed."
          );
        }

      } finally {

        if (cloudWriteGenerationRef.current === generation) {

          setIsLoanProcessing(false);

          if (!rejectionSubmitted) {
            cloudFinalBusyRef.current = false;
          }

          // Submitted terminal or uncertain requests retain
          // the write lock until workspace lifecycle cleanup.
        }
      }

      return;
    }
    const rejectionReason =
      String(
        rejectionReasonInput ?? "",
      ).trim();

    if (!rejectionReason) {
      await finoraWarning(
        "Rejection reason is required.",
      );

      return;
    }

    if (
      transactionStatus !== "pending"
    ) {
      await finoraWarning(
        "Only a Pending Loan transaction can be rejected.",
      );

      return;
    }

    const processingId =
      startFinoraProcessing(
        "Rejecting & Archiving Loan Application...",
      );

    try {
      /* ======================================================
         PUBLISH CURRENT WORKSPACE SNAPSHOT
      ====================================================== */

      const draftSaved =
        await persistCurrentLoanWorkspaceDraft();

      if (!draftSaved) {
        stopFinoraProcessing(
          processingId,
        );

        await finoraError(
          "Unable to preserve the current Loan Application draft.",
        );

        return;
      }

      const snapshot =
        loadLoanWorkspaceDraft(
          draftMode,
        );

      if (!snapshot) {
        stopFinoraProcessing(
          processingId,
        );

        await finoraError(
          "Unable to load the Loan Application snapshot for rejection.",
        );

        return;
      }

      /* ======================================================
         ARCHIVE DOCUMENT CONTENT BEFORE METADATA
      ====================================================== */

      const identity =
        createRejectedLoanApplicationIdentity();

      const documentArchiveResult =
        await archiveRejectedLoanDocuments(
          identity.id,
          draftMode,
          documents,
        );

      if (!documentArchiveResult.success) {
        stopFinoraProcessing(
          processingId,
        );

        await finoraError(
          documentArchiveResult.error ??
            "Unable to preserve rejected Loan documents.",
        );

        return;
      }

      /* ======================================================
         PERSIST REJECTED APPLICATION
      ====================================================== */

      const rejectedResult =
        await createRejectedLoanApplication({
          identity,

          snapshot,

          rejectionReason,

          customerId:
            activeCustomerId,

          customerName:
            activeCustomerName,

          customerPhone:
            activeCustomerPhone,

          requestedAmount:
            parseNumericValue(loanAmount),

          documentIds:
            documents.map(
              (document) => document.id,
            ),
        });

      if (
        !rejectedResult.success ||
        !rejectedResult.data
      ) {
        stopFinoraProcessing(
          processingId,
        );

        await finoraError(
          rejectedResult.error ??
            "Unable to archive the rejected Loan Application.",
        );

        return;
      }

      console.log(
        "FINORA LOAN APPLICATION REJECTED",
        {
          applicationId:
            rejectedResult.data.id,

          applicationReference:
            rejectedResult.data.applicationReference,

          customerId:
            activeCustomerId,

          entryMode,

          documents:
            documents.length,

          rejectionReason,
        },
      );

      /* ======================================================
         TERMINAL ACTIVE WORKSPACE CLEANUP
      ====================================================== */

      await clearLoanDocumentDrafts(
        draftMode,
      );

      suppressLoanWorkspaceAutosaveRef.current =
        true;

      clearLoanWorkspaceDraft(
        draftMode,
      );

      suppressNextDraftAutosaveRef.current =
        true;

      stopFinoraProcessing(
        processingId,
      );

      const rejectionConfirmation =
        finoraSuccess(
          "Loan Application Rejected and Archived." +
            `\nReference: ${rejectedResult.data.applicationReference}`,
        );

      resetLoanWorkspace();

      window.dispatchEvent(
        new CustomEvent(
          "FINORA_V2_LOAN_WORKFLOW_COMPLETED",
        ),
      );

      await rejectionConfirmation;
    } finally {
      stopFinoraProcessing(
        processingId,
      );
    }
  }

  /* ==========================================================
     APPROVE / CREATE LOAN
  ========================================================== */

  async function checkCloudFinalConfirmation(): Promise<void> {

    if (
      !requiresCloudLoanWorkspace() ||
      !isCurrentCloudRecoveryScope() ||
      cloudFinalBusyRef.current
    ) {
      return;
    }

    const coordinator =
      cloudFinalApprovalRef.current;

    const draftCoordinator =
      cloudExplicitSaveRef.current;

    const pending =
      coordinator?.snapshot();

    const draft =
      draftCoordinator?.snapshot().draft;

    if (
      !coordinator ||
      !pending?.recoveryRequired ||
      !pending.request ||
      pending.busy ||
      !draft ||
      draft.draftId !== pending.request.draftId ||
      draft.revision !== pending.request.revision ||
      draft.mode !== "STANDARD" ||
      draft.currentStep !== 6
    ) {
      return;
    }

    const originalRequest = pending.request;

    const originalPayload = JSON.parse(
      JSON.stringify(draft.payload)
    ) as Record<string, unknown>;

    let retryDispatched = false;

    const generation =
      cloudWriteGenerationRef.current;

    const current = (): boolean =>
      cloudWriteGenerationRef.current === generation &&
      isCurrentCloudRecoveryScope() &&
      cloudFinalApprovalRef.current === coordinator;

    cloudFinalBusyRef.current = true;

    cloudAutosaveRef.current?.cancelPending();

    setIsLoanProcessing(true);

    try {

      const transport =
        createVerifiedLoanDraftTransport();

      let response =
        await transport.recover(draft.draftId);

      if (!current()) {
        return;
      }

      let confirmation =
        response.data.confirmation as
          Record<string, unknown> | undefined;

      if (
        response.httpStatus !== 200 ||
        response.data.success !== true ||
        !confirmation ||
        confirmation.draftId !== draft.draftId
      ) {
        throw Error("LOAN_CONFIRMATION_UNVERIFIED");
      }

      if (confirmation.status === "UNFINISHED") {

        if (
          pending.completed ||
          pending.confirmationOnly
        ) {

          throw Error(
            "COMPLETED_RETRY_READ_ONLY_CONFIRMATION_REQUIRED"
          );
        }

        if (!current()) {
          return;
        }

        const latest =
          coordinator.snapshot();

        const latestDraft =
          draftCoordinator?.snapshot().draft;

        if (
          latest.busy ||
          latest.completed ||
          latest.confirmationOnly ||
          !latest.recoveryRequired ||
          !latest.request ||
          latest.request.draftId !== originalRequest.draftId ||
          latest.request.requestId !== originalRequest.requestId ||
          latest.request.revision !== originalRequest.revision ||
          !latestDraft ||
          latestDraft.draftId !== originalRequest.draftId ||
          latestDraft.revision !== originalRequest.revision ||
          latestDraft.mode !== "STANDARD" ||
          latestDraft.currentStep !== 6 ||
          !sameLoanDraftPayload(
            latestDraft.payload,
            originalPayload
          ) ||
          !current()
        ) {

          throw Error(
            "SAFE_RETRY_IDENTITY_CHANGED"
          );
        }

        // Existing coordinator reuses its original
        // request ID, revision, payload and scope.

        retryDispatched = true;

        await coordinator.reconcile();

        if (!current()) {
          return;
        }

        // Even a successful retry response must
        // match the durable server confirmation.

        response = await transport.recover(
          originalRequest.draftId
        );

        if (!current()) {
          return;
        }

        confirmation =
          response.data.confirmation as
            Record<string, unknown> | undefined;

        if (
          response.httpStatus !== 200 ||
          response.data.success !== true ||
          !confirmation ||
          confirmation.status !== "COMMITTED" ||
          confirmation.draftId !== originalRequest.draftId
        ) {

          throw Error(
            "RETRY_CONFIRMATION_UNVERIFIED"
          );
        }
      }

      if (confirmation.status !== "COMMITTED") {

        await finoraWarning(
          "Loan completion is not yet confirmed by the server. " +
          "Do not create another Loan. " +
          "Press Approve Loan again to verify the existing request."
        );

        return;
      }

      const loan =
        confirmation.loan as
          Record<string, unknown> | undefined;

      if (
        !loan ||
        typeof loan.loanNumber !== "string" ||
        loan.customerId !== draft.payload.customerId ||
        loan.amount !== Number(String(originalPayload.loanAmount).replace(/,/g,"").trim()) ||
        confirmation.originalRevision !== originalRequest.revision ||
        confirmation.requestId !== originalRequest.requestId ||
        loan.status !== "ACTIVE" ||
        !Array.isArray(originalPayload.documents) ||
        !Array.isArray(loan.documents) ||
        loan.documentCount !== originalPayload.documents.length ||
        loan.documents.length !== originalPayload.documents.length ||
        typeof loan.id !== "string"
      ) {
        throw Error("LOAN_CONFIRMATION_MISMATCH");
      }

      const expectedDocumentIds = new Set<string>();

      const documentUuid =
        /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

      for (const raw of originalPayload.documents) {

        const item = raw as
          Record<string, unknown> | null;

        if (
          !item ||
          typeof item !== "object" ||
          typeof item.mediaId !== "string" ||
          !documentUuid.test(item.mediaId) ||
          expectedDocumentIds.has(item.mediaId)
        ) {
          throw Error("RECOVERY_DOCUMENT_MANIFEST_INVALID");
        }

        expectedDocumentIds.add(item.mediaId);
      }

      const confirmedDocumentIds = new Set<string>();

      for (const raw of loan.documents) {

        const item = raw as
          Record<string, unknown> | null;

        if (
          !item ||
          typeof item !== "object" ||
          typeof item.mediaId !== "string" ||
          !expectedDocumentIds.has(item.mediaId) ||
          confirmedDocumentIds.has(item.mediaId) ||
          item.loanId !== loan.id ||
          item.customerId !== loan.customerId ||
          item.persistenceMode !== "cloud" ||
          item.persisted !== true
        ) {
          throw Error("RECOVERY_DOCUMENT_IDENTITY_MISMATCH");
        }

        confirmedDocumentIds.add(item.mediaId);
      }

      if (
        confirmedDocumentIds.size !==
        expectedDocumentIds.size
      ) {
        throw Error("RECOVERY_DOCUMENT_COUNT_MISMATCH");
      }

      suppressLoanWorkspaceAutosaveRef.current = true;

      suppressNextDraftAutosaveRef.current = true;

      setLoanApproved(true);

      setDisbursementDraftStatus("Completed");

      setLoanNumberPreview(loan.loanNumber);

      setIsLoanProcessing(false);

      await finoraSuccess(
        "Loan Confirmed Successfully\n\n" +
        "Loan Number: " + loan.loanNumber +
        "\n\nDocuments Saved: " + String(loan.documentCount),
        { heading: "Loan Confirmed Successfully" }
      );

      if (!current()) {
        return;
      }

      coordinator.close();

      cloudFinalApprovalRef.current = null;

      setCloudFinalRecoveryRequired(false);

      resetLoanWorkspace();

      window.dispatchEvent(
        new CustomEvent(
          "FINORA_V2_LOAN_WORKFLOW_COMPLETED"
        )
      );

    } catch {

      if (current()) {

        setCloudFinalRecoveryRequired(true);

        await finoraError(
          "Loan confirmation is unavailable. " +
          (retryDispatched
            ? "The original approval retry was submitted. "
            : "No approval retry was submitted. ") +
          "Keep this Loan pending until confirmation is verified."
        );
      }

    } finally {

      if (cloudWriteGenerationRef.current === generation) {

        cloudFinalBusyRef.current = false;

        setIsLoanProcessing(false);
      }
    }
  }
  async function executeCloudFinalApproval(): Promise<void> {

    const existingFinalRecovery =
      cloudFinalApprovalRef.current?.snapshot();

    if (existingFinalRecovery?.recoveryRequired) {

      await checkCloudFinalConfirmation();

      return;
    }



    if (cloudFinalBusyRef.current) {
      return;
    }

    if (
      draftMode !== "STANDARD" ||
      !isCurrentCloudRecoveryScope() ||
      !cloudRecoveryReady ||
      !verifiedCloudSelectedCustomer ||
      step !== 6
    ) {

      await finoraWarning(
        "A verified Standard Loan at Step 6 is required."
      );

      return;
    }

    // PAISARULE T85 - Only verified private cloud
    // documents may enter the existing final commit.

    if (
      documentUploadBusyRef.current ||
      documents.some(item => !isVerifiedCloudDocument(item))
    ) {

      await finoraWarning(
        "Document verification is pending. Complete document synchronization before approving this loan."
      );

      return;
    }

    const finalDocumentIds = new Set(
      documents.map(
        item => (
          item as DocumentsStudioItem & {
            mediaId?: string;
          }
        ).mediaId,
      ),
    );

    if (finalDocumentIds.size !== documents.length) {

      await finoraWarning(
        "Duplicate document identities detected. Recover the confirmed draft before approving this loan."
      );

      return;
    }

    if (
      cloudWriteBusyRef.current ||
      cloudAutosaveRef.current?.snapshot().active
    ) {

      await finoraWarning(
        "Cloud synchronization is in progress. Approve after synchronization finishes."
      );

      return;
    }

    const generation =
      cloudWriteGenerationRef.current;

    const scopeIsCurrent = (): boolean =>

      cloudWriteGenerationRef.current === generation &&
      isCurrentCloudRecoveryScope();

    cloudFinalBusyRef.current = true;

    cloudAutosaveRef.current?.cancelPending();

    setIsLoanProcessing(true);

    try {

      if (!cloudExplicitSaveRef.current) {

        cloudExplicitSaveRef.current =
          createCloudLoanExplicitSave(
            createAuthenticatedLoanDraftController()
          );
      }

      const draftCoordinator =
        cloudExplicitSaveRef.current;

      if (!cloudFinalApprovalRef.current) {

        const transport =
          createVerifiedLoanDraftTransport();

        cloudFinalApprovalRef.current =
          createCloudLoanFinalApproval({

            getScope:
              getPaisaruleVerifiedNumberingScope,

            isCurrent: () =>

              scopeIsCurrent() &&
              cloudExplicitSaveRef.current ===
                draftCoordinator,

            createRequestId: () =>

              globalThis.crypto.randomUUID(),

            saveDraft: async payload => {

              if (!scopeIsCurrent()) {
                return false;
              }

              const saved =
                await draftCoordinator.save(6,payload);

              if (!saved) {

                markCloudSaveRecoveryRequired(
                  draftCoordinator
                );

                return false;
              }

              if (!scopeIsCurrent()) {
                return false;
              }

              const latest =
                latestCloudWorkspaceRef.current;

              return latest.step === 6 &&
                sameLoanDraftPayload(
                  latest.build(),
                  payload
                );
            },

            snapshot: () =>
              draftCoordinator.snapshot(),

            commit: input =>
              transport.commit(input)
          });
      }

      const coordinator =
        cloudFinalApprovalRef.current;

      const before =
        coordinator.snapshot();

      if (before.completed) {

        await finoraWarning(
          "This Loan has already been created."
        );

        return;
      }

      const result =


      (
        before.recoveryRequired
          ? (() => {
              throw Error(
                "READ_ONLY_FINAL_CONFIRMATION_REQUIRED"
              );
            })()
          : await coordinator.approve(
              buildCurrentCloudLoanDraftPayload()
            )
      )

;

      if (
        !scopeIsCurrent() ||
        cloudFinalApprovalRef.current !== coordinator
      ) {
        return;
      }
      setCloudFinalRecoveryRequired(false);

      // Only a confirmed server COMMIT can enter here.

      suppressLoanWorkspaceAutosaveRef.current = true;

      suppressNextDraftAutosaveRef.current = true;

      cloudAutosaveRef.current?.cancelPending();

      setLoanApproved(true);

      setDisbursementDraftStatus("Completed");

      setLoanNumberPreview(result.loanNumber);

      setIsLoanProcessing(false);

      const confirmation = finoraSuccess(

        "Loan Created Successfully\n\n" +
        "Loan Number: " + result.loanNumber +
        "\n\nDocuments Saved: " + String(result.loan.documentCount),

        { heading: "Loan Created Successfully" }
      );

      await confirmation;

      if (
        !scopeIsCurrent() ||
        cloudFinalApprovalRef.current !== coordinator
      ) {
        return;
      }

      resetLoanWorkspace();

      window.dispatchEvent(
        new CustomEvent(
          "FINORA_V2_LOAN_WORKFLOW_COMPLETED"
        )
      );

    } catch {

      if (!scopeIsCurrent()) {
        return;
      }

      setIsLoanProcessing(false);

      const finalState =
        cloudFinalApprovalRef.current?.snapshot();

      if (finalState?.recoveryRequired) {

        setCloudFinalRecoveryRequired(true);

        await finoraError(

          "Final Loan confirmation could not be verified. " +
          "Do not create another Loan or change this draft. " +
          "Press Approve Loan again to verify the existing request."
        );

      } else {

        await finoraError(

          "Cloud Loan approval could not be confirmed. " +
          "Verify the current draft and its synchronization status."
        );
      }

    } finally {

      if (
        cloudWriteGenerationRef.current === generation
      ) {

        cloudFinalBusyRef.current = false;

        setIsLoanProcessing(false);
      }
    }
  }

  async function executeApproveLoan(): Promise<void> {

    if (requiresCloudLoanWorkspace()) {

      await executeCloudFinalApproval();

      return;
    }
    /* ========================================================
       ERP BUSINESS DATE SAFETY

       Loan creation must fail closed when the authenticated
       session does not contain a valid Login Business Date.

       No duplicate check, Wallet operation, number reservation
       or Loan persistence may begin without this date.
    ======================================================== */

    if (!activeBusinessDate) {
      await finoraWarning(
        "A valid FINORA Login Date is required. Please logout and login again.",
      );

      return;
    }
    const currentLocalBusinessDate =
      getTrustedLoanToday();

    if (
      !isPermittedLoanDate(
        loanBusinessDate,
        currentLocalBusinessDate
      )
    ) {
      await finoraWarning(
        "Loan Date cannot be later than today.",
      );

      return;
    }

    if (loanApproved) {
      await finoraWarning("Loan already created");

      return;
    }

    if (
      transactionStatus.trim().toLowerCase() !==
        "completed"
    ) {
      await finoraWarning(
        "Transaction Status must be Completed before creating the Loan.",
      );

      return;
    }

    const normalizedRepaymentTypeValue = syncedRepaymentType;

    const normalizedLoanTypeValue = normalizeLoanType(repaymentType);

    if (!normalizedLoanTypeValue) {
      await finoraWarning("Please select a valid Loan Type");

      return;
    }

    if (!normalizedRepaymentTypeValue) {
      await finoraWarning("Please select Duration Unit in Step 1");

      return;
    }

    if (!activeCustomerId) {
      await finoraWarning("Please select a customer before approving the loan.");

      return;
    }

    const loanTitle = getLoanTypeLabel(normalizedLoanTypeValue);


    // Subscription-only: Loan Save has no Wallet preflight.

    setIsLoanProcessing(true);

    /* ========================================================
       CREATE STABLE LOAN ID
    ======================================================== */

    const loanId = crypto.randomUUID();

    /* ========================================================
       PREPARE DOCUMENT EVIDENCE
    ======================================================== */

    let persistedDocuments: DocumentsStudioItem[] = [];

    try {
      persistedDocuments = await prepareLoanDocuments(
        documents,

        activeCustomerId,

        loanId,
      );
    } catch (error) {
      console.error("FINORA LOAN DOCUMENT PREPARATION ERROR:", error);

      await finoraError("Unable to prepare loan documents. Please try again.");

      return;
    }

    /* ========================================================
       RESERVE AUTHORITATIVE LOAN NUMBER

       IMPORTANT:

       - Reservation permanently consumes the per-Customer
         Loan sequence.
       - It occurs only after document preparation succeeds.
       - A downstream Loan persistence failure may create a
         numbering gap.
       - Reserved Loan numbers are never rolled back or reused.
    ======================================================== */

    /* ========================================================
       COMMERCIAL WRITE AUTHORIZATION

       DISBURSE_LOAN must be authorized before the permanent
       per-Customer Loan sequence is consumed.

       Historical Loan numbering compatibility remains outside
       this commercial workflow boundary.
    ======================================================== */

    const commercialWriteDecision =
      await authorizeFinoraCommercialWrite(
        "DISBURSE_LOAN",
      );

    if (!commercialWriteDecision.allowed) {
      console.warn(
        "FINORA DISBURSE LOAN WRITE DENIED:",
        commercialWriteDecision.reason,
      );

      await finoraError(
        commercialWriteDecision.reason,
      );

      return;
    }

    const loanNumberResult =
      await reserveNextLoanNumber(
        activeCustomerId,
      );

    if (
      !loanNumberResult.success ||
      !loanNumberResult.data
    ) {
      console.error(
        "FINORA LOAN NUMBER RESERVATION ERROR:",
        loanNumberResult.error,
      );

      await finoraError(
        loanNumberResult.error ??
          "Unable to reserve the Loan Number. Please try again.",
      );

      return;
    }

    const authoritativeLoanNumber =
      loanNumberResult.data.loanNumber;

    // PAISARULE_C133_R8_PREVIEW_FINAL_MATCH
    // The displayed preview and the final reserved number
    // must refer to exactly the same Customer and sequence.
    // FIN and PAISA prefixes are presentation aliases only.
    const normalizeLoanNumberForMatch = (value: string): string =>
      String(value ?? "")
        .trim()
        .toUpperCase()
        .replace(/^FIN-LOAN-/, "PAISA-LOAN-");

    const expectedPreviewLoanNumber =
      normalizeLoanNumberForMatch(loanNumberPreview);

    const actualReservedLoanNumber =
      normalizeLoanNumberForMatch(authoritativeLoanNumber);

    if (
      !expectedPreviewLoanNumber ||
      !actualReservedLoanNumber ||
      expectedPreviewLoanNumber !== actualReservedLoanNumber
    ) {
      console.error(
        "PAISARULE LOAN NUMBER PREVIEW/RESERVATION MISMATCH",
        {
          expectedPreviewLoanNumber,
          actualReservedLoanNumber,
        },
      );

      await finoraError(
        "Loan Number changed during approval. " +
        "No Loan was created. Please restart Loan entry " +
        "and verify the latest Loan Number.",
      );

      return;
    }

    /* ========================================================
       BUILD LOAN
    ======================================================== */

    const loan = buildLoan({
      id: loanId,

      loanNumber:
        authoritativeLoanNumber,

      title: loanTitle,

      amount: principal,

      outstanding: collectibleOutstanding,

      interest: interestRate,
      interestType: emiCalculation,

      processingFee: parseNumericValue(processingFee),

      lateFee: parseNumericValue(lateFee),

      loanDate: loanDate.toISOString(),

      dueDate: maturityDate ? maturityDate.toISOString() : "",

      guarantor: guarantorName,

      customerId: activeCustomerId,

      customerName: activeCustomerName,

      phoneNumber: activeCustomerPhone,

      loanType: normalizedLoanTypeValue,

      repaymentType: normalizedRepaymentTypeValue,

      duration: durationValue,

      durationType,

      advanceDeduction: parseNumericValue(advanceDeduction),

      netDisbursement,

      purpose,

      remarks,

      schedule,
    });

    /* ========================================================
       ATTACH EXTENDED LOAN METADATA
    ======================================================== */

    // PAISARULE_C125_R139_R2
    // Explicit union type prevents TypeScript string widening.
    let persistedPaymentMode:
      | "cash"
      | "cheque"
      | "bank"
      | "upi"
      | undefined;

    switch (paymentMode) {
      case "cash":
        persistedPaymentMode = "cash";
        break;
      case "cheque":
        persistedPaymentMode = "cheque";
        break;
      case "bank":
        persistedPaymentMode = "bank";
        break;
      case "upi":
        persistedPaymentMode = "upi";
        break;
      default:
        persistedPaymentMode = undefined;
        break;
    }
    const loanWithDocuments = {
      ...loan,

      paymentMode: persistedPaymentMode,

      // ------------------------------------------------------
      // ENTRY MODE
      //
      // Existing consumers can ignore these fields.
      // ------------------------------------------------------

      entryMode,

      isGoldLoan,

      goldStepOne: isGoldLoan ? goldStepOne : undefined,

      // ------------------------------------------------------
      // DOCUMENTS
      // ------------------------------------------------------

      documents: persistedDocuments,

      documentCount: persistedDocuments.length,

      documentsCustomerId: activeCustomerId,

      documentsLinkedAt: new Date().toISOString(),

      // ------------------------------------------------------
      // GUARANTOR DETAILS
      // ------------------------------------------------------

      guarantorName,

      guarantorPhone,

      guarantorOccupation,

      guarantorAddress,

      guarantorRelationship,

      // ------------------------------------------------------
      // GUARANTOR VERIFICATION
      // ------------------------------------------------------

      guarantorVerificationStatus,

      guarantorIdentityVerification,
    };

    /* =========================================================
   GOLD CUSTODY PRECONDITION

   Gold Loan must still carry its prepared Step-1 snapshot
   before any Loan record is persisted.
========================================================= */

    if (isGoldLoan && !goldStepOne) {
      await finoraWarning(
        "Gold Loan custody details are unavailable. Return to Gold Step 1 and try again.",
      );

      return;
    }

    /* =========================================================
   CREATE LOAN
========================================================= */

    const createResult = await createLoan(loanWithDocuments);

    if (!createResult.success) {
      console.error("LOAN CREATE ERROR:", createResult.error);

      await finoraError(createResult.error ?? "Unable to create loan.");

      return;
    }

    /* =========================================================
   GOLD PHYSICAL CUSTODY COMMIT

   STANDARD loans skip this block completely.

   GOLD flow:

   Loan persisted
        Ã¢â€ â€œ
   Build physical custody request
        Ã¢â€ â€œ
   Re-load latest Gold Storage state
        Ã¢â€ â€œ
   Re-check Rack capacity
        Ã¢â€ â€œ
   Persist OCCUPIED custody allocation

   If custody fails, the just-created Loan is removed through
   the controlled compensation path before success is shown.
========================================================= */

    if (isGoldLoan && goldStepOne) {
      const session = getSession();

      const allocatedBy = String(session?.username ?? "").trim();

      const persistedLoanId = String(
        createResult.data?.id ?? loan.id ?? loanId,
      ).trim();

      const persistedLoanNumber = String(
        createResult.data?.loanNumber ?? loan.loanNumber ?? "",
      ).trim();

      /* --------------------------------------------------------
     AUTHENTICATED USER IS REQUIRED
  -------------------------------------------------------- */

      if (!allocatedBy) {
        const rollbackResult = await rollbackCreatedLoan(
          persistedLoanId || loanId,
        );

        if (!rollbackResult.success) {
          console.error(
            "CRITICAL GOLD LOAN ROLLBACK ERROR:",
            rollbackResult.error,
          );

          await finoraError(
            "CRITICAL CONSISTENCY ERROR: the Gold Loan was created, but authenticated custody identity was unavailable and automatic Loan rollback failed. Do not create another Gold Loan until this record is reviewed.",
          );

          return;
        }

        await finoraError(
          "Gold Loan was not created because the authenticated custody user could not be resolved.",
        );

        return;
      }

      /* --------------------------------------------------------
     PERSISTED LOAN IDENTITY IS REQUIRED
  -------------------------------------------------------- */

      if (!persistedLoanId || !persistedLoanNumber) {
        const rollbackResult = await rollbackCreatedLoan(
          persistedLoanId || loanId,
        );

        if (!rollbackResult.success) {
          console.error(
            "CRITICAL GOLD LOAN IDENTITY ROLLBACK ERROR:",
            rollbackResult.error,
          );

          await finoraError(
            "CRITICAL CONSISTENCY ERROR: Gold Loan identity was incomplete after persistence and automatic Loan rollback failed.",
          );

          return;
        }

        await finoraError(
          "Gold Loan identity could not be finalized. The incomplete Loan record was rolled back.",
        );

        return;
      }

      /* --------------------------------------------------------
     BUILD AUTHORITATIVE STORAGE REQUEST
  -------------------------------------------------------- */

      const custodyRequest = buildGoldLoanStorageAllocationRequest(
        goldStepOne,

        {
          loanId: persistedLoanId,

          loanNumber: persistedLoanNumber,

          allocatedBy,
        },
      );

      /* --------------------------------------------------------
     ALLOCATE + PERSIST

     allocatePersistedGoldStorage() loads fresh persisted
     settings + allocations before calling allocateGoldStorage,
     therefore Rack capacity is re-checked at save time.
  -------------------------------------------------------- */

      const custodyResult = await allocatePersistedGoldStorage(custodyRequest);

      if (!custodyResult.success) {
        console.error("FINORA GOLD CUSTODY COMMIT ERROR:", custodyResult.error);

        /* ------------------------------------------------------
       COMPENSATE LOAN CREATE

       Custody allocation did not persist, so remove the Loan
       that was created immediately before it.
    ------------------------------------------------------ */

        const rollbackResult = await rollbackCreatedLoan(persistedLoanId);

        if (!rollbackResult.success) {
          console.error(
            "CRITICAL GOLD LOAN ROLLBACK ERROR:",
            rollbackResult.error,
          );

          await finoraError(
            "CRITICAL CONSISTENCY ERROR: the Gold Loan was created but physical custody allocation failed, and automatic Loan rollback also failed. Do not create another Gold Loan until this record is reviewed.",
          );

          return;
        }

        await finoraError(
          custodyResult.error ??
            "Gold physical custody allocation failed. The Loan record was rolled back.",
        );

        return;
      }
    }

    // Subscription-only: Loan created without Wallet debit.
    const finalizedLoanNumber = String(
      createResult.data?.loanNumber ??
      loan.loanNumber ??
      authoritativeLoanNumber,
    ).trim();
    /* ========================================================
       FINALIZE SUCCESSFUL LOAN CREATION
    ======================================================== */

    setDocuments(persistedDocuments);

    setLoanApproved(true);

    await refreshLoanStatistics();

      /* ========================================================
         PREMIUM SUCCESS CONFIRMATION

         Publish the success dialog before closing Loan Studio.

         FinoraDialogHost belongs to the App root and therefore
         remains visible over Loans Office during navigation.

         Failed Loan creation never reaches this cleanup block.
      ======================================================== */

      const loanSuccessMessage =
        persistedDocuments.length > 0
          ? `Loan Created Successfully with ${persistedDocuments.length} document${
              persistedDocuments.length === 1 ? "" : "s"
            }`
          : "Loan Created Successfully";

      const confirmation = finoraSuccess(
        `${loanSuccessMessage}

Loan Number: ${finalizedLoanNumber}`,
        { heading: "Loan Created Successfully" },
      );
      /* ========================================================
         TERMINAL LOAN WORKSPACE CLEANUP
      ======================================================== */

      suppressLoanWorkspaceAutosaveRef.current =
        true;

      suppressNextDraftAutosaveRef.current =
        true;

      resetLoanWorkspace();

      void clearLoanDocumentDrafts(
        draftMode,
      ).catch((error) => {
        console.error(
          "PAISARULE LOAN DOCUMENT DRAFT CLEANUP ERROR:",
          error,
        );
      });

      clearLoanWorkspaceDraft(
        draftMode,
      );

      /*
       * Terminal cleanup is already committed above.
       *
       * Keep the success confirmation visible until the Owner
       * acknowledges the completed Loan.
       *
       * Only after OK do we leave Loan Studio, so the post-success
       * destination is deterministically Loans Office and the
       * completed Step 6 cannot remain actionable.
       */
      await confirmation;

      window.dispatchEvent(
        new CustomEvent(
          "FINORA_V2_LOAN_WORKFLOW_COMPLETED",
        ),
      );
  }


  /* ==========================================================
     APPROVE / CREATE LOAN â€” GLOBAL PROCESSING WRAPPER
  ========================================================== */

  async function handleApproveLoan(): Promise<void> {

    if (requiresCloudLoanWorkspace()) {

      if (cloudFinalBusyRef.current) {
        return;
      }

      if (
        !cloudFinalApprovalRef.current?.snapshot()
          .recoveryRequired &&
        transactionStatus.trim().toLowerCase() !==
          "completed"
      ) {

        await finoraWarning(
          "Transaction Status must be Completed before creating the Loan."
        );

        return;
      }

      await executeCloudFinalApproval();

      return;
    }
    /*
     * Validation failures must not enter the global
     * Creating Loan processing state.
     */
    if (
      transactionStatus.trim().toLowerCase() !==
        "completed"
    ) {
      await finoraWarning(
        "Transaction Status must be Completed before creating the Loan.",
      );

      return;
    }


    try {
      await executeApproveLoan();
    } finally {
      setIsLoanProcessing(false);
    }
  }

  /* ==========================================================
     RESET COMPLETED LOAN WORKSPACE

     Reset deliberately returns to Step 1 and clears principal.

     This preserves existing post-success Loan Studio behaviour.

     We do NOT repeatedly force Gold initialStep / principal
     after mount.
  ========================================================== */

  function resetLoanWorkspace(): void {
    setStep(1);

    setSelectedCustomer(undefined);

    setDocuments([]);

    setLoanAmount("");

    setInterest("");

    setProcessingFee("");

    setAdvanceDeduction("");

    setPenaltyType("Fixed Amount");

    setPenaltyValue("");

    setLateFee("");

    setEMICalculation("interestOnly");

    setFirstInstallmentDate("");

    setRepaymentType("MONTHLY");

    setDuration("");

    setDurationType("months");

    setGuarantorName("");

    setGuarantorPhone("");

    setGuarantorOccupation("");

    setGuarantorAddress("");

    setGuarantorRelationship("");

    // --------------------------------------------------------
    // GUARANTOR VERIFICATION DEFAULTS
    // --------------------------------------------------------

    setGuarantorVerificationStatus("pending");

    setGuarantorIdentityVerification("aadhaar");

    setPurpose("");

    setRemarks("");

    setLoanApproved(false);


    setPaymentMode("cash");

    setTransactionStatus("pending");

    setDisbursementSavedAt("Not Saved");

    setDisbursementDraftStatus("Draft");

    setDisbursementReceiptNumber(`DIS-${Date.now()}`);
  }

  /* ==========================================================
     RETURN API
  ========================================================== */

  return {
    goldCloudPersistence,
    buildCurrentGoldFinancialFields,
    persistGoldStudioFinancialFields,
    confirmGoldFinancialTransition,
    goldRecoveryHydrated,
    goldHydrationState,
    /* ========================================================
       LAUNCH CONTEXT
    ======================================================== */

    entryMode,

    isGoldLoan,

    initialStep: resolvedInitialStep,

    initialLoanAmount,

    goldStepOne,

    onGoldStepOneDetails,

    /* ========================================================
       EXISTING CUSTOMER CONTEXT
    ======================================================== */

    customerName,
    customerId,
    phoneNumber,

    customers,

    selectedCustomer: effectiveSelectedCustomer,
    setSelectedCustomer,
    selectedCustomerPhoto,

    documents,
    setDocuments: (items: DocumentsStudioItem[]) => { void uploadCloudDocumentSelection(items); },

    loanCustomerOptions,

    activeCustomerId,
    activeCustomerName,
    activeCustomerPhone,

    loanNumberPreview: cloudStatisticsEnabled
      ? (
          cloudStatisticsKey &&
          cloudStatisticsResult?.key === cloudStatisticsKey &&
          cloudStatisticsResult.state === "READY"
            ? cloudStatisticsResult.nextLoanNumber ?? ""
            : ""
        )
      : loanNumberPreview,

    step,
    setStep,

    loanAmount,
    setLoanAmount,

    interest,
    setInterest,

    processingFee,
    setProcessingFee,

    advanceDeduction,
    setAdvanceDeduction,

    penaltyType,
    setPenaltyType,

    penaltyValue,
    setPenaltyValue,

    lateFee,
    setLateFee,

    emiCalculation,
    setEMICalculation,

    firstInstallmentDate,
    setFirstInstallmentDate,

    repaymentType,
    setRepaymentType,

    duration,
    setDuration,

    durationType,
    setDurationType,

    guarantorName,
    setGuarantorName,

    guarantorPhone,
    setGuarantorPhone,

    guarantorOccupation,
    setGuarantorOccupation,

    guarantorAddress,
    setGuarantorAddress,

    guarantorRelationship,
    setGuarantorRelationship,

    guarantorVerificationStatus,
    setGuarantorVerificationStatus,

    guarantorIdentityVerification,
    setGuarantorIdentityVerification,

    purpose,
    setPurpose,

    remarks,
    setRemarks,

    loanApproved,
    setLoanApproved,

    loanStatus,

    disbursementDate,

    paymentMode,
    setPaymentMode,

    transactionStatus,
    setTransactionStatus,

    disbursementSavedAt,
    setDisbursementSavedAt,

    disbursementDraftStatus,
    setDisbursementDraftStatus,

    disbursementReceiptNumber,
    setDisbursementReceiptNumber,

    loanStatistics:
      cloudStatisticsEnabled &&
      cloudStatisticsResult?.key === cloudStatisticsKey &&
      cloudStatisticsResult.state === "READY"
        ? cloudStatisticsResult.values
        : cloudStatisticsEnabled
          ? {
              totalLoans: 0,
              activeLoans: 0,
              totalDisbursed: 0
            }
          : loanStatistics,

    cloudStatisticsStatus,
    refreshLoanStatistics,

    principal,

    interestRate,

    durationValue,

    syncedRepaymentType,

    normalizedRepaymentType,

    totalInstallments,

    loanDate,

    loanBusinessDate,
    handleLoanBusinessDateChange,
    cloudLoanDateMode,
    trustedLoanToday,

    scheduleStartDate,

    maturityDate,

    schedule,

    flatTotalInterest,

    flatTotalPayable,

    totalInterest,

    totalPayable,

    scheduleCollectionTotal,

    collectibleOutstanding,

    installmentAmount,

    netDisbursement,

    normalizedLoanType,

    loanTypeLabel,

    reviewData,

    applyConfirmedCloudLoanDraft,

    cloudRecoveryEnabled,
    cloudRecoveryReady,
    cloudRecoveryState,
    cloudAutosaveStatus,
    cloudDocumentUploadProgress,
    cloudDocumentUploadName,
    cloudDocumentUploadItemId,
    cloudDocumentUploadFailed: canRetryCloudDocumentUpload(),
    retryCloudDocumentUpload,
    cloudAutosaveDocumentsPending: documentUploadBusy || documents.some(item => !isVerifiedCloudDocument(item)),
    cloudRecoveryCanResume,
    cloudRecoveryDraftId,
    cloudRecoveryDraftIdsF8,
    selectCloudRecoveryDraftF8,
    startNewCloudLoanApplicationF8,
    discoverCloudLoanDraft,
    resumeCloudLoanDraft,
    reconcileCloudLoanDraft,

    handleSaveDraft,

    handleRejectLoan,

    handleApproveLoan,
    checkCloudFinalConfirmation,

    isLoanProcessing,

    cloudFinalRecoveryRequired,

    cloudFinalEditingLocked:
      cloudFinalRecoveryRequired ||
      Boolean(
        cloudFinalApprovalRef.current?.snapshot().completed
      ) ||
      (
        requiresCloudLoanWorkspace() &&
        isLoanProcessing
      ),

    resetLoanWorkspace,
  };
}




function formatPaisaruleServerTimestamp(
    value: unknown
): string {

    if (
        typeof value !== "string" ||
        !/(?:Z|[+-][0-9]{2}:?[0-9]{2})$/i.test(value)
    ) {
        return "Not available";
    }

    const date = new Date(value);

    if (!Number.isFinite(date.getTime())) {
        return "Not available";
    }

    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        calendar: "gregory",
        numberingSystem: "latn",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h12"
    }).formatToParts(date);

    const get = (type: string) =>
        parts.find(part => part.type === type)?.value ?? "";

    const day = get("day");
    const month = get("month");
    const year = get("year");
    const hour = get("hour").padStart(2,"0");
    const minute = get("minute");
    const period = get("dayPeriod").toUpperCase();
    const weekday = get("weekday").toUpperCase();

    return (
        day + "-" + month + "-" + year +
        " : " + hour + ":" + minute + " " + period +
        " : " + weekday
    );
}

function verifiedStandardDraftIdsF8(
  drafts: readonly Readonly<{
    draftId: string;
    mode: string;
  }>[],
): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();

  for (const draft of drafts) {
    if (
      !draft ||
      draft.mode !== "STANDARD" ||
      typeof draft.draftId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(draft.draftId) ||
      seen.has(draft.draftId.toLowerCase())
    ) {
      throw Error("INVALID_STANDARD_DRAFT_SELECTION");
    }

    seen.add(draft.draftId.toLowerCase());
    ids.push(draft.draftId);
  }

  return ids;
}
