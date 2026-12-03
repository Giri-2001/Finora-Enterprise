// PAISARULE D521 R98-R7-A
// Original binary media foundation.
// No compression, resizing or transcoding.
// No persistent local storage.
// No network or production writes.

export const ORIGINAL_MEDIA_POLICY = Object.freeze({
    preserveOriginalBytes: true,
    automaticCompression: false,
    automaticResize: false,
    applicationSizeLimit: null,

    nativeMultipartPartBytes: 5 * 1024 * 1024,

    maxConcurrentUploads: 1,
    productionWriteEnabled: false,
});

export type OriginalMediaPart = Readonly<{
    number: number;
    start: number;
    end: number;
    bytes: number;
}>;

export function buildOriginalMediaPartPlan(
    size: number,
    partSize: number =
        ORIGINAL_MEDIA_POLICY.nativeMultipartPartBytes
): readonly OriginalMediaPart[] {

    if (!Number.isSafeInteger(size) || size <= 0) {
        throw new Error("INVALID_ORIGINAL_MEDIA_SIZE");
    }

    if (!Number.isSafeInteger(partSize) || partSize <= 0) {
        throw new Error("INVALID_MEDIA_PART_SIZE");
    }

    const minimumPartSize = 5 * 1024 * 1024;

    if (partSize < minimumPartSize && size > partSize) {
        throw new Error("INVALID_MULTIPART_MINIMUM_SIZE");
    }

    const count = Math.ceil(size / partSize);

    if (count > 10000) {
        throw new Error("MULTIPART_PLAN_REQUIRES_LARGER_PARTS");
    }

    const result: OriginalMediaPart[] = [];

    for (let index = 0; index < count; index++) {

        const start = index * partSize;
        const end = start + Math.min(partSize, size - start);

        result.push(Object.freeze({
            number: index + 1,
            start,
            end,
            bytes: end - start,
        }));
    }

    return Object.freeze(result);
}

export function readOriginalMediaPart(
    original: Blob,
    part: OriginalMediaPart
): Blob {

    if (
        !Number.isSafeInteger(part.start) ||
        !Number.isSafeInteger(part.end) ||
        part.start < 0 ||
        part.end <= part.start ||
        part.end > original.size ||
        part.bytes !== part.end - part.start
    ) {
        throw new Error("INVALID_MEDIA_PART_RANGE");
    }

    const binary = original.slice(
        part.start,
        part.end,
        "application/octet-stream"
    );

    if (binary.size !== part.bytes) {
        throw new Error("MEDIA_PART_SIZE_MISMATCH");
    }

    return binary;
}

export function remainingOriginalMediaParts(
    plan: readonly OriginalMediaPart[],
    confirmedPartNumbers: readonly number[]
): readonly OriginalMediaPart[] {

    const available = new Set(
        plan.map(part => part.number)
    );

    const confirmed = new Set<number>();

    for (const number of confirmedPartNumbers) {

        if (
            !Number.isSafeInteger(number) ||
            !available.has(number) ||
            confirmed.has(number)
        ) {
            throw new Error("INVALID_CONFIRMED_PART");
        }

        confirmed.add(number);
    }

    return Object.freeze(
        plan.filter(part => !confirmed.has(part.number))
    );
}