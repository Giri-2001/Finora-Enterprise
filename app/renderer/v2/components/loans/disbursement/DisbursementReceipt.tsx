// ============================================================
// FINORA ENTERPRISE V2
//
// DISBURSEMENT STUDIO
// DISBURSEMENT RECEIPT
//
// RESPONSIBILITY:
// - Present disbursement receipt information
// - Presentation only
//
// ============================================================

import SummaryCard from "../../common/cards/SummaryCard";

import { formatRupee } from "../../../utils/currency/formatCurrency";

// ============================================================
// TYPES
// ============================================================

interface DisbursementReceiptProps {

  receiptNumber?: string;

  customerName?: string;

  amount?: number;

  paymentMode?: string;

}

// ============================================================
// COMPONENT
// ============================================================

function disbursementAmountInWords(amount: number): string {
  if (!Number.isFinite(amount) || amount < 0) {
    return "--";
  }

  const totalPaise = Math.round(amount * 100);

  if (!Number.isSafeInteger(totalPaise)) {
    return "--";
  }

  const ones = [
    "Zero", "One", "Two", "Three", "Four",
    "Five", "Six", "Seven", "Eight", "Nine",
    "Ten", "Eleven", "Twelve", "Thirteen",
    "Fourteen", "Fifteen", "Sixteen",
    "Seventeen", "Eighteen", "Nineteen"
  ];

  const tens = [
    "", "", "Twenty", "Thirty", "Forty",
    "Fifty", "Sixty", "Seventy", "Eighty",
    "Ninety"
  ];

  function words(n: number): string {
    if (n < 20) return ones[n];

    if (n < 100) {
      return tens[Math.floor(n / 10)] +
        (n % 10 ? " " + ones[n % 10] : "");
    }

    const units: Array<[number, string]> = [
      [10000000, "Crore"],
      [100000, "Lakh"],
      [1000, "Thousand"],
      [100, "Hundred"]
    ];

    for (const [value, label] of units) {
      if (n >= value) {
        const quotient = Math.floor(n / value);
        const remainder = n % value;

        return words(quotient) + " " + label +
          (remainder ? " " + words(remainder) : "");
      }
    }

    return "Zero";
  }

  const rupees = Math.floor(totalPaise / 100);
  const paise = totalPaise % 100;

  return words(rupees) +
    (rupees === 1 ? " Rupee" : " Rupees") +
    (paise
      ? " and " + words(paise) +
        (paise === 1 ? " Paisa" : " Paise")
      : "") +
    " Only.";
}

export default function DisbursementReceipt({

  receiptNumber = "--",

  customerName = "--",

  amount = 0,

}: DisbursementReceiptProps) {

  return (

    <SummaryCard
      title="Disbursement Receipt"
    >

      <span>
        Customer :
        <strong>
          {" "}
          {customerName}
        </strong>
      </span>

      <span>
        Amount :
        <strong>
          {" "}
          {formatRupee(amount)}
        </strong>
      </span>
      <span
        style={{
          display: "block",
          width: "100%",
          minWidth: 0,
          maxWidth: "100%",
          whiteSpace: "normal",
          overflowWrap: "anywhere",
          wordBreak: "normal",
          lineHeight: 1.5,
          boxSizing: "border-box"
        }}
      >
        Amount in Words :{" "}
        <strong>
          {disbursementAmountInWords(amount)}
        </strong>
      </span>

    </SummaryCard>

  );
}

// ============================================================
// END
// ============================================================
