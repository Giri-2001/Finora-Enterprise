import {
    createCustomerWriteTransport
} from "./paisaruleCloudCustomerWriteTransport.D521";

import {
    createCustomerEditTransport
} from "./paisaruleCustomerEditTransport.D521";

type CreateTransport =
    ReturnType<typeof createCustomerWriteTransport>;

type EditTransport =
    ReturnType<typeof createCustomerEditTransport>;

export interface EditRecoveryTarget {
    customerId: string;
    customerRevision: number;
    draftId: string;
}

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function createCustomerEditRecoveryBridge({
    target,
    createTransport,
    editTransport
}: {
    target: EditRecoveryTarget;
    createTransport: CreateTransport;
    editTransport: EditTransport;
}): CreateTransport {

    const bound = Object.freeze({
        customerId: target.customerId,
        customerRevision: target.customerRevision,
        draftId: target.draftId
    });

    if (
        typeof bound.customerId !== "string" ||
        !bound.customerId ||
        !Number.isSafeInteger(bound.customerRevision) ||
        bound.customerRevision < 1 ||
        !UUID.test(bound.draftId)
    ) {
        throw Error("INVALID_EDIT_RECOVERY_TARGET");
    }

    function assertDraft(value: string): void {
        if (value !== bound.draftId) {
            throw Error("EDIT_RECOVERY_DRAFT_MISMATCH");
        }
    }

    const bridge: CreateTransport = {

        ...createTransport,

        async patchDraft(
            ...args: Parameters<CreateTransport["patchDraft"]>
        ) {

            assertDraft(args[0]);

            return createTransport.patchDraft(...args);
        },

        async save(input) {

            assertDraft(input.draftId);

            const response =
                await editTransport.updateCustomer({
                    customerId: bound.customerId,
                    customerRevision:
                        bound.customerRevision,
                    draftId: bound.draftId,
                    requestId: input.requestId,
                    revision: input.revision
                });

            if (
                response.data.status === "COMMITTED" &&
                response.data.customerId !==
                    bound.customerId
            ) {
                throw Error("EDIT_COMMIT_TARGET_MISMATCH");
            }

            return response as Awaited<
                ReturnType<CreateTransport["save"]>
            >;
        },

        async recoverDraft(
            ...args: Parameters<CreateTransport["recoverDraft"]>
        ) {

            assertDraft(args[0]);

            const response =
                await editTransport.recoverEditDraft({
                    draftId: bound.draftId,
                    customerId: bound.customerId
                });

            if (
                response.data.status === "COMMITTED" &&
                response.data.customerId !==
                    bound.customerId
            ) {
                throw Error("EDIT_RECOVERY_TARGET_MISMATCH");
            }

            const normalized = {
                ...response,

                data: {
                    ...response.data,

                    status:
                        response.data.status ===
                            "EDIT_DRAFT_RECOVERED"
                            ? "DRAFT_RECOVERED"
                            : response.data.status
                }
            };

            return normalized as Awaited<
                ReturnType<CreateTransport["recoverDraft"]>
            >;
        },

        async discoverDrafts() {

            const response =
                await editTransport.discoverEditDrafts(
                    bound.customerId
                );

            const normalized = {
                ...response,

                data: {
                    ...response.data,

                    status:
                        response.data.status ===
                            "EDIT_DRAFT_DISCOVERY_COMPLETE"
                            ? "DRAFT_DISCOVERY_COMPLETE"
                            : response.data.status
                }
            };

            return normalized as Awaited<
                ReturnType<CreateTransport["discoverDrafts"]>
            >;
        }
    };

    return Object.freeze(bridge);
}