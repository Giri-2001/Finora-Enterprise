import { formatFinoraDate } from "../../../../shared/finoraDateTimeDisplay";
// ============================================================
// FINORA ENTERPRISE OS™
//
// VIEW COLLECTION DETAILS
//
// RESPONSIBILITY:
// - Read-only persisted Collection transaction
// - Customer information
// - Loan information
// - Payment information
// - Settlement information
// - EMI information
// - Reference number
// - Remarks
// - Receipt / audit information
//
// IMPORTANT:
// - No persistence.
// - No repository access.
// - No service access.
// - No business mutation.
// ============================================================

import type { CSSProperties } from "react";

import {
  getVerifiedAllocationEvidence
} from "../CollectionAllocationEvidence.D521";

import type { CollectionReviewData } from "../CollectionReviewData";

import type { DocumentsStudioItem } from "../../loans/documents/DocumentsStudio";

import LoanDocuments from "../collectionStudio/LoanDocuments";
import CollectionEmiSchedule from "../collectionStudio/CollectionEmiSchedule";
import CollectionHistory from "../collectionStudio/CollectionHistory";

import { useTheme } from "../../../themes/provider";

import {
  pageStyle,
  headerStyle,
  headerLeftStyle,
  backButtonStyle,
  titleStyle,
  subtitleStyle,
  receiptBadgeStyle,
  contentGridStyle,
  lowerSectionSpacingStyle,
  columnStyle,
  sectionStyle,
  sectionTitleStyle,
  infoGridStyle,
  infoItemStyle,
  labelStyle,
  valueStyle,
  amountValueStyle,
  remarksStyle,
  statusStyle,
  footerStyle,
  responsiveCss,
} from "./ViewCollectionDetails.styles";

// PAISARULE B07-R2: display only. Preserve stored IDs.
function displayPaisaruleCollectionIdentity(
  value: string | null | undefined,
): string {
  return String(value ?? "").replace(
    /^FIN-(CUS|LOAN|RCP|COL)-/i,
    "PAISA-$1-",
  );
}


// ============================================================
// TYPES
// ============================================================

interface Props {
  collection: CollectionReviewData;

  loanDocuments?: DocumentsStudioItem[];

  onBack(): void;
}

type ThemeStyle = CSSProperties & Record<`--${string}`, string>;

// ============================================================
// HELPERS
// ============================================================

function safeNumber(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function formatCurrency(value: number | undefined): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",

    currency: "INR",

    maximumFractionDigits: 0,
  }).format(safeNumber(value));
}

function safeText(value: string | number | undefined): string {
  if (value === undefined || value === null || String(value).trim() === "") {
    return "--";
  }

  return String(value);
}

