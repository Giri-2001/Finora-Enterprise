"use strict";

function createPrintSessionVerifier(
    client,
    getCurrentBinding,
    getGeneration
) {
    if (
        !client ||
        typeof client.verifySession !== "function" ||
        typeof getCurrentBinding !== "function" ||
        typeof getGeneration !== "function"
    ) {
        throw Error("PRINT_SESSION_AUTHORITY_INVALID");
    }

    return async function verifyPrintSession(binding) {
        try {
            if (
                typeof binding !== "string" ||
                !/^[a-f0-9]{64}$/.test(binding) ||
                getCurrentBinding() !== binding
            ) {
                return false;
            }

            const generation = getGeneration();

            const result =
                await client.verifySession();

            if (
                !result ||
                result.success !== true ||
                result.status !== "OWNER_SESSION_VALID" ||
                result.binding !== binding ||
                typeof result.expiresAt !== "string" ||
                !Number.isFinite(
                    Date.parse(result.expiresAt)
                ) ||
                Date.parse(result.expiresAt) <= Date.now()
            ) {
                return false;
            }

            return (
                getCurrentBinding() === binding &&
                getGeneration() === generation
            );
        } catch {
            return false;
        }
    };
}

module.exports = Object.freeze({
    createPrintSessionVerifier
});