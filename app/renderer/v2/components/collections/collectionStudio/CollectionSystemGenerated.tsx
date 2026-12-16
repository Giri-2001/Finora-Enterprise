import { subscribePaisaruleBusinessFocusRefresh } from "../../../utils/paisaruleBusinessFocusRefresh";
// ============================================================
// FINORA ENTERPRISE OS™
//
// COLLECTION STUDIO™
//
// SYSTEM GENERATED
//
// RESPONSIBILITY
//
// - Display system calculated collection values
// - Show remaining principal due
// - Show current authoritative loan outstanding
// - Calculate accrued interest from loan date
// - Show late fee / penalty
// - Show generated total
// - React immediately to successful collection updates
// - Keep calculated values locked from manual editing
//
// IMPORTANT
//
// - Original principal comes from reviewData.loanAmount.
// - Current collectible balance comes from
//   reviewData.outstandingBalance.
// - Previous collections come only through CollectionService.
// - No repository access.
// - No StorageManager access.
// - No localStorage access.
// - No EMI schedule calculation here.
// - No duplicate financial persistence.
//
// PRINCIPAL DUE RULE
//
// Principal Due is:
//
//   original principal
//   - cumulative collections received
//
// Example:
//
//   Original Principal = ₹15,000
//   Collected          = ₹900
//
//   Principal Due      = ₹14,100
//
// Principal Due can never go below zero.
//
// GENERATED TOTAL RULE
//
// Outstanding Balance follows the authoritative current Loan
// outstanding balance.
//
// Example:
//
//   Original collectible outstanding = ₹16,550
//   Collection                       = ₹900
//
//   Outstanding Balance                  = ₹15,650
//
// Therefore:
//
//   Principal Due
//
// and:
//
//   Outstanding Balance
//
// intentionally represent different financial concepts.
//
// ACCRUED INTEREST
//
// Accrued interest is informational and is calculated from the
// remaining principal due using the monthly flat-interest rate
// and elapsed calendar days.
//
// It is NOT added again to Outstanding Balance because the current
// authoritative Loan outstanding already represents the
// persisted collectible balance.
//
// CLOSED LOAN
//
// When current outstanding becomes zero:
//
//   Principal Due      = ₹0
//   Accrued Interest   = ₹0
//   Late Fee / Penalty = ₹0
//   Outstanding Balance    = ₹0
//
// LIVE REFRESH
//
// PaymentDetails dispatches:
//
//   FINORA_LOAN_UPDATED
//   FINORA_COLLECTION_UPDATED
//
// after persistence.
//
// This component reloads cumulative collection history through
// CollectionService when either event fires.
//
// ICON STANDARD
//
// - Lucide React icons only
// - No emoji icons
// - No image icons
// - No local colour palette
// - Icon colours come from FINORA Theme Engine
//
// VERSION : 2.3
// STATUS  : Production
// ============================================================

// ============================================================
// IMPORTS
// ============================================================

import { Capacitor } from "@capacitor/core";
import { useEffect, useState } from "react";
import { createVerifiedCollectionTransport } from "../../../storage/adapters/paisaruleCloudCollectionTransport.D521";

import { LockKeyhole } from "lucide-react";

import { useResponsive } from "../../../utils/responsive";

import { createCollectionSystemFinancialListStyle } from "../../../utils/responsive/collections/collectionStudio.layout";

import { collectionSystemGeneratedStyles } from "./CollectionSystemGenerated.styles";

import { useCollectionController } from "../controller";

import {
  collectionFinancialScopeKey,
  fetchCollectionCloudLoan,
  originalPrincipalDueFromLoan,
  originalContractualInterestFromLoan,
} from "../../../services/loan/collectionCloudFinancialReader.D521";

import { loadCollections } from "../../../services/collection/collectionService";
import { formatCurrency } from "../../../utils/currency/formatCurrency";

// ============================================================
// HELPERS
// ============================================================

/**
 * FINORA financial rounding rule.
 *
 * Examples:
 *
 * 13.49 -> 13
 * 13.50 -> 14
 * 13.51 -> 14
 */
function roundFinancialValue(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }

  return Math.round(value);
}

/**
 * Convert an unknown value into a safe, non-negative,
 * finite financial number.
 */
function safeFinancialNumber(value: unknown): number {
  const parsed = Number(value ?? 0);

  if (!Number.isFinite(parsed) || parsed < 0) {
    return 0;
  }

  return parsed;
}

/**
 * Determine whether the controller contains a genuine
 * authoritative outstanding value.
 *
 * IMPORTANT:
 *
 * Zero is valid.
 *
 * Zero means the Loan has been fully settled and MUST NOT
 * cause fallback to the original principal.
 */
function hasAuthoritativeOutstanding(value: unknown): boolean {
  if (value === null || value === undefined || value === "") {
    return false;
  }

  const parsed = Number(value);

  return Number.isFinite(parsed) && parsed >= 0;
}

/**
 * Convert persisted dates into local calendar dates without
 * allowing timezone conversion to move the intended date.
 */
function parseCalendarDate(value: string): Date | null {
  const raw = String(value ?? "").trim();

  if (!raw) {
    return null;
  }

  // ==========================================================
  // YYYY-MM-DD
  // ==========================================================

  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);

  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);

    const month = Number(dateOnlyMatch[2]);

    const day = Number(dateOnlyMatch[3]);

    const date = new Date(year, month - 1, day);

    if (
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    ) {
      return null;
    }

    return date;
  }

  // ==========================================================
  // ISO / DEFENSIVE FALLBACK
  // ==========================================================

  const parsed = new Date(raw);

  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

/**
 * Return elapsed calendar days between the Loan Business Date
 * and the active Collection Business Date.
 *
 * The end date must come from the authenticated Login Date.
 * The device clock must never control operational calculations.
 *
 * Same Business Date:
 *
 *   0 days
 *
 * Previous day â†’ Collection Business Date:
 *
 *   1 day
 *
 * Collection date before Loan date:
 *
 *   0 days
 */
function getElapsedLoanDays(
  loanDateValue: string,
  collectionBusinessDateValue: string,
): number {
  const loanDate =
    parseCalendarDate(
      loanDateValue,
    );

  const collectionBusinessDate =
    parseCalendarDate(
      collectionBusinessDateValue,
    );

  if (
    !loanDate ||
    !collectionBusinessDate
  ) {
    return 0;
  }

  const millisecondsPerDay =
    24 * 60 * 60 * 1000;

  const difference =
    collectionBusinessDate.getTime() -
    loanDate.getTime();

  if (difference <= 0) {
    return 0;
  }

  return Math.floor(
    difference /
      millisecondsPerDay,
  );
}

