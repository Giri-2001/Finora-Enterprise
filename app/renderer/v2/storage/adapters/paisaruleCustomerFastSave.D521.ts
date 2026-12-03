// PAISARULE D521 R98-R6-C
// Fast Customer Save request foundation.
// No network calls or storage side effects.
// Server remains authoritative.

export const CUSTOMER_FAST_SAVE_POLICY = Object.freeze({
    draftDebounceMs: 2000,
    draftCheckpointMs: 10000,
    draftRequestTimeoutMs: 45000,
    maxConcurrentDraftRequests: 1,

    targetFinalSaveBytes: 1024,
    targetNormalSaveMs: 2000,
    targetSlowSaveMs: 8000,

    preserveOriginalMedia: true,
    compressOriginalMedia: false,
    includeMediaInFinalRequest: false,

    requireServerCommit: true,
    requireConfirmedDraftRevision: true,

    productionWriteEnabled: false,
});

export type CustomerFastSaveIntent = Readonly<{
    requestId: string;
    draftId: string;
    revision: number;
}>;

function validUuid(value: unknown): value is string {
    return typeof value === "string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
}

export function buildCustomerFastSaveIntent(
    requestId: string,
    draftId: string,
    revision: number
): CustomerFastSaveIntent {

    if (!validUuid(requestId)) {
        throw new Error("INVALID_SAVE_REQUEST_ID");
    }

    if (!validUuid(draftId)) {
        throw new Error("INVALID_CUSTOMER_DRAFT_ID");
    }

    if (!Number.isSafeInteger(revision) || revision < 1) {
        throw new Error("INVALID_DRAFT_REVISION");
    }

    return Object.freeze({
        requestId,
        draftId,
        revision,
    });
}

export function serializeCustomerFastSaveIntent(
    intent: CustomerFastSaveIntent
): string {

    const validated = buildCustomerFastSaveIntent(
        intent.requestId,
        intent.draftId,
        intent.revision
    );

    const body = JSON.stringify(validated);

    const bytes = new TextEncoder()
        .encode(body).byteLength;

    if (bytes > CUSTOMER_FAST_SAVE_POLICY.targetFinalSaveBytes) {
        throw new Error("SAVE_INTENT_PAYLOAD_TOO_LARGE");
    }

    return body;
}