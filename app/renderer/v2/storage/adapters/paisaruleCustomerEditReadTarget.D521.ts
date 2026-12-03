export interface VerifiedCustomerEditRecord {
    readonly customerId: string;
    readonly customerRevision: number;
    readonly profile: Readonly<Record<string, unknown>>;
}

export function selectVerifiedCustomerEditRecord(
    records: readonly unknown[],
    expectedCustomerId: string
): VerifiedCustomerEditRecord {

    if (
        typeof expectedCustomerId !== "string" ||
        !expectedCustomerId ||
        expectedCustomerId !== expectedCustomerId.trim()
    ) {
        throw Error("INVALID_EDIT_CUSTOMER_TARGET");
    }

    const matches = records.filter(
        (record): record is Record<string, unknown> => {

            return Boolean(
                record &&
                typeof record === "object" &&
                !Array.isArray(record) &&
                (record as Record<string, unknown>).id ===
                    expectedCustomerId
            );
        }
    );

    if (matches.length !== 1) {
        throw Error("CUSTOMER_EDIT_TARGET_NOT_UNIQUE");
    }

    const record = matches[0];

    const identity = record.identity;

    if (
        record.entity !== "CUSTOMER" ||
        !identity ||
        typeof identity !== "object" ||
        Array.isArray(identity) ||
        (identity as Record<string, unknown>).customerId !==
            expectedCustomerId
    ) {
        throw Error("CUSTOMER_EDIT_IDENTITY_MISMATCH");
    }

    const revision = record.customerRevision;

    if (
        typeof revision !== "number" ||
        !Number.isSafeInteger(revision) ||
        revision < 1
    ) {
        throw Error("CUSTOMER_EDIT_REVISION_REQUIRED");
    }

    // Profile and revision must originate from the same read.
    // Do not combine cached profile data with a newer revision.

    return Object.freeze({
        customerId: expectedCustomerId,
        customerRevision: revision,
        profile: Object.freeze(
            structuredClone(record)
        )
    });
}