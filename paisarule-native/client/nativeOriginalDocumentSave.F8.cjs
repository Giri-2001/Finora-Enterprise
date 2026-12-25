"use strict";

const crypto = require("node:crypto");
const path = require("node:path");

const MAX_BYTES = 16 * 1024 * 1024;

const EXTENSIONS = Object.freeze({
    "image/jpeg": [".jpg", ".jpeg"],
    "image/png": [".png"],
    "image/webp": [".webp"],
    "application/pdf": [".pdf"]
});

function validateOriginalDocument(request) {
    if (!request || typeof request !== "object" ||
        Array.isArray(request)) {
        throw Error("INVALID_DOCUMENT");
    }

    const keys = Object.keys(request).sort().join(",");

    if (keys !==
        "binding,dataBase64,fileName,mimeType,sha256,size") {
        throw Error("INVALID_DOCUMENT_FIELDS");
    }

    const {
        binding, dataBase64, fileName,
        mimeType, sha256, size
    } = request;

    if (typeof binding !== "string" ||
        !/^[a-f0-9]{64}$/.test(binding) ||
        typeof sha256 !== "string" ||
        !/^[a-f0-9]{64}$/.test(sha256) ||
        !Number.isSafeInteger(size) ||
        size < 1 || size > MAX_BYTES) {
        throw Error("INVALID_DOCUMENT_METADATA");
    }

    if (typeof mimeType !== "string" ||
        !Object.prototype.hasOwnProperty.call(
            EXTENSIONS, mimeType
        )) {
        throw Error("INVALID_DOCUMENT_MIME");
    }

    if (typeof fileName !== "string" ||
        fileName.length < 1 ||
        fileName.length > 180 ||
        /[<>:"/\\|?*\u0000-\u001f\u007f]/.test(fileName) ||
        /^[. ]|[. ]$/.test(fileName) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i
            .test(fileName)) {
        throw Error("INVALID_DOCUMENT_NAME");
    }

    const extension = path.extname(fileName).toLowerCase();

    if (!EXTENSIONS[mimeType].includes(extension)) {
        throw Error("INVALID_DOCUMENT_EXTENSION");
    }

    if (typeof dataBase64 !== "string" ||
        dataBase64.length !== Math.ceil(size / 3) * 4 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(dataBase64)) {
        throw Error("INVALID_DOCUMENT_BASE64");
    }

    const bytes = Buffer.from(dataBase64, "base64");

    if (bytes.length !== size ||
        bytes.toString("base64") !== dataBase64 ||
        crypto.createHash("sha256")
            .update(bytes).digest("hex") !== sha256) {
        throw Error("DOCUMENT_INTEGRITY_FAILED");
    }

    return {
        binding, fileName, mimeType,
        extension, sha256, size, bytes
    };
}

function createOriginalDocumentSaveAuthority({
    isCurrentSender,
    getCurrentBinding,
    getGeneration,
    verifyOwnerSession,
    chooseFile,
    writeNewFile
}) {
    let pending = false;

    const denied = errorCode => ({
        success: false,
        cancelled: false,
        errorCode
    });

    async function execute(request) {
        if (pending) {
            return denied("SAVE_REQUEST_IN_PROGRESS");
        }

        pending = true;
        let document;

        try {
            if (!isCurrentSender()) {
                return denied("SAVE_SENDER_DENIED");
            }

            document = validateOriginalDocument(request);

            const generation = getGeneration();

            const isCurrent = () =>
                isCurrentSender() === true &&
                getGeneration() === generation &&
                getCurrentBinding() === document.binding;

            const authorize = async () =>
                isCurrent() &&
                await verifyOwnerSession(document.binding) === true &&
                isCurrent();

            if (!await authorize()) {
                return denied("SAVE_SESSION_INVALID");
            }

            const selected = await chooseFile({
                fileName: document.fileName,
                extension: document.extension
            });

            if (!isCurrent()) {
                return denied("SAVE_SESSION_CHANGED");
            }

            if (selected?.canceled === true) {
                return {
                    success: false,
                    cancelled: true
                };
            }

            if (typeof selected?.filePath !== "string" ||
                !path.isAbsolute(selected.filePath) ||
                path.extname(selected.filePath).toLowerCase()
                    !== document.extension) {
                return denied("SAVE_DESTINATION_INVALID");
            }

            if (!await authorize()) {
                return denied("SAVE_SESSION_CHANGED");
            }

            if (!isCurrent()) {
                return denied("SAVE_SESSION_CHANGED");
            }

            const savedSize = await writeNewFile(
                selected.filePath,
                document.bytes,
                isCurrent
            );

            if (!isCurrent() ||
                savedSize !== document.size) {
                return denied("SAVE_NOT_CONFIRMED");
            }

            return {
                success: true,
                cancelled: false,
                savedSize
            };
        } catch {
            return denied("ORIGINAL_DOCUMENT_SAVE_FAILED");
        } finally {
            if (document?.bytes) {
                document.bytes.fill(0);
            }

            pending = false;
        }
    }

    return Object.freeze({ execute });
}

module.exports = Object.freeze({
    validateOriginalDocument,
    createOriginalDocumentSaveAuthority
});