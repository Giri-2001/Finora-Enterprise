import {
    getPaisaruleVerifiedNumberingScope
} from "../business/businessContextService";

import {
    readVerifiedCloudOwnerSession
} from "../../storage/adapters/paisaruleCloudCustomerTransport.D521";

/**
 * PAISARULE authoritative document generation clock.
 *
 * Source: authenticated PostgreSQL databaseNow.
 * No LOCAL / USB / device clock fallback.
 */

function readScopeKey(): string {

    const scope =
        getPaisaruleVerifiedNumberingScope();

    return scope
        ? JSON.stringify([
            scope.ownerId,
            scope.businessId,
            scope.branchId,
            scope.binding,
            scope.revision
        ])
        : "";
}

export async function readPaisaruleServerTimestamp():
    Promise<string> {

    const scope =
        getPaisaruleVerifiedNumberingScope();

    const expectedScope = readScopeKey();

    if (!scope || !expectedScope) {
        throw new Error(
            "Verified PAISARULE session is required."
        );
    }

    const session =
        await readVerifiedCloudOwnerSession({
            ownerId: scope.ownerId,
            businessId: scope.businessId,
            branchId: scope.branchId,
            binding: scope.binding
        });

    if (readScopeKey() !== expectedScope) {
        throw new Error(
            "PAISARULE session changed during document generation."
        );
    }

    const databaseNow = session.databaseNow;

    if (
        typeof databaseNow !== "string" ||
        !/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(databaseNow)
    ) {
        throw new Error(
            "Authoritative PAISARULE server time is unavailable."
        );
    }

    const milliseconds =
        Date.parse(databaseNow);

    if (!Number.isFinite(milliseconds)) {
        throw new Error(
            "Invalid PAISARULE server timestamp."
        );
    }

    return new Date(milliseconds).toISOString();
}

export function formatPaisaruleDocumentTimestamp(
    serverTimestamp: string
): string {

    if (
        !/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(
            serverTimestamp
        )
    ) {
        throw new Error(
            "Server timestamp timezone is required."
        );
    }

    const milliseconds =
        Date.parse(serverTimestamp);

    if (!Number.isFinite(milliseconds)) {
        throw new Error(
            "Invalid document server timestamp."
        );
    }

    const date = new Date(milliseconds);

    const formatted = new Intl.DateTimeFormat(
        "en-IN",
        {
            timeZone: "Asia/Kolkata",
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hour12: true
        }
    ).format(date);

    return formatted + " IST";
}

export async function getPaisaruleServerGeneratedAt():
    Promise<string> {

    const serverTimestamp =
        await readPaisaruleServerTimestamp();

    return formatPaisaruleDocumentTimestamp(
        serverTimestamp
    );
}