import {
    isNativeCustomerPlatform
} from "./paisaruleCloudCustomerTransport.D521";

import {
    postNativeCustomerWrite
} from "./paisaruleNativeCustomerWriteTransport.T3";

const ORIGIN = "https://paisarule.com";

const PREFIX = "/owner/storage/customers";

const ROUTES = Object.freeze({
    start: `${PREFIX}/draft/edit/start`,
    recover: `${PREFIX}/draft/edit/recover`,
    discover: `${PREFIX}/draft/edit/discover`,
    update: `${PREFIX}/update`
});

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const CUSTOMER_ID =
    /^PAISA-CUS-(?!000000$)[0-9]{6}$/;

export interface CustomerEditTarget {
    customerId: string;
    customerRevision: number;
}

export interface CustomerEditStartIntent
    extends CustomerEditTarget {
    draftId: string;
}

export interface CustomerEditSaveIntent
    extends CustomerEditStartIntent {
    requestId: string;
    revision: number;
}

export interface CustomerEditRecoveryIntent {
    draftId: string;
    customerId: string;
}

export interface CustomerEditResponse {
    httpStatus: number;
    data: Record<string, unknown>;
}

function assertCustomerId(value: string): void {
    if (
        typeof value !== "string" ||
        value.length > 256 ||
        !CUSTOMER_ID.test(value)
    ) {
        throw Error("INVALID_EDIT_CUSTOMER_ID");
    }
}

function assertUuid(value: string): void {
    if (
        typeof value !== "string" ||
        !UUID.test(value)
    ) {
        throw Error("INVALID_EDIT_UUID");
    }
}

function assertRevision(value: number): void {
    if (
        !Number.isSafeInteger(value) ||
        value < 1
    ) {
        throw Error("INVALID_EDIT_REVISION");
    }
}

export function createCustomerEditTransport(
    sessionBinding: string,
    fetchImpl: typeof fetch = fetch
) {

    if (
        typeof sessionBinding !== "string" ||
        !/^[a-f0-9]{64}$/i.test(sessionBinding)
    ) {
        throw Error("INVALID_EDIT_SESSION_BINDING");
    }

    async function post(
        route: string,
        payload: Record<string, unknown>
    ): Promise<CustomerEditResponse> {

        if (window.location.origin !== ORIGIN && !isNativeCustomerPlatform()) {
            throw Error("CUSTOMER_EDIT_ORIGIN_DENIED");
        }

        const body = JSON.stringify(payload);

        if (
            new TextEncoder().encode(body).byteLength > 1024
        ) {
            throw Error("CUSTOMER_EDIT_INTENT_TOO_LARGE");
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
                        "Content-Type": "application/json",
                        "X-Paisarule-Session-Binding":
                            sessionBinding
                    },

                    body,
                    signal: controller.signal
                }
            );

            const data: unknown =
                await response.json();

            if (
                !data ||
                typeof data !== "object" ||
                Array.isArray(data)
            ) {
                throw Error("INVALID_EDIT_RESPONSE");
            }

            return {
                httpStatus: response.status,
                data: data as Record<string, unknown>
            };

        } finally {
            clearTimeout(timer);
        }
    }

    return Object.freeze({

        startEditDraft(input: CustomerEditStartIntent) {

            assertCustomerId(input.customerId);
            assertUuid(input.draftId);
            assertRevision(input.customerRevision);

            return post(ROUTES.start, {
                draftId: input.draftId,
                customerId: input.customerId,
                customerRevision: input.customerRevision
            });
        },

        recoverEditDraft(
            input: CustomerEditRecoveryIntent
        ) {

            assertUuid(input.draftId);
            assertCustomerId(input.customerId);

            return post(ROUTES.recover, {
                draftId: input.draftId,
                customerId: input.customerId
            });
        },

        discoverEditDrafts(customerId: string) {

            assertCustomerId(customerId);

            return post(ROUTES.discover, {
                customerId
            });
        },

        updateCustomer(input: CustomerEditSaveIntent) {

            assertUuid(input.draftId);
            assertUuid(input.requestId);
            assertCustomerId(input.customerId);
            assertRevision(input.customerRevision);
            assertRevision(input.revision);

            return post(ROUTES.update, {
                draftId: input.draftId,
                requestId: input.requestId,
                revision: input.revision,
                customerId: input.customerId,
                customerRevision: input.customerRevision
            });
        }
    });
}