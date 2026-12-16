import type {
  CollectionReviewData,
  CollectionAllocationEvidence,
  CollectionAllocationRow
} from "./CollectionReviewData";

import {
  getVerifiedAllocationEvidence
} from "./CollectionAllocationEvidence.D521";

// PAISARULE_R199B_R88F5C1
// Reconstruct presentation evidence from consecutive
// immutable receipts. Never write reconstructed data.

export function reconstructHistoricalAllocation(
  previous: CollectionReviewData,
  current: CollectionReviewData
): CollectionAllocationEvidence | null {

  try {

    function check(value: unknown): asserts value {
      if (!value) {
        throw Error("HISTORICAL_EVIDENCE_INVALID");
      }
    }

    function cents(value: unknown): number {

      check(
        typeof value === "number" &&
        Number.isFinite(value) &&
        value >= 0
      );

      const n = Math.round(value * 100);

      check(
        Number.isSafeInteger(n) &&
        Math.abs(value * 100 - n) < 0.000001
      );

      return n;
    }

    function dateOnly(value: unknown): string {

      check(
        typeof value === "string" &&
        /^\d{4}-\d{2}-\d{2}(?:T00:00:00(?:\.000)?Z)?$/
          .test(value)
      );

      const date = value.slice(0, 10);

      check(
        Number.isFinite(Date.parse(date)) &&
        new Date(date).toISOString().slice(0, 10) === date
      );

      return date;
    }

    // Native server evidence always takes priority.
    if (current.allocationEvidence !== undefined) {
      return getVerifiedAllocationEvidence(current);
    }

    const oldRecord =
      previous as unknown as Record<string, unknown>;

    const newRecord =
      current as unknown as Record<string, unknown>;

    // Require the same authenticated data scope.
    for (const field of [
      "ownerId",
      "businessId",
      "branchId"
    ]) {

      check(
        typeof oldRecord[field] === "string" &&
        oldRecord[field] !== "" &&
        oldRecord[field] === newRecord[field]
      );
    }

    check(
      previous.status === "Approved" &&
      current.status === "Approved" &&
      typeof current.loanId === "string" &&
      current.loanId !== "" &&
      previous.loanId === current.loanId &&
      previous.loanNumber === current.loanNumber &&
      previous.customerId === current.customerId &&
      current.advanceAdjustment === 0 &&
      newRecord.manualPrincipalReceived === 0 &&
      newRecord.futureInterestSaving === 0 &&
      current.outstandingBalance > 0 &&
      Array.isArray(current.selectedEmiNumbers) &&
      current.selectedEmiNumbers.length === 0
    );

    const receiptPattern =
      /^PAISA-RCP-(\d{6})-(\d{3})-(\d{3})$/;

    const oldNumber =
      receiptPattern.exec(previous.receiptNumber);

    const newNumber =
      receiptPattern.exec(current.receiptNumber);

    check(
      oldNumber &&
      newNumber &&
      oldNumber[1] === newNumber[1] &&
      oldNumber[2] === newNumber[2] &&
      Number(oldNumber[3]) > 0 &&
      Number(newNumber[3]) ===
        Number(oldNumber[3]) + 1 &&
      current.loanNumber ===
        "PAISA-LOAN-" +
        newNumber[1] + "-" + newNumber[2] &&
      previous.collectionNumber ===
        previous.receiptNumber.replace(
          "PAISA-RCP-", "PAISA-COL-"
        ) &&
      current.collectionNumber ===
        current.receiptNumber.replace(
          "PAISA-RCP-", "PAISA-COL-"
        )
    );

    const date = dateOnly(current.receiptDate);

    check(
      dateOnly(previous.receiptDate) <= date
    );

    const before = previous.receiptSnapshot;
    const after = current.receiptSnapshot;

    check(
      before &&
      after &&
      before.version === 1 &&
      after.version === 1 &&
      before.scheduleAvailable === true &&
      after.scheduleAvailable === true &&
      Array.isArray(before.installments) &&
      Array.isArray(after.installments) &&
      before.installments.length > 0 &&
      before.installments.length ===
        after.installments.length &&

      cents(before.amountReceived) ===
        cents(previous.paymentAmount) &&

      cents(before.penaltyReceived) ===
        cents(previous.penaltyAmount) &&

      cents(before.discountAmount) ===
        cents(previous.discountAmount) &&

      cents(before.remainingOutstanding) ===
        cents(previous.outstandingBalance) &&

      cents(before.remainingOutstanding) ===
        cents(after.previousOutstanding)
    );

    type SavedRow =
      typeof before.installments[number];

    const oldRows = new Map<number, SavedRow>();

    let beforeDebt = 0;

    for (const row of before.installments) {

      check(
        Number.isSafeInteger(row.number) &&
        row.number > 0 &&
        !oldRows.has(row.number)
      );

      const remaining =
        cents(row.amount) -
        cents(row.paidAmount) -
        cents(row.waivedAmount);

      check(remaining >= 0);

      beforeDebt += remaining;

      oldRows.set(row.number, row);
    }

    check(
      Number.isSafeInteger(beforeDebt) &&
      beforeDebt ===
        cents(before.remainingOutstanding)
    );

    function readPenalty(row: SavedRow) {

      const assessed = cents(row.penaltyAmount);

      if (assessed > 0) {

        check(
          row.penaltyPaidAmount !== undefined &&
          row.penaltyWaivedAmount !== undefined
        );
      }

      const paid =
        cents(row.penaltyPaidAmount ?? 0);

      const waived =
        cents(row.penaltyWaivedAmount ?? 0);

      check(paid + waived <= assessed);

      return { assessed, paid, waived };
    }

    const allocations: CollectionAllocationRow[] = [];

    const seen = new Set<number>();

    let today = 0;
    let previousDue = 0;
    let future = 0;

    for (const row of after.installments) {

      const old = oldRows.get(row.number);

      check(
        old &&
        !seen.has(row.number)
      );

      seen.add(row.number);

      const dueDate = dateOnly(row.dueDate);

      check(
        dateOnly(old.dueDate) === dueDate &&
        cents(old.amount) === cents(row.amount)
      );

      // Unchanged legacy rows need no reconstructed
      // penalty settlement evidence.
      if (JSON.stringify(old) === JSON.stringify(row)) {
        continue;
      }

      const locked = [
        "paid",
        "overdue paid",
        "advance paid",
        "preclosed"
      ].includes(
        String(old.status).trim().toLowerCase()
      );

      check(!locked);

      const oldPenalty = readPenalty(old);
      const newPenalty = readPenalty(row);

      const cash =
        cents(row.paidAmount) -
        cents(old.paidAmount);

      const waiver =
        cents(row.waivedAmount) -
        cents(old.waivedAmount);

      const penaltyCash =
        newPenalty.paid -
        oldPenalty.paid;

      const penaltyWaiver =
        newPenalty.waived -
        oldPenalty.waived;

      check(
        [
          cash, waiver,
          penaltyCash, penaltyWaiver
        ].every(n =>
          Number.isSafeInteger(n) && n >= 0
        )
      );

      // A newly assessed penalty is taken only from
      // persisted post-transaction evidence.
      // No current loan late fee is consulted.
      check(
        newPenalty.assessed === oldPenalty.assessed ||
        (
          oldPenalty.assessed === 0 &&
          newPenalty.assessed > 0 &&
          dueDate < date &&
          cents(old.amount) >
            cents(old.paidAmount) +
            cents(old.waivedAmount)
        )
      );

      if (
        cash + waiver +
        penaltyCash + penaltyWaiver === 0
      ) {
        continue;
      }

      const emiBefore =
        cents(old.amount) -
        cents(old.paidAmount) -
        cents(old.waivedAmount);

      const penaltyBefore =
        newPenalty.assessed -
        oldPenalty.paid -
        oldPenalty.waived;

      const remaining =
        cents(row.amount) -
        cents(row.paidAmount) -
        cents(row.waivedAmount);

      const penaltyRemaining =
        newPenalty.assessed -
        newPenalty.paid -
        newPenalty.waived;

      check(
        emiBefore >= 0 &&
        penaltyBefore >= 0 &&
        remaining >= 0 &&
        penaltyRemaining >= 0
      );

      const due = emiBefore + penaltyBefore;

      if (dueDate < date) {

        previousDue += due;

      } else if (dueDate === date) {

        today += due;

      } else {

        future += due;
      }

      allocations.push({

        emiNumber: row.number,
        dueDate,

        scheduledAmount:
          cents(row.amount) / 100,

        emiDueBefore: emiBefore / 100,

        penaltyDueBefore: penaltyBefore / 100,

        emiCashReceived: cash / 100,

        penaltyCashReceived: penaltyCash / 100,

        emiWaiver: waiver / 100,

        penaltyWaiver: penaltyWaiver / 100,

        emiRemaining: remaining / 100,

        penaltyRemaining: penaltyRemaining / 100
      });
    }

    check(
      seen.size === oldRows.size &&
      allocations.length > 0
    );

    allocations.sort(
      (a, b) => a.emiNumber - b.emiNumber
    );

    const evidence: CollectionAllocationEvidence = {

      version: 1,
      mode: "MANUAL",
      receiptDate: date,

      todayDueBefore: today / 100,
      previousDueBefore: previousDue / 100,
      futureDueBefore: future / 100,

      allocatedEmiNumbers:
        allocations.map(row => row.emiNumber),

      allocations
    };

    // Use the same validator as native server evidence.
    // Do not attach evidence to the original record.
    return getVerifiedAllocationEvidence({
      ...current,
      allocationEvidence: evidence
    });

  } catch {

    return null;
  }
}