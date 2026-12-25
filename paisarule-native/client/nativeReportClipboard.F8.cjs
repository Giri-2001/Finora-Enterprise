"use strict";

const PNG_SIGNATURE = Buffer.from([
    137, 80, 78, 71, 13, 10, 26, 10
]);

const LIMITS = Object.freeze({
    maxBytes: 8388608,
    maxSide: 16384,
    maxPixels: 32000000
});

const PREFIX = "data:image/png;base64,";
const MAX_BASE64 = Math.ceil(LIMITS.maxBytes / 3) * 4;

function decodeReportPng(dataUrl, nativeImage) {
    if (
        typeof dataUrl !== "string" ||
        !dataUrl.startsWith(PREFIX) ||
        dataUrl.length > PREFIX.length + MAX_BASE64
    ) {
        throw Error("INVALID_REPORT_PNG");
    }

    const base64 = dataUrl.slice(PREFIX.length);

    if (
        base64.length === 0 ||
        base64.length % 4 !== 0 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)
    ) {
        throw Error("INVALID_REPORT_PNG");
    }

    const bytes = Buffer.from(base64, "base64");

    try {
        if (
            bytes.length < 33 ||
            bytes.length > LIMITS.maxBytes ||
            bytes.toString("base64") !== base64 ||
            !bytes.subarray(0, 8).equals(PNG_SIGNATURE) ||
            bytes.readUInt32BE(8) !== 13 ||
            bytes.toString("ascii", 12, 16) !== "IHDR"
        ) {
            throw Error("INVALID_REPORT_PNG");
        }

        const width = bytes.readUInt32BE(16);
        const height = bytes.readUInt32BE(20);

        if (
            width < 1 ||
            height < 1 ||
            width > LIMITS.maxSide ||
            height > LIMITS.maxSide ||
            width * height > LIMITS.maxPixels
        ) {
            throw Error("INVALID_REPORT_DIMENSIONS");
        }

        const image = nativeImage.createFromBuffer(bytes);

        if (!image || image.isEmpty()) {
            throw Error("INVALID_REPORT_PNG");
        }

        const actual = image.getSize();

        if (
            actual.width !== width ||
            actual.height !== height
        ) {
            throw Error("REPORT_DIMENSION_MISMATCH");
        }

        return image;

    } finally {
        bytes.fill(0);
    }
}

function copyReportPng(dataUrl, electron, isCurrent) {
    const fail = errorCode => ({
        ok: false,
        errorCode
    });

    try {
        if (
            typeof isCurrent !== "function" ||
            !isCurrent()
        ) {
            return fail("UNTRUSTED_RENDERER");
        }

        const image = decodeReportPng(
            dataUrl,
            electron.nativeImage
        );

        if (!isCurrent()) {
            return fail("UNTRUSTED_RENDERER");
        }

        electron.clipboard.writeImage(image);

        return { ok: true };

    } catch {
        return fail("REPORT_CLIPBOARD_FAILED");
    }
}

module.exports = Object.freeze({
    copyReportPng,
    LIMITS
});