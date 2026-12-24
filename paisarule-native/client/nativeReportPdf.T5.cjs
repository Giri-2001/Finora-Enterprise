"use strict";

const crypto = require("node:crypto");

const MAX_PDF_BYTES = 16 * 1024 * 1024;

function validateReportPdf(request) {
    if (
        !request ||
        typeof request !== "object" ||
        Array.isArray(request)
    ) {
        throw Error("REPORT_PDF_REQUEST_INVALID");
    }

    const keys = Reflect.ownKeys(request);

    if (
        keys.length !== 2 ||
        !keys.includes("binding") ||
        !keys.includes("dataBase64")
    ) {
        throw Error("REPORT_PDF_FIELDS_INVALID");
    }

    for (const key of keys) {
        const descriptor =
            Object.getOwnPropertyDescriptor(request, key);

        if (
            !descriptor ||
            !Object.prototype.hasOwnProperty.call(
                descriptor, "value"
            )
        ) {
            throw Error("REPORT_PDF_FIELD_INVALID");
        }
    }

    const { binding, dataBase64 } = request;

    if (
        typeof binding !== "string" ||
        !/^[a-f0-9]{64}$/i.test(binding)
    ) {
        throw Error("REPORT_PDF_BINDING_INVALID");
    }

    if (
        typeof dataBase64 !== "string" ||
        dataBase64.length === 0 ||
        dataBase64.length >
            Math.ceil(MAX_PDF_BYTES / 3) * 4 ||
        dataBase64.length % 4 !== 0 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(dataBase64)
    ) {
        throw Error("REPORT_PDF_ENCODING_INVALID");
    }

    const bytes = Buffer.from(dataBase64, "base64");

    if (
        bytes.length < 16 ||
        bytes.length > MAX_PDF_BYTES ||
        bytes.toString("base64") !== dataBase64
    ) {
        throw Error("REPORT_PDF_BYTES_INVALID");
    }

    const header = bytes.subarray(0, 8).toString("ascii");

    if (!/^%PDF-[12]\.[0-9]$/.test(header)) {
        throw Error("REPORT_PDF_HEADER_INVALID");
    }

    const tail = bytes.subarray(
        Math.max(0, bytes.length - 1024)
    ).toString("latin1");

    if (!/%%EOF[\t\r\n ]*$/.test(tail)) {
        throw Error("REPORT_PDF_EOF_INVALID");
    }

    return Object.freeze({
        binding,
        bytes,
        sha256: crypto
            .createHash("sha256")
            .update(bytes)
            .digest("hex")
    });
}

module.exports = Object.freeze({
    validateReportPdf,
    MAX_PDF_BYTES
});