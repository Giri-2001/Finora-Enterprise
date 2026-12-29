const PREFIX =
    "https://paisarule.com/owner/storage/loans/draft/";

const COLLECTION_PREFIX =
    "https://paisarule.com/owner/storage/collections/";

const OPERATIONS = new Set([
    "collection-list",
    "collection-quote",
    "collection-save",
    "collection-recover",
    "commit",
    "confirmations",
    "create",
    "details",
    "document-download",
    "document-preview",
    "document-recovery",
    "document-remove",
    "document-upload",
    "get",
    "history",
    "list",
    "portfolio",
    "recover",
    "reject",
    "rejected",
    "save"
]);

const MAX_REQUEST = 2101248;
const MAX_RESPONSE = 2162688;
const MAX_DOCUMENT = 11206656;

type NativeLoanBridge = {
    requestLoan(
        operation: string,
        rawBody: string,
        binding: string
    ): Promise<unknown>;
};

type Dependencies = {
    isNativePlatform(): boolean;
    getBridge(): NativeLoanBridge | undefined;
};

function unavailable(status = 503): Response {
    return new Response(
        JSON.stringify({
            success: false,
            error: "LOAN_DRAFT_RECONCILIATION_REQUIRED"
        }),
        {
            status,
            headers: {
                "Content-Type": "application/json",
                "Cache-Control": "no-store"
            }
        }
    );
}

function record(
    value: unknown
): value is Record<string, unknown> {
    return (
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value)
    );
}

function bytes(value: string): number {
    return new TextEncoder().encode(value).byteLength;
}

// PAISARULE_T4R18_K_READ_QUEUE
// Serialize native read requests across transport instances.
// This queue never authorizes or retries financial writes.

let nativeLoanReadTail: Promise<void> = Promise.resolve();
let nativeLoanReadWaiting = 0;

function isNativeFinancialRead(operation: string): boolean {
    return (
        operation === "list" ||
        operation === "portfolio" ||
        operation === "collection-list" ||
        operation === "document-download" ||
        operation === "document-preview"
    );
}

