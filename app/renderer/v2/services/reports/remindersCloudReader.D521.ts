// PAISARULE T6-R7-F1-B1
// Read-only authenticated report input.
// No local storage, USB or device clock fallback.

import {
    readPaisaruleServerTimestamp
} from "./paisaruleServerClock";

import {
    readAccountsCloudLoans
} from "../accounts/accountsCloudLoanReader";

import {
    getPaisaruleVerifiedNumberingScope
} from "../business/businessContextService";

export interface ReminderCloudSnapshot {
    readonly serverTimestamp: string;
    readonly serverTimestampMs: number;
    readonly loans: Readonly<
        Awaited<ReturnType<typeof readAccountsCloudLoans>>
    >;
}

function scopeKey(): string {
    const scope = getPaisaruleVerifiedNumberingScope();

    if (
        !scope ||
        !scope.ownerId ||
        !scope.businessId ||
        !scope.branchId ||
        !scope.binding
    ) {
        throw new Error("REMINDERS_VERIFIED_SCOPE_REQUIRED");
    }

    return JSON.stringify([
        scope.ownerId,
        scope.businessId,
        scope.branchId,
        scope.binding,
        scope.revision
    ]);
}

function assertScope(
    expected: string,
    signal?: AbortSignal
): void {
    if (signal?.aborted) {
        throw new Error("REMINDERS_READ_ABORTED");
    }

    if (scopeKey() !== expected) {
        throw new Error("REMINDERS_SCOPE_CHANGED");
    }
}

export async function readRemindersCloudSnapshot(
    signal?: AbortSignal
): Promise<ReminderCloudSnapshot> {

    const expected = scopeKey();

    assertScope(expected, signal);

    const loans = await readAccountsCloudLoans(signal);

    assertScope(expected, signal);

    if (!Array.isArray(loans)) {
        throw new Error("REMINDERS_INVALID_PORTFOLIO");
    }

    // Obtain authoritative time after the portfolio read.
    const serverTimestamp =
        await readPaisaruleServerTimestamp();

    assertScope(expected, signal);

    if (
        typeof serverTimestamp !== "string" ||
        !/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(serverTimestamp)
    ) {
        throw new Error("REMINDERS_INVALID_SERVER_TIME");
    }

    const serverTimestampMs = Date.parse(serverTimestamp);

    if (
        !Number.isSafeInteger(serverTimestampMs) ||
        serverTimestampMs <= 0
    ) {
        throw new Error("REMINDERS_INVALID_SERVER_TIME");
    }

    return Object.freeze({
        serverTimestamp,
        serverTimestampMs,
        loans: Object.freeze([...loans])
    });
}