// PAISARULE D521 R98-R7-B
// Original binary resumable upload controller.
// Transport must enforce authenticated tenant ownership.
// No local persistence, compression or production endpoint.

import {
    buildOriginalMediaPartPlan,
    readOriginalMediaPart,
    remainingOriginalMediaParts,
    type OriginalMediaPart,
} from "./paisaruleOriginalMedia.D521";

export type MediaUploadStatus = Readonly<{
    uploadId: string;
    confirmedParts: readonly number[];
}>;

export type MediaPartReceipt = Readonly<{
    uploadId: string;
    partNumber: number;
    bytes: number;
}>;

export interface MediaUploadTransport {

    status(
        uploadId: string,
        signal?: AbortSignal
    ): Promise<MediaUploadStatus>;

    uploadPart(
        uploadId: string,
        part: OriginalMediaPart,
        binary: Blob,
        signal?: AbortSignal
    ): Promise<MediaPartReceipt>;

    isRetryable(error: unknown): boolean;
}

export interface MediaUploadOptions {

    signal?: AbortSignal;

    onProgress?: (
        confirmedBytes: number,
        totalBytes: number
    ) => void;

    retryDelaysMs?: readonly number[];
}

function checkAbort(signal?: AbortSignal): void {

    if (signal?.aborted) {
        throw new Error("MEDIA_UPLOAD_ABORTED");
    }
}

function wait(
    ms: number,
    signal?: AbortSignal
): Promise<void> {

    checkAbort(signal);

    return new Promise((resolve, reject) => {

        function onAbort(): void {

            clearTimeout(timer);

            signal?.removeEventListener(
                "abort", onAbort
            );

            reject(
                new Error("MEDIA_UPLOAD_ABORTED")
            );
        }

        const timer = setTimeout(() => {

            signal?.removeEventListener(
                "abort", onAbort
            );

            resolve();

        }, ms);

        signal?.addEventListener(
            "abort", onAbort, { once: true }
        );
    });
}

export async function uploadOriginalMediaParts(
    original: Blob,
    uploadId: string,
    transport: MediaUploadTransport,
    options: MediaUploadOptions = {}
): Promise<Readonly<{
    uploadId: string;
    confirmedBytes: number;
    allPartsConfirmed: true;
}>> {

    if (
        typeof uploadId !== "string" ||
        uploadId.trim().length === 0
    ) {
        throw new Error("INVALID_MEDIA_UPLOAD_ID");
    }

    const signal = options.signal;

    const delays = options.retryDelaysMs ??
        [2000, 5000, 10000, 20000, 30000];

    if (
        delays.length > 10 ||
        delays.some(ms =>
            !Number.isFinite(ms) ||
            ms < 0 ||
            ms > 60000
        )
    ) {
        throw new Error("INVALID_MEDIA_RETRY_POLICY");
    }

    checkAbort(signal);

    const plan = buildOriginalMediaPartPlan(
        original.size
    );

    let confirmed = new Set<number>();

    function publishProgress(): void {

        const bytes = plan.reduce(
            (total, part) => total +
                (confirmed.has(part.number)
                    ? part.bytes : 0),
            0
        );

        try {
            options.onProgress?.(
                bytes, original.size
            );
        } catch {
            // Presentation callback must not
            // interrupt the upload transaction.
        }
    }

    async function reconcile(): Promise<void> {

        checkAbort(signal);

        const status = await transport.status(
            uploadId, signal
        );

        checkAbort(signal);

        if (
            status.uploadId !== uploadId ||
            !Array.isArray(status.confirmedParts)
        ) {
            throw new Error(
                "MEDIA_UPLOAD_STATUS_MISMATCH"
            );
        }

        // Validate all server-confirmed part numbers.
        remainingOriginalMediaParts(
            plan,
            status.confirmedParts
        );

        confirmed = new Set(
            status.confirmedParts
        );

        publishProgress();
    }

    async function retryStatus(): Promise<void> {

        for (let attempt = 0; ; attempt++) {

            try {

                await reconcile();
                return;

            } catch (error) {

                checkAbort(signal);

                if (
                    !transport.isRetryable(error) ||
                    attempt >= delays.length
                ) {
                    throw error;
                }

                await wait(
                    delays[attempt], signal
                );
            }
        }
    }

    await retryStatus();

    for (const part of plan) {

        checkAbort(signal);

        if (confirmed.has(part.number)) {
            continue;
        }

        const binary = readOriginalMediaPart(
            original, part
        );

        for (let attempt = 0; ; attempt++) {

            checkAbort(signal);

            let receipt: MediaPartReceipt;

            try {

                receipt = await transport.uploadPart(
                    uploadId,
                    part,
                    binary,
                    signal
                );

            } catch (error) {

                checkAbort(signal);

                if (!transport.isRetryable(error)) {
                    throw error;
                }

                // An interrupted response does not
                // prove that the upload failed.
                // Reconcile before any retransmission.

                await retryStatus();

                if (confirmed.has(part.number)) {
                    break;
                }

                if (attempt >= delays.length) {
                    throw error;
                }

                await wait(
                    delays[attempt], signal
                );

                continue;
            }

            checkAbort(signal);

            if (
                receipt.uploadId !== uploadId ||
                receipt.partNumber !== part.number ||
                receipt.bytes !== part.bytes
            ) {
                throw new Error(
                    "MEDIA_PART_RECEIPT_MISMATCH"
                );
            }

            confirmed.add(part.number);

            publishProgress();

            break;
        }
    }

    // Final server-authoritative status.
    await retryStatus();

    const remaining =
        remainingOriginalMediaParts(
            plan,
            Array.from(confirmed)
        );

    if (remaining.length !== 0) {
        throw new Error(
            "MEDIA_PARTS_NOT_CONFIRMED"
        );
    }

    return Object.freeze({
        uploadId,
        confirmedBytes: original.size,
        allPartsConfirmed: true as const,
    });
}