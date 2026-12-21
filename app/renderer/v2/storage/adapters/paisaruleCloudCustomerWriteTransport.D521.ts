import {
    isNativeCustomerPlatform
} from "./paisaruleCloudCustomerTransport.D521";

import {
    postNativeCustomerWrite
} from "./paisaruleNativeCustomerWriteTransport.T3";

const ORIGIN = "https://paisarule.com";

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const ROUTES = Object.freeze({

    save:
        "/owner/storage/customers/save",

    patch:
        "/owner/storage/customers/draft/patch",

    recover:
        "/owner/storage/customers/draft/recover",

    discover:
        "/owner/storage/customers/draft/discover"

});

type SaveIntent = Readonly<{

    requestId: string;

    draftId: string;

    revision: number;

}>;

type TransportResult = {

    httpStatus: number;

    data: Record<string, unknown>;

};

type TransportOptions = {

    fetchImpl?: typeof fetch;

    getOrigin?: () => string;

};

function validUuid(value: unknown): value is string {

    return typeof value === "string" &&
        UUID.test(value);

}

function validateIntent(intent: SaveIntent): void {

    if (

        !intent ||

        Object.keys(intent).sort().join(",") !==
            "draftId,requestId,revision" ||

        !validUuid(intent.requestId) ||

        !validUuid(intent.draftId) ||

        !Number.isSafeInteger(intent.revision) ||

        intent.revision < 1

    ) {

        throw Error("INVALID_CUSTOMER_SAVE_INTENT");
    }
}

export function createCustomerWriteTransport({

    fetchImpl = fetch,

    getOrigin = () => window.location.origin

}: TransportOptions = {}) {

    async function post(

        route: string,

        payload: object,

        sessionBinding: string,

        limit: number

    ): Promise<TransportResult> {

        if (getOrigin() !== ORIGIN && !isNativeCustomerPlatform()) {

            throw Error("CUSTOMER_ORIGIN_REQUIRED");
        }

        if (

            typeof sessionBinding !== "string" ||

            !/^[a-f0-9]{64}$/.test(sessionBinding)

        ) {

            throw Error("CUSTOMER_SESSION_REQUIRED");
        }

        const body = JSON.stringify(payload);

        if (

            new TextEncoder().encode(body)
                .byteLength > limit

        ) {

            throw Error("CUSTOMER_REQUEST_TOO_LARGE");
        }

        if (isNativeCustomerPlatform()) {
            return postNativeCustomerWrite(
                route,
                payload,
                sessionBinding
            );
        }

        const controller = new AbortController();

        const timer = setTimeout(

            () => controller.abort(),

            45000

        );

        try {

            const response = await fetchImpl(

                ORIGIN + route,

                {

                    method: "POST",

                    credentials: "same-origin",

                    cache: "no-store",

                    redirect: "error",

                    referrerPolicy: "no-referrer",

                    headers: {

                        "Content-Type":
                            "application/json",

                        "X-Paisarule-Session-Binding":
                            sessionBinding

                    },

                    body,

                    signal: controller.signal

                }
            );

            const contentType =
                response.headers.get("content-type");

            if (

                !contentType?.toLowerCase()
                    .startsWith("application/json")

            ) {

                return {

                    httpStatus: 503,

                    data: {

                        success: false,

                        error:
                            "RECONCILIATION_REQUIRED"

                    }
                };
            }

            const data = await response.json();

            if (

                !data ||

                typeof data !== "object" ||

                Array.isArray(data)

            ) {

                throw Error("INVALID_SERVER_RESPONSE");
            }

            return {

                httpStatus: response.status,

                data

            };

        } catch {

            return {

                httpStatus: 503,

                data: {

                    success: false,

                    error:
                        "RECONCILIATION_REQUIRED"

                }

            };

        } finally {

            clearTimeout(timer);

        }
    }

    async function save(

        intent: SaveIntent,

        sessionBinding: string

    ) {

        validateIntent(intent);

        // No replacement requestId is generated.
        // An uncertain Save must be reconciled.

        const result = await post(

            ROUTES.save,

            {

                requestId: intent.requestId,

                draftId: intent.draftId,

                revision: intent.revision

            },

            sessionBinding,

            1024

        );

        if (

            result.httpStatus === 200 &&

            result.data.success === true &&

            result.data.status === "COMMITTED" &&

            result.data.requestId ===
                intent.requestId &&

            typeof result.data.customerId === "string" &&

            /^PAISA-CUS-(?!000000$)[0-9]{6}$/.test(
                result.data.customerId
            )

        ) {

            return result;
        }

        if (result.httpStatus === 200) {

            return {

                httpStatus: 503,

                data: {

                    success: false,

                    error:
                        "RECONCILIATION_REQUIRED"

                }

            };
        }

        return result;
    }

    async function patchDraft(

        draftId: string,

        revision: number,

        currentStep: number,

        patch: Record<string, unknown>,

        sessionBinding: string

    ) {

        if (

            !validUuid(draftId) ||

            !Number.isSafeInteger(revision) ||

            revision < 0 ||

            !Number.isInteger(currentStep) ||

            currentStep < 1 ||

            currentStep > 3 ||

            !patch ||

            typeof patch !== "object" ||

            Array.isArray(patch) ||

            Object.keys(patch).length === 0

        ) {

            throw Error("INVALID_CUSTOMER_DRAFT_PATCH");
        }

        const serialized = JSON.stringify(patch);

        if (

            new TextEncoder()
                .encode(serialized).byteLength > 2048

        ) {

            throw Error("DRAFT_PATCH_TOO_LARGE");
        }

        if (

            /"(?:data:|blob:)/i.test(serialized)

        ) {

            throw Error("BINARY_MEDIA_NOT_ALLOWED_IN_DRAFT");
        }

        return post(

            ROUTES.patch,

            {

                draftId,

                revision,

                currentStep,

                patch

            },

            sessionBinding,

            4096

        );
    }

    async function recoverDraft(

        draftId: string,

        sessionBinding: string

    ) {

        if (!validUuid(draftId)) {

            throw Error("INVALID_CUSTOMER_DRAFT_ID");
        }

        return post(

            ROUTES.recover,

            {draftId},

            sessionBinding,

            1024

        );
    }

    async function discoverDrafts(

        sessionBinding: string

    ) {

        return post(

            ROUTES.discover,

            {},

            sessionBinding,

            1024

        );
    }

    return Object.freeze({

        save,

        patchDraft,

        recoverDraft,

        discoverDrafts

    });
}