export function createNativeLoanFetch(
    dependencies: Dependencies
): typeof fetch {

    const executeNativeLoanFetch = async function nativeLoanFetch(
        input: RequestInfo | URL,
        init?: RequestInit
    ): Promise<Response> {

        if (!dependencies.isNativePlatform()) {
            throw Error("NATIVE_LOAN_PLATFORM_REQUIRED");
        }

        if (
            typeof input !== "string" ||
            (!input.startsWith(PREFIX) &&
             !input.startsWith(COLLECTION_PREFIX) &&
             input !== "https://paisarule.com/owner/notifications/customer")
        ) {
            throw Error("NATIVE_LOAN_ROUTE_DENIED");
        }

        const collectionRequest =
            input.startsWith(COLLECTION_PREFIX);

        const notificationRequest =
            input === "https://paisarule.com/owner/notifications/customer";

        const operation = notificationRequest
            ? "notification-customer"
            : collectionRequest
                ? "collection-" + input.slice(COLLECTION_PREFIX.length)
                : input.slice(PREFIX.length);

        if (!notificationRequest && operation === "notification-customer") {
            throw Error("NATIVE_NOTIFICATION_ROUTE_DENIED");
        }

        if (!collectionRequest && operation.startsWith("collection-")) {
            throw Error("NATIVE_COLLECTION_ROUTE_DENIED");
        }

        if (!notificationRequest && !OPERATIONS.has(operation)) {
            throw Error("NATIVE_LOAN_OPERATION_DENIED");
        }

        if (
            !init ||
            init.method !== "POST" ||
            typeof init.body !== "string"
        ) {
            throw Error("INVALID_NATIVE_LOAN_REQUEST");
        }

        if (init.signal?.aborted) {
            throw Error("LOAN_DRAFT_REQUEST_CANCELLED");
        }

        if (
            init.credentials !== undefined &&
            init.credentials !== "same-origin"
        ) {
            throw Error("NATIVE_LOAN_CREDENTIALS_DENIED");
        }

        const headers = new Headers(init.headers);

        headers.forEach((_value, key) => {
            if (
                key !== "content-type" &&
                key !== "x-paisarule-session-binding"
            ) {
                throw Error("NATIVE_LOAN_HEADER_DENIED");
            }
        });

        const contentType = headers.get("content-type");

        if (contentType !== "application/json") {
            throw Error("INVALID_LOAN_CONTENT_TYPE");
        }

        const binding =
            headers.get("x-paisarule-session-binding");

        if (
            !binding ||
            !/^[a-f0-9]{64}$/.test(binding)
        ) {
            throw Error("LOAN_DRAFT_SESSION_REQUIRED");
        }

        const rawBody = init.body;

        const requestLimit =
            notificationRequest ? 8192 : collectionRequest ? 32768 : operation === "document-upload"
                ? MAX_DOCUMENT
                : MAX_REQUEST;

        if (bytes(rawBody) > requestLimit) {
            throw Error("LOAN_DRAFT_REQUEST_TOO_LARGE");
        }

        if (!record(JSON.parse(rawBody))) {
            throw Error("INVALID_LOAN_REQUEST_BODY");
        }

        const bridge = dependencies.getBridge();

        if (
            !bridge ||
            typeof bridge.requestLoan !== "function"
        ) {
            throw Error("NATIVE_LOAN_BRIDGE_UNAVAILABLE");
        }

        if (
            init.signal?.aborted ||
            dependencies.getBridge() !== bridge
        ) {
            throw Error("LOAN_DRAFT_CONTEXT_CHANGED");
        }

        let releaseReadSlot: (() => void) | undefined;

        try {

            if (
                isNativeFinancialRead(operation)
            ) {

                if (nativeLoanReadWaiting >= 16) {
                    return unavailable();
                }

                nativeLoanReadWaiting++;

                const previousRead = nativeLoanReadTail;

                const currentRead = new Promise<void>(
                    resolve => {
                        releaseReadSlot = resolve;
                    }
                );

                nativeLoanReadTail = previousRead.then(
                    () => currentRead
                );

                let waitTimer:
                    ReturnType<typeof setTimeout> | undefined;

                let acquired = false;

                try {

                    acquired = await Promise.race([
                        previousRead.then(() => true),

                        new Promise<boolean>(resolve => {
                            waitTimer = setTimeout(
                                () => resolve(false),
                                15000
                            );
                        })
                    ]);

                } finally {

                    if (waitTimer !== undefined) {
                        clearTimeout(waitTimer);
                    }

                }

                if (!acquired) {
                    return unavailable();
                }

                if (
                    init.signal?.aborted ||
                    !dependencies.isNativePlatform() ||
                    dependencies.getBridge() !== bridge
                ) {
                    return unavailable();
                }

            }


            let result: unknown;

            // Retry only an explicitly rejected, undispatched
            // read-only request. Never retry uncertain loan writes.

            const readOnly =
                isNativeFinancialRead(operation);

            const retryDelays = [120, 240, 480, 800, 1200, 1500, 1800, 2000];

            for (let attempt = 0; ; attempt++) {

                if (
                    init.signal?.aborted ||
                    !dependencies.isNativePlatform() ||
                    dependencies.getBridge() !== bridge
                ) {
                    return unavailable();
                }

                result = await bridge.requestLoan(
                    operation,
                    rawBody,
                    binding
                );

                const explicitlyBusy =
                    record(result) &&
                    result.httpStatus === 409 &&
                    record(result.body) &&
                    result.body.success === false &&
                    result.body.error === "REQUEST_IN_PROGRESS";

                if (
                    !readOnly ||
                    !explicitlyBusy ||
                    attempt >= retryDelays.length
                ) {
                    break;
                }

                if (
                    init.signal?.aborted ||
                    dependencies.getBridge() !== bridge
                ) {
                    return unavailable();
                }

                await new Promise<void>(resolve =>
                    setTimeout(
                        resolve,
                        retryDelays[attempt]
                    )
                );
            }

            if (
                init.signal?.aborted ||
                !dependencies.isNativePlatform() ||
                dependencies.getBridge() !== bridge
            ) {
                return unavailable();
            }

            if (
                !record(result) ||
                typeof result.httpStatus !== "number" ||
                !Number.isInteger(result.httpStatus) ||
                result.httpStatus < 200 ||
                result.httpStatus > 599 ||
                [204, 205, 304].includes(result.httpStatus) ||
                !record(result.body)
            ) {
                return unavailable();
            }

            const body = JSON.stringify(result.body);

            const responseLimit =
                notificationRequest ? 131072 :
                operation === "document-download" ||
                operation === "document-preview"
                    ? MAX_DOCUMENT
                    : MAX_RESPONSE;

            if (bytes(body) > responseLimit) {
                return unavailable();
            }

            return new Response(body, {
                status: result.httpStatus,
                headers: {
                    "Content-Type": "application/json",
                    "Cache-Control": "no-store"
                }
            });

        } catch {
            return unavailable();
        } finally {

            if (releaseReadSlot !== undefined) {

                nativeLoanReadWaiting--;

                releaseReadSlot();

            }

        }
    };

    // F8-G3-B6: caller cancellation does not release
    // the underlying authenticated native read lock.
    return function nativeLoanFetch(
        input: RequestInfo | URL,
        init?: RequestInit
    ): Promise<Response> {
        const platform = (
            globalThis as unknown as {
                Capacitor?: {
                    isNativePlatform?: () => boolean;
                    getPlatform?: () => string;
                };
            }
        ).Capacitor;

        const android =
            platform?.isNativePlatform?.() === true &&
            platform?.getPlatform?.() === "android";

        if (
            !android ||
            typeof input !== "string" ||
            input !== PREFIX + "portfolio" ||
            !init?.signal ||
            init.signal.aborted
        ) {
            return executeNativeLoanFetch(input,init);
        }

        const signal = init.signal;

        return new Promise<Response>((resolve,reject) => {
            let settled = false;

            const cleanup = () => {
                signal.removeEventListener("abort",onAbort);
            };

            const complete = (response: Response) => {
                if (settled) return;
                settled = true;
                cleanup();
                resolve(response);
            };

            const fail = (error: unknown) => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(error);
            };

            const onAbort = () => {
                complete(unavailable());
            };

            signal.addEventListener("abort",onAbort,{once:true});

            if (signal.aborted) {
                onAbort();
                return;
            }

            // Keep observing the original execution even
            // after the caller has received cancellation.
            // Its existing finally block owns the read lock.
            executeNativeLoanFetch(input,init).then(
                response => {
                    if (signal.aborted) {
                        onAbort();
                        return;
                    }

                    complete(response);
                },
                fail
            );
        });
    };
}