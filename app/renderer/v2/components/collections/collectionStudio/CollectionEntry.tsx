import { createVerifiedCollectionTransport } from "../../../storage/adapters/paisaruleCloudCollectionTransport.D521";
import { getPaisaruleVerifiedNumberingScope } from "../../../services/business/businessContextService";
// ============================================================
// FINORA ENTERPRISE OS™
//
// COLLECTION STUDIO™
//
// COLLECTION ENTRY — STEP 4
//
// RESPONSIBILITY
//
// - Render premium EMI Collection workspace
// - Render premium Manual Collection workspace
// - Provide middle presentation slot for System Generated
// - Switch between EMI and Manual Collection
// - Load the selected Loan's persisted EMI schedule
// - Allow eligible EMI selection
// - Allow Select All EMI selection
// - Display authoritative remaining loan / EMI balance
// - Display selected EMI amount
// - Allow manual collection amount editing
// - Allow manual principal editing
// - Allow discount editing
// - Write Step 4 changes directly to the Collection Controller
// - Reset local collection-entry presentation after save
//
// IMPORTANT
//
// - Business logic remains unchanged
// - Persistence flow remains unchanged
// - No financial calculations moved
// - System Generated remains its own component
// - middleSlot is presentation composition only
// - No hardcoded EMI schedule
// - No dummy schedule
// - No schedule generation here
// - No repository access
// - LoanService remains the Loan boundary
// - Controller remains the collection-state source of truth
// - No local theme system
// - No local responsive system
// - Geometry belongs to dedicated styles
//
// PREMIUM WORKSPACE CONTRACT
//
// LEFT
//   EMI COLLECTION
//
// CENTER
//   SYSTEM GENERATED
//
// RIGHT
//   MANUAL COLLECTION
//
// VERSION : 2.7
// STATUS  : Production
// ============================================================

// ============================================================
// IMPORTS
// ============================================================


import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { ReactNode } from "react";

import { CalendarCheck2, HandCoins } from "lucide-react";

import { collectionEntryStyles } from "./CollectionEntry.styles";

import { useCollectionController } from "../controller";

import { readAccountsCloudLoans as fetchLoans } from "../../../services/accounts/accountsCloudLoanReader";
import { formatCurrency } from "../../../utils/currency/formatCurrency";

import TextInput from "../../common/form/TextInput";

import { useResponsive } from "../../../utils/responsive";

import {
  createCollectionEntryModeWorkspaceStyle,
  createCollectionEntryEmiCardStyle,
  createCollectionEntryMiddleSlotStyle,
  createCollectionEntryManualCardStyle,
  createCollectionEntryManualInputGridStyle,
  createCollectionEntryValueGridStyle,
} from "../../../utils/responsive/collections/collectionStudio.layout";

// ============================================================
// TYPES
// ============================================================

interface EmiRecord {
  installmentNumber: number;

  dueDate: string;

  installmentAmount: number;

  status: string;

  paidAmount?: number;
  waivedAmount?: number;

  penaltyAmount?: number;
  penaltyPaidAmount?: number;
  penaltyWaivedAmount?: number;
  receiptNumber?: string;

  paidDate?: string;
}

// ============================================================
// PROPS
// ============================================================
//
// Presentation-only composition slot.
//
// CollectionStudioPage owns the System Generated component and
// injects it here so the final workspace can render:
//
// EMI | SYSTEM GENERATED | MANUAL
//
// No financial or persistence responsibility is transferred.
// ============================================================

interface CollectionEntryProps {
  maturityRequired: boolean;
  middleSlot?: ReactNode;
  onRefreshReadyChange?: (key: string, ready: boolean) => void;
}

// ============================================================
// HELPERS
// ============================================================

// ------------------------------------------------------------
// SAFE NUMBER
// ------------------------------------------------------------

function safeNumber(value: unknown): number {
  const parsed = Number(value ?? 0);

  if (!Number.isFinite(parsed)) {
    return 0;
  }

  return Math.max(0, parsed);
}

// ============================================================
// COLLECTION BUSINESS DATE
// ============================================================



// OVERDUE CHECK
// ============================================================

function isOverdueInstallment(
  dueDate: string,
  businessDate: string,
): boolean {
  const normalizedDueDate =
    String(dueDate ?? "").trim().slice(0, 10);

  const normalizedBusinessDate =
    String(businessDate ?? "").trim().slice(0, 10);

  if (
    !normalizedDueDate ||
    !normalizedBusinessDate
  ) {
    return false;
  }

  const dueTime =
    new Date(
      normalizedDueDate + "T00:00:00",
    ).getTime();

  const businessTime =
    new Date(
      normalizedBusinessDate + "T00:00:00",
    ).getTime();

  if (
    Number.isNaN(dueTime) ||
    Number.isNaN(businessTime)
  ) {
    return false;
  }

  return dueTime < businessTime;
}


// ------------------------------------------------------------
// AUTHORITATIVE NUMBER CHECK
// ------------------------------------------------------------

function hasAuthoritativeNumber(value: unknown): boolean {
  if (value === null || value === undefined || value === "") {
    return false;
  }

  const parsed = Number(value);

  return Number.isFinite(parsed) && parsed >= 0;
}

// ------------------------------------------------------------
// CURRENCY
// ------------------------------------------------------------

function currency(value: number): string {
  const safeValue = Math.round(safeNumber(value));

  return `₹ ${formatCurrency(safeValue)}`;
}

// ------------------------------------------------------------
// DATE
// ------------------------------------------------------------

