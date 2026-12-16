import type {
  CollectionReviewData,
  CollectionAllocationEvidence
} from "./CollectionReviewData";

// PAISARULE_R199B_R88F5B
// Presentation evidence only.
// No persistence, quote or settlement authorization.

export function getVerifiedAllocationEvidence(
  collection: CollectionReviewData
): CollectionAllocationEvidence | null {

  try {

    function check(value: unknown): asserts value {
      if (!value) {
        throw Error("ALLOCATION_EVIDENCE_INVALID");
      }
    }

    function cents(value: unknown): number {

      check(
        typeof value === "number" &&
        Number.isFinite(value) &&
        value >= 0
      );

      const result = Math.round(value * 100);

      check(
        Number.isSafeInteger(result) &&
        Math.abs(value * 100 - result) < 0.000001
      );

      return result;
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

    const evidence = collection.allocationEvidence;
    const snapshot = collection.receiptSnapshot;

    check(
      collection.status === "Approved" &&
      evidence &&
      evidence.version === 1 &&
      evidence.mode === "MANUAL" &&
      snapshot &&
      snapshot.version === 1 &&
      snapshot.scheduleAvailable === true &&
      collection.advanceAdjustment === 0 &&
      Array.isArray(collection.selectedEmiNumbers) &&
      collection.selectedEmiNumbers.length === 0 &&
      Array.isArray(snapshot.selectedEmiNumbers) &&
      snapshot.selectedEmiNumbers.length === 0 &&
      Array.isArray(snapshot.installments) &&
      Array.isArray(evidence.allocations) &&
      Array.isArray(evidence.allocatedEmiNumbers) &&
      evidence.allocations.length > 0 &&
      evidence.allocations.length <= 999
    );

    const date = dateOnly(collection.receiptDate);

    check(evidence.receiptDate === date);

    check(
      cents(snapshot.amountReceived) ===
        cents(collection.paymentAmount) &&
      cents(snapshot.penaltyReceived) ===
        cents(collection.penaltyAmount) &&
      cents(snapshot.discountAmount) ===
        cents(collection.discountAmount) &&
      cents(snapshot.remainingOutstanding) ===
        cents(collection.outstandingBalance)
    );

    const schedule = new Map<
      number,
      typeof snapshot.installments[number]
    >();

    let remainingDebt = 0;

    for (const row of snapshot.installments) {

      check(
        Number.isSafeInteger(row.number) &&
        row.number > 0 &&
        !schedule.has(row.number)
      );

      const balance =
        cents(row.amount) -
        cents(row.paidAmount) -
        cents(row.waivedAmount);

      check(balance >= 0);

      remainingDebt += balance;

      schedule.set(row.number, row);
    }

    check(
      Number.isSafeInteger(remainingDebt) &&
      remainingDebt ===
        cents(snapshot.remainingOutstanding)
    );

    const seen = new Set<number>();

    let emiCash = 0;
    let penaltyCash = 0;
    let emiWaiver = 0;
    let penaltyWaiver = 0;

    let today = 0;
    let previous = 0;
    let future = 0;

    for (const row of evidence.allocations) {

      check(
        Number.isSafeInteger(row.emiNumber) &&
        row.emiNumber > 0 &&
        !seen.has(row.emiNumber)
      );

      seen.add(row.emiNumber);

      const saved = schedule.get(row.emiNumber);

      check(saved);

      const dueDate = dateOnly(row.dueDate);

      check(
        dueDate === row.dueDate &&
        dueDate === dateOnly(saved.dueDate)
      );

      const scheduled = cents(row.scheduledAmount);
      const emiBefore = cents(row.emiDueBefore);
      const penaltyBefore = cents(row.penaltyDueBefore);

      const cash = cents(row.emiCashReceived);
      const penaltyPaid = cents(row.penaltyCashReceived);

      const waived = cents(row.emiWaiver);
      const penaltyWaived = cents(row.penaltyWaiver);

      const emiRemaining = cents(row.emiRemaining);
      const penaltyRemaining = cents(row.penaltyRemaining);

      const assessed = cents(saved.penaltyAmount);

      // Positive penalty requires actual settlement evidence.
      if (assessed > 0) {

        check(
          saved.penaltyPaidAmount !== undefined &&
          saved.penaltyWaivedAmount !== undefined
        );
      }

      const cumulativePenaltyPaid =
        cents(saved.penaltyPaidAmount ?? 0);

      const cumulativePenaltyWaived =
        cents(saved.penaltyWaivedAmount ?? 0);

      check(
        scheduled === cents(saved.amount) &&
        emiBefore <= scheduled &&
        cash + waived + penaltyPaid + penaltyWaived > 0 &&

        emiBefore === cash + waived + emiRemaining &&

        penaltyBefore ===
          penaltyPaid + penaltyWaived + penaltyRemaining &&

        emiRemaining ===
          scheduled -
          cents(saved.paidAmount) -
          cents(saved.waivedAmount) &&

        penaltyRemaining ===
          assessed -
          cumulativePenaltyPaid -
          cumulativePenaltyWaived &&

        cash <= cents(saved.paidAmount) &&
        waived <= cents(saved.waivedAmount) &&
        penaltyPaid <= cumulativePenaltyPaid &&
        penaltyWaived <= cumulativePenaltyWaived
      );

      const due = emiBefore + penaltyBefore;

      if (dueDate < date) {

        previous += due;

      } else if (dueDate === date) {

        today += due;

      } else {

        future += due;
      }

      emiCash += cash;
      penaltyCash += penaltyPaid;
      emiWaiver += waived;
      penaltyWaiver += penaltyWaived;
    }

    check(
      [
        emiCash, penaltyCash,
        emiWaiver, penaltyWaiver,
        today, previous, future
      ].every(Number.isSafeInteger)
    );

    check(
      evidence.allocatedEmiNumbers.length === seen.size &&
      new Set(evidence.allocatedEmiNumbers).size === seen.size &&
      evidence.allocatedEmiNumbers.every(n => seen.has(n)) &&

      emiCash + penaltyCash ===
        cents(collection.paymentAmount) &&

      penaltyCash === cents(collection.penaltyAmount) &&

      emiWaiver === cents(collection.emiWaiverAmount) &&

      penaltyWaiver === cents(collection.penaltyWaiverAmount) &&

      emiWaiver + penaltyWaiver ===
        cents(collection.discountAmount) &&

      cents(snapshot.previousOutstanding) -
        cents(snapshot.remainingOutstanding) ===
          emiCash + emiWaiver &&

      today === cents(evidence.todayDueBefore) &&
      previous === cents(evidence.previousDueBefore) &&
      future === cents(evidence.futureDueBefore)
    );

    return evidence;

  } catch {

    // Invalid or unavailable evidence is never displayed.
    // Do not interrupt the existing receipt workflow.
    return null;
  }
}