import {
    createTask3WebsiteParityWorker
} from "./worker.production.T3R37K6.mjs";

import {
    createNativeLoanConnection
} from "./nativeLoanConnection.T4R3E2.mjs";

export * from "./worker.production.T3R37K6.mjs";

export function createTask4LoanWorker({
    existingFetch,

    upstreamFetch = (input, init) =>
        globalThis.fetch(input, init)

} = {}) {

    if (
        existingFetch !== undefined &&
        typeof existingFetch !== "function"
    ) {
        throw Error(
            "TASK4_PREVIOUS_WORKER_REQUIRED"
        );
    }

    if (typeof upstreamFetch !== "function") {
        throw Error(
            "TASK4_UPSTREAM_REQUIRED"
        );
    }

    const previous = createTask3WebsiteParityWorker({

        ...(existingFetch === undefined
            ? {}
            : { existingFetch }),

        upstreamFetch
    });

    const handle = createNativeLoanConnection({

        existingFetch: (request, env, context) =>
            previous.fetch(request, env, context),

        upstreamFetch
    });

    return Object.freeze({
        ...previous,

        fetch(request, env, context) {

            return handle(
                request,
                env,
                context
            );
        }
    });
}

export default createTask4LoanWorker();