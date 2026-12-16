import type { CollectionReviewData } from "../CollectionReviewData";
import { formatFinoraDate } from "../../../../shared/finoraDateTimeDisplay";
﻿/* ===========================================================
   FINORA ENTERPRISE OS™

   COLLECTION STUDIO™

   READ-ONLY EMI SCHEDULE

   RESPONSIBILITY

   - Display authoritative persisted Loan EMI schedule
   - Support View Collection Details audit workflow
   - Preserve persisted installment status
   - Preserve penalty / overdue presentation
   - Preserve partial-payment presentation
   - Preserve discount / waived settlement in remaining balance
   - Refresh after Loan / Collection updates
   - Read-only presentation

   IMPORTANT

   - No persistence
   - No repository access
   - No StorageManager access
   - No collection mutation
   - No EMI selection controls
   - No business-state mutation
=========================================================== */

import { useEffect, useMemo, useState } from "react";

import { CalendarCheck2 } from "lucide-react";

import { fetchLoan } from "../../../services/loan/loanService";

import { collectionEntryStyles } from "./CollectionEntry.styles";

import { collectionHistoryStyles } from "./CollectionHistory.styles";

// ============================================================
// TYPES
// ============================================================

interface Props {
  loanId?: string;
  receiptSnapshot?: CollectionReviewData["receiptSnapshot"];
  historical?: boolean;
}

interface EmiScheduleRecord {
  installmentNumber: number;

  dueDate: string;

  installmentAmount: number;

  paidAmount: number;

  waivedAmount: number;

  penaltyAmount: number;
  penaltyPaidAmount: number | null;
  penaltyWaivedAmount: number | null;

  status: string;

  receiptNumber?: string;

  paidDate?: string;
}

// ============================================================
// HELPERS
// ============================================================

function safeNumber(value: unknown): number {
  const number = Number(value);

  return Number.isFinite(number)
    ? Math.max(0, number)
    : 0;
}

