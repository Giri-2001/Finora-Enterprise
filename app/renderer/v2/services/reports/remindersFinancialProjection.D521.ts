// PAISARULE T6-R7-F1-A
// Read-only projection of persisted cloud installment balances.
// Never persist, settle, or deduct collection receipts again.

export interface ReminderInstallmentInput {
    installmentNumber: number;
    installmentAmount: number;
    dueDate: string;
    paidAmount?: number;
    waivedAmount?: number;
    penaltyAmount?: number;
    penaltyPaidAmount?: number;
    penaltyWaivedAmount?: number;
    status: string;
}

export interface ReminderFinancialBalance {
    emiNumber: number;
    dueDate: string;
    dueAmount: number;
    lateFee: number;
    settled: boolean;
}

function requireValue(
    condition: unknown,
    code: string
): asserts condition {
    if (!condition) {
        throw new Error(code);
    }
}

function cents(value: unknown): number {
    requireValue(
        typeof value === "number" &&
        Number.isFinite(value) &&
        value >= 0,
        "REMINDER_INVALID_MONEY"
    );

    const result = Math.round(value * 100);

    requireValue(
        Number.isSafeInteger(result) &&
        Math.abs(value * 100 - result) < 0.000001,
        "REMINDER_INVALID_MONEY_PRECISION"
    );

    return result;
}

function dateOnly(value: unknown): string {
    requireValue(
        typeof value === "string" &&
        /^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value),
        "REMINDER_INVALID_DATE"
    );

    const date = value.slice(0, 10);

    requireValue(
        Number.isFinite(Date.parse(date)) &&
        new Date(date).toISOString().slice(0, 10) === date,
        "REMINDER_INVALID_CALENDAR_DATE"
    );

    return date;
}

export function projectReminderInstallment(
    row: Readonly<ReminderInstallmentInput>,
    configuredLateFee: number,
    businessDate: string
): Readonly<ReminderFinancialBalance> {

    requireValue(
        row && typeof row === "object" &&
        Number.isSafeInteger(row.installmentNumber) &&
        row.installmentNumber > 0,
        "REMINDER_INVALID_EMI_NUMBER"
    );

    requireValue(
        typeof row.status === "string" &&
        row.status.trim().length > 0,
        "REMINDER_INVALID_EMI_STATUS"
    );

    const today = dateOnly(businessDate);

    requireValue(
        today === businessDate,
        "REMINDER_BUSINESS_DATE_REQUIRED"
    );

    const dueDate = dateOnly(row.dueDate);
    const amount = cents(row.installmentAmount);
    const paid = cents(row.paidAmount ?? 0);
    const waived = cents(row.waivedAmount ?? 0);
    const existingPenalty = cents(row.penaltyAmount ?? 0);
    const configured = cents(configuredLateFee);

    const remaining = amount - paid - waived;

    requireValue(
        remaining >= 0,
        "REMINDER_EMI_BALANCE_INVALID"
    );

    const locked = [
        "paid",
        "overdue paid",
        "preclosed"
    ].includes(row.status.trim().toLowerCase());

    if (locked) {
        requireValue(
            remaining === 0,
            "REMINDER_SETTLED_EMI_MISMATCH"
        );

        if (
            existingPenalty > 0 &&
            (
                row.penaltyPaidAmount === undefined ||
                row.penaltyWaivedAmount === undefined
            )
        ) {
            // Existing settled legacy rows are excluded.
            // Never invent their historical penalty payments.
            return Object.freeze({
                emiNumber: row.installmentNumber,
                dueDate,
                dueAmount: 0,
                lateFee: 0,
                settled: true
            });
        }
    }

    if (existingPenalty > 0) {
        requireValue(
            row.penaltyPaidAmount !== undefined &&
            row.penaltyWaivedAmount !== undefined,
            "REMINDER_PENALTY_EVIDENCE_REQUIRED"
        );
    }

    const penaltyPaid = cents(row.penaltyPaidAmount ?? 0);
    const penaltyWaived = cents(row.penaltyWaivedAmount ?? 0);

    requireValue(
        penaltyPaid + penaltyWaived <= existingPenalty,
        "REMINDER_PENALTY_SETTLEMENT_INVALID"
    );

    // Parity with existing server allocation authority:
    // assess configured fee once, only after due date,
    // only when unpaid EMI remains and no fee is assessed.

    const assessed =
        existingPenalty === 0 &&
        remaining > 0 &&
        dueDate < today
            ? configured
            : existingPenalty;

    const penaltyRemaining =
        assessed - penaltyPaid - penaltyWaived;

    requireValue(
        penaltyRemaining >= 0,
        "REMINDER_PENALTY_BALANCE_INVALID"
    );

    requireValue(
        !locked || penaltyRemaining === 0,
        "REMINDER_SETTLED_PENALTY_MISMATCH"
    );

    return Object.freeze({
        emiNumber: row.installmentNumber,
        dueDate,
        dueAmount: remaining / 100,
        lateFee: penaltyRemaining / 100,
        settled: remaining === 0 && penaltyRemaining === 0
    });
}