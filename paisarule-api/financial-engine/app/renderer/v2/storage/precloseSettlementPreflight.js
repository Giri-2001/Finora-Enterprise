"use strict";
/**
 * PAISARULE_C137_R59_INTEGRATED_PRECLOSE_PREFLIGHT
 *
 * Financial preflight only. This module does not authorize
 * settlement, generate a native commit or write to storage.
 *
 * The native process MUST independently resolve tenant/session,
 * USB loan snapshot, cutoff cycle, penalty and EMI allocations.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.preparePrecloseSettlementPreflight = preparePrecloseSettlementPreflight;
const precloseFinancialGate_1 = require("./precloseFinancialGate");
const precloseWaiverEvidence_1 = require("./precloseWaiverEvidence");
function preparePrecloseSettlementPreflight(input) {
    // First prove cash/penalty/discount arithmetic.
    const financial = (0, precloseFinancialGate_1.verifyPrecloseFinancialGate)(input);
    // Separately prove the proposed future-interest concession
    // from the supplied EMI schedule.
    const evidence = (0, precloseWaiverEvidence_1.verifyPrecloseWaiverEvidence)({
        confirmed: input.confirmed,
        precloseDate: input.precloseDate,
        paidThroughDate: input.paidThroughDate,
        expectedFutureInterestWaiver: input.futureInterestWaiver,
        originalRows: input.originalRows,
    });
    if (evidence.totalWaiverCents !== financial.waiverCents) {
        throw new Error("PRECLOSE_PREFLIGHT_WAIVER_EVIDENCE_MISMATCH");
    }
    return {
        originalOutstandingCents: financial.originalOutstandingCents,
        cashReceivedCents: financial.cashReceivedCents,
        penaltyReceivedCents: financial.penaltyReceivedCents,
        debtCashCents: financial.debtCashCents,
        futureInterestWaiverCents: evidence.totalWaiverCents,
        remainingOutstandingCents: 0,
        allocations: evidence.allocations,
    };
}
