/*
 * PAISARULE TASK3 R37K2
 * Offline-only protected Worker candidate.
 *
 * Existing Worker remains authoritative for all previous routes.
 * Customer write and media connections are mounted but hard-disabled.
 * No deployment configuration is created by this step.
 */

import previous from "./worker.production.R199S5.mjs";

import {
    createNativeCustomerWriteConnection
} from "./nativeCustomerWriteConnection.T3R37D.mjs";

import {
    createNativeCustomerMediaConnection
} from "./nativeCustomerMediaConnection.T3R37E.mjs";

const BASE = "/native/v1/owner/storage/customers/";

const CUSTOMER_OPERATIONS = Object.freeze([
    "save",
    "update",
    "draft/patch",
    "draft/recover",
    "draft/discover",
    "draft/cancel",
    "draft/edit/start",
    "draft/edit/recover",
    "draft/edit/discover",
    "media/start",
    "media/status",
    "media/part",
    "media/finish",
    "media/replace"
]);

const protectedPaths = new Set(
    CUSTOMER_OPERATIONS.map(operation => BASE + operation)
);

export function createTask3ProtectedWorker({
    existingFetch = (request, env, ctx) =>
        previous.fetch(request, env, ctx),

    upstreamFetch = (input, init) =>
        globalThis.fetch(input, init)
} = {}) {

    if (
        typeof existingFetch !== "function" ||
        typeof upstreamFetch !== "function"
    ) {
        throw Error("TASK3_WORKER_DEPENDENCIES_REQUIRED");
    }

    const writeHandle = createNativeCustomerWriteConnection({
        existingFetch,
        upstreamFetch
    });

    const mediaHandle = createNativeCustomerMediaConnection({
        existingFetch: writeHandle,
        upstreamFetch
    });

    return Object.freeze({
        fetch(request, env, ctx) {

            const path = new URL(request.url).pathname;

            if (protectedPaths.has(path)) {

                // Hard release lock. Even supplied release flags
                // cannot activate new Customer mutation routes.
                const protectedEnv = Object.assign({}, env, {
                    PAISARULE_NATIVE_CUSTOMER_WRITE_RELEASE_APPROVED: "0",
                    PAISARULE_NATIVE_CUSTOMER_MEDIA_RELEASE_APPROVED: "0"
                });

                return mediaHandle(request, protectedEnv, ctx);
            }

            // Existing authentication, settings, Customer read,
            // photo read and all other routes receive the original
            // request, environment and execution context.
            return mediaHandle(request, env, ctx);
        }
    });
}

export default createTask3ProtectedWorker();