export async function cancelCloudCustomerDraft(
    draftId: string,
    revision: number,
    sessionBinding: string
): Promise<boolean> {

    if (
        (window.location.origin !== ORIGIN && !isNativeCustomerPlatform()) ||
        !UUID.test(draftId) ||
        !Number.isSafeInteger(revision) ||
        revision < 1 ||
        !/^[a-f0-9]{64}$/.test(sessionBinding)
    ) {
        return false;
    }

    if (isNativeCustomerPlatform()) {

        try {

            const result = await postNativeCustomerWrite(
                "/owner/storage/customers/draft/cancel",
                {draftId, revision},
                sessionBinding
            );

            const data = result.data;

            return (
                result.httpStatus === 200 &&
                data.success === true &&
                data.status === "DRAFT_CANCELLED" &&
                data.draftId === draftId.toLowerCase() &&
                data.revision === revision + 1
            );

        } catch {
            return false;
        }
    }

    const controller = new AbortController();

    const timeout = setTimeout(
        () => controller.abort(),
        45000
    );

    try {

        const result = await globalThis.fetch(
            ORIGIN + "/owner/storage/customers/draft/cancel",
            {
                method: "POST",
                credentials: "same-origin",
                cache: "no-store",
                redirect: "error",
                referrerPolicy: "no-referrer",
                headers: {
                    "Content-Type": "application/json",
                    "X-Paisarule-Session-Binding":
                        sessionBinding
                },
                body: JSON.stringify({
                    draftId,
                    revision
                }),
                signal: controller.signal
            }
        );

        if (
            result.status !== 200 ||
            !result.headers.get("content-type")
                ?.toLowerCase()
                .startsWith("application/json")
        ) {
            return false;
        }

        const data = await result.json();

        return (
            data.success === true &&
            data.status === "DRAFT_CANCELLED" &&
            data.draftId === draftId.toLowerCase() &&
            data.revision === revision + 1
        );

    } catch {

        return false;

    } finally {

        clearTimeout(timeout);
    }
}