/**
 * FINORA monthly flat-interest informational calculation.
 *
 * Remaining Principal Due is used as the current interest
 * basis.
 */
function calculateAccruedInterest(
  principalDue: number,
  monthlyInterestRate: number,
  elapsedDays: number,
): number {
  if (!Number.isFinite(principalDue) || principalDue <= 0) {
    return 0;
  }

  if (!Number.isFinite(monthlyInterestRate) || monthlyInterestRate <= 0) {
    return 0;
  }

  if (!Number.isFinite(elapsedDays) || elapsedDays <= 0) {
    return 0;
  }

  const monthlyInterest = principalDue * (monthlyInterestRate / 100);

  const dailyInterest = monthlyInterest / 30;

  const accruedInterest = dailyInterest * elapsedDays;

  return roundFinancialValue(accruedInterest);
}


type PremiumCycleInstallment = {
  dueDate: string;
  installmentAmount: number;
  interestAmount: number;
  paidAmount: number;
  waivedAmount: number;
  penaltyAmount: number;
  penaltyPaidAmount: number | null;
  penaltyWaivedAmount: number | null;
  status: string;
};

type PremiumScheduleMeta = {
  finalDueDate: string;
  cycleDay: number;
  lateFee: number;
  rows: PremiumCycleInstallment[];
};

function readPersistedScheduleRows(
  loan: unknown,
): Array<Record<string, unknown>> {
  if (!loan || typeof loan !== "object") {
    return [];
  }

  const record =
    loan as Record<string, unknown>;

  const candidates = [
    record.schedule,
    record.emiSchedule,
    record.installments,
  ];

  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate.filter(
        (
          row,
        ): row is Record<string, unknown> =>
          Boolean(
            row &&
              typeof row === "object",
          ),
      );
    }
  }

  return [];
}

function resolvePremiumScheduleMeta(
  loan: unknown,
): PremiumScheduleMeta | null {
  if (!loan || typeof loan !== "object") {
    return null;
  }

  const record =
    loan as Record<string, unknown>;

  const rows =
    readPersistedScheduleRows(loan);

  const normalizedRows = rows
    .map((row) => {
      const date = parseCalendarDate(
        String(row.dueDate ?? row.date ?? row.installmentDate ?? ""),
      );
      const interestAmount = Number(row.interestAmount);
      const installmentAmount = Number(row.installmentAmount);
      if (
        !date ||
        !Number.isFinite(interestAmount) || interestAmount < 0 ||
        !Number.isFinite(installmentAmount) || installmentAmount <= 0
      ) {
        return null;
      }
      return {
        dueDate: [
          date.getFullYear(),
          String(date.getMonth() + 1).padStart(2, "0"),
          String(date.getDate()).padStart(2, "0"),
        ].join("-"),
        installmentAmount,
        interestAmount,
        paidAmount: safeFinancialNumber(row.paidAmount),
        waivedAmount: safeFinancialNumber(row.waivedAmount),
        penaltyAmount: safeFinancialNumber(row.penaltyAmount),
        penaltyPaidAmount:
          typeof row.penaltyPaidAmount === "number" &&
          Number.isFinite(row.penaltyPaidAmount) &&
          row.penaltyPaidAmount >= 0
            ? row.penaltyPaidAmount
            : null,
        penaltyWaivedAmount:
          typeof row.penaltyWaivedAmount === "number" &&
          Number.isFinite(row.penaltyWaivedAmount) &&
          row.penaltyWaivedAmount >= 0
            ? row.penaltyWaivedAmount
            : null,
        status: String(row.status ?? "Pending").trim().toLowerCase(),
      };
    });

  // Do not publish a customer-facing settlement figure from partial data.
  if (normalizedRows.some((row) => row === null)) {
    const dates = rows
      .map((row) => parseCalendarDate(
        String(row.dueDate ?? row.date ?? row.installmentDate ?? ""),
      ))
      .filter((date): date is Date => date !== null)
      .sort((left, right) => left.getTime() - right.getTime());
    if (dates.length === 0) {
      return null;
    }
    return {
      finalDueDate: formatCalendarKey(dates[dates.length - 1]),
      cycleDay: Math.max(...dates.map((date) => date.getDate())),
      lateFee: safeFinancialNumber(record.lateFee),
      rows: [],
    };
  }

  const sortedRows = normalizedRows
    .filter((row): row is PremiumCycleInstallment => row !== null)
    .sort((left, right) => left.dueDate.localeCompare(right.dueDate));

  if (sortedRows.length > 0) {
    const finalRow = sortedRows[sortedRows.length - 1];
    const cycleDay = Math.max(
      ...sortedRows.map((row) => Number(row.dueDate.slice(8, 10))),
    );
    return {
      finalDueDate: finalRow.dueDate,
      cycleDay,
      lateFee: safeFinancialNumber(record.lateFee),
      rows: sortedRows,
    };
  }

  // Legacy final EMI date remains visible, but no payoff is guessed.
  const fallbackDate = parseCalendarDate(String(record.dueDate ?? ""));
  return fallbackDate
    ? {
        finalDueDate: formatCalendarKey(fallbackDate),
        cycleDay: fallbackDate.getDate(),
        lateFee: safeFinancialNumber(record.lateFee),
        rows: [],
      }
    : null;
}

