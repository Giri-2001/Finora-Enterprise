/*
 * PAISARULE TASK3 R37K6
 *
 * Website Customers Department parity.
 * Existing Website server authorization remains authoritative.
 * No additional subscription restriction is introduced.
 *
 * Existing release flags remain mandatory.
 * No changes to previous Worker, authentication or storage.
 * No production configuration changes.
 */

import previous from "./worker.production.R199S5.mjs";

import {
    createNativeCustomerWriteConnection
} from "./nativeCustomerWriteConnection.T3R37D.mjs";

import {
    createNativeCustomerMediaConnection
} from "./nativeCustomerMediaConnection.T3R37E.mjs";

export function createTask3WebsiteParityWorker({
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

    const handle = createNativeCustomerMediaConnection({
        existingFetch: writeHandle,
        upstreamFetch
    });

    return Object.freeze({
        fetch(request, env, ctx) {
            return handle(request, env, ctx);
        }
    });
}

export default createTask3WebsiteParityWorker();