function formatEmiDate(value: string): string {
  if (!value) {
    return "--";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  const day = String(date.getDate()).padStart(2, "0");

  const month = date.toLocaleDateString("en-IN", {
    month: "short",
  });

  const year = date.getFullYear();

  return `${day} ${month} ${year}`;
}

// ------------------------------------------------------------
// STATUS
// ------------------------------------------------------------

function normalizeStatus(status: string): string {
  return String(status ?? "")
    .trim()
    .toLowerCase();
}

// ------------------------------------------------------------
// LOCKED STATUS
// ------------------------------------------------------------

function isLockedStatus(status: string): boolean {
  const normalized = normalizeStatus(status);

  return (
    normalized === "paid" ||
    normalized === "preclosed" ||
    normalized === "overdue paid"
  );
}

// ------------------------------------------------------------
// DISPLAY STATUS
// ------------------------------------------------------------

function getStatusLabel(status: string): string {
  const value = String(status ?? "").trim();

  return value ? value.toUpperCase() : "PENDING";
}

// ------------------------------------------------------------
// REMAINING EMI AMOUNT
// ------------------------------------------------------------

function getRemainingPenalty(installment: EmiRecord): number {
  if (isLockedStatus(installment.status)) {
    return 0;
  }

  return Math.max(
    0,
    Math.round((
      safeNumber(installment.penaltyAmount) -
      safeNumber(installment.penaltyPaidAmount) -
      safeNumber(installment.penaltyWaivedAmount)
    ) * 100) / 100,
  );
}

function getRemainingContractualEmi(
  installment: EmiRecord
): number {
  if (isLockedStatus(installment.status)) {
    return 0;
  }

  return Math.max(
    0,
    Math.round((
      safeNumber(installment.installmentAmount) -
      safeNumber(installment.paidAmount) -
      safeNumber(installment.waivedAmount)
    ) * 100) / 100,
  );
}

function getRemainingEmiAmount(installment: EmiRecord): number {
  return Math.round((
    getRemainingContractualEmi(installment) +
    getRemainingPenalty(installment)
  ) * 100) / 100;
}

// PAISARULE_R199B_R88_PAYABLE_DISPLAY
function getPayableEmiDisplay(installment: EmiRecord): string {
  if (isLockedStatus(installment.status)) {
    const settledPenalty =
      safeNumber(installment.penaltyPaidAmount);

    return currency(installment.installmentAmount) +
      (settledPenalty > 0
        ? " + " + currency(settledPenalty)
        : "");
  }

  const remaining = getRemainingContractualEmi(installment);
  const penalty = getRemainingPenalty(installment);

  return currency(remaining) +
    (penalty > 0 ? " + " + currency(penalty) : "");
}

// ------------------------------------------------------------
// SANITIZE MANUAL MONEY INPUT
// ------------------------------------------------------------

function sanitizeMoneyInput(rawValue: string): string {
  let sanitized = rawValue.replace(/[^0-9.]/g, "");

  const firstDecimalIndex = sanitized.indexOf(".");

  if (firstDecimalIndex >= 0) {
    const integerPart = sanitized.slice(0, firstDecimalIndex);

    const decimalPart = sanitized
      .slice(firstDecimalIndex + 1)
      .replace(/\./g, "")
      .slice(0, 2);

    sanitized = `${integerPart}.${decimalPart}`;
  }

  return sanitized;
}

// ============================================================
// COMPONENT
// ============================================================

export default function CollectionEntry({
  middleSlot,
  onRefreshReadyChange,
  maturityRequired
}: CollectionEntryProps) {
  const { reviewData, updateField } = useCollectionController();

  // ==========================================================
  // FINORA RESPONSIVE ENGINE
  // ==========================================================

  const { viewport, tokens } = useResponsive();

  const responsiveModeWorkspaceStyle = {
    ...collectionEntryStyles.modeWorkspace,

    ...createCollectionEntryModeWorkspaceStyle(tokens, viewport),
  };

  const responsiveMiddleSlotStyle = {
    ...collectionEntryStyles.middleSlot,

    ...createCollectionEntryMiddleSlotStyle(viewport),
  };

  const responsiveManualInputGridStyle = {
    ...collectionEntryStyles.manualInputGrid,

    ...createCollectionEntryManualInputGridStyle(tokens, viewport),
  };

  const responsiveValueGridStyle = {
    ...collectionEntryStyles.valueGrid,

    ...createCollectionEntryValueGridStyle(tokens, viewport),
  };

  // ==========================================================
  // STABLE CONTROLLER WRITER
  // ==========================================================

  const updateFieldRef = useRef(updateField);

  updateFieldRef.current = updateField;

  // PAISARULE_C129_R10_REFRESH_READY
  const refreshReadyCallbackRef = useRef(onRefreshReadyChange);
  refreshReadyCallbackRef.current = onRefreshReadyChange;

  // ==========================================================
  // CONTROLLER VALUES
  // ==========================================================

  const paymentAmount = safeNumber(reviewData.paymentAmount);

  const discountAmount = safeNumber(reviewData.discountAmount);

  const manualPrincipal = safeNumber(reviewData.advanceAdjustment);

  const loanId = String(reviewData.loanId ?? "");

  // ==========================================================
  // COLLECTION MODE
  // ==========================================================

  const [collectionMode, setCollectionMode] = useState<"emi" | "manual">("emi");

  const isManual = collectionMode === "manual";

  const [discountLimitWarning, setDiscountLimitWarning] = useState(false);

  // PAISARULE_R199B_R85_DATE_WARNING_RESET
  useEffect(() => {
    setDiscountLimitWarning(false);
  }, [reviewData.receiptDate]);
  // PAISARULE_C137_R89_DISCOUNT_FOCUS
  const [discountInputFocused, setDiscountInputFocused] = useState(false);

  // PAISARULE_C132_R57_QUOTE_RECEIVER
  // UI-only quote: never grants financial Save authorization.
  // PAISARULE_C137_R10_AMOUNT_WORDS
  // Read-only presentation of the same collection cash amount.
  function collectionAmountInWords(value: number): string {
    if (
      !Number.isFinite(value) ||
      value < 0 ||
      !Number.isSafeInteger(Math.round(value * 100))
    ) {
      return "Amount unavailable";
    }

    const totalPaise = Math.round(value * 100);
    const rupees = Math.floor(totalPaise / 100);
    const paise = totalPaise % 100;

    const ones = [
      "Zero", "One", "Two", "Three", "Four",
      "Five", "Six", "Seven", "Eight", "Nine",
      "Ten", "Eleven", "Twelve", "Thirteen",
      "Fourteen", "Fifteen", "Sixteen",
      "Seventeen", "Eighteen", "Nineteen",
    ];

    const tens = [
      "", "", "Twenty", "Thirty", "Forty",
      "Fifty", "Sixty", "Seventy", "Eighty",
      "Ninety",
    ];

    function belowThousand(n: number): string {
      if (n < 20) {
        return ones[n];
      }

      if (n < 100) {
        return (
          tens[Math.floor(n / 10)] +
          (n % 10 ? " " + ones[n % 10] : "")
        );
      }

      return (
        ones[Math.floor(n / 100)] +
        " Hundred" +
        (n % 100 ? " " + belowThousand(n % 100) : "")
      );
    }

    function spellInteger(n: number): string {
      if (n < 1000) {
        return belowThousand(n);
      }

      const groups: Array<[number, string]> = [
        [10000000, "Crore"],
        [100000, "Lakh"],
        [1000, "Thousand"],
      ];

      for (const [unit, label] of groups) {
        if (n >= unit) {
          const quotient = Math.floor(n / unit);
          const remainder = n % unit;

          return (
            spellInteger(quotient) +
            " " + label +
            (remainder ? " " + spellInteger(remainder) : "")
          );
        }
      }

      return belowThousand(n);
    }

    const rupeeWords = spellInteger(rupees) + " Rupees";

    if (paise === 0) {
      return rupeeWords + " Only";
    }

    return (
      rupeeWords +
      " and " +
      spellInteger(paise) +
      " Paise Only"
    );
  }
  // PAISARULE_C137_R26_PRECLOSE_PREVIEW
  // UI preview only. No settlement or save authorization.
  const [precloseStage, setPrecloseStage] =
    useState<"off" | "pending" | "confirmed">("off");

  const [precloseDialogOpen, setPrecloseDialogOpen] =
    useState(false);

  const [precloseReason, setPrecloseReason] = useState("");
  // PAISARULE_C137_R38_AUTOFILL
  // UI values only; not an authorization to save Preclosure.
  const preclosePreviousValuesRef = useRef<{
    loanId: string;
    receiptDate: string;
    paymentAmount: number;
    discountAmount: number;
    advanceAdjustment: number;
  } | null>(null);

  const [precloseAcknowledged, setPrecloseAcknowledged] =
    useState(false);

  // PAISARULE_C137_R31_R2_STATE
  useEffect(() => {
    setPrecloseStage("off");
    setPrecloseDialogOpen(false);
    setPrecloseAcknowledged(false);
    setPrecloseReason("");

    window.dispatchEvent(
      new CustomEvent("PAISARULE_PRECLOSE_REMARKS", {
        detail: { stage: "off" },
      }),
    );
  }, [loanId, reviewData.receiptDate]);

  // PAISARULE_C137_R35_R2_THEME
  // Read active theme from the existing Preclose field.
  function resolvePreclosePopupTheme() {
    const amountField = document.getElementById(
      "paisarule-preclose-loan-amount",
    );

    const remarksField = document.getElementById(
      "finora-payment-remarks",
    );

    const amountStyle = amountField
      ? window.getComputedStyle(amountField)
      : null;

    const remarksStyle = remarksField
      ? window.getComputedStyle(remarksField)
      : null;

    const surface =
      amountStyle?.backgroundColor ?? "rgb(20, 20, 20)";

    const text =
      amountStyle?.color ?? "#FFFFFF";

    const border =
      amountStyle?.borderColor ?? "#64748B";

    const inputSurface =
      remarksStyle?.backgroundColor ?? surface;

    const font =
      amountStyle?.fontFamily ?? "Arial, sans-serif";

    return {
      surface,
      text,
      border,
      inputSurface,
      font,
    };
  }

  const [precloseQuote, setPrecloseQuote] = useState<{
    loanId:string;
    receiptDate:string;
    amount:number;
    penaltyIncluded:number;
    protectedPrincipal:number;
    futureInterestSaving:number;
    maximumExtraAmount:number;
    maximumDiscount:number;
    revision:string;
    scopeKey:string;
  } | null>(null);

  function currentQuoteScopeKey():string {
    const scope=getPaisaruleVerifiedNumberingScope();

    return scope
      ? JSON.stringify([
          scope.ownerId,
          scope.businessId,
          scope.branchId,
          scope.binding,
          scope.revision
        ])
      : "";
  }

  const quoteScopeKey=currentQuoteScopeKey();

  const [quoteRefresh,setQuoteRefresh]=useState(0);

  useEffect(()=>{
    const refresh=()=>{
      setPrecloseQuote(null);
      setQuoteRefresh(value=>value+1);
    };

    window.addEventListener(
      "FINORA_LOAN_UPDATED",refresh
    );

    window.addEventListener(
      "FINORA_COLLECTION_UPDATED",refresh
    );

    return ()=>{
      window.removeEventListener(
        "FINORA_LOAN_UPDATED",refresh
      );

      window.removeEventListener(
        "FINORA_COLLECTION_UPDATED",refresh
      );
    };
  },[]);

  useEffect(()=>{
    let cancelled=false;

    const controller=new AbortController();

    setPrecloseQuote(null);

    const receiptDate=String(
      reviewData.receiptDate ?? ""
    );

    if(!loanId || !receiptDate || !quoteScopeKey){
      return;
    }

    async function load(){
      try{

        const result=await
          createVerifiedCollectionTransport().quote({

            loanId,
            receiptDate,

            mode:"PRECLOSE",

            selectedEmiNumbers:[],

            discountAmount:0
          },controller.signal);

        if(
          cancelled ||
          currentQuoteScopeKey()!==quoteScopeKey
        ){
          return;
        }

        if(
          result.httpStatus!==200 ||
          result.data.success!==true
        ){
          return;
        }

        const q=result.data.quote as Record<string,unknown>;

        const total=Number(q.totalPayable);

        const maximum=Number(q.maximumDiscount);

        const penalty=Number(q.penaltyAmount);

        const protectedPrincipal=
          Number(q.protectedPrincipal);

        const futureInterestSaving=
          Number(q.futureInterestSaving);

        const maximumExtraAmount=
          Number(q.maximumExtraAmount);

        const amount=Number(q.normalTotalPayable);

        if(
          q.loanId!==loanId ||
          q.receiptDate!==receiptDate ||
          q.outstanding!==reviewData.outstandingBalance ||
          typeof q.revision!=="string" ||
          ![total,maximum,penalty,amount,protectedPrincipal,futureInterestSaving,maximumExtraAmount].every(
            value=>Number.isFinite(value) && value>=0
          ) ||
          amount<Number(q.protectedPrincipal)
        ){
          return;
        }

        setPrecloseQuote({

          loanId,
          receiptDate,

          amount,

          penaltyIncluded:penalty,

          protectedPrincipal,

          futureInterestSaving,

          maximumExtraAmount,

          maximumDiscount:maximum,

          revision:q.revision,

          scopeKey:quoteScopeKey
        });

      }catch{

        if(!cancelled){
          setPrecloseQuote(null);
        }
      }
    }

    void load();

    return ()=>{
      cancelled=true;
      controller.abort();
    };

  },[
    loanId,
    reviewData.receiptDate,
    reviewData.outstandingBalance,
    quoteScopeKey,
    quoteRefresh
  ]);

  const visiblePrecloseAmount =
    precloseQuote?.scopeKey===quoteScopeKey &&
    precloseQuote?.loanId === String(loanId).trim() &&
    precloseQuote?.receiptDate === String(reviewData.receiptDate ?? "").trim()
      ? precloseQuote.amount
      : null;

  const visiblePreclosePenalty =
    precloseQuote?.scopeKey===quoteScopeKey &&
    precloseQuote?.loanId === String(loanId).trim() &&
    precloseQuote?.receiptDate === String(reviewData.receiptDate ?? "").trim()
      ? precloseQuote.penaltyIncluded
      : null;

  // ==========================================================
  // EMI STATE
  // ==========================================================

  const [emiSchedule, setEmiSchedule] = useState<EmiRecord[]>([]);

  const [loading, setLoading] = useState(false);

  const [loadError, setLoadError] = useState("");

  const [selectedEmiNumbers, setSelectedEmiNumbers] = useState<number[]>([]);

  // PAISARULE_C129_R21_BRAND_EMI_PRESERVE
  const brandSelectedEmisRef = useRef(selectedEmiNumbers);
  brandSelectedEmisRef.current = selectedEmiNumbers;

  const brandCollectionModeRef = useRef(collectionMode);
  brandCollectionModeRef.current = collectionMode;

  // ==========================================================
  // EMI DROPDOWN STATE
  // ==========================================================

  const [emiDropdownOpen, setEmiDropdownOpen] = useState(true);

  // FINORA_AP03_R014_EMI_HEADER_WIDTH
  // Header and EMI rows share the same Android scroll width.

  // ==========================================================
  // SELECT ALL CHECKBOX REF
  // ==========================================================

  const selectAllCheckboxRef = useRef<HTMLInputElement | null>(null);

  // ==========================================================
  // LOAD REAL EMI SCHEDULE
  // ==========================================================

  // PAISARULE_C129_R5_LATEST_DATE_GUARD
  // The active Loan/Date is authoritative for UI refresh.
  // Older asynchronous reads must never overwrite new state.
  const scheduleLoadEpochRef = useRef(0);
  const scheduleAuthorityKeyRef = useRef("");

  scheduleAuthorityKeyRef.current =
    loanId + "|" + String(reviewData.receiptDate ?? "");

  const loadSchedule = useCallback(
    async (resetSharedTransactionState = true, preserveBrandSelection = false): Promise<void> => {
      const requestKey =
        loanId + "|" + String(reviewData.receiptDate ?? "");

      // A callback from an obsolete render cannot supersede
      // the active Loan/Date request.
      if (scheduleAuthorityKeyRef.current !== requestKey) {
        return;
      }

      const requestEpoch = ++scheduleLoadEpochRef.current;

      refreshReadyCallbackRef.current?.(requestKey, false);

      const isCurrentRequest = (): boolean =>
        requestEpoch === scheduleLoadEpochRef.current &&
        requestKey === scheduleAuthorityKeyRef.current;

      if (!loanId) {
        setEmiSchedule([]);

        setSelectedEmiNumbers([]);

        setEmiDropdownOpen(false);

        setLoadError("");

        setLoading(false);

        if (resetSharedTransactionState) {
          updateFieldRef.current("selectedEmiNumbers", []);

          updateFieldRef.current("selectedEmiAmount", 0);
        }

        return;
      }

      setLoading(true);

      setLoadError("");

      setEmiDropdownOpen(true);

      try {
        const loans = await fetchLoans();

        if (!isCurrentRequest()) {
          return;
        }

        const selectedLoan = loans.find(
          (loan: { id?: string }) => String(loan.id ?? "") === loanId,
        );

        const selectedLoanLateFee =
          safeNumber(
            (
              selectedLoan as
                | {
                    lateFee?: unknown;
                  }
                | undefined
            )?.lateFee,
          );

        const collectionBusinessDate =
          String(reviewData.receiptDate ?? "");


        const rawSchedule = Array.isArray(
          (
            selectedLoan as
              | {
                  schedule?: unknown;
                }
              | undefined
          )?.schedule,
        )
          ? ((
              selectedLoan as
                | {
                    schedule?: unknown;
                  }
                | undefined
            )?.schedule as EmiRecord[])
          : [];

        const normalizedSchedule = rawSchedule
          .map(
            (installment): EmiRecord => {
              const installmentNumber =
                Number(
                  installment.installmentNumber,
                ) || 0;

              const dueDate =
                String(
                  installment.dueDate ?? "",
                );

              const installmentAmount =
                safeNumber(
                  installment.installmentAmount,
                );

              const paidAmount =
                safeNumber(
                  installment.paidAmount,
                );

              const existingStatus =
                String(
                  installment.status ?? "Pending",
                );

              const existingPenaltyAmount =
                safeNumber(
                  (
                    installment as
                      | {
                          penaltyAmount?: unknown;
                        }
                      | undefined
                  )?.penaltyAmount,
                );

              const normalizedStatus =
                normalizeStatus(
                  existingStatus,
                );

              const finalStatus =
                normalizedStatus === "paid" ||
                normalizedStatus === "overdue paid" ||
                normalizedStatus === "preclosed";

              // PAISARULE_R199B_R88G3A
              // Contractual settlement includes cash and waiver.
              const waivedAmount =
                safeNumber(installment.waivedAmount);

              const contractualSettled =
                installmentAmount > 0 &&
                Math.round(paidAmount * 100) +
                  Math.round(waivedAmount * 100) >=
                  Math.round(installmentAmount * 100);

              // Contractual settlement does not imply that
              // a separately assessed penalty is settled.
              const penaltyEvidenceVerified =
                existingPenaltyAmount === 0 ||
                (
                  typeof installment.penaltyPaidAmount === "number" &&
                  typeof installment.penaltyWaivedAmount === "number" &&
                  Number.isFinite(installment.penaltyPaidAmount) &&
                  Number.isFinite(installment.penaltyWaivedAmount) &&
                  installment.penaltyPaidAmount >= 0 &&
                  installment.penaltyWaivedAmount >= 0 &&
                  Math.round(installment.penaltyPaidAmount * 100) +
                    Math.round(installment.penaltyWaivedAmount * 100) <=
                    Math.round(existingPenaltyAmount * 100)
                );

              const assessedPenaltySettled =
                penaltyEvidenceVerified &&
                (
                  existingPenaltyAmount === 0 ||
                  Math.round(
                    safeNumber(installment.penaltyPaidAmount) * 100
                  ) +
                  Math.round(
                    safeNumber(installment.penaltyWaivedAmount) * 100
                  ) ===
                  Math.round(existingPenaltyAmount * 100)
                );

              const fullyPaid =
                contractualSettled &&
                assessedPenaltySettled;

              const overdue =
                !finalStatus &&
                !fullyPaid &&
                isOverdueInstallment(
                  dueDate,
                  collectionBusinessDate,
                );

              const penaltyAmount =
                overdue &&
                !contractualSettled
                  ? (
                      existingPenaltyAmount > 0
                        ? existingPenaltyAmount
                        : selectedLoanLateFee
                    )
                  : existingPenaltyAmount;

              const status =
                finalStatus
                  ? existingStatus
                  : fullyPaid
                    ? (
                        isOverdueInstallment(
                          dueDate,
                          collectionBusinessDate,
                        )
                          ? "Overdue Paid"
                          : "Paid"
                      )
                    : overdue
                      ? "Overdue"
                      : existingStatus;

              return {
                installmentNumber,

                dueDate,

                installmentAmount,

                status,

                paidAmount,
                waivedAmount,

                penaltyAmount,

                // PAISARULE_C132_R53_OVERDUE_EVIDENCE
                // Assessed, collected and waived are distinct.
                penaltyPaidAmount: safeNumber(
                  installment.penaltyPaidAmount,
                ),

                penaltyWaivedAmount: safeNumber(
                  installment.penaltyWaivedAmount,
                ),

                receiptNumber:
                  String(
                    installment.receiptNumber ?? "",
                  ),

                paidDate:
                  String(
                    installment.paidDate ?? "",
                  ),
              };
            },
          )
          .filter(
            (installment) =>
              installment.installmentNumber > 0,
          );

        if (!isCurrentRequest()) {
          return;
        }

        if (!selectedLoan || normalizedSchedule.length === 0) {
          setEmiSchedule([]);
          setLoadError("Authoritative EMI schedule unavailable.");
          return;
        }

        setEmiSchedule(normalizedSchedule);

        const overduePenaltyTotal = normalizedSchedule.reduce(
          (total, installment) =>
            normalizeStatus(installment.status) === "overdue"
              ? total + getRemainingPenalty(installment)
              : total,
          0,
        );

        if (preserveBrandSelection) {
          // Reconcile the currently selected EMI against latest data.
          // Manual payment fields remain untouched.
          const previousNumbers = brandSelectedEmisRef.current;

          const validNumbers =
            brandCollectionModeRef.current === "emi"
              ? previousNumbers.filter((number) =>
                  normalizedSchedule.some(
                    (item) =>
                      item.installmentNumber === number &&
                      !isLockedStatus(item.status) &&
                      getRemainingEmiAmount(item) > 0,
                  ),
                )
              : [];

          if (brandCollectionModeRef.current === "emi") {
            const refreshedEmiAmount = normalizedSchedule.reduce(
              (total, item) =>
                validNumbers.includes(item.installmentNumber)
                  ? total + getRemainingEmiAmount(item)
                  : total,
              0,
            );

            const refreshedSelectedPenalty = normalizedSchedule.reduce(
              (total, item) =>
                validNumbers.includes(item.installmentNumber) &&
                normalizeStatus(item.status) === "overdue"
                  ? total + getRemainingPenalty(item)
                  : total,
              0,
            );

            setSelectedEmiNumbers(validNumbers);
            updateFieldRef.current("selectedEmiNumbers", validNumbers);
            updateFieldRef.current("selectedEmiAmount", refreshedEmiAmount);

            if (previousNumbers.length > 0) {
              updateFieldRef.current("paymentAmount", refreshedEmiAmount);
            }

            updateFieldRef.current(
              "penaltyAmount",
              validNumbers.length > 0
                ? refreshedSelectedPenalty
                : overduePenaltyTotal,
            );
          } else {
            updateFieldRef.current("penaltyAmount", overduePenaltyTotal);
          }
        } else {
          updateFieldRef.current("penaltyAmount", overduePenaltyTotal);

          setSelectedEmiNumbers([]);

          if (resetSharedTransactionState) {
            updateFieldRef.current("selectedEmiNumbers", []);
            updateFieldRef.current("selectedEmiAmount", 0);
            updateFieldRef.current("paymentAmount", 0);
          }
        }

        refreshReadyCallbackRef.current?.(requestKey, true);
      } catch (error) {
        if (!isCurrentRequest()) {
          return;
        }
        console.error("FINORA STEP 4 EMI SCHEDULE LOAD ERROR:", error);

        setEmiSchedule([]);

        setSelectedEmiNumbers([]);

        setEmiDropdownOpen(false);

        if (resetSharedTransactionState) {
          updateFieldRef.current("selectedEmiNumbers", []);

          updateFieldRef.current("selectedEmiAmount", 0);

          updateFieldRef.current("paymentAmount", 0);
        }

        setLoadError("Unable to load the selected loan EMI schedule.");
      } finally {
        if (isCurrentRequest()) {
          setLoading(false);
        }
      }
    },
    [loanId, reviewData.receiptDate],
  );

  // ==========================================================
  // LOAD WHEN LOAN CHANGES
  // ==========================================================

  useEffect(() => {
    void loadSchedule();
  }, [loadSchedule]);

  // ==========================================================
  // REFRESH AFTER LOAN UPDATE
  // ==========================================================

  useEffect(() => {
    function handleLoanUpdated(): void {
      /*
       * Refresh the persisted EMI schedule only.
       *
       * PaymentDetails already resets the shared Collection
       * transaction state after successful persistence.
       *
       * Avoid writing shared controller fields here because this
       * hook instance may still hold the pre-save review snapshot.
       */
      void loadSchedule(false);
    }

    window.addEventListener("FINORA_LOAN_UPDATED", handleLoanUpdated);

    return () => {
      window.removeEventListener("FINORA_LOAN_UPDATED", handleLoanUpdated);
    };
  }, [loadSchedule]);

  // PAISARULE_C129_R21_BRAND_EVENT_LISTENER
  useEffect(() => {
    function handleBrandRefresh(): void {
      void loadSchedule(false, true);
    }

    window.addEventListener(
      "PAISARULE_COLLECTION_BRAND_REFRESH",
      handleBrandRefresh,
    );

    return () => {
      window.removeEventListener(
        "PAISARULE_COLLECTION_BRAND_REFRESH",
        handleBrandRefresh,
      );
    };
  }, [loadSchedule]);

  // ==========================================================
  // POST-SAVE LOCAL FORM RESET
  // ==========================================================

  useEffect(() => {
    function handleCollectionFormReset(): void {
      setCollectionMode("emi");

      setSelectedEmiNumbers([]);

      setEmiDropdownOpen(false);
    }

    window.addEventListener(
      "FINORA_COLLECTION_FORM_RESET",
      handleCollectionFormReset,
    );

    return () => {
      window.removeEventListener(
        "FINORA_COLLECTION_FORM_RESET",
        handleCollectionFormReset,
      );
    };
  }, []);

  // ==========================================================
  // SCHEDULE REMAINING AMOUNT
  // ==========================================================

  const scheduleRemainingAmount = useMemo(
    () =>
      emiSchedule.reduce(
        (total, installment) => total + getRemainingEmiAmount(installment),
        0,
      ),
    [emiSchedule],
  );

  // ==========================================================
  // AUTHORITATIVE TOTAL EMI / LOAN BALANCE
  // ==========================================================

  // PAISARULE_C142_R3_AUTHORITATIVE_ZERO_BALANCE
  // Zero is a valid authoritative outstanding value.
  // Do not fall back to schedule residuals for a CLOSED loan.
  const rawAuthoritativeOutstanding =
    reviewData.outstandingBalance;

  const authoritativeOutstandingNumber =
    Number(rawAuthoritativeOutstanding);

  const hasExplicitAuthoritativeOutstanding =
    rawAuthoritativeOutstanding !== null &&
    rawAuthoritativeOutstanding !== undefined &&
    String(rawAuthoritativeOutstanding).trim() !== "" &&
    Number.isFinite(authoritativeOutstandingNumber) &&
    authoritativeOutstandingNumber >= 0;

  const totalRemainingEmiAmount =
    hasExplicitAuthoritativeOutstanding
      ? authoritativeOutstandingNumber
      : scheduleRemainingAmount;

  // ==========================================================
  // ELIGIBLE EMI LIST
  // ==========================================================

  const eligibleEmis = useMemo(
    () =>
      emiSchedule.filter(
        (installment) =>
          !isLockedStatus(installment.status) &&
          getRemainingEmiAmount(installment) > 0,
      ),
    [emiSchedule],
  );

  // PAISARULE R85: First unsettled EMI is mandatory in Manual mode.
  // Reuse the EMI table's date-sensitive remaining amount.
  const manualMinimumEmi = useMemo(
    () =>
      [...eligibleEmis].sort(
        (a, b) => a.installmentNumber - b.installmentNumber,
      )[0],
    [eligibleEmis],
  );

  const manualGrossMinimum = manualMinimumEmi
    ? Math.min(
        getRemainingEmiAmount(manualMinimumEmi),
        Math.ceil(
          Math.round(
            safeNumber(manualMinimumEmi.installmentAmount)*100
          )*30/100
        )/100
      )
    : 0;

  const manualMinimumAmount = manualGrossMinimum;

  const manualAmountBelowMinimum =
    precloseStage!=="confirmed" &&
    isManual &&
    paymentAmount-manualPrincipal > 0 &&
    manualMinimumAmount > 0 &&
    Math.round((paymentAmount-manualPrincipal)*100) <
      Math.round(manualMinimumAmount*100);

  // ==========================================================
  // SELECTED EMI AMOUNT
  // ==========================================================

  const selectedEmiAmount = useMemo(
    () =>
      emiSchedule.reduce((total, installment) => {
        if (!selectedEmiNumbers.includes(installment.installmentNumber)) {
          return total;
        }

        return total + getRemainingEmiAmount(installment);
      }, 0),
    [emiSchedule, selectedEmiNumbers],
  );

  // ==========================================================
  // SELECT ALL STATE
  // ==========================================================

  // C132: Discount is allowed only against unpaid overdue.
  // Save must independently verify against authoritative records.

  const [selectedCloudQuote,setSelectedCloudQuote]=
    useState<{
      key:string;
      totalPayable:number;
      maximumDiscount:number;
      penaltyAmount:number;
    } | null>(null);

  const selectedQuoteKey=JSON.stringify([
    quoteScopeKey,
    loanId,
    reviewData.receiptDate,
    reviewData.outstandingBalance,
    selectedEmiNumbers,
    quoteRefresh,
    maturityRequired
  ]);

  useEffect(()=>{

    let cancelled=false;

    const controller=new AbortController();

    setSelectedCloudQuote(null);

    if(
      !loanId ||
      !quoteScopeKey ||
      isManual ||
      precloseStage!=="off" ||
      selectedEmiNumbers.length===0
    ){
      return;
    }

    const selection=[...selectedEmiNumbers];

    async function load(){

      try{

        const result=await
          createVerifiedCollectionTransport().quote({

            loanId,

            receiptDate:reviewData.receiptDate,

            mode:maturityRequired
              ? "MATURITY"
              : selection.length===1
                ? "WAIVER"
                : "EMI",

            selectedEmiNumbers:selection,

            discountAmount:0

          },controller.signal);

        if(
          cancelled ||
          currentQuoteScopeKey()!==quoteScopeKey
        ){
          return;
        }

        if(
          result.httpStatus!==200 ||
          result.data.success!==true
        ){
          return;
        }

        const q=result.data.quote as Record<string,unknown>;

        if(
          q.loanId!==loanId ||
          q.receiptDate!==reviewData.receiptDate ||
          q.mode!==(
            maturityRequired
              ? "MATURITY"
              : selection.length===1
                ? "WAIVER"
                : "EMI"
          ) ||
          JSON.stringify(q.selectedEmiNumbers)!==
            JSON.stringify(selection) ||
          q.outstanding!==reviewData.outstandingBalance ||
          ![
            q.totalPayable,
            q.maximumDiscount,
            q.penaltyAmount
          ].every(value=>
            typeof value==="number" &&
            Number.isFinite(value) &&
            value>=0
          )
        ){
          return;
        }

        setSelectedCloudQuote({

          key:selectedQuoteKey,

          totalPayable:Number(q.totalPayable),

          maximumDiscount:Number(q.maximumDiscount),

          penaltyAmount:Number(q.penaltyAmount)
        });

                // Server quote is the selected gross payable authority.
        updateFieldRef.current(
          "selectedEmiAmount",Number(q.totalPayable)
        );

        updateFieldRef.current(
          "paymentAmount",Number(q.totalPayable)
        );

        updateFieldRef.current(
          "penaltyAmount",Number(q.penaltyAmount)
        );

        updateFieldRef.current(
          "discountAmount",0
        );

      }catch{

        if(!cancelled){
          setSelectedCloudQuote(null);
        }
      }
    }

    void load();

    return ()=>{
      cancelled=true;
      controller.abort();
    };

  },[
    selectedQuoteKey,
    isManual,
    precloseStage,
    maturityRequired
  ]);

  const activeSelectedQuote=
    selectedCloudQuote?.key===selectedQuoteKey
      ? selectedCloudQuote
      : null;

  // Preserve the existing variable used by
  // the Discount field and warning presentation.
  // R199: Server-authoritative Manual Discount eligibility.
  const [manualDiscountQuote,setManualDiscountQuote]=
    useState<{
      key:string;
      maximumDiscount:number;
    } | null>(null);

  const manualDiscountKey=JSON.stringify([
    quoteScopeKey,
    loanId,
    reviewData.receiptDate,
    reviewData.outstandingBalance,
    paymentAmount,
    manualPrincipal,
    quoteRefresh
  ]);

  useEffect(()=>{

    let cancelled=false;

    const controller=new AbortController();

    setManualDiscountQuote(null);

    if(
      !isManual ||
      precloseStage!=="off" ||
      maturityRequired ||
      !loanId ||
      !quoteScopeKey ||
      manualPrincipal!==0 ||
      paymentAmount<=0 ||
      manualAmountBelowMinimum
    ){
      return;
    }

    const timer=setTimeout(()=>{

      async function load(){

        try{

          const result=await
            createVerifiedCollectionTransport().quote({

              loanId,

              receiptDate:String(
                reviewData.receiptDate ?? ""
              ),

              mode:"MANUAL",

              selectedEmiNumbers:[],

              discountAmount:0,

              cashReceived:paymentAmount,

              manualPrincipalAmount:0

            },controller.signal);

          if(
            cancelled ||
            currentQuoteScopeKey()!==quoteScopeKey ||
            result.httpStatus!==200 ||
            result.data.success!==true
          ){
            return;
          }

          const q=result.data.quote as Record<string,unknown>;

          if(
            q.mode!=="MANUAL" ||
            q.loanId!==loanId ||
            q.receiptDate!==reviewData.receiptDate ||
            q.outstanding!==reviewData.outstandingBalance ||
            q.cashReceived!==paymentAmount ||
            q.principalWaiver!==0 ||
            typeof q.maximumDiscount!=="number" ||
            !Number.isFinite(q.maximumDiscount) ||
            q.maximumDiscount<0
          ){
            return;
          }

          setManualDiscountQuote({

            key:manualDiscountKey,

            maximumDiscount:q.maximumDiscount

          });

        }catch{

          if(!cancelled){
            setManualDiscountQuote(null);
          }
        }
      }

      void load();

    },300);

    return ()=>{

      cancelled=true;

      clearTimeout(timer);

      controller.abort();
    };

  },[
    manualDiscountKey,
    isManual,
    precloseStage,
    maturityRequired,
    manualAmountBelowMinimum
  ]);

  const activeManualDiscountQuote=
    manualDiscountQuote?.key===manualDiscountKey
      ? manualDiscountQuote
      : null;

  const eligibleOverdueDiscount=
    precloseStage==="confirmed" &&
    visiblePrecloseAmount!==null
      ? precloseQuote?.maximumDiscount ?? 0
      : !isManual ? activeSelectedQuote?.maximumDiscount ?? 0 : activeManualDiscountQuote?.maximumDiscount ?? 0;

  const allEligibleSelected =
    eligibleEmis.length > 0 &&
    eligibleEmis.every((installment) =>
      selectedEmiNumbers.includes(installment.installmentNumber),
    );

  const someEligibleSelected = eligibleEmis.some((installment) =>
    selectedEmiNumbers.includes(installment.installmentNumber),
  );

  // ==========================================================
  // SELECT ALL INDETERMINATE
  // ==========================================================

  useEffect(() => {
    if (!selectAllCheckboxRef.current) {
      return;
    }

    selectAllCheckboxRef.current.indeterminate =
      someEligibleSelected && !allEligibleSelected;
  }, [someEligibleSelected, allEligibleSelected]);

  // ==========================================================
  // MODE CHANGE
  // ==========================================================

  function handleModeChange(mode: "emi" | "manual"): void {
    if(precloseStage!=="off"){return;}
    console.log("FINORA STEP 4 MODE:", mode);

    setCollectionMode(mode);
    updateField("penaltyAmount", 0);

    setSelectedEmiNumbers([]);

    setEmiDropdownOpen(true);

    updateField("selectedEmiNumbers", []);

    updateField("selectedEmiAmount", 0);

    updateField("paymentAmount", 0);

    if (mode === "emi") {
      updateField("advanceAdjustment", 0);

      updateField("discountAmount", 0);
    }

    // PAISARULE_C129_R6_MODE_REFRESH
    // Re-evaluate penalty for the active Loan and Date.
    // R5 rejects obsolete asynchronous responses.
    void loadSchedule(false);
  }

  // ==========================================================
  // MANUAL VALUE CHANGE
  // ==========================================================

  function handleManualValueChange(
    field: "paymentAmount" | "advanceAdjustment" | "discountAmount",

    rawValue: string,
  ): void {
    const sanitized = sanitizeMoneyInput(rawValue);

    const value =
      sanitized === "" || sanitized === "."
        ? 0
        : safeNumber(sanitized);


    if(precloseStage==="confirmed"){

      const q=precloseQuote;

      if(
        !q ||
        visiblePrecloseAmount===null ||
        currentQuoteScopeKey()!==quoteScopeKey ||
        !Number.isFinite(value) ||
        value<0
      ){
        setDiscountLimitWarning(true);
        return;
      }

      const gross=Math.round(q.amount*100);

      const principal=Math.round(
        q.protectedPrincipal*100
      );

      const maxDiscount=Math.round(
        q.maximumDiscount*100
      );

      const maxExtra=Math.round(
        q.maximumExtraAmount*100
      );

      const entered=Math.round(value*100);

      if(field==="advanceAdjustment"){
        return;
      }

      if(field==="paymentAmount"){

        if(
          entered<principal ||
          entered>gross+maxExtra
        ){

          // Allow intermediate typing.
          // Invalid amounts cannot pass the server quote.

          updateField("paymentAmount",entered/100);

          updateField("discountAmount",0);

          updateField(
            "penaltyAmount",
            q.penaltyIncluded
          );

          setDiscountLimitWarning(true);

          return;
        }

        const nextDiscount=Math.max(
          0,gross-entered
        );

        if(nextDiscount>maxDiscount){
          setDiscountLimitWarning(true);
          return;
        }

        const nextPenalty=Math.max(
          0,
          Math.round(q.penaltyIncluded*100)-
            nextDiscount
        );

        setDiscountLimitWarning(false);

        updateField("paymentAmount",entered/100);

        updateField("discountAmount",nextDiscount/100);

        updateField("penaltyAmount",nextPenalty/100);

        return;
      }

      if(field==="discountAmount"){

        if(entered>maxDiscount){
          setDiscountLimitWarning(true);
          return;
        }

        const cash=gross-entered;

        if(cash<principal){
          setDiscountLimitWarning(true);
          return;
        }

        const penalty=Math.max(
          0,
          Math.round(q.penaltyIncluded*100)-entered
        );

        setDiscountLimitWarning(false);

        updateField("discountAmount",entered/100);

        updateField("paymentAmount",cash/100);

        updateField("penaltyAmount",penalty/100);

        return;
      }

      return;
    }

    if (field === "discountAmount") {

      if(isManual && precloseStage==="off"){

        if(value===0){

          setDiscountLimitWarning(false);
          updateField("discountAmount",0);

          return;
        }

        if(
          !activeManualDiscountQuote ||
          currentQuoteScopeKey()!==quoteScopeKey ||
          manualPrincipal!==0 ||
          Math.round(value*100)>
            Math.round(
              activeManualDiscountQuote.maximumDiscount*100
            )
        ){

          setDiscountLimitWarning(true);

          return;
        }

        setDiscountLimitWarning(false);

        // Keep actual cash entered by the Owner.
        // PaymentDetails refreshes the server projection.
        updateField("discountAmount",value);

        return;
      }


      const preclose=false;

      const active=preclose
        ? precloseQuote
        : activeSelectedQuote;

      if(
        !active ||
        currentQuoteScopeKey()!==quoteScopeKey ||
        (preclose && visiblePrecloseAmount===null) ||
        (!preclose && isManual) ||
        Math.round(value*100)>
          Math.round(eligibleOverdueDiscount*100)
      ){

        setDiscountLimitWarning(true);
        return;
      }

      const gross=preclose
        ? Number(visiblePrecloseAmount)+
          Number(precloseQuote?.maximumDiscount)
        : Number(activeSelectedQuote?.totalPayable);

      const penalty=preclose
        ? Number(visiblePreclosePenalty)
        : Number(activeSelectedQuote?.penaltyAmount);

      if(
        !Number.isFinite(gross) ||
        !Number.isFinite(penalty) ||
        value>gross
      ){
        setDiscountLimitWarning(true);
        return;
      }

      setDiscountLimitWarning(false);

      const nextCash=
        (
          Math.round(gross*100)-
          Math.round(value*100)
        )/100;

      // Preclose discount applies to eligible
      // future interest, not to penalty.
      const nextPenalty=preclose
        ? penalty
        : Math.max(
            0,
            Math.round(penalty*100)-
            Math.round(value*100)
          )/100;

      updateField("discountAmount",value);

      updateField("paymentAmount",nextCash);

      updateField("penaltyAmount",nextPenalty);

      return;
    }

    

    if(isManual && (
      field==="paymentAmount" ||
      field==="advanceAdjustment"
    )){

      updateField("discountAmount",0);

      setDiscountLimitWarning(false);
    }

    updateField(field, value);
  }

  // ==========================================================
  // EMI SELECTION
  // ==========================================================

  function handleEmiSelection(installment: EmiRecord): void {
    if(precloseStage!=="off"){return;}
    if (isLockedStatus(installment.status)) {
      return;
    }

    const remainingAmount = getRemainingEmiAmount(installment);

    if (remainingAmount <= 0) {
      return;
    }

    const exists = selectedEmiNumbers.includes(installment.installmentNumber);

    const nextSelection = exists
      ? selectedEmiNumbers.filter(
          (number) => number !== installment.installmentNumber,
        )
      : [...selectedEmiNumbers, installment.installmentNumber];

    const nextAmount = emiSchedule.reduce((total, currentInstallment) => {
      if (!nextSelection.includes(currentInstallment.installmentNumber)) {
        return total;
      }

      return total + getRemainingEmiAmount(currentInstallment);
    }, 0);

    const nextPenaltyAmount = emiSchedule.reduce(
      (total, currentInstallment) => {
        if (!nextSelection.includes(currentInstallment.installmentNumber)) {
          return total;
        }

        return (
          total +
          (normalizeStatus(currentInstallment.status) === "overdue"
            ? getRemainingPenalty(currentInstallment)
            : 0)
        );
      },
      0,
    );

    setSelectedEmiNumbers(nextSelection);

    updateField("selectedEmiNumbers", nextSelection);

    updateField("selectedEmiAmount", nextAmount);
    updateField("penaltyAmount", nextPenaltyAmount);

    updateField("discountAmount", 0);
    setDiscountLimitWarning(false);
    updateField("paymentAmount", nextAmount);

console.log(
      "FINORA STEP 4 EMI SELECTED:",
      installment.installmentNumber,
      remainingAmount,
    );
  }

  // ==========================================================
  // SELECT ALL / DESELECT ALL
  // ==========================================================

  function handleSelectAllEmis(): void {
    if(precloseStage!=="off"){return;}
    if (eligibleEmis.length === 0) {
      return;
    }

    const nextSelection = allEligibleSelected
      ? selectedEmiNumbers.filter(
          (number) =>
            !eligibleEmis.some(
              (installment) => installment.installmentNumber === number,
            ),
        )
      : Array.from(
          new Set([
            ...selectedEmiNumbers,

            ...eligibleEmis.map((installment) => installment.installmentNumber),
          ]),
        );

    const nextAmount = emiSchedule.reduce((total, installment) => {
      if (!nextSelection.includes(installment.installmentNumber)) {
        return total;
      }

      return total + getRemainingEmiAmount(installment);
    }, 0);

    const nextPenaltyAmount = emiSchedule.reduce(
      (total, installment) => {
        if (!nextSelection.includes(installment.installmentNumber)) {
          return total;
        }

        return (
          total +
          (normalizeStatus(installment.status) === "overdue"
            ? getRemainingPenalty(installment)
            : 0)
        );
      },
      0,
    );

    setSelectedEmiNumbers(nextSelection);

    updateField("selectedEmiNumbers", nextSelection);

    updateField("selectedEmiAmount", nextAmount);
    updateField("penaltyAmount", nextPenaltyAmount);

    updateField("discountAmount", 0);
    setDiscountLimitWarning(false);
    updateField("paymentAmount", nextAmount);

console.log(
      allEligibleSelected
        ? "FINORA STEP 4 ALL ELIGIBLE EMIS DESELECTED"
        : "PAISARULE STEP 4 ALL ELIGIBLE EMIS SELECTED",
    );
  }

  // ==========================================================
  // ACTIVATE EMI + TOGGLE SELECTOR
  // ==========================================================

  function handleEmiTriggerClick(): void {
    if (isManual) {
      handleModeChange("emi");

      setEmiDropdownOpen(true);

      return;
    }

    setEmiDropdownOpen((previous) => !previous);
  }

  // ==========================================================
  // ACTIVATE MANUAL FROM FIELD
  // ==========================================================

  function ensureManualMode(): void {
    if(precloseStage!=="off"){
      return;
    }
    if (!isManual) {
      handleModeChange("manual");
    }
  }

  // ==========================================================
  // RENDER
  // ==========================================================

  return (
    <section style={collectionEntryStyles.panel}>
        {/* PAISARULE_C135_R10_MANUAL_PLACEHOLDER_CONTRAST */}
        <style>{`
          /* PAISARULE_C137_R20_COLLECTION_BORDER */
          input[aria-label="Manual collection amount"] {
            border: 1px solid rgba(220, 235, 255, 0.95) !important;
            border-right: 1px solid rgba(220, 235, 255, 0.95) !important;
            box-sizing: border-box !important;
            background-clip: padding-box;
          }

          input[aria-label="Manual collection amount"][aria-invalid="true"] {
            border: 1px solid var(--finora-danger, #dc2626) !important;
            border-right: 1px solid var(--finora-danger, #dc2626) !important;
          }
          input[aria-label="Manual collection amount"]::placeholder,
          input[aria-label="Manual principal"]::placeholder,
          input[aria-label="Discount"]::placeholder {
            color: var(
              --finora-theme-text-primary,
              var(--text, #111827)
            ) !important;
            opacity: 1;
          }
        `}</style>
      <div style={{
        ...responsiveModeWorkspaceStyle,
        ...((viewport === "mobile" || viewport === "tablet")
          ? {
              height: "auto",
              minHeight: 0,
              maxHeight: "none",
              gridAutoRows: "auto",
              alignItems: "start",
              overflow: "visible",
              minWidth: 0,
            }
          : {}),
      }}>
        {/* ==================================================
            LEFT — EMI COLLECTION
        ================================================== */}

        <section
          style={{
            ...collectionEntryStyles.modeCard,

            ...createCollectionEntryEmiCardStyle(viewport),

            ...((viewport === "mobile" || viewport === "tablet")
              ? {
                  height: "auto",
                  minHeight: 0,
                  maxHeight: "none",
                  alignSelf: "stretch",
                  overflow: "visible",
                  minWidth: 0,
                  boxSizing: "border-box" as const,
                }
              : {}),

            ...(!isManual
              ? collectionEntryStyles.modeCardActive
              : collectionEntryStyles.modeCardInactive),
          }}
        >
          {/* ================================================
              EMI HEADER
          ================================================ */}

          <header style={collectionEntryStyles.modeCardHeader}>
            <div style={collectionEntryStyles.modeCardHeaderMain}>
              <CalendarCheck2
                aria-hidden="true"
                style={collectionEntryStyles.modeCardIcon}
              />

              <div style={collectionEntryStyles.modeCardHeadingGroup}>
                <h2 style={collectionEntryStyles.modeCardTitle}>
                  {maturityRequired
                    ? "MATURITY SETTLEMENT"
                    : "EMI COLLECTION"}
                </h2>

                <p style={collectionEntryStyles.modeCardSubtitle}>
                  {maturityRequired
                    ? "Select the final EMI. Verified server quote required."
                    : "Select one or more eligible EMI installments."}
                </p>
              </div>
            </div>

            <button
              type="button"
              aria-label="Use EMI collection"
              aria-pressed={!isManual}
              onClick={() => handleModeChange("emi")}
              style={{
                ...collectionEntryStyles.modeCardSelector,

                ...(!isManual
                  ? collectionEntryStyles.modeCardSelectorActive
                  : {}),
              }}
            >
              {!isManual ? "✓" : ""}
            </button>
          </header>

          {/* ================================================
              EMI BODY
          ================================================ */}

          <div style={{
            ...collectionEntryStyles.modeCardBody,
            ...((viewport === "mobile" || viewport === "tablet")
              ? {
                  height: "auto",
                  minHeight: 0,
                  maxHeight: "none",
                  flex: "0 0 auto",
                  overflow: "visible",
                  minWidth: 0,
                }
              : {}),
          }}>
            {maturityRequired &&
              selectedEmiNumbers.length>0 &&
              !activeSelectedQuote && (
                <div
                  role="status"
                  style={collectionEntryStyles.errorSchedule}
                >
                  Maturity quote unavailable or loading.
                  Verified contract evidence and final EMI
                  selection are required.
                </div>
            )}
            {/* ==============================================
                EMI SELECTOR
            ============================================== */}

            <div style={{
              ...collectionEntryStyles.emiDropdown,
              ...((viewport === "mobile" || viewport === "tablet")
                ? {
                    height: "auto",
                    minHeight: 0,
                    maxHeight: "none",
                    width: "100%",
                    minWidth: 0,
                    flex: "0 0 auto",
                    overflow: "visible",
                  }
                : {}),
            }}>
              <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={emiDropdownOpen}
                onClick={handleEmiTriggerClick}
                style={collectionEntryStyles.emiDropdownTrigger}
              >
                <span style={collectionEntryStyles.emiDropdownTriggerText}>
                  {selectedEmiNumbers.length > 0
                    ? `${selectedEmiNumbers.length} EMI${
                        selectedEmiNumbers.length === 1 ? "" : "s"
                      } selected`
                    : "Select EMI(s)"}
                </span>

                <span
                  aria-hidden="true"
                  style={collectionEntryStyles.emiDropdownArrow}
                >
                  {emiDropdownOpen ? "▴" : "▾"}
                </span>
              </button>

              {/* ============================================
                  EMI DROPDOWN
              ============================================ */}

              {emiDropdownOpen && (
                <div
                  role="listbox"
                  aria-label="EMI schedule"
                  style={{
                    ...collectionEntryStyles.emiDropdownPanel,

                    /* PAISARULE_R88H13G_RESPONSIVE_EMI_FLOW */
                    ...((viewport === "mobile" || viewport === "tablet")
                      ? {
                          position: "relative" as const,
                          top: "auto",
                          bottom: "auto",
                          left: "auto",
                          right: "auto",
                          transform: "none",
                          height: "auto",
                          minHeight: 0,
                          maxHeight: "none",
                          width: "100%",
                          maxWidth: "100%",
                          minWidth: 0,
                          flex: "0 0 auto",
                          marginTop: 8,
                          boxSizing: "border-box" as const,
                          overflowX: "auto" as const,
                          overflowY: "auto" as const,
                        }
                      : {}),

                    ...(viewport === "mobile"
                      ? {
                          width: "100%",
                          maxWidth: "100%",
                          minWidth: 0,
                          overflowX: "auto",
                          overflowY: "auto",
                          WebkitOverflowScrolling: "touch",
                        }
                      : {}),
                  }}
                >
                  <div
                    style={{
                      ...collectionEntryStyles.emiDropdownHeader,
                      ...(viewport === "mobile" || viewport === "tablet"
                        ? {
                            width: "100%",
                            minWidth: "520px",
                            maxWidth: "none",
                            boxSizing: "border-box",
                            justifyContent: "space-between",
                            position: "relative" as const,
                          }
                        : {}),
                    }}
                  >
                    <span style={collectionEntryStyles.scheduleHeader}>
                      EMI SCHEDULE
                    </span>

                    <span
                      style={{
                        ...collectionEntryStyles.scheduleCount,
                        ...(viewport === "mobile"
                          ? {
                              marginLeft: "auto",
                              textAlign: "right" as const,
                              flexShrink: 0,
                            }
                          : {}),
                      }}
                    >
                      {emiSchedule.length}{" "}
                      {emiSchedule.length === 1
                        ? "INSTALLMENT"
                        : "INSTALLMENTS"}
                    </span>
                  </div>

                  {loading ? (
                    <div style={collectionEntryStyles.loadingSchedule}>
                      Loading EMI schedule...
                    </div>
                  ) : loadError ? (
                    <div style={collectionEntryStyles.errorSchedule}>
                      {loadError}
                    </div>
                  ) : emiSchedule.length === 0 ? (
                    <div style={collectionEntryStyles.emptySchedule}>
                      No EMI schedule is stored for the selected loan.
                    </div>
                  ) : (
                    <div
                      style={{
                        ...collectionEntryStyles.emiDropdownList,

                        ...(viewport === "mobile" || viewport === "tablet"
                          ? {
                              width: "100%",
                              minWidth: "520px",
                              maxWidth: "none",
                            }
                          : {}),
                      }}
                    >
                      {emiSchedule.map((installment) => {
                        const locked = isLockedStatus(installment.status);

                        const remainingAmount =
                          getRemainingEmiAmount(installment);

                        const selected = selectedEmiNumbers.includes(
                          installment.installmentNumber,
                        );

                        const normalizedStatus = normalizeStatus(
                          installment.status,
                        );

                        const statusStyle = {
                          ...collectionEntryStyles.status,

                          ...((normalizedStatus === "paid" ||
                              normalizedStatus === "overdue paid")
                            ? collectionEntryStyles.statusPaid
                            : normalizedStatus === "preclosed"
                              ? collectionEntryStyles.statusPreclosed
                              : normalizedStatus === "overdue"
                                  ? collectionEntryStyles.statusOverdue
                                  : collectionEntryStyles.statusPending),
                        };

                        return (
                          <label
                            key={installment.installmentNumber}
                            style={{
                              ...collectionEntryStyles.emiDropdownRow,

                              ...(viewport === "mobile" || viewport === "tablet"
                                ? {
                                    gridTemplateColumns:
                                      "minmax(55px, 0.65fr) minmax(90px, 1fr) minmax(145px, 1.55fr) minmax(100px, 1fr) 42px",
                                  }
                                : {}),

                              ...(selected
                                ? collectionEntryStyles.selectedRow
                                : {}),

                              ...(locked
                                ? collectionEntryStyles.lockedRow
                                : {}),
                            }}
                          >
                            <span style={collectionEntryStyles.emiName}>
                              EMI {installment.installmentNumber}
                            </span>

                            <span
                              style={{
                                ...collectionEntryStyles.scheduleTableCell,
                                ...(viewport === "mobile" || viewport === "tablet"
                                  ? {
                                      whiteSpace: "nowrap" as const,
                                      textOverflow: "clip",
                                      overflow: "visible",
                                    }
                                  : {}),
                              }}
                            >
                              {formatEmiDate(installment.dueDate)}
                            </span>

                            <strong
                              style={{
                                ...collectionEntryStyles.emiAmount,
                                ...(viewport === "mobile" || viewport === "tablet"
                                  ? {
                                      whiteSpace: "normal" as const,
                                      overflowWrap: "anywhere" as const,
                                      textOverflow: "clip",
                                    }
                                  : {}),
                              }}
                              title={
                                locked
                                  ? "Remaining ₹0"
                                  : `Remaining ${currency(remainingAmount)}`
                              }
                            >
                                {getPayableEmiDisplay(installment)}
                            </strong>

                            <span
                              style={{
                                ...statusStyle,
                                ...(viewport === "mobile" || viewport === "tablet"
                                  ? {
                                      marginLeft: 0,
                                      whiteSpace: "nowrap" as const,
                                      flexShrink: 0,
                                    }
                                  : {}),
                              }}
                            >
                              {getStatusLabel(installment.status)}
                            </span>

                            <span style={collectionEntryStyles.selectCell}>
                              <input
                                type="checkbox"
                                checked={locked || selected}
                                disabled={locked || remainingAmount <= 0}
                                onChange={() => handleEmiSelection(installment)}
                                aria-label={
                                  locked
                                    ? `EMI ${installment.installmentNumber} is locked`
                                    : `Select EMI ${installment.installmentNumber}`
                                }
                                style={collectionEntryStyles.selectControl}
                              />

                              {locked && (
                                <span
                                  style={collectionEntryStyles.lockIcon}
                                  title="Completed installment"
                                  aria-hidden="true"
                                >
                                  🔒
                                </span>
                              )}
                            </span>
                          </label>
                        );
                      })}

                      <div
                        style={{
                          ...collectionEntryStyles.emiTotalRow,
                          ...(viewport === "mobile" || viewport === "tablet"
                            ? {
                                gridTemplateColumns:
                                  "minmax(55px, 0.65fr) minmax(90px, 1fr) minmax(145px, 1.55fr) minmax(100px, 1fr) 42px",
                              }
                            : {}),
                        }}
                      >
                        <strong
                          style={{
                            ...collectionEntryStyles.emiTotalLabel,
                            ...(viewport === "mobile" || viewport === "tablet"
                              ? {
                                  gridColumn: "1 / 3",
                                  textOverflow: "clip",
                                }
                              : {}),
                          }}
                        >
                          TOTAL BALANCE
                        </strong>

                        <span
                          style={{
                            ...collectionEntryStyles.emiTotalSpacer,
                            ...(viewport === "mobile" || viewport === "tablet"
                              ? { display: "none" }
                              : {}),
                          }}
                        />

                        <strong
                          style={{
                            ...collectionEntryStyles.emiTotalAmount,
                            ...(viewport === "mobile" || viewport === "tablet"
                              ? {
                                  transform: "none",
                                  textOverflow: "clip",
                                  whiteSpace: "normal" as const,
                                  overflowWrap: "anywhere" as const,
                                }
                              : {}),
                          }}
                        >
                          {currency(totalRemainingEmiAmount)}
                        </strong>

                        <span style={collectionEntryStyles.emiTotalStatus}>
                          SELECT ALL
                        </span>

                        <span style={collectionEntryStyles.selectCell}>
                          <input
                            ref={selectAllCheckboxRef}
                            type="checkbox"
                            checked={allEligibleSelected}
                            disabled={eligibleEmis.length === 0}
                            onChange={handleSelectAllEmis}
                            aria-label={
                              allEligibleSelected
                                ? "Deselect all eligible EMIs"
                                : "Select all eligible EMIs"
                            }
                            title={
                              allEligibleSelected
                                ? "Deselect all EMIs"
                                : "Select all EMIs"
                            }
                            style={collectionEntryStyles.selectControl}
                          />
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* ==============================================
                SELECTED EMI VALUE
            ============================================== */}

            <div
              style={{
                ...collectionEntryStyles.compactValueCard,

                ...(!isManual
                  ? collectionEntryStyles.compactValueCardActive
                  : {}),
              }}
            >
              <div style={collectionEntryStyles.compactValueContent}>
                <span style={collectionEntryStyles.compactValueLabel}>
                  SELECTED EMI AMOUNT
                </span>

                <strong style={collectionEntryStyles.compactValueValue}>
                  {currency(
                    isManual
                      ? 0
                      : activeSelectedQuote?.totalPayable ??
                        selectedEmiAmount
                  )}
                </strong>
              </div>
            </div>
          </div>
        </section>

        {/* ==================================================
            CENTER — SYSTEM GENERATED SLOT
        ================================================== */}

        <div style={responsiveMiddleSlotStyle}>{middleSlot}</div>

        {/* ==================================================
            RIGHT — MANUAL COLLECTION
        ================================================== */}

        <section
          style={{
            ...collectionEntryStyles.modeCard,

            ...createCollectionEntryManualCardStyle(viewport),

            ...(isManual
              ? collectionEntryStyles.modeCardActive
              : collectionEntryStyles.modeCardInactive),
          }}
        >
          {/* ================================================
              MANUAL HEADER
          ================================================ */}

          <header style={collectionEntryStyles.modeCardHeader}>
            <div style={collectionEntryStyles.modeCardHeaderMain}>
              <HandCoins
                aria-hidden="true"
                style={collectionEntryStyles.modeCardIcon}
              />

              <div style={collectionEntryStyles.modeCardHeadingGroup}>
                <h2 style={collectionEntryStyles.modeCardTitle}>
                  MANUAL COLLECTION
                </h2>

                <p style={collectionEntryStyles.modeCardSubtitle}>
                  Enter collection amount and settlement adjustments.
                </p>
              </div>
            </div>

            <button
              type="button"
              aria-label="Use manual collection"
              aria-pressed={isManual}
              onClick={() => handleModeChange("manual")}
              style={{
                ...collectionEntryStyles.modeCardSelector,

                ...(isManual
                  ? collectionEntryStyles.modeCardSelectorActive
                  : {}),
              }}
            >
              {isManual ? "✓" : ""}
            </button>
          </header>

          {/* ================================================
              MANUAL BODY
          ================================================ */}

          <div style={collectionEntryStyles.modeCardBody}>
            <div style={collectionEntryStyles.manualSection}>
              <div style={collectionEntryStyles.manualHeader}>
                <div style={collectionEntryStyles.manualTitle}>
                  SETTLEMENT ENTRY
                </div>
              </div>

              <div style={responsiveManualInputGridStyle}>
                {/* ========================================
                    COLLECTION AMOUNT
                ======================================== */}

                <label style={collectionEntryStyles.manualField}>
                  <span style={collectionEntryStyles.manualFieldLabel}>
                    COLLECTION AMOUNT
                  </span>

                  <TextInput
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={paymentAmount === 0 ? "" : String(paymentAmount)}
                    onFocus={ensureManualMode}
                    onChange={(event) =>
                      handleManualValueChange(
                        "paymentAmount",
                        event.target.value,
                      )
                    }
                    placeholder="₹ 0"
                    style={{
                      ...collectionEntryStyles.manualInput,
                      border: manualAmountBelowMinimum
                         ? "1px solid var(--finora-danger, #dc2626)"
                         : "1px solid rgba(220, 235, 255, 0.78)",
                      boxSizing: "border-box",

                      ...(manualAmountBelowMinimum
                        ? {
                            // Color is included in conditional border.
                            outline: "1px solid var(--finora-danger, #dc2626)",
                          }
                        : {}),
                    }}
                    aria-invalid={manualAmountBelowMinimum}
                    aria-describedby={
                      manualAmountBelowMinimum
                        ? "paisarule-manual-minimum-error"
                        : undefined
                    }
                    aria-label="Manual collection amount"
                  />

                </label>

                {/* ========================================
                    MANUAL PRINCIPAL
                ======================================== */}

                <label style={collectionEntryStyles.manualField}>
                  <span style={collectionEntryStyles.manualFieldLabel}>
                    MANUAL PRINCIPAL
                  </span>

                  <TextInput
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={manualPrincipal === 0 ? "" : String(manualPrincipal)}
                    onFocus={ensureManualMode}
                    onChange={(event) =>
                      handleManualValueChange(
                        "advanceAdjustment",
                        event.target.value,
                      )
                    }
                    placeholder="₹ 0"
                    style={collectionEntryStyles.manualInput}
                    aria-label="Manual principal"
                  />
                </label>

                {/* ========================================
                    DISCOUNT
                ======================================== */}

                <label style={collectionEntryStyles.manualField}>
                  <span style={collectionEntryStyles.manualFieldLabel}>
                    DISCOUNT
                  </span>

                  <TextInput
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={discountAmount === 0 ? "" : String(discountAmount)}
                    onChange={(event) =>
                      handleManualValueChange(
                        "discountAmount",
                        event.target.value,
                      )
                    }
                    placeholder="₹ 0"
                    style={collectionEntryStyles.manualInput}
                    aria-label="Discount"
                    onFocus={() => setDiscountInputFocused(true)}
                    onBlur={() => setDiscountInputFocused(false)}
                    disabled={eligibleOverdueDiscount <= 0 && discountAmount===0}
                  />

                </label>
              </div>

              {/* PAISARULE_C132_R48_DISCOUNT_MESSAGE
                  Show only after Discount entry or invalid attempt.
                  Full width, outside the three-column input grid.
              */}
              {(discountInputFocused || discountLimitWarning) && (
                <div
                  role={discountLimitWarning ? "alert" : "status"}
                  style={{
                    display: "block",
                    width: "100%",
                    minWidth: 0,
                    boxSizing: "border-box",
                    marginTop: 8,
                    padding: "8px 12px",
                    borderRadius: 8,
                    color: discountLimitWarning ? "#FEE2E2" : "var(--finora-theme-text-primary, #111827)",
                    background: discountLimitWarning ? "linear-gradient(135deg, rgba(127, 29, 29, 0.96) 0%, rgba(153, 27, 27, 0.92) 100%)" : "var(--finora-theme-surface-muted, #F3F6FA)",
                    border: discountLimitWarning ? "1px solid rgba(248, 113, 113, 0.95)" : "1px solid var(--finora-theme-border-default, #D5DCE5)",
                    fontWeight: 700,
                    fontSize: 12,
                    lineHeight: 1.5,
                    overflowWrap: "anywhere",
                  }}
                >
                  <span
                      aria-hidden="true"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: 17,
                        height: 17,
                        borderRadius: "50%",
                        border: "1.5px solid currentColor",
                        fontSize: 11,
                        fontWeight: 800,
                        lineHeight: 1,
                        marginRight: 6,
                        verticalAlign: "middle",
                        flexShrink: 0,
                      }}
                    >
                      {discountLimitWarning ? "!" : "i"}
                    </span>
                  <span>
                    {discountLimitWarning
                      ? "Discount Exceeds Eligible Limit. Maximum: "
                      : "Maximum Eligible Discount: "}
                    {currency(eligibleOverdueDiscount)}
                  </span>
                </div>
              )}

              {/* R86: Full-width Manual minimum error below all inputs. */}
              {manualAmountBelowMinimum && manualMinimumEmi && (
                <div
                  id="paisarule-manual-minimum-error"
                  role="alert"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    width: "100%",
                    minWidth: 0,
                    boxSizing: "border-box",
                    marginTop: 10,
                    padding: "8px 12px",
                    borderRadius: 8,
                    border: "1px solid rgba(248, 113, 113, 0.95)",
                    color: "#FEE2E2",
                    background: "linear-gradient(135deg, rgba(127, 29, 29, 0.96) 0%, rgba(153, 27, 27, 0.92) 100%)",
                    fontSize: 12,
                    fontWeight: 700,
                    lineHeight: 1.5,
                    whiteSpace: "nowrap",
                    overflowX: "auto",
                  }}
                >
                  <span aria-hidden="true">⚠</span>
                  <span>
                    Minimum Collection Amount is{" "}
                    {currency(manualMinimumAmount)}{" "}
                    (EMI{" "}
                    {String(
                      manualMinimumEmi.installmentNumber,
                    ).padStart(2, "0")})
                  </span>
                </div>
              )}
            </div>

            {/* PAISARULE_C132_R47_PRECLOSE_UI
                Full-width Preclose Loan entry.
                Temporarily disabled until authoritative
                cycle calculation and atomic Save are ready.
            */}
            <div
              style={{
                width: "100%",
                minWidth: 0,
                boxSizing: "border-box",
                marginTop: 12,
                padding: "12px 14px",
                border: "1px solid var(--finora-border, #d5dce5)",
                borderRadius: 12,
                background: "var(--finora-surface, transparent)",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              {/* PAISARULE_C137_R5_PRECLOSE_THREE_COLUMNS */}
              <strong
                style={{
                  color: "var(--finora-theme-text-primary, var(--text, #111827))",
                  fontSize: 12,
                  fontWeight: 800,
                }}
              >
                PRECLOSE LOAN
              </strong>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns:
                    "repeat(3, minmax(0, 1fr))",
                  gap: 10,
                  width: "100%",
                  minWidth: 0,
                }}
              >
                <div
                  style={{
                    minWidth: 0,
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                  }}
                >
                  <label
                    htmlFor="paisarule-preclose-loan-amount"
                    style={collectionEntryStyles.manualFieldLabel}
                  >
                    PRECLOSE AMOUNT
                  </label>
                  <TextInput
                    id="paisarule-preclose-loan-amount"
                    type="text"
                    value={
                      visiblePrecloseAmount === null
                        ? ""
                        : currency(visiblePrecloseAmount)
                    }
                    placeholder="Quote unavailable"
                    style={{
                      ...collectionEntryStyles.manualInput,
                      width: "100%",
                      boxSizing: "border-box",
                      opacity: 1,
                    }}
                    aria-label="Preclose Loan amount"
                    disabled
                  />
                </div>

                <div
                  style={{
                    minWidth: 0,
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                  }}
                >
                  <label
                    htmlFor="paisarule-preclose-saved-interest"
                    style={collectionEntryStyles.manualFieldLabel}
                  >
                    SAVED INTEREST
                  </label>
                  <TextInput
                    id="paisarule-preclose-saved-interest"
                    type="text"
                    value={
                      visiblePrecloseAmount===null
                        ? ""
                        : currency(
                            precloseQuote?.futureInterestSaving ?? 0
                          )
                    }
                    placeholder="Not calculated"
                    style={{
                      ...collectionEntryStyles.manualInput,
                      width: "100%",
                      boxSizing: "border-box",
                      opacity: 1,
                    }}
                    aria-label="Estimated saved interest"
                    disabled
                  />
                </div>

                <div
                  style={{
                    minWidth: 0,
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                  }}
                >
                  <span style={collectionEntryStyles.manualFieldLabel}>
                    PRECLOSE MODE
                  </span>
                  {/* PAISARULE_C137_R31_R2_TRAFFIC_LIGHT */}
                  <button
                    type="button"
                    aria-label="Preclose mode"
                    aria-pressed={precloseStage === "confirmed"}
                    data-paisarule-preclose-state={precloseStage}
                    onClick={() => {
                      if (precloseStage === "confirmed") {
                                                // PAISARULE_C137_R39_CLEAR_OFF
                        // Explicit OFF clears only entry-form values.
                        // No Loan, Collection, DB or Wallet write.
                        updateField("paymentAmount", 0);
                        updateField("discountAmount", 0);
                        updateField("advanceAdjustment", 0);
                        // PAISARULE_C137_R68_ATOMIC_UI_RESET
                        updateField("remarks", "");
                        preclosePreviousValuesRef.current = null;
                        setPrecloseReason("");

                        setPrecloseStage("off");
                        setPrecloseDialogOpen(false);
                        setPrecloseAcknowledged(false);
                        window.dispatchEvent(
                          new CustomEvent("PAISARULE_PRECLOSE_REMARKS", {
                            detail: { stage: "off" },
                          }),
                        );
                      } else {
                        setPrecloseReason("");
                        setPrecloseAcknowledged(false);
                        setPrecloseStage("pending");
                        setPrecloseDialogOpen(true);
                      }
                    }}
                    style={{
                      position: "relative",
                      width: "100%",
                      height: 45,
                      boxSizing: "border-box",
                      borderRadius: 12,
                      overflow: "hidden",
                      border: "1px solid rgba(255,255,255,0.4)",
                      background:
                        precloseStage === "off"
                          ? "#991B1B"
                          : precloseStage === "pending"
                            ? "#B45309"
                            : "#15803D",
                      color: "#FFFFFF",
                      fontWeight: 800,
                      fontSize: 12,
                      cursor: "pointer",
                      transition: "background 250ms ease",
                    }}
                  >

                    <span
                      aria-hidden="true"
                      style={{
                        position: "absolute",
                        top: "50%",
                        left:
                          precloseStage === "off"
                            ? 5
                            : precloseStage === "pending"
                              ? "calc(50% - 13px)"
                              : "calc(100% - 31px)",
                        transform: "translateY(-50%)",
                        width: 26,
                        height: 26,
                        borderRadius: "50%",
                        background: "#FFFFFF",
                        boxShadow: "0 2px 6px rgba(0,0,0,0.3)",
                        transition:
                          "left 300ms cubic-bezier(0.22,1,0.36,1)",
                      }}
                    />
                  </button>

                  {/* PAISARULE_C137_R34_PORTAL */}
                  {precloseDialogOpen && createPortal((
                    <div
                      role="presentation"
                      style={{
                        position: "fixed",
                        inset: 0,
                        zIndex: 2147483000,
                        background: "rgba(2, 6, 23, 0.10)",
                        backdropFilter: "blur(1px)",
                        WebkitBackdropFilter: "blur(1px)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        padding: 16,
                        boxSizing: "border-box",
                      }}
                    >
                      <div
                        role="dialog"
                        aria-modal="true"
                        aria-label="Confirm Loan Preclosure"
                        style={{
                          width: "100%",
                          maxWidth: 460,
                          fontFamily: resolvePreclosePopupTheme().font,
                          maxHeight: "90vh",
                          overflowY: "auto",
                          display: "grid",
                          gap: 14,
                          padding: 20,
                          boxSizing: "border-box",
                          borderRadius: 16,
                          border:
                            "1px solid var(--finora-border, #64748b)",
                          background: resolvePreclosePopupTheme().surface,
                          colorScheme: "normal",
                          color: resolvePreclosePopupTheme().text,
                          boxShadow:
                            "0 24px 80px rgba(0,0,0,0.45)",
                        }}
                      >
                        <strong style={{ fontSize: 17 }}>
                          CONFIRM LOAN PRECLOSURE
                        </strong>

                        <span style={{ fontSize: 13 }}>
                          Preclose Amount:{" "}
                          <strong>
                            {visiblePrecloseAmount === null
                              ? "Quote unavailable"
                              : currency(visiblePrecloseAmount)}
                          </strong>
                        </span>

                        <label
                          htmlFor="paisarule-preclose-reason"
                          style={{ fontWeight: 750, fontSize: 12 }}
                        >
                          REASON FOR PRECLOSURE *
                        </label>

                        {/* PAISARULE_C137_R36_PRIMARY_TEXT */}
                        <style>{`
                          #paisarule-preclose-reason::placeholder {
                            color: inherit !important;
                            opacity: 1 !important;
                          }
                        `}</style>
                        <textarea
                          id="paisarule-preclose-reason"
                          autoFocus
                          rows={3}
                          value={precloseReason}
                          onChange={(event) =>
                            setPrecloseReason(event.target.value)
                          }
                          placeholder="Enter customer preclosure reason"
                          style={{
                            width: "100%",
                            minWidth: 0,
                            padding: 12,
                            boxSizing: "border-box",
                            borderRadius: 10,
                            border:
                              "1px solid var(--finora-border, #64748b)",
                            background: resolvePreclosePopupTheme().inputSurface,
                            color: resolvePreclosePopupTheme().text,
                            fontFamily: resolvePreclosePopupTheme().font,
                            resize: "vertical",
                          }}
                        />

                        <span style={{ fontSize: 11 }}>
                          Minimum 10 non-whitespace characters:{" "}
                          {precloseReason.replace(/\s/g, "").length}
                        </span>

                        <label
                          style={{
                            display: "flex",
                            gap: 9,
                            alignItems: "flex-start",
                            fontSize: 12,
                            lineHeight: 1.5,
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={precloseAcknowledged}
                            onChange={(event) =>
                              setPrecloseAcknowledged(
                                event.target.checked
                              )
                            }
                          />
                          I verified the customer request and
                          reviewed the preclosure quote.
                        </label>

                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "1fr 1fr",
                            gap: 10,
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setPrecloseStage("off");
                              setPrecloseDialogOpen(false);
                              setPrecloseAcknowledged(false);
                            }}
                            style={{
                              minHeight: 44,
                              borderRadius: 10,
                              border:
                                "1px solid var(--finora-border, #64748b)",
                              background: "transparent",
                              color: "inherit",
                              fontWeight: 750,
                              cursor: "pointer",
                            }}
                          >
                            CANCEL
                          </button>

                          <button
                            type="button"
                            disabled={
                              !precloseAcknowledged ||
                              visiblePrecloseAmount === null ||
                              precloseReason.replace(/\s/g, "").length < 10
                            }
                            onClick={() => {
                              const reason = precloseReason.trim();

                              if (
                                !precloseAcknowledged ||
                                visiblePrecloseAmount === null ||
                                reason.replace(/\s/g, "").length < 10
                              ) {
                                return;
                              }

                              window.dispatchEvent(
                                new CustomEvent(
                                  "PAISARULE_PRECLOSE_REMARKS",
                                  {
                                    detail: {
                                      stage: "confirmed",
                                      reason,
                                    },
                                  },
                                ),
                              );

                              // PAISARULE_C137_R38_AUTOFILL_CONFIRM
                              const outstanding = Number(
                                reviewData.outstandingBalance,
                              );

                              const quote = visiblePrecloseAmount;

                              if (
                                quote === null || visiblePreclosePenalty === null ||
                                !Number.isFinite(quote) ||
                                quote <= 0 ||
                                !Number.isFinite(outstanding) ||
                                outstanding + visiblePreclosePenalty < quote
                              ) {
                                setPrecloseStage("off");
                                setPrecloseDialogOpen(false);
                                setPrecloseAcknowledged(false);
                                return;
                              }

                              const futureInterestWaiver = 0;

                              preclosePreviousValuesRef.current = {
                                loanId: String(reviewData.loanId ?? ""),
                                receiptDate: String(
                                  reviewData.receiptDate ?? "",
                                ),
                                paymentAmount: safeNumber(
                                  reviewData.paymentAmount,
                                ),
                                discountAmount: safeNumber(
                                  reviewData.discountAmount,
                                ),
                                advanceAdjustment: safeNumber(
                                  reviewData.advanceAdjustment,
                                ),
                              };

                              // Select existing Manual Collection mode.
                              setCollectionMode("manual");
                              setSelectedEmiNumbers([]);
                              updateField("selectedEmiNumbers", []);
                              updateField("selectedEmiAmount", 0);
                              updateField("penaltyAmount", visiblePreclosePenalty);

                              // Populate the same controller fields as
                              // Settlement Entry's existing inputs.
                              updateField("paymentAmount", quote);
                              updateField(
                                "discountAmount",
                                futureInterestWaiver,
                              );
                              updateField("advanceAdjustment", 0);
                              // PAISARULE_C137_R64_DIRECT_REMARKS_AUTOFILL
                              updateField("remarks", reason);
                              setPrecloseStage("confirmed");
                              setPrecloseDialogOpen(false);
                            }}
                            style={{
                              minHeight: 44,
                              borderRadius: 10,
                              border: 0,
                              background:
                                precloseAcknowledged &&
                                visiblePrecloseAmount !== null &&
                                precloseReason.replace(/\s/g, "").length >= 10
                                  ? "#15803D"
                                  : "#475569",
                              color: "#FFFFFF",
                              fontWeight: 800,
                              cursor: "pointer",
                              opacity: 1,
                            }}
                          >
                            CONFIRM PRECLOSE
                          </button>
                        </div>
                      </div>
                    </div>
                  ), document.body)}
                </div>
              </div>

              <span
                id="paisarule-preclose-pending"
                style={{
                  color:
                    "var(--finora-theme-text-primary, var(--text, #111827))",
                  fontSize: 11,
                  lineHeight: 1.5,
                }}
              >
                {precloseStage === "confirmed"
                  ? "PRECLOSE CONFIRMED — Review settlement before saving."
                  : precloseStage === "pending"
                    ? "PRECLOSE PENDING — Owner confirmation required."
                    : "PRECLOSE OFF — Normal Collection mode."}
              </span>
            </div>

            {/* ==============================================
                MANUAL VALUES
            ============================================== */}

            <div style={{ ...responsiveValueGridStyle, marginTop: 12 }}>
              <div
                style={{
                  ...collectionEntryStyles.valueCard,

                  ...(isManual ? collectionEntryStyles.valueCardActive : {}),
                }}
              >
                <span style={collectionEntryStyles.valueLabel}>Collection</span>

                <strong style={collectionEntryStyles.value}>
                  {currency(paymentAmount)}
                </strong>
              </div>

              <div
                style={{
                  ...collectionEntryStyles.valueCard,

                  ...(isManual ? collectionEntryStyles.valueCardActive : {}),
                }}
              >
                <span style={collectionEntryStyles.valueLabel}>Principal</span>

                <strong style={collectionEntryStyles.value}>
                  {currency(manualPrincipal)}
                </strong>
              </div>

              <div style={collectionEntryStyles.valueCard}>
                <span style={collectionEntryStyles.valueLabel}>Discount</span>

                <strong style={collectionEntryStyles.value}>
                  {currency(discountAmount)}
                </strong>
              </div>
            </div>
            {/* PAISARULE_C137_R10_FULL_WIDTH_AMOUNT_WORDS */}
            <div
              aria-label="Amount in Words"
              style={{
                width: "100%",
                minWidth: 0,
                boxSizing: "border-box",
                marginTop: 12,
                padding: "12px 14px",
                border:
                  "1px solid var(--finora-border, #d5dce5)",
                borderRadius: 10,
                background:
                  "var(--finora-surface, transparent)",
                display: "flex",
                flexDirection: "column",
                gap: 7,
              }}
            >
              <span
                style={{
                  color:
                    "var(--finora-theme-text-primary, var(--text, #111827))",
                  fontSize: 11,
                  fontWeight: 750,
                  letterSpacing: "0.03em",
                }}
              >
                AMOUNT IN WORDS
              </span>
              <strong
                aria-live="polite"
                style={{
                  color:
                    "var(--finora-theme-text-primary, var(--text, #111827))",
                  fontSize: 13,
                  fontWeight: 750,
                  lineHeight: 1.5,
                  overflowWrap: "anywhere",
                }}
              >
                {collectionAmountInWords(
                  Number(reviewData.paymentAmount),
                )}
              </strong>
            </div>
          </div>
        </section>
      </div>
    </section>
  );
}

// ============================================================
// END
// ============================================================