function formatDate(value: string | undefined): string {
  if (!value) return "--";
  const result = formatFinoraDate(value);
  return result === "\u2014" ? "--" : result;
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

function getCollectionType(collection: CollectionReviewData): string {
  if (collection.collectionType === "emi") {
    return "EMI Collection";
  }

  if (collection.selectedEmiNumbers?.length) {
    return "EMI Collection";
  }

  if (collection.collectionType === "manual") {
    return "Manual Collection";
  }

  return "Manual Collection";
}

// ============================================================
// COMPONENT
// ============================================================

export default function ViewCollectionDetails({
  collection,
  loanDocuments = [],
  onBack,
}: Props) {
  const { theme } = useTheme();

  const themeVariables: ThemeStyle = {
    "--finora-theme-background-page": theme.colors.background.page,

    "--finora-theme-background-surface": theme.colors.background.surface,

    "--finora-theme-background-surface-muted":
      theme.colors.background.surfaceMuted,

    "--finora-theme-text-primary": theme.colors.text.primary,

    "--finora-theme-text-secondary": theme.colors.text.secondary,

    "--finora-theme-text-muted": theme.colors.text.muted,

    "--finora-theme-border-default": theme.colors.border.default,

    "--finora-theme-border-strong": theme.colors.border.strong,

    "--finora-theme-brand-primary": theme.colors.brand.primary,

    "--finora-theme-brand-accent-soft": theme.colors.brand.accentSoft,

    "--finora-theme-success": theme.colors.status.success,

    "--finora-theme-success-soft": theme.colors.status.successSoft,
  };

  // PAISARULE_R199B_R88F5D
  // Native or reconstructed evidence must pass
  // the same financial reconciliation boundary.
  const allocation =
    getVerifiedAllocationEvidence(collection);

  const hasNoExplicitSelection =
    Array.isArray(collection.selectedEmiNumbers) &&
    collection.selectedEmiNumbers.length === 0;

  

  function sumAllocation(
    field:
      | "scheduledAmount"
      | "emiRemaining"
      | "penaltyRemaining"
  ): number {

    return (
      allocation?.allocations.reduce(
        (total, row) =>
          total + Math.round(row[field] * 100),
        0
      ) ?? 0
    ) / 100;
  }

  function formatAllocationMoney(
    value: number
  ): string {

    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      minimumFractionDigits: 0,
      maximumFractionDigits: 2
    }).format(value);
  }

  const selectedEmis = collection.selectedEmiNumbers?.length
    ? collection.selectedEmiNumbers.join(", ")
    : "No EMI selected";

  return (
    <main
      className="finora-view-collection-page"
      style={{
        ...pageStyle,
        ...themeVariables,
      }}
    >
      <header className="finora-view-collection-header" style={headerStyle}>
        <div style={headerLeftStyle}>
          <button type="button" onClick={onBack} style={backButtonStyle}>
            ← Back
          </button>

          <div>
            <h1 style={titleStyle}>View Collection Details</h1>

            <p style={subtitleStyle}>
              Read-only persisted collection transaction.
            </p>
          </div>
        </div>

        <span style={receiptBadgeStyle}>
          {displayPaisaruleCollectionIdentity(collection.receiptNumber) || "No Receipt"}
        </span>
      </header>

      <div className="finora-view-collection-grid" style={contentGridStyle}>
        {/* LEFT */}

        <div style={columnStyle}>
          <section style={sectionStyle}>
            <h2 style={sectionTitleStyle}>Customer Information</h2>

            <div
              className="finora-view-collection-info-grid"
              style={infoGridStyle}
            >
              <Info label="Customer Name" value={collection.customerName} />

              <Info label="Customer ID" value={displayPaisaruleCollectionIdentity(collection.customerId)} />

              <Info label="Phone Number" value={collection.customerPhone} />

              <Info
                label="Collection Type"
                value={getCollectionType(collection)}
              />
            </div>
          </section>

          <section style={sectionStyle}>
            <h2 style={sectionTitleStyle}>Loan Information</h2>

            <div
              className="finora-view-collection-info-grid"
              style={infoGridStyle}
            >
              <Info label="Loan Number" value={displayPaisaruleCollectionIdentity(collection.loanNumber)} />

              <Info label="Loan Date" value={formatDate(collection.loanDate)} />

              <Info
                label="Original Principal"
                value={typeof collection.loanAmount === "number" && collection.loanAmount > 0 ? formatCurrency(collection.loanAmount) : "Not recorded"}
              />

              <Info
                label="Interest Rate"
                value={typeof collection.loanInterestRate === "number" && Number.isFinite(collection.loanInterestRate) ? `${collection.loanInterestRate}%` : "Not recorded"}
              />


            </div>
          </section>

          <section style={sectionStyle}>
            <h2 style={sectionTitleStyle}>Payment Details</h2>

            <div
              className="finora-view-collection-info-grid"
              style={infoGridStyle}
            >
              <Info
                label="Collected Amount"
                value={formatCurrency(collection.paymentAmount)}
                amount
              />

              <Info label="Payment Method" value={collection.paymentMethod?.toUpperCase()} />

              <Info
                label="Reference Number"
                value={collection.paymentReference}
              />

              <Info
                label="Receipt Date"
                value={formatDate(collection.receiptDate)}
              />
            </div>
          </section>

          <section style={sectionStyle}>
            <h2 style={sectionTitleStyle}>Remarks</h2>

            <div style={remarksStyle}>
              {collection.remarks?.trim()
                ? collection.remarks
                : "No remarks recorded for this collection."}
            </div>
          </section>
        </div>

        {/* RIGHT */}

        <div style={columnStyle}>
          <section style={sectionStyle}>
            <h2 style={sectionTitleStyle}>EMI Information</h2>

            <div
              className="finora-view-collection-info-grid"
              style={infoGridStyle}
            >
              <Info label="Selected EMI Numbers" value={selectedEmis} />

              {allocation && (
                <>
                  <Info
                    label="Allocated EMI Numbers"
                    value={allocation.allocatedEmiNumbers
                      .map(number =>
                        String(number).padStart(2, "0")
                      )
                      .join(", ")}
                  />

                  <Info
                    label="Allocated EMI Scheduled Amount"
                    value={formatAllocationMoney(
                      sumAllocation("scheduledAmount")
                    )}
                  />
                </>
              )}

              <Info
                label="Selected EMI Scheduled Amount"
                value={
                  collection.receiptSnapshot?.scheduleAvailable &&
                  collection.selectedEmiNumbers?.length &&
                  collection.selectedEmiNumbers.every(number =>
                    collection.receiptSnapshot?.installments.some(row =>
                      row.number === number &&
                      Number.isFinite(row.amount)
                    )
                  )
                    ? formatCurrency(
                        collection.receiptSnapshot.installments
                          .filter(row =>
                            collection.selectedEmiNumbers?.includes(row.number)
                          )
                          .reduce((total,row)=>total+row.amount,0)
                      )
                    : (hasNoExplicitSelection ? "Not applicable" : "Not recorded")
                }
              />

              

              

              {allocation && (
                <>
                  <Info
                    label="Future Due (Allocated, Before Payment)"
                    value={formatAllocationMoney(
                      allocation.futureDueBefore
                    )}
                  />

                  <Info
                    label="Remaining Allocated Payable"
                    value={formatAllocationMoney(
                      sumAllocation("emiRemaining") +
                      sumAllocation("penaltyRemaining")
                    )}
                  />
                </>
              )}
            </div>
          </section>

          <section style={sectionStyle}>
            <h2 style={sectionTitleStyle}>Settlement Details</h2>

            <div
              className="finora-view-collection-info-grid"
              style={infoGridStyle}
            >
              <Info
                label="Penalty Received"
                value={formatCurrency(collection.penaltyAmount)}
              />

              {allocation && (
                <Info
                  label="Remaining Allocated Penalty"
                  value={formatAllocationMoney(
                    sumAllocation("penaltyRemaining")
                  )}
                />
              )}

              <Info
                label="Discount"
                value={formatCurrency(collection.discountAmount)}
              />

              <Info
                label="EMI Waiver"
                value={
                  typeof collection.emiWaiverAmount === "number" &&
                  typeof collection.penaltyWaiverAmount === "number" &&
                  Number.isFinite(collection.emiWaiverAmount) &&
                  Number.isFinite(collection.penaltyWaiverAmount) &&
                  collection.emiWaiverAmount >= 0 &&
                  collection.penaltyWaiverAmount >= 0 &&
                  Math.round(collection.emiWaiverAmount * 100) +
                    Math.round(collection.penaltyWaiverAmount * 100) ===
                    Math.round(collection.discountAmount * 100)
                    ? formatCurrency(collection.emiWaiverAmount)
                    : "Not recorded"
                }
              />

              <Info
                label="Penalty Waiver"
                value={
                  typeof collection.emiWaiverAmount === "number" &&
                  typeof collection.penaltyWaiverAmount === "number" &&
                  Number.isFinite(collection.emiWaiverAmount) &&
                  Number.isFinite(collection.penaltyWaiverAmount) &&
                  collection.emiWaiverAmount >= 0 &&
                  collection.penaltyWaiverAmount >= 0 &&
                  Math.round(collection.emiWaiverAmount * 100) +
                    Math.round(collection.penaltyWaiverAmount * 100) ===
                    Math.round(collection.discountAmount * 100)
                    ? formatCurrency(collection.penaltyWaiverAmount)
                    : "Not recorded"
                }
              />

              <Info
                label="Advance Adjustment"
                value={formatCurrency(collection.advanceAdjustment)}
              />

              <Info
                label="Outstanding"
                value={formatCurrency(collection.outstandingBalance)}
                amount
              />
            </div>
          </section>
          <section style={sectionStyle}>
            <h2 style={sectionTitleStyle}>Receipt & Audit</h2>

            <div
              className="finora-view-collection-info-grid"
              style={infoGridStyle}
            >
              <Info label="Receipt Number" value={displayPaisaruleCollectionIdentity(collection.receiptNumber)} />

              <div style={infoItemStyle}>
                <span style={labelStyle}>Status</span>

                <span style={statusStyle}>{collection.status}</span>
              </div>


              <Info
                label="Updated At" value={formatPaisaruleServerTimestamp(collection.updatedAt)}
              />
              <Info
                label="Generated At"
                value={formatPaisaruleServerTimestamp(collection.createdAt)}
              />
            </div>
          </section>

          
        </div>
      </div>
      <div style={lowerSectionSpacingStyle}>
        <LoanDocuments documents={loanDocuments} loanId={collection?.loanId ?? ""} customerId={collection?.customerId ?? ""} />
      </div>

      <div style={lowerSectionSpacingStyle}>
        <CollectionEmiSchedule
          key={collection.receiptNumber}
          loanId={collection.loanId}
          receiptSnapshot={collection.receiptSnapshot}
          historical
        />
      </div>

      <div style={lowerSectionSpacingStyle}>
        <CollectionHistory loanId={collection.loanId} />
      </div>

      <footer style={footerStyle}>
        <button type="button" onClick={onBack} style={backButtonStyle}>
          ← Back to Collections Office
        </button>
      </footer>

      <style>{responsiveCss}</style>
    </main>
  );
}

// ============================================================
// INFO ITEM
// ============================================================

function Info({
  label,
  value,
  amount = false,
}: {
  label: string;

  value: string | number | undefined;

  amount?: boolean;
}) {
  return (
    <div style={infoItemStyle}>
      <span style={labelStyle}>{label}</span>

      <span style={amount ? amountValueStyle : valueStyle}>
        {safeText(value)}
      </span>
    </div>
  );
}

// ============================================================
// END
// ============================================================