function formatCalendarKey(
  date: Date,
): string {
  const year =
    date.getFullYear();

  const month =
    String(
      date.getMonth() + 1,
    ).padStart(2, "0");

  const day =
    String(
      date.getDate(),
    ).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function formatPremiumDate(
  value: string,
): string {
  const date =
    parseCalendarDate(value);

  if (!date) {
    return "--";
  }

  return [
    String(date.getDate()).padStart(2, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
    date.getFullYear(),
  ].join("/");
}

function buildPremiumCycleDate(
  year: number,
  monthIndex: number,
  requestedDay: number,
): Date {
  const maximumDay =
    new Date(
      year,
      monthIndex + 1,
      0,
    ).getDate();

  return new Date(
    year,
    monthIndex,
    Math.min(
      Math.max(1, requestedDay),
      maximumDay,
    ),
  );
}

function resolveNextPremiumCycleDate(
  businessDateValue: string,
  cycleDay: number,
): Date | null {
  const businessDate =
    parseCalendarDate(
      businessDateValue,
    );

  if (
    !businessDate ||
    !Number.isFinite(cycleDay) ||
    cycleDay <= 0
  ) {
    return null;
  }

  let candidate =
    buildPremiumCycleDate(
      businessDate.getFullYear(),
      businessDate.getMonth(),
      cycleDay,
    );

  /*
   * "Next Cycle" always means the upcoming cycle.
   * If today itself is the collection day, move to next month.
   */
  if (
    candidate.getTime() <=
    businessDate.getTime()
  ) {
    candidate =
      buildPremiumCycleDate(
        businessDate.getMonth() === 11
          ? businessDate.getFullYear() + 1
          : businessDate.getFullYear(),
        businessDate.getMonth() === 11
          ? 0
          : businessDate.getMonth() + 1,
        cycleDay,
      );
  }

  return candidate;
}

/**
 * Read-only cycle payoff for the single "Close By Next Cycle" card.
 * The selected business date is inclusive of the current due date.
 * Interest is taken from persisted EMI rows, not daily accrual.
 * Penalty rows already carrying a recorded penalty are historical
 * collections, not a second unpaid charge.
 */
// PAISARULE_R199B_R88E_PENDING_PENALTY
// Loan-level pending penalty, independent of EMI selection.
// Display only; never authorizes financial persistence.
function calculatePendingSchedulePenalty(
  meta: PremiumScheduleMeta | null,
  businessDateValue: string,
): number | null {
  const date = parseCalendarDate(businessDateValue);

  if (!meta || !date || meta.rows.length === 0) {
    return null;
  }

  const businessKey = formatCalendarKey(date);
  const lateFee = Math.round(meta.lateFee * 100);

  if (!Number.isSafeInteger(lateFee) || lateFee < 0) {
    return null;
  }

  let total = 0;

  for (const row of meta.rows) {
    const status = row.status.trim().toLowerCase();

    const settled =
      status === "paid" ||
      status === "overdue paid" ||
      status === "preclosed";

    const assessed = Math.round(row.penaltyAmount * 100);
    const amount = Math.round(row.installmentAmount * 100);
    const paid = Math.round(row.paidAmount * 100);
    const waived = Math.round(row.waivedAmount * 100);

    if (
      ![assessed, amount, paid, waived].every(
        value => Number.isSafeInteger(value) && value >= 0
      ) ||
      paid + waived > amount
    ) {
      return null;
    }

    if (assessed > 0) {
      if (
        row.penaltyPaidAmount === null ||
        row.penaltyWaivedAmount === null
      ) {
        // Do not re-assess proven settled legacy EMI debt.
        if (settled && paid + waived === amount) {
          continue;
        }

        return null;
      }

      const penaltyPaid = Math.round(
        row.penaltyPaidAmount * 100
      );

      const penaltyWaived = Math.round(
        row.penaltyWaivedAmount * 100
      );

      if (
        ![penaltyPaid, penaltyWaived].every(
          value => Number.isSafeInteger(value) && value >= 0
        ) ||
        penaltyPaid + penaltyWaived > assessed
      ) {
        return null;
      }

      const residual =
        assessed - penaltyPaid - penaltyWaived;

      if (settled && residual !== 0) {
        return null;
      }

      total += residual;

    } else {
      if (
        (row.penaltyPaidAmount ?? 0) > 0 ||
        (row.penaltyWaivedAmount ?? 0) > 0
      ) {
        return null;
      }

      if (
        !settled &&
        paid + waived < amount &&
        row.dueDate < businessKey
      ) {
        total += lateFee;
      }
    }

    if (!Number.isSafeInteger(total)) {
      return null;
    }
  }

  return total / 100;
}

function calculateCycleCloseAmount(
  meta: PremiumScheduleMeta | null,
  businessDateValue: string,
  principalDue: number,
  monthlyInterestRate: number,
): { amount: number; penaltyIncluded: number } | null {
  const businessDate = parseCalendarDate(businessDateValue);
  if (!meta || !businessDate || meta.rows.length === 0) {
    return null;
  }

  const businessKey = formatCalendarKey(businessDate);
  const nextDue = meta.rows.find((row) => row.dueDate >= businessKey);
  let closingDueKey = nextDue?.dueDate ?? meta.finalDueDate;
  let additionalCycles = 0;

  if (!nextDue) {
    let cursor = parseCalendarDate(meta.finalDueDate);
    if (!cursor) {
      return null;
    }
    while (closingDueKey < businessKey && additionalCycles < 1200) {
      const nextMonth = cursor.getMonth() + 1;
      cursor = buildPremiumCycleDate(
        cursor.getFullYear() + Math.floor(nextMonth / 12),
        nextMonth % 12,
        meta.cycleDay,
      );
      closingDueKey = formatCalendarKey(cursor);
      additionalCycles += 1;
    }
    if (closingDueKey < businessKey) {
      return null;
    }
  }

  // Authoritative principal due already reflects principal repayments.
  // Within each installment, treat interest as settled first;
  // never subtract the same EMI cash again from principal due.
  const interestSettled = meta.rows.reduce(
    (sum, row) => sum + Math.min(
      row.interestAmount,
      row.paidAmount + row.waivedAmount,
    ),
    0,
  );
  const scheduledInterest = meta.rows
    .filter((row) => row.dueDate <= closingDueKey)
    .reduce((sum, row) => sum + row.interestAmount, 0);
  const extendedInterest = additionalCycles * roundFinancialValue(
    principalDue * monthlyInterestRate / 100,
  );
  const unpaidInterest = Math.max(
    0,
    scheduledInterest + extendedInterest - interestSettled,
  );

  // PAISARULE_C132_R54_OVERDUE_ACCOUNTING
  // Assessed penalty is not proof of collected penalty.
  // Reject incomplete or inconsistent positive-penalty evidence.
  // PAISARULE_C132_R60_LEGACY_SETTLED
  // Match the established legacy manual-settlement compatibility.
  // This is a display-only quote policy, NOT payment evidence
  // and NOT authorization for Native Atomic Preclose Save.
  const legacySettledWithoutEvidence = (
    row: PremiumCycleInstallment,
  ): boolean => {
    const status = row.status.trim().toLowerCase();

    return (
      (
        status === "paid" ||
        status === "overdue paid" ||
        status === "preclosed"
      ) &&
      Math.abs(
        row.paidAmount + row.waivedAmount -
        row.installmentAmount,
      ) < 0.000001 &&
      (
        row.penaltyPaidAmount === null ||
        row.penaltyWaivedAmount === null
      )
    );
  };

  const invalidPenaltyEvidence = meta.rows.some((row) => {
    if (row.penaltyAmount <= 0) return false;

    // Historical fully-settled EMI: do not re-assess
    // an unproven legacy penalty as a new payable fee.
    if (legacySettledWithoutEvidence(row)) return false;

    if (
      row.penaltyPaidAmount === null ||
      row.penaltyWaivedAmount === null
    ) {
      return true;
    }

    return (
      row.penaltyPaidAmount + row.penaltyWaivedAmount >
        row.penaltyAmount + 0.000001
    );
  });

  if (invalidPenaltyEvidence) {
    return null;
  }

  const recordedUnpaidPenalty = meta.rows.reduce(
    (sum, row) =>
      sum + (legacySettledWithoutEvidence(row) ? 0 : Math.max(
        0,
        row.penaltyAmount -
          (row.penaltyPaidAmount ?? 0) -
          (row.penaltyWaivedAmount ?? 0),
      )),
    0,
  );

  // Only missed installments without a persisted assessment
  // receive a newly estimated late fee.
  const unpaidPenaltyCount = meta.rows.filter((row) =>
    row.dueDate < businessKey &&
    row.paidAmount + row.waivedAmount < row.installmentAmount &&
    row.penaltyAmount <= 0 &&
    row.status !== "overdue paid" &&
    row.status !== "paid" &&
    row.status !== "preclosed"
  ).length;
  const extendedMissedCycles = Math.max(0, additionalCycles - 1);
  const estimatedUnpaidPenalty =
    (unpaidPenaltyCount + extendedMissedCycles) * meta.lateFee;

  // PAISARULE_C137_R53_R1
  // Display-only breakdown. Never authorize Native settlement.
  const penaltyIncluded = roundFinancialValue(
    recordedUnpaidPenalty + estimatedUnpaidPenalty,
  );

  return {
    amount: roundFinancialValue(
      principalDue + unpaidInterest + penaltyIncluded,
    ),
    penaltyIncluded,
  };
}

// ============================================================
// COMPONENT
// ============================================================

export default function CollectionSystemGenerated() {
  const { reviewData } = useCollectionController();

  // ==========================================================
  // FINORA RESPONSIVE ENGINE
  // ==========================================================

  const { viewport } = useResponsive();

  const responsiveFinancialListStyle = {
    ...collectionSystemGeneratedStyles.financialList,

    ...createCollectionSystemFinancialListStyle(viewport),

    // FINORA_AP03_R005_ANDROID_MOBILE_FINANCIAL_GRID
    // Android phone: eight cards in four rows, two per row.
    // Windows and tablet geometry remains unchanged.
    ...(Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === "android" &&
    viewport === "mobile"
      ? {
          gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
        }
      : {}),
  };

  // ==========================================================
  // AUTHORITATIVE PRINCIPAL DUE
  // ==========================================================
  //
  // Principal Due is resolved through LoanService from the
  // persisted contractual Loan schedule.
  //
  // IMPORTANT:
  //
  // - Total cash collections are NOT principal repayment.
  // - Interest payments do NOT reduce principal.
  // - Penalty / late fee does NOT reduce principal.
  // - Principal reduces only when the persisted schedule shows
  //   actual payment against a principal component.
  //
  // ==========================================================

  // PAISARULE_C134_R7_R2_TOTAL_PAID
  // Actual cash from saved Collections for the selected Loan.
  // Discount and waiver are never added to collected cash.
  const [totalPaidCash, setTotalPaidCash] =
    useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    let requestSerial = 0;

    const loanId = String(reviewData.loanId ?? "").trim();

    async function refreshTotalPaid(): Promise<void> {
      const requestId = ++requestSerial;

      setTotalPaidCash(null);

      if (!loanId) {
        return;
      }

      try {
        const collections = await loadCollections();

        if (cancelled || requestId !== requestSerial) {
          return;
        }

        if (!Array.isArray(collections)) {
          setTotalPaidCash(null);
          return;
        }

        let cashTotal = 0;

        for (const collection of collections) {
          if (String(collection.loanId ?? "").trim() !== loanId) {
            continue;
          }

          const amount = Number(collection.paymentAmount);

          if (
            !Number.isFinite(amount) ||
            amount < 0
          ) {
            setTotalPaidCash(null);
            return;
          }

          cashTotal += amount;
        }

        if (
          !Number.isFinite(cashTotal) ||
          cashTotal < 0 ||
          !Number.isSafeInteger(Math.round(cashTotal * 100))
        ) {
          setTotalPaidCash(null);
          return;
        }

        setTotalPaidCash(cashTotal);
      } catch (error) {
        if (!cancelled && requestId === requestSerial) {
          console.error(
            "PAISARULE TOTAL PAID LOAD FAILED:",
            error,
          );
          setTotalPaidCash(null);
        }
      }
    }

    void refreshTotalPaid();

    function handleTotalPaidRefresh(): void {
      void refreshTotalPaid();
    }

    window.addEventListener(
      "FINORA_COLLECTION_UPDATED",
      handleTotalPaidRefresh,
    );

    window.addEventListener(
      "FINORA_LOAN_UPDATED",
      handleTotalPaidRefresh,
    );

    return () => {
      cancelled = true;
      requestSerial += 1;

      window.removeEventListener(
        "FINORA_COLLECTION_UPDATED",
        handleTotalPaidRefresh,
      );

      window.removeEventListener(
        "FINORA_LOAN_UPDATED",
        handleTotalPaidRefresh,
      );
    };
  }, [reviewData.loanId]);
  // PAISARULE T154-R165
  // One scoped Cloud Loan snapshot supplies the existing
  // principal, interest and premium schedule calculations.

  const financialLoanId =
    String(reviewData.loanId ?? "").trim();

  const financialCustomerId =
    String(reviewData.customerId ?? "").trim();

  const financialScope =
    collectionFinancialScopeKey();

  const financialKey = JSON.stringify([
    financialScope,
    financialCustomerId,
    financialLoanId
  ]);

  const [financialSnapshot,setFinancialSnapshot] =
    useState<{
      key:string;
      principalDue:number;
      contractualInterest:number;
      premiumScheduleMeta:PremiumScheduleMeta | null;
    } | null>(null);

  const activeFinancialSnapshot =
    financialSnapshot?.key===financialKey &&
    financialScope
      ? financialSnapshot
      : null;

  // PAISARULE_R88H13T3A_SERVER_CLOSING_CARD
  // Preview only. Never authorizes a financial save.

  const closingDate =
    String(reviewData.receiptDate ?? "").trim();

  const closingOutstanding =
    reviewData.outstandingBalance;

  const [closingRefresh,setClosingRefresh]=
    useState(0);

  const closingEligible=
    Boolean(
      financialScope &&
      financialLoanId &&
      financialCustomerId &&
      closingDate &&
      typeof closingOutstanding==="number" &&
      Number.isFinite(closingOutstanding) &&
      closingOutstanding>0
    );

  const closingKey=JSON.stringify([
    financialKey,
    closingDate,
    closingOutstanding,
    closingRefresh
  ]);

  const [closingQuote,setClosingQuote]=
    useState<{
      key:string;
      amount:number | null;
      status:"ready" | "unavailable";
    } | null>(null);

  useEffect(()=>{

    let closingQueued=false;
    let closingDisposed=false;

    // PAISARULE_R88H13T18C
    const refresh=()=>{

      if(closingDisposed || closingQueued)return;

      setClosingQuote(null);
      closingQueued=true;

      queueMicrotask(()=>{
        closingQueued=false;

        if(!closingDisposed){
          setClosingRefresh(value=>value+1);
        }
      });
    };

    const events=[
      "FINORA_LOAN_UPDATED",
      "FINORA_COLLECTION_UPDATED",
      "PAISARULE_COLLECTION_BRAND_REFRESH",
      "FINORA_COLLECTION_FORM_RESET",
      "online"
    ];

    for(const event of events){
      window.addEventListener(event,refresh);
    }

    const disposeFocus=
      subscribePaisaruleBusinessFocusRefresh(refresh);

    return ()=>{ closingDisposed=true;
      for(const event of events){
        window.removeEventListener(event,refresh);
      }

      disposeFocus();
    };

  },[]);

  useEffect(()=>{

    let cancelled=false;

    const controller=new AbortController();

    setClosingQuote(null);

    if(!closingEligible){
      return;
    }

    const isCurrent=()=>
      !cancelled &&
      !controller.signal.aborted &&
      collectionFinancialScopeKey()===financialScope;

    async function loadClosingQuote(){

      try{

        const result=await
          createVerifiedCollectionTransport().quote({

            loanId:financialLoanId,

            receiptDate:closingDate,

            mode:"DAILY_CLOSING",

            selectedEmiNumbers:[],

            discountAmount:0

          },controller.signal);

        if(!isCurrent())return;

        if(
          result.httpStatus!==200 ||
          result.data.success!==true
        ){
          throw Error("CLOSING_QUOTE_UNAVAILABLE");
        }

        const q=result.data.quote as Record<string,unknown>;

        if(
          q.mode!=="DAILY_CLOSING" ||
          q.previewOnly!==true ||
          q.loanId!==financialLoanId ||
          q.receiptDate!==closingDate ||
          q.collectionDate!==closingDate ||
          q.outstanding!==closingOutstanding ||
          typeof q.revision!=="string" ||
          !/^[1-9][0-9]*$/.test(q.revision) ||
          typeof q.totalPayable!=="number" ||
          !Number.isSafeInteger(q.totalPayable) ||
          q.totalPayable<=0
        ){
          throw Error("CLOSING_QUOTE_IDENTITY_MISMATCH");
        }

        setClosingQuote({
          key:closingKey,
          amount:q.totalPayable,
          status:"ready"
        });

      }catch{

        if(isCurrent()){

          setClosingQuote({
            key:closingKey,
            amount:null,
            status:"unavailable"
          });
        }
      }
    }

    void loadClosingQuote();

    return ()=>{
      cancelled=true;
      controller.abort();
    };

  },[closingKey,closingEligible]);

  const activeClosingQuote=
    closingEligible &&
    closingQuote?.key===closingKey
      ? closingQuote
      : null;

  const closingAmountDisplay=
    !closingEligible
      ? "--"
      : activeClosingQuote?.status==="ready" &&
        activeClosingQuote.amount!==null
        ? currency(activeClosingQuote.amount)
        : activeClosingQuote?.status==="unavailable"
          ? "Unavailable"
          : "Loading...";

  const authoritativePrincipalDue =
    activeFinancialSnapshot?.principalDue ?? null;

  const contractualInterestCap =
    activeFinancialSnapshot?.contractualInterest ?? null;

  const premiumScheduleMeta =
    activeFinancialSnapshot?.premiumScheduleMeta ?? null;

  useEffect(()=>{

    let disposed=false;

    let requestSerial=0;

    let controller:AbortController | null=null;

    async function refreshFinancialSnapshot():Promise<void>{

      const serial=++requestSerial;

      controller?.abort();

      controller=new AbortController();

      const signal=controller.signal;

      setFinancialSnapshot(null);

      if(
        !financialScope ||
        !financialLoanId ||
        !financialCustomerId
      ){
        return;
      }

      function isCurrent():boolean{

        return (
          !disposed &&
          !signal.aborted &&
          serial===requestSerial &&
          collectionFinancialScopeKey()===financialScope
        );
      }

      try{

        const loan=await fetchCollectionCloudLoan(
          financialLoanId,
          signal
        );

        if(!isCurrent())return;

        if(
          !loan ||
          loan.id!==financialLoanId ||
          loan.customerId!==financialCustomerId
        ){

          throw Error(
            "COLLECTION_FINANCIAL_IDENTITY_MISMATCH"
          );
        }

        const principalDue=
          originalPrincipalDueFromLoan(loan);

        const contractualInterest=
          originalContractualInterestFromLoan(loan);

        const schedule=
          resolvePremiumScheduleMeta(loan);

        if(
          typeof principalDue!=="number" ||
          !Number.isFinite(principalDue) ||
          principalDue<0 ||
          typeof contractualInterest!=="number" ||
          !Number.isFinite(contractualInterest) ||
          contractualInterest<0 ||
          !schedule ||
          schedule.rows.length===0
        ){

          throw Error(
            "COLLECTION_FINANCIAL_SNAPSHOT_INVALID"
          );
        }

        if(!isCurrent())return;

        setFinancialSnapshot({

          key:financialKey,

          principalDue,

          contractualInterest,

          premiumScheduleMeta:schedule

        });

        console.info(
          "PAISARULE_COLLECTION_FINANCIAL_READ_PASS"
        );

      }catch{

        if(isCurrent()){

          setFinancialSnapshot(null);

          console.warn(
            "PAISARULE_COLLECTION_FINANCIAL_READ_FAILED"
          );
        }
      }
    }

    let financialQueued=false;

    function refresh():void{

      if(disposed || financialQueued)return;

      financialQueued=true;

      queueMicrotask(()=>{
        financialQueued=false;

        if(!disposed){
          void refreshFinancialSnapshot();
        }
      });
    }

    refresh();

    window.addEventListener(
      "FINORA_LOAN_UPDATED",refresh
    );

    window.addEventListener(
      "FINORA_COLLECTION_UPDATED",refresh
    );

    const disposeBusinessFocus_refresh = subscribePaisaruleBusinessFocusRefresh(refresh);

    window.addEventListener(
      "online",refresh
    );

    return ()=>{

      disposed=true;

      requestSerial++;

      controller?.abort();

      window.removeEventListener(
        "FINORA_LOAN_UPDATED",refresh
      );

      window.removeEventListener(
        "FINORA_COLLECTION_UPDATED",refresh
      );

      disposeBusinessFocus_refresh();

      window.removeEventListener(
        "online",refresh
      );
    };

  },[
    financialScope,
    financialLoanId,
    financialCustomerId,
    financialKey
  ]);

  // ==========================================================
  // ORIGINAL PRINCIPAL
  // ==========================================================
  //
  // This is ALWAYS Loan.amount.
  //
  // Example:
  //
  // Loan Principal = ₹15,000
  //
  // It must never initially display:
  //
  // ₹16,550
  //
  // because ₹16,550 is the collectible outstanding balance,
  // not the original principal.
  //
  // ==========================================================

  const originalPrincipal = roundFinancialValue(
    safeFinancialNumber(reviewData.loanAmount),
  );

  // ==========================================================
  // AUTHORITATIVE CURRENT OUTSTANDING
  // ==========================================================

  const currentOutstanding = roundFinancialValue(
    hasAuthoritativeOutstanding(reviewData.outstandingBalance)
      ? safeFinancialNumber(reviewData.outstandingBalance)
      : originalPrincipal,
  );

  // ==========================================================
  // CLOSED LOAN
  // ==========================================================

  const loanClosed = currentOutstanding <= 0;

  // ==========================================================
  // PRINCIPAL DUE
  // ==========================================================
  //
  // Required FINORA behaviour:
  //
  // Original Principal
  // -
  // Cumulative Collections
  //
  // Example:
  //
  // ₹15,000
  // - ₹900
  // --------
  // ₹14,100
  //
  // When the persisted Loan outstanding reaches zero,
  // Principal Due is forced to zero.
  //
  // ==========================================================

  const principalDue = loanClosed
    ? 0
    : roundFinancialValue(
        authoritativePrincipalDue !== null
          ? authoritativePrincipalDue
          : originalPrincipal,
      );

  // ==========================================================
  // MONTHLY INTEREST RATE
  // ==========================================================

  const monthlyInterestRate = safeFinancialNumber(reviewData.loanInterestRate);

  // ==========================================================
  // ELAPSED DAYS
  // ==========================================================

  const elapsedDays =
    getElapsedLoanDays(
      reviewData.loanDate,
      reviewData.receiptDate,
    );

  // ==========================================================
  // ACCRUED INTEREST
  // ==========================================================
  //
  // Informational calculation only.
  //
  // IMPORTANT:
  //
  // This amount is NOT added again to Outstanding Balance because
  // currentOutstanding already represents the authoritative
  // persisted collectible Loan balance.
  //
  // ==========================================================

  const rawAccruedInterest = loanClosed
    ? 0
    : calculateAccruedInterest(
        principalDue,
        monthlyInterestRate,
        elapsedDays,
      );

  const accruedInterest = loanClosed
    ? 0
    : roundFinancialValue(
        contractualInterestCap !== null
          ? Math.min(
              rawAccruedInterest,
              contractualInterestCap,
            )
          : rawAccruedInterest,
      );

  // ==========================================================
  // LATE FEE
  // ==========================================================

  // PAISARULE_R199B_R88E_LOAN_PENDING_DISPLAY
  const pendingSchedulePenalty = !activeFinancialSnapshot
    ? null
    : loanClosed
      ? 0
      : calculatePendingSchedulePenalty(
          premiumScheduleMeta,
          reviewData.receiptDate,
        );

  // PAISARULE_R199B_R88G3B
  // Presentation-only penalty authority.
  // Never derive a loan payoff from the current
  // transaction's received penalty.
  const preclosePreviewPenalty =
    pendingSchedulePenalty;

  // ==========================================================
  // GENERATED TOTAL
  // ==========================================================
  //
  // AUTHORITATIVE CURRENT OUTSTANDING.
  //
  // Example:
  //
  // Initial outstanding = ₹16,550
  //
  // Collection = ₹900
  //
  // Outstanding Balance = ₹15,650
  //
  // ==========================================================

  const generatedTotal = loanClosed ? 0 : currentOutstanding;


  // ==========================================================
  // PREMIUM COLLECTION INTELLIGENCE
  // ==========================================================
  //
  // Existing FINORA accounting values above remain untouched.
  //
  // These values are projection-only and never persist.
  //
  // ==========================================================

  const finalEmiDate =
    premiumScheduleMeta?.finalDueDate ??
    "";

  const nextCycleDate =
    premiumScheduleMeta
      ? resolveNextPremiumCycleDate(
          reviewData.receiptDate,
          premiumScheduleMeta.cycleDay,
        )
      : null;

  const nextCycleDateKey =
    nextCycleDate
      ? formatCalendarKey(
          nextCycleDate,
        )
      : "";

  /*
   * Contract interest that has not yet been earned.
   *
   * Existing Outstanding includes the contractual collectible
   * balance, so this future portion is the potential concession
   * available for an early close.
   */
  // PAISARULE_C137_R16_INTEREST_REMAINING
  // Presentation only: remaining contractual interest.
  // Principal and penalties are excluded.
  const interestRemaining: number | null =
    loanClosed
      ? 0
      : contractualInterestCap === null || !premiumScheduleMeta
        ? null
        : (() => {
            const rows = premiumScheduleMeta.rows;

            if (
              !Number.isFinite(contractualInterestCap) ||
              contractualInterestCap < 0 ||
              rows.length === 0
            ) {
              return null;
            }

            let scheduledInterestTotal = 0;
            let settledInterestTotal = 0;

            for (const row of rows) {
              const interest = row.interestAmount;
              const paid = row.paidAmount;
              const waived = row.waivedAmount;

              if (
                !Number.isFinite(interest) ||
                !Number.isFinite(paid) ||
                !Number.isFinite(waived) ||
                interest < 0 ||
                paid < 0 ||
                waived < 0
              ) {
                return null;
              }

              scheduledInterestTotal += interest;

              settledInterestTotal += Math.min(
                interest,
                paid + waived,
              );
            }

            // Fail closed on inconsistent contractual schedules.
            if (
              Math.abs(
                scheduledInterestTotal - contractualInterestCap
              ) > 0.01
            ) {
              return null;
            }

            return roundFinancialValue(
              Math.max(
                0,
                contractualInterestCap - settledInterestTotal,
              ),
            );
          })();
  const unearnedInterestToday =
    loanClosed ||
    contractualInterestCap === null
      ? 0
      : Math.max(
          0,
          contractualInterestCap -
            accruedInterest,
        );

  /*
   * Overdue Interest begins only AFTER the final scheduled EMI.
   *
   * It intentionally does not stop merely because the original
   * schedule has matured.
   *
   * It stops only when the authoritative Loan is closed.
   */
  const overdueDaysToday =
    loanClosed ||
    !finalEmiDate
      ? 0
      : getElapsedLoanDays(
          finalEmiDate,
          reviewData.receiptDate,
        );

  const overdueInterest =
    loanClosed
      ? 0
      : calculateAccruedInterest(
          principalDue,
          monthlyInterestRate,
          overdueDaysToday,
        );

  /*
   * CLOSE TODAY
   *
   * Current authoritative contractual balance
   * - future / unearned contractual interest
   * + post-maturity overdue interest.
   */
  // PAISARULE_R88G3B_PREVIEW_CALCULATION
  // Post-maturity settlement may include additional
  // cycles. Require the server quote for that case.
  const closePreviewAvailable =
    loanClosed ||
    (
      Boolean(activeFinancialSnapshot) &&
      preclosePreviewPenalty !== null &&
      Number.isFinite(preclosePreviewPenalty) &&
      preclosePreviewPenalty >= 0 &&
      overdueDaysToday === 0
    );

  const minimumCloseToday =
    loanClosed
      ? 0
      : !closePreviewAvailable ||
          preclosePreviewPenalty === null
        ? null
        : roundFinancialValue(
            principalDue +
              overdueInterest +
              preclosePreviewPenalty,
          );

  const closeToday =
    loanClosed
      ? 0
      : minimumCloseToday === null ||
          preclosePreviewPenalty === null
        ? null
        : roundFinancialValue(
            Math.max(
              minimumCloseToday,
              currentOutstanding -
                unearnedInterestToday +
                overdueInterest +
                preclosePreviewPenalty,
            ),
          );
  // PAISARULE_R88G3B_PREVIEW_CALCULATION_END



  const projectedElapsedDays =
    loanClosed ||
    !nextCycleDateKey
      ? elapsedDays
      : getElapsedLoanDays(
          reviewData.loanDate,
          nextCycleDateKey,
        );

  const projectedRawContractInterest =
    loanClosed
      ? 0
      : calculateAccruedInterest(
          principalDue,
          monthlyInterestRate,
          projectedElapsedDays,
        );

  const projectedContractInterest =
    loanClosed
      ? 0
      : contractualInterestCap !== null
        ? Math.min(
            projectedRawContractInterest,
            contractualInterestCap,
          )
        : projectedRawContractInterest;

  const projectedUnearnedInterest =
    loanClosed ||
    contractualInterestCap === null
      ? 0
      : Math.max(
          0,
          contractualInterestCap -
            projectedContractInterest,
        );

  const projectedOverdueDays =
    loanClosed ||
    !finalEmiDate ||
    !nextCycleDateKey
      ? 0
      : getElapsedLoanDays(
          finalEmiDate,
          nextCycleDateKey,
        );

  const projectedOverdueInterest =
    loanClosed
      ? 0
      : calculateAccruedInterest(
          principalDue,
          monthlyInterestRate,
          projectedOverdueDays,
        );

  /*
   * CLOSE BY NEXT CYCLE
   *
   * The next cycle keeps moving month-by-month even after the
   * original final EMI date.
   */
  const calculatedCycleClose = loanClosed
    ? 0
    : calculateCycleCloseAmount(
        premiumScheduleMeta,
        reviewData.receiptDate,
        principalDue,
        monthlyInterestRate,
      );

  // No fallback to daily accrual when EMI schedule is unavailable.
  const closeByNextCycle =
    typeof calculatedCycleClose === "object" &&
    calculatedCycleClose !== null
      ? calculatedCycleClose.amount
      : calculatedCycleClose;

  // PAISARULE_C132_R57_QUOTE_REPLAY
  const [quoteRequestEpoch, setQuoteRequestEpoch] = useState(0);

  useEffect(() => {
    function handleQuoteRequest(event: Event): void {
      const detail = (event as CustomEvent<unknown>).detail;

      if (!detail || typeof detail !== "object") {
        return;
      }

      const request = detail as Record<string, unknown>;
      const requestedLoanId = String(request.loanId ?? "").trim();
      const requestedDate = String(request.receiptDate ?? "").trim();

      if (
        requestedLoanId &&
        requestedLoanId === String(reviewData.loanId ?? "").trim() &&
        requestedDate === String(reviewData.receiptDate ?? "").trim()
      ) {
        setQuoteRequestEpoch((previous) => previous + 1);
      }
    }

    window.addEventListener(
      "PAISARULE_PRECLOSE_CYCLE_QUOTE_REQUEST",
      handleQuoteRequest,
    );

    return () => {
      window.removeEventListener(
        "PAISARULE_PRECLOSE_CYCLE_QUOTE_REQUEST",
        handleQuoteRequest,
      );
    };
  }, [reviewData.loanId, reviewData.receiptDate]);

  // PAISARULE_C132_R56_PRECLOSE_UI_SIGNAL
  // Presentation data only. This event never authorizes Save.
  // Bind the value to its Loan and Collection Date to reject
  // stale results when the Owner switches transactions.
  useEffect(() => {
    const loanId = String(reviewData.loanId ?? "").trim();
    const receiptDate = String(reviewData.receiptDate ?? "").trim();

    // PAISARULE_C143_R4_IMMEDIATE_PRECLOSE_QUOTE
    // Preclose uses the amount required to close on the selected
    // Collection Date. EMI Cycle Closure remains informational.
    const validAmount = closeToday !== null && Number.isFinite(closeToday) &&
      closeToday >= 0 &&
      Number.isSafeInteger(Math.round(closeToday * 100)) &&
      Math.abs(
        closeToday * 100 -
        Math.round(closeToday * 100),
      ) < 0.000001;

    const amount =
      activeFinancialSnapshot &&
      loanId &&
      /^\d{4}-\d{2}-\d{2}$/.test(receiptDate) &&
      validAmount
        ? closeToday
        : null;

    window.dispatchEvent(
      new CustomEvent("PAISARULE_PRECLOSE_CYCLE_QUOTE", {
        detail: {
          loanId,
          receiptDate,
          amount,
          penaltyIncluded: amount === null ? null : preclosePreviewPenalty,
        },
      }),
    );
  }, [
    reviewData.loanId,
    reviewData.receiptDate,
    closeToday,
    preclosePreviewPenalty,
    quoteRequestEpoch,
    activeFinancialSnapshot,
  ]);

  // ==========================================================
  // CURRENCY
  // ==========================================================

  function currency(value: number): string {
    return `₹ ${formatCurrency(roundFinancialValue(value))}`;
  }

  // ==========================================================
  // RENDER
  // ==========================================================

  return (
    <section style={collectionSystemGeneratedStyles.panel}>
      {/* ====================================================
          HEADER
      ==================================================== */}

      <header style={collectionSystemGeneratedStyles.header}>
        <div style={collectionSystemGeneratedStyles.titleGroup}>
          <LockKeyhole
            aria-hidden="true"
            style={collectionSystemGeneratedStyles.lock}
            size={24}
            strokeWidth={2}
          />

          <div>
            <h2 style={collectionSystemGeneratedStyles.title}>
              System (Auto Calculated)
            </h2>
          </div>
        </div>
      </header>

      {/* ====================================================
          FINANCIAL VALUES
      ==================================================== */}

      <div style={responsiveFinancialListStyle}>
        {/* ==================================================
            PRINCIPAL DUE
        ================================================== */}

        <div style={collectionSystemGeneratedStyles.financialRow}>
          <span style={collectionSystemGeneratedStyles.financialLabel}>
            Principal Due
          </span>

          <strong style={collectionSystemGeneratedStyles.financialValue}>
            {activeFinancialSnapshot ? currency(principalDue) : "--"}
          </strong>
        </div>

        {/* ==================================================
            INTEREST REMAINING
        ================================================== */}

        <div style={collectionSystemGeneratedStyles.financialRow}>
          <span style={collectionSystemGeneratedStyles.financialLabel}>
            Interest Remaining
          </span>

          <strong style={collectionSystemGeneratedStyles.financialValue}>
            {interestRemaining === null ? "--" : currency(interestRemaining)}
          </strong>
        </div>

        {/* ==================================================
            ACCRUED INTEREST
        ================================================== */}

        <div style={collectionSystemGeneratedStyles.financialRow}>
          <span style={collectionSystemGeneratedStyles.financialLabel}>
            Interest Generated
          </span>

          <strong style={collectionSystemGeneratedStyles.financialValue}>
            {activeFinancialSnapshot && reviewData.receiptDate ? currency(accruedInterest) : "--"}
          </strong>
        </div>

        {/* ==================================================
            INTEREST BASIS
        ================================================== */}

        <div style={collectionSystemGeneratedStyles.financialRow}>
          <span style={collectionSystemGeneratedStyles.financialLabel}>
            Interest Basis
          </span>

          <strong style={collectionSystemGeneratedStyles.financialValue}>
            {monthlyInterestRate}% × {elapsedDays} day
            {elapsedDays === 1 ? "" : "s"}
          </strong>
        </div>

        {/* ==================================================
            TOTAL PAID - C134-R7-R2
        ================================================== */}

        <div style={collectionSystemGeneratedStyles.financialRow}>
          <span style={collectionSystemGeneratedStyles.financialLabel}>
            Total Paid
          </span>

          <strong style={collectionSystemGeneratedStyles.financialValue}>
            {totalPaidCash === null ? "--" : currency(totalPaidCash)}
          </strong>
        </div>

        {/* ==================================================
            CLOSE BY NEXT CYCLE
        ================================================== */}

        <div style={collectionSystemGeneratedStyles.financialRow}>
          <span style={collectionSystemGeneratedStyles.financialLabel}>
            EMI Cycle Closure
          </span>

          <strong style={collectionSystemGeneratedStyles.financialValue}>
            {!activeFinancialSnapshot || !reviewData.receiptDate || closeByNextCycle === null ? "--" : currency(closeByNextCycle)}
          </strong>
        </div>

        {/* ==================================================
            OVERDUE INTEREST
        ================================================== */}

        <div style={collectionSystemGeneratedStyles.financialRow}>
          <span style={collectionSystemGeneratedStyles.financialLabel}>
            Overdue Interest
          </span>

          <strong style={collectionSystemGeneratedStyles.financialValue}>
            {activeFinancialSnapshot && reviewData.receiptDate ? currency(overdueInterest) : "--"}
          </strong>
        </div>

        {/* ==================================================
            LATE FEE
        ================================================== */}

        <div style={collectionSystemGeneratedStyles.financialRow}>
          <span style={collectionSystemGeneratedStyles.financialLabel}>
            Pending Late Fee / Penalty
          </span>

          <strong style={collectionSystemGeneratedStyles.financialValue}>
            {pendingSchedulePenalty === null ? "Unavailable" : `₹ ${pendingSchedulePenalty.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`}
          </strong>
        </div>
      </div>

      {/* ====================================================
          GENERATED TOTAL
      ==================================================== */}

      <div style={collectionSystemGeneratedStyles.generatedTotal}>
        <span style={collectionSystemGeneratedStyles.generatedTotalLabel}>
          Outstanding Balance
        </span>

        <div
          style={{
            display: "grid",
            justifyItems: "end",
            gap: "6px",
          }}
        >
          <strong style={collectionSystemGeneratedStyles.generatedTotalValue}>
            {currency(generatedTotal)}
          </strong>

          <span style={collectionSystemGeneratedStyles.generatedTotalLabel}>
            Final EMI: {formatPremiumDate(finalEmiDate)}
          </span>
        </div>
      </div>

      {/* PAISARULE_R88H13T3A_CLOSING_CARD */}
      <div style={collectionSystemGeneratedStyles.generatedTotal}>
        <span style={collectionSystemGeneratedStyles.generatedTotalLabel}>
          Loan Closing Amount
        </span>

        <div
          style={{
            display: "grid",
            justifyItems: "end",
            gap: "6px",
          }}
        >
          <strong style={collectionSystemGeneratedStyles.generatedTotalValue} aria-live="polite">
            {closingAmountDisplay}
          </strong>

          <span style={collectionSystemGeneratedStyles.generatedTotalLabel}>
            Closing Date: {formatPremiumDate(closingDate)}
          </span>
        </div>
      </div>
    </section>
  );
}

// ============================================================
// END
// ============================================================


