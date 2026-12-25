"use strict";

const BINDING = /^[a-f0-9]{64}$/;
const PREFIX = "data:image/png;base64,";
const MAX_DATA_URL = PREFIX.length + 11184812;

function createReportClipboardAuthority({
    isCurrentSender,
    getCurrentBinding,
    getGeneration,
    verifyOwnerSession,
    dispatchClipboard
}) {
    for (const dependency of [
        isCurrentSender,
        getCurrentBinding,
        getGeneration,
        verifyOwnerSession,
        dispatchClipboard
    ]) {
        if (typeof dependency !== "function") {
            throw Error("REPORT_CLIPBOARD_AUTHORITY_REQUIRED");
        }
    }

    let pending = false;

    const fail = errorCode => ({
        ok: false,
        errorCode
    });

    return async function copyAuthenticatedReport(request) {
        if (pending) {
            return fail("REQUEST_IN_PROGRESS");
        }

        let binding;
        let generation;
        let dataUrl;

        try {
            if (!isCurrentSender()) {
                return fail("UNTRUSTED_RENDERER");
            }

            if (
                !request ||
                typeof request !== "object" ||
                Array.isArray(request)
            ) {
                return fail("INVALID_REPORT_REQUEST");
            }

            const keys = Object.keys(request);

            if (
                keys.length !== 2 ||
                !keys.includes("binding") ||
                !keys.includes("dataUrl")
            ) {
                return fail("INVALID_REPORT_REQUEST");
            }

            binding = request.binding;
            dataUrl = request.dataUrl;

            if (
                typeof binding !== "string" ||
                !BINDING.test(binding) ||
                binding !== getCurrentBinding()
            ) {
                return fail("SESSION_INVALID");
            }

            if (
                typeof dataUrl !== "string" ||
                !dataUrl.startsWith(PREFIX) ||
                dataUrl.length <= PREFIX.length ||
                dataUrl.length > MAX_DATA_URL
            ) {
                return fail("INVALID_REPORT_PNG");
            }

            generation = getGeneration();

        } catch {
            return fail("INVALID_REPORT_REQUEST");
        }

        pending = true;

        const isCurrent = () => {
            try {
                return (
                    isCurrentSender() === true &&
                    getCurrentBinding() === binding &&
                    getGeneration() === generation
                );
            } catch {
                return false;
            }
        };

        try {
            if (!isCurrent()) {
                return fail("SESSION_INVALID");
            }

            const verified = await verifyOwnerSession(binding);

            if (verified !== true || !isCurrent()) {
                return fail("SESSION_INVALID");
            }

            // Synchronous native dispatch must perform its own
            // current-sender check immediately before writing.
            const result = dispatchClipboard(
                dataUrl,
                isCurrent
            );

            if (
                !result ||
                result.ok !== true ||
                !isCurrent()
            ) {
                return fail("REPORT_CLIPBOARD_FAILED");
            }

            return { ok: true };

        } catch {
            return fail("REPORT_CLIPBOARD_FAILED");

        } finally {
            pending = false;
            dataUrl = undefined;
        }
    };
}

module.exports = Object.freeze({
    createReportClipboardAuthority
});