"use strict";

function createReportPrintAuthority({
    validateReportPdf,
    isCurrentSender,
    getCurrentBinding,
    getGeneration,
    verifyOwnerSession,
    dispatchPrint
}) {
    const dependencies = [
        validateReportPdf,
        isCurrentSender,
        getCurrentBinding,
        getGeneration,
        verifyOwnerSession,
        dispatchPrint
    ];

    if (dependencies.some(
        item => typeof item !== "function"
    )) {
        throw Error("PRINT_AUTHORITY_INVALID");
    }

    let pending = false;

    const denied = errorCode => ({
        success: false,
        submitted: false,
        errorCode
    });

    async function execute(request) {
        if (pending) {
            return denied("PRINT_REQUEST_IN_PROGRESS");
        }

        pending = true;

        try {
            if (!isCurrentSender()) {
                return denied("PRINT_SENDER_DENIED");
            }

            let payload;

            try {
                payload = validateReportPdf(request);
            } catch {
                return denied("PRINT_PAYLOAD_INVALID");
            }

            const generation = getGeneration();
            const binding = payload.binding;

            function isCurrent() {
                try {
                    return (
                        isCurrentSender() === true &&
                        getGeneration() === generation &&
                        getCurrentBinding() === binding
                    );
                } catch {
                    return false;
                }
            }

            async function authorize() {
                if (!isCurrent()) return false;

                const verified =
                    await verifyOwnerSession(binding);

                return verified === true && isCurrent();
            }

            if (!await authorize()) {
                return denied("PRINT_SESSION_INVALID");
            }

            const output = await dispatchPrint({
                bytes: payload.bytes,
                sha256: payload.sha256,
                authorize,
                isCurrent
            });

            if (!isCurrent()) {
                return denied("PRINT_SESSION_CHANGED");
            }

            if (
                output &&
                output.success === true &&
                output.submitted === true
            ) {
                return {
                    success: true,
                    submitted: true
                };
            }

            if (output && output.cancelled === true) {
                return {
                    success: false,
                    submitted: false,
                    cancelled: true
                };
            }

            return denied("PRINT_NOT_SUBMITTED");
        } catch {
            return denied("PRINT_OPERATION_FAILED");
        } finally {
            pending = false;
        }
    }

    return Object.freeze({ execute });
}

module.exports = Object.freeze({
    createReportPrintAuthority
});