function normalizeStatus(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

function formatCurrency(value: unknown): string {
  return `₹ ${safeNumber(value).toLocaleString("en-IN")}`;
}

function formatEmiDate(value: string): string {
  if (!value) return "--";

  const result = formatFinoraDate(value);

  return result === "\u2014" ? value : result;
}

function getRemainingAmount(
  installment: EmiScheduleRecord,
): number {
  // PAISARULE_C142_R7A_PRECLOSED_ZERO_BALANCE
  // A Preclosed EMI is a final non-collectible schedule row.
  // Any residual amount represents liability removed by preclosure,
  // not an amount still due from the customer.
  if (normalizeStatus(installment.status) === "preclosed") {
    return 0;
  }

  return Math.max(
    0,
    installment.installmentAmount -
      installment.paidAmount -
      installment.waivedAmount,
  );
}

function readPenaltyEvidence(value: unknown): number | null {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0
      ? value
      : null;
}

// PAISARULE_R199B_R88D_HISTORICAL_PENALTY
function getRemainingPenalty(
  row: EmiScheduleRecord
): number | null {
  const assessed = Math.round(row.penaltyAmount * 100);

  if (assessed === 0) {
    return (
      (row.penaltyPaidAmount ?? 0) === 0 &&
      (row.penaltyWaivedAmount ?? 0) === 0
    ) ? 0 : null;
  }

  if (
    row.penaltyPaidAmount === null ||
    row.penaltyWaivedAmount === null
  ) {
    return null;
  }

  const paid = Math.round(row.penaltyPaidAmount * 100);
  const waived = Math.round(row.penaltyWaivedAmount * 100);

  if (paid + waived > assessed) {
    return null;
  }

  return (assessed - paid - waived) / 100;
}

function getHistoricalDisplay(
  row: EmiScheduleRecord
): string {
  const status = normalizeStatus(row.status);
  const locked =
    status === "paid" ||
    status === "overdue paid" ||
    status === "preclosed";

  if (locked) {
    const penaltyPaid = row.penaltyPaidAmount;

    return formatCurrency(row.installmentAmount) +
      (penaltyPaid === null && row.penaltyAmount > 0
        ? " (Penalty unverified)"
        : penaltyPaid !== null && penaltyPaid > 0
          ? " + " + formatCurrency(penaltyPaid)
          : "");
  }

  const remaining = getRemainingAmount(row);
  const penalty = getRemainingPenalty(row);

  if (penalty === null) {
    return formatCurrency(remaining) +
      " + Penalty unverified";
  }

  return formatCurrency(remaining) +
    (penalty > 0
      ? " + " + formatCurrency(penalty)
      : "");
}

function getHistoricalTooltip(
  row: EmiScheduleRecord
): string {
  const penalty = getRemainingPenalty(row);
  const remaining = getRemainingAmount(row);

  const payable = penalty === null
    ? "Contract balance " + formatCurrency(remaining) +
      "; penalty unverified"
    : "Remaining payable " +
      formatCurrency(remaining + penalty);

  return payable +
    "; penalty assessed " +
    formatCurrency(row.penaltyAmount) +
    "; penalty paid " +
    (row.penaltyPaidAmount === null
      ? "Not recorded"
      : formatCurrency(row.penaltyPaidAmount)) +
    "; penalty waived " +
    (row.penaltyWaivedAmount === null
      ? "Not recorded"
      : formatCurrency(row.penaltyWaivedAmount));
}

function getStatusLabel(value: string): string {
  const normalizedStatus = normalizeStatus(value);

  if (normalizedStatus === "overdue paid") {
    return "OVERDUE PAID";
  }

  if (normalizedStatus === "preclosed") {
    return "PRECLOSED";
  }

  if (normalizedStatus === "paid") {
    return "PAID";
  }

  if (normalizedStatus === "overdue") {
    return "OVERDUE";
  }

  if (normalizedStatus === "partial") {
    return "PARTIAL";
  }

  return String(value || "Pending").toUpperCase();
}

// ============================================================
// COMPONENT
// ============================================================

export default function CollectionEmiSchedule({
  loanId,
  receiptSnapshot,
  historical = false,
}: Props) {
  const [schedule, setSchedule] =
    useState<EmiScheduleRecord[]>([]);

  const [loading, setLoading] =
    useState(true);

  const [loadError, setLoadError] =
    useState("");

  // ==========================================================
  // LOAD AUTHORITATIVE LOAN SCHEDULE
  // ==========================================================

  useEffect(() => {

    if (historical) {

      setSchedule([]);
      setLoading(false);
      setLoadError("");

      if (
        !loanId ||
        !receiptSnapshot?.scheduleAvailable ||
        !Array.isArray(receiptSnapshot.installments) ||
        receiptSnapshot.installments.length === 0
      ) {

        setLoadError(
          "Historical EMI snapshot is not available."
        );

        return;
      }

      try {

        const seen = new Set<number>();

        const rows = receiptSnapshot.installments.map(row => {

          if (
            !Number.isSafeInteger(row.number) ||
            row.number <= 0 ||
            seen.has(row.number) ||
            typeof row.dueDate !== "string" ||
            typeof row.status !== "string" ||
            ![
              row.amount,
              row.paidAmount,
              row.waivedAmount,
              row.penaltyAmount
            ].every(value =>
              typeof value === "number" &&
              Number.isFinite(value) &&
              value >= 0
            )
          ) {

            throw Error(
              "HISTORICAL_EMI_SNAPSHOT_INVALID"
            );
          }

          seen.add(row.number);

          return {

            installmentNumber: row.number,

            dueDate: row.dueDate,

            installmentAmount: row.amount,

            paidAmount: row.paidAmount,

            waivedAmount: row.waivedAmount,

            penaltyAmount: row.penaltyAmount,

            penaltyPaidAmount:
              readPenaltyEvidence(row.penaltyPaidAmount),

            penaltyWaivedAmount:
              readPenaltyEvidence(row.penaltyWaivedAmount),

            status: row.status

          };
        });

        rows.sort(
          (a,b) =>
            a.installmentNumber -
            b.installmentNumber
        );

        setSchedule(rows);

      } catch {

        setSchedule([]);

        setLoadError(
          "Unable to verify the saved EMI snapshot."
        );
      }

      return;
    }

    let cancelled = false;

    async function loadSchedule(): Promise<void> {
      const activeLoanId =
        String(loanId ?? "").trim();

      if (!activeLoanId) {
        if (!cancelled) {
          setSchedule([]);

          setLoadError("");

          setLoading(false);
        }

        return;
      }

      setLoading(true);

      setLoadError("");

      try {
        const loan =
          await fetchLoan(activeLoanId);

        if (cancelled) {
          return;
        }

        const rawSchedule =
          Array.isArray(
            (
              loan as
                | {
                    schedule?: unknown;
                  }
                | undefined
            )?.schedule,
          )
            ? (
                loan as {
                  schedule: Array<{
                    installmentNumber?: unknown;
                    dueDate?: unknown;
                    installmentAmount?: unknown;
                    paidAmount?: unknown;
                    waivedAmount?: unknown;
                    penaltyAmount?: unknown;
                    penaltyPaidAmount?: unknown;
                    penaltyWaivedAmount?: unknown;
                    status?: unknown;
                    receiptNumber?: unknown;
                    paidDate?: unknown;
                  }>;
                }
              ).schedule
            : [];

        const normalizedSchedule =
          rawSchedule
            .map(
              (
                installment,
              ): EmiScheduleRecord => ({
                installmentNumber:
                  safeNumber(
                    installment.installmentNumber,
                  ),

                dueDate:
                  String(
                    installment.dueDate ?? "",
                  ),

                installmentAmount:
                  safeNumber(
                    installment.installmentAmount,
                  ),

                paidAmount:
                  safeNumber(
                    installment.paidAmount,
                  ),

                waivedAmount:
                  safeNumber(
                    installment.waivedAmount,
                  ),

                penaltyAmount:
                  safeNumber(
                    installment.penaltyAmount,
                  ),

                penaltyPaidAmount:
                  readPenaltyEvidence(
                    installment.penaltyPaidAmount,
                  ),

                penaltyWaivedAmount:
                  readPenaltyEvidence(
                    installment.penaltyWaivedAmount,
                  ),

                status:
                  String(
                    installment.status ??
                      "Pending",
                  ),

                receiptNumber:
                  String(
                    installment.receiptNumber ??
                      "",
                  ),

                paidDate:
                  String(
                    installment.paidDate ??
                      "",
                  ),
              }),
            )
            .filter(
              (installment) =>
                installment.installmentNumber > 0,
            )
            .sort(
              (a, b) =>
                a.installmentNumber -
                b.installmentNumber,
            );

        setSchedule(normalizedSchedule);
      } catch (error) {
        console.error(
          "PAISARULE VIEW EMI SCHEDULE LOAD ERROR:",
          error,
        );

        if (!cancelled) {
          setSchedule([]);

          setLoadError(
            "Unable to load the EMI schedule for this loan.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadSchedule();

    function handleRefresh(): void {
      void loadSchedule();
    }

    window.addEventListener(
      "FINORA_LOAN_UPDATED",
      handleRefresh,
    );

    window.addEventListener(
      "FINORA_COLLECTION_UPDATED",
      handleRefresh,
    );

    return () => {
      cancelled = true;

      window.removeEventListener(
        "FINORA_LOAN_UPDATED",
        handleRefresh,
      );

      window.removeEventListener(
        "FINORA_COLLECTION_UPDATED",
        handleRefresh,
      );
    };
  }, [loanId, historical, receiptSnapshot]);

  // ==========================================================
  // TOTAL CONTRACTUAL BALANCE
  // ==========================================================

  const totalBalance =
    useMemo(
      () =>
        schedule.reduce(
          (total, installment) =>
            total +
            getRemainingAmount(
              installment,
            ),
          0,
        ),
      [schedule],
    );

  // ==========================================================
  // RENDER
  // ==========================================================

  return (
    <section
      aria-label="EMI Schedule"
      style={
        collectionHistoryStyles.section
      }
    >
      {/* ======================================================
          HEADER
      ====================================================== */}

      <div
        style={
          collectionHistoryStyles.header
        }
      >
        <div
          style={
            collectionHistoryStyles.headerTitle
          }
        >
          <CalendarCheck2
            aria-hidden="true"
            style={
              collectionHistoryStyles.headerIcon
            }
          />

          <div
            style={
              collectionHistoryStyles.headerContent
            }
          >
            <h2
              style={
                collectionHistoryStyles.title
              }
            >
              EMI SCHEDULE
            </h2>

            <p
              style={
                collectionHistoryStyles.subtitle
              }
            >
              {historical ? "Installment schedule captured at the time of this collection." : "Authoritative persisted installment schedule for this loan."}
            </p>
          </div>
        </div>
      </div>

      {/* ======================================================
          LOADING / ERROR / EMPTY
      ====================================================== */}

      {loading ? (
        <div
          style={
            collectionEntryStyles.loadingSchedule
          }
        >
          Loading EMI schedule...
        </div>
      ) : loadError ? (
        <div
          style={
            collectionEntryStyles.errorSchedule
          }
        >
          {loadError}
        </div>
      ) : schedule.length === 0 ? (
        <div
          style={
            collectionEntryStyles.emptySchedule
          }
        >
          No EMI schedule is stored for this loan.
        </div>
      ) : (
        <div
          style={{
            ...collectionEntryStyles.schedule,
            overflow: "auto",
          }}
        >
          {/* ==================================================
              TABLE HEADER
          ================================================== */}

          <div
            style={{
              ...collectionEntryStyles.scheduleTableHeader,

              gridTemplateColumns:
                "minmax(90px, 0.8fr) minmax(130px, 1fr) minmax(150px, 1fr) minmax(130px, 0.9fr)",
            }}
          >
            <span>EMI</span>

            <span>DUE DATE</span>

            <span>AMOUNT</span>

            <span>STATUS</span>
          </div>

          {/* ==================================================
              TABLE ROWS
          ================================================== */}

          <div
            style={
              collectionEntryStyles.scheduleTable
            }
          >
            {schedule.map(
              (installment) => {
                const normalizedStatus =
                  normalizeStatus(
                    installment.status,
                  );

                const statusStyle = {
                  ...collectionEntryStyles.status,

                  ...(
                    normalizedStatus ===
                      "paid" ||
                    normalizedStatus ===
                      "overdue paid"
                      ? collectionEntryStyles.statusPaid
                      : normalizedStatus ===
                          "preclosed"
                        ? collectionEntryStyles.statusPreclosed
                        : normalizedStatus ===
                            "overdue"
                          ? collectionEntryStyles.statusOverdue
                          : collectionEntryStyles.statusPending
                  ),
                };

                const displayedAmount = getHistoricalDisplay(installment);

                return (
                  <div
                    key={
                      installment.installmentNumber
                    }
                    style={{
                      ...collectionEntryStyles.scheduleTableRow,

                      gridTemplateColumns:
                        "minmax(90px, 0.8fr) minmax(130px, 1fr) minmax(150px, 1fr) minmax(130px, 0.9fr)",
                    }}
                  >
                    <span
                      style={{
                        ...collectionEntryStyles.emiName,
                        fontSize: "12px",
                      }}
                    >
                      EMI{" "}
                      {
                        installment.installmentNumber
                      }
                    </span>

                    <span
                      style={{
                        ...collectionEntryStyles.scheduleTableCell,
                        fontSize: "12px",
                      }}
                    >
                      {formatEmiDate(
                        installment.dueDate,
                      )}
                    </span>

                    <strong
                      style={{
                        ...collectionEntryStyles.emiAmount,
                        fontSize: "14px",
                      }}
                      title={getHistoricalTooltip(installment)}
                    >
                      {displayedAmount}
                    </strong>

                    <span
                      style={{
                        ...statusStyle,
                        fontSize: "9px",
                      }}
                    >
                      {getStatusLabel(
                        installment.status,
                      )}
                    </span>
                  </div>
                );
              },
            )}

            {/* ================================================
                TOTAL BALANCE
            ================================================ */}

            <div
              style={{
                ...collectionEntryStyles.emiTotalRow,

                gridTemplateColumns:
                  "minmax(90px, 0.8fr) minmax(130px, 1fr) minmax(150px, 1fr) minmax(130px, 0.9fr)",
              }}
            >
              <strong
                style={{
                  ...collectionEntryStyles.emiTotalLabel,
                  fontSize: "12px",
                }}
              >
                CONTRACT BALANCE
              </strong>

              <span />

              <strong
                style={{
                  ...collectionEntryStyles.emiTotalAmount,
                  fontSize: "14px",
                }}
              >
                {formatCurrency(
                  totalBalance,
                )}
              </strong>

              <span />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

// ============================================================
// END
// ============================================================
