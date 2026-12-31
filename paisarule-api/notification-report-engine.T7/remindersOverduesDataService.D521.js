"use strict";
// PAISARULE T6-R7-F1-B2
// Authoritative read-only EMI report.
// No device clock, local storage or duplicate allocation.
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildRemindersOverduesReport = buildRemindersOverduesReport;
exports.joinReminderCustomerProfiles = joinReminderCustomerProfiles;
const remindersOverduesDate_D521_1 = require("./remindersOverduesDate.D521");
const remindersFinancialProjection_D521_1 = require("./remindersFinancialProjection.D521");
function requireValue(condition, code) {
    if (!condition)
        throw new Error(code);
}
function requiredText(value) {
    requireValue(typeof value === "string" &&
        value.trim().length > 0, "REMINDER_IDENTITY_REQUIRED");
    return value.trim();
}
function cents(value) {
    requireValue(typeof value === "number" &&
        Number.isFinite(value) &&
        value >= 0, "REMINDER_INVALID_OUTSTANDING");
    const n = Math.round(value * 100);
    requireValue(Number.isSafeInteger(n) &&
        Math.abs(value * 100 - n) < 0.000001, "REMINDER_INVALID_OUTSTANDING_PRECISION");
    return n;
}
function persistedSchedule(loan) {
    const record = loan;
    const schedule = [
        record.schedule,
        record.emiSchedule,
        record.installments
    ].filter(value => value !== undefined && value !== null);
    requireValue(schedule.length > 0 &&
        schedule.every(value => Array.isArray(value)), "REMINDER_PERSISTED_SCHEDULE_REQUIRED");
    const first = schedule[0];
    requireValue(schedule.every(value => JSON.stringify(value) === JSON.stringify(first)), "REMINDER_CONFLICTING_SCHEDULES");
    const rows = first;
    requireValue(rows.length > 0, "REMINDER_EMPTY_ACTIVE_SCHEDULE");
    return rows;
}
function buildRemindersOverduesReport(snapshot) {
    const businessDate = (0, remindersOverduesDate_D521_1.reminderBusinessDate)(snapshot.serverTimestampMs);
    requireValue(Date.parse(snapshot.serverTimestamp) ===
        snapshot.serverTimestampMs, "REMINDER_SERVER_TIME_MISMATCH");
    const nextMidnightMs = (0, remindersOverduesDate_D521_1.nextReminderMidnight)(snapshot.serverTimestampMs);
    requireValue(Array.isArray(snapshot.loans), "REMINDER_INVALID_PORTFOLIO");
    const rows = [];
    const seenLoans = new Set();
    for (const loan of snapshot.loans) {
        const loanId = requiredText(loan.id);
        requireValue(!seenLoans.has(loanId), "REMINDER_DUPLICATE_LOAN");
        seenLoans.add(loanId);
        const status = requiredText(loan.status).toUpperCase();
        if ([
            "CLOSED",
            "CANCELLED",
            "CANCELED",
            "DRAFT"
        ].includes(status)) {
            continue;
        }
        requireValue(status === "ACTIVE" || status === "RUNNING", "REMINDER_UNKNOWN_LOAN_STATUS");
        const schedule = persistedSchedule(loan);
        const seenEmis = new Set();
        const pendingRows = [];
        let outstanding = 0;
        for (const installment of schedule) {
            const balance = (0, remindersFinancialProjection_D521_1.projectReminderInstallment)(installment, loan.lateFee, businessDate);
            requireValue(!seenEmis.has(balance.emiNumber), "REMINDER_DUPLICATE_EMI");
            seenEmis.add(balance.emiNumber);
            outstanding += cents(balance.dueAmount);
            requireValue(Number.isSafeInteger(outstanding), "REMINDER_OUTSTANDING_OVERFLOW");
            if (balance.settled)
                continue;
            const date = (0, remindersOverduesDate_D521_1.classifyReminderDate)(balance.dueDate, businessDate);
            if (!date)
                continue;
            pendingRows.push({
                key: JSON.stringify([
                    loanId,
                    balance.emiNumber
                ]),
                loanId,
                customerId: requiredText(loan.customerId),
                customerName: requiredText(loan.customerName),
                customerMobile: requiredText(loan.phoneNumber),
                loanNumber: requiredText(loan.loanNumber),
                emiNumber: balance.emiNumber,
                totalEmis: schedule.length,
                emiLabel: String(balance.emiNumber).padStart(2, "0") +
                    " / " +
                    String(schedule.length).padStart(2, "0"),
                dueDate: balance.dueDate,
                dueAmount: balance.dueAmount,
                lateFee: balance.lateFee,
                configuredLateFee: loan.lateFee,
                status: date.status,
                statusLabel: date.label,
                tone: date.tone,
                daysUntilDue: date.daysUntilDue
            });
        }
        for (let n = 1; n <= schedule.length; n++) {
            requireValue(seenEmis.has(n), "REMINDER_INCOMPLETE_EMI_SEQUENCE");
        }
        requireValue(outstanding === cents(loan.outstanding), "REMINDER_OUTSTANDING_RECONCILIATION_REQUIRED");
        rows.push(...pendingRows);
    }
    rows.sort((a, b) => a.dueDate.localeCompare(b.dueDate) ||
        a.loanNumber.localeCompare(b.loanNumber) ||
        a.emiNumber - b.emiNumber ||
        a.loanId.localeCompare(b.loanId));
    return Object.freeze({
        serverTimestamp: snapshot.serverTimestamp,
        serverTimestampMs: snapshot.serverTimestampMs,
        businessDate,
        nextMidnightMs,
        rows: Object.freeze(rows.map((row, index) => Object.freeze({
            ...row,
            serialNumber: index + 1
        })))
    });
}
// Latest authenticated customer identity.
// Financial projection remains unchanged.
function joinReminderCustomerProfiles(report, customers) {
    requireValue(Array.isArray(customers), "REMINDER_INVALID_CUSTOMER_RESPONSE");
    const profiles = new Map();
    for (const customer of customers) {
        const id = requiredText(customer.identity.customerId);
        requireValue(!profiles.has(id), "REMINDER_DUPLICATE_CUSTOMER");
        profiles.set(id, customer);
    }
    const rows = report.rows.map(row => {
        const customer = profiles.get(row.customerId);
        requireValue(customer, "REMINDER_CUSTOMER_PROFILE_REQUIRED");
        return Object.freeze({
            ...row,
            customerName: requiredText(customer.basic.fullName),
            customerMobile: requiredText(customer.basic.mobileNumber)
        });
    });
    return Object.freeze({
        ...report,
        rows: Object.freeze(rows)
    });
}
