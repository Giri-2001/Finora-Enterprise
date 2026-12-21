import {
    isNativeCustomerPlatform
} from "./paisaruleCloudCustomerTransport.D521";

import type {
    openNativeCustomerWizardScope
} from "./paisaruleNativeCustomerWizardScope.T3";

type NativeScopeHandle = Awaited<
    ReturnType<typeof openNativeCustomerWizardScope>
>;

import {
    getPaisaruleVerifiedNumberingScope
} from "../../services/business/businessContextService";

import {
    readCloudCustomers,
    verifyCloudCustomerSession
} from "./paisaruleCloudCustomerTransport.D521";

import {
    createCustomerWriteTransport
} from "./paisaruleCloudCustomerWriteTransport.D521";

import {
    createCustomerEditTransport
} from "./paisaruleCustomerEditTransport.D521";

import {
    createCustomerEditRecoveryBridge
} from "./paisaruleCustomerEditRecoveryBridge.D521";

import {
    createCustomerRecoveryController
} from "./paisaruleCustomerRecoveryController.D521";

import {
    selectVerifiedCustomerEditRecord
} from "./paisaruleCustomerEditReadTarget.D521";

type Scope = Parameters<
    typeof verifyCloudCustomerSession
>[0];

type ControllerOptions = Parameters<
    typeof createCustomerRecoveryController
>[0];

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function requireScope(): Scope {

    const value =
        getPaisaruleVerifiedNumberingScope();

    if (
        !value ||
        ![
            value.ownerId,
            value.businessId,
            value.branchId
        ].every(id =>
            typeof id === "string" &&
            UUID.test(id)
        ) ||
        typeof value.binding !== "string" ||
        !/^[a-f0-9]{64}$/.test(value.binding)
    ) {
        throw Error("CUSTOMER_EDIT_SCOPE_REQUIRED");
    }

    return Object.freeze({
        ownerId: value.ownerId,
        businessId: value.businessId,
        branchId: value.branchId,
        binding: value.binding
    });
}

function requireRevision(value: unknown): number {

    if (
        typeof value !== "number" ||
        !Number.isSafeInteger(value) ||
        value < 1
    ) {
        throw Error("CUSTOMER_EDIT_REVISION_INVALID");
    }

    return value;
}

function requireDraftId(value: unknown): string {

    if (
        typeof value !== "string" ||
        !UUID.test(value)
    ) {
        throw Error("CUSTOMER_EDIT_DRAFT_ID_INVALID");
    }

    return value;
}

export async function openAuthenticatedCustomerEdit(
    customerId: string,
    nativeScope?: NativeScopeHandle
) {
    const native = isNativeCustomerPlatform();

    if (native !== Boolean(nativeScope)) {
        throw Error("CUSTOMER_EDIT_PLATFORM_SCOPE_MISMATCH");
    }

    const getCurrentScope = nativeScope
        ? () => nativeScope.getCurrentScope()
        : requireScope;


    const scope = getCurrentScope();

    let disposed = false;

    function assertCurrentScope(): void {

        if (disposed) {
            throw Error("CUSTOMER_EDIT_DISPOSED");
        }

        const current = getCurrentScope();

        if (
            current.ownerId !== scope.ownerId ||
            current.businessId !== scope.businessId ||
            current.branchId !== scope.branchId ||
            current.binding !== scope.binding
        ) {
            throw Error("CUSTOMER_EDIT_SCOPE_CHANGED");
        }
    }

    async function assertSession(): Promise<void> {

        assertCurrentScope();

        await verifyCloudCustomerSession(scope);

        assertCurrentScope();
    }

    await assertSession();

    const records = await readCloudCustomers<
        Record<string, unknown>
    >(scope, { id: customerId });

    assertCurrentScope();

    const selected =
        selectVerifiedCustomerEditRecord(
            records,
            customerId
        );

    const editTransport =
        createCustomerEditTransport(scope.binding);

    const createTransport =
        createCustomerWriteTransport();

    let activeController:
        ReturnType<
            typeof createCustomerRecoveryController
        > | null = null;

    let opening = false;

    function closeActiveDraft(): void {

        if (activeController) {

            activeController.dispose();

            activeController = null;
        }
    }

    function attachController(
        draftId: string,
        revision: number,
        onState?: ControllerOptions["onState"],
        initialStep = 1
    ) {

        assertCurrentScope();

        if (activeController) {
            throw Error("CUSTOMER_EDIT_ALREADY_OPEN");
        }

        const bridge =
            createCustomerEditRecoveryBridge({

                target: {
                    customerId: selected.customerId,
                    customerRevision:
                        selected.customerRevision,
                    draftId
                },

                createTransport,
                editTransport
            });

        type Transport = typeof bridge;

        // Preserve the same verified scope for every operation.
        const guardedTransport: Transport = {

            ...bridge,

            async patchDraft(
                ...args: Parameters<
                    Transport["patchDraft"]
                >
            ) {
                assertCurrentScope();

                const result =
                    await bridge.patchDraft(...args);

                assertCurrentScope();

                return result;
            },

            async save(
                ...args: Parameters<
                    Transport["save"]
                >
            ) {
                assertCurrentScope();

                await assertSession();

                const result =
                    await bridge.save(...args);

                assertCurrentScope();

                return result;
            },

            async recoverDraft(
                ...args: Parameters<
                    Transport["recoverDraft"]
                >
            ) {
                assertCurrentScope();

                const result =
                    await bridge.recoverDraft(...args);

                assertCurrentScope();

                return result;
            },

            async discoverDrafts(
                ...args: Parameters<
                    Transport["discoverDrafts"]
                >
            ) {
                assertCurrentScope();

                const result =
                    await bridge.discoverDrafts(...args);

                assertCurrentScope();

                return result;
            }
        };

        activeController =
            createCustomerRecoveryController({

                transport: guardedTransport,

                draftId,

                sessionBinding: scope.binding,

                initialRevision: revision,

                initialStep,

                createRequestId: () =>
                    crypto.randomUUID(),

                onState
            });

        return activeController;
    }

    async function discoverDrafts() {

        await assertSession();

        const response =
            await editTransport.discoverEditDrafts(
                selected.customerId
            );

        assertCurrentScope();

        if (
            response.httpStatus !== 200 ||
            response.data.success !== true ||
            response.data.status !==
                "EDIT_DRAFT_DISCOVERY_COMPLETE" ||
            !Array.isArray(response.data.drafts)
        ) {
            throw Error(
                "CUSTOMER_EDIT_DISCOVERY_FAILED"
            );
        }

        const activeDrafts:
            Record<string, unknown>[] = [];

        for (const raw of response.data.drafts) {

            if (
                !raw ||
                typeof raw !== "object" ||
                Array.isArray(raw)
            ) {
                throw Error(
                    "CUSTOMER_EDIT_DISCOVERY_RECORD_INVALID"
                );
            }

            const item =
                raw as Record<string, unknown>;

            const draftId =
                requireDraftId(item.draftId);

            assertCurrentScope();

            const recovery =
                await editTransport.recoverEditDraft({
                    draftId,
                    customerId: selected.customerId
                });

            assertCurrentScope();

            if (
                recovery.httpStatus !== 200 ||
                recovery.data.success !== true
            ) {
                throw Error(
                    "CUSTOMER_EDIT_DISCOVERY_RECOVERY_FAILED"
                );
            }

            const record = recovery.data;

            if (
                record.customerId !== selected.customerId
            ) {
                throw Error(
                    "CUSTOMER_EDIT_DISCOVERY_TARGET_MISMATCH"
                );
            }

            // Successfully committed drafts are history,
            // not unfinished work.
            if (record.status === "COMMITTED") {
                continue;
            }

            if (
                record.status !== "EDIT_DRAFT_RECOVERED" ||
                record.draftId !== draftId
            ) {
                throw Error(
                    "CUSTOMER_EDIT_DISCOVERY_STATE_INVALID"
                );
            }

            activeDrafts.push({
                ...item,
                draftId,
                customerRevision:
                    requireRevision(record.customerRevision),
                revision:
                    requireRevision(record.revision)
            });
        }

        return activeDrafts;
    }

    // Keep the proposed draft ID stable if a start
    // response is lost while this Wizard remains open.
    const proposedDraftId = crypto.randomUUID();

    async function startNew(
        onState?: ControllerOptions["onState"]
    ) {

        if (opening || activeController) {
            throw Error("CUSTOMER_EDIT_ALREADY_OPEN");
        }

        opening = true;

        try {

            const drafts = await discoverDrafts();

            // Do not silently replace or ignore recovered
            // work. The Wizard must handle existing drafts.
            if (drafts.length > 0) {
                throw Error(
                    "CUSTOMER_EDIT_EXISTING_DRAFTS_REQUIRE_REVIEW"
                );
            }

            await assertSession();

            const response =
                await editTransport.startEditDraft({

                    customerId:
                        selected.customerId,

                    customerRevision:
                        selected.customerRevision,

                    draftId: proposedDraftId
                });

            assertCurrentScope();

            if (
                response.httpStatus !== 200 ||
                response.data.success !== true ||
                response.data.status !== "EDIT_DRAFT_READY" ||
                response.data.draftId !== proposedDraftId
            ) {
                throw Error(
                    "CUSTOMER_EDIT_START_NOT_CONFIRMED"
                );
            }

            const revision =
                requireRevision(response.data.revision);

            return {
                draftId: proposedDraftId,
                revision,
                currentStep: 1,
                profile: selected.profile,
                controller: attachController(
                    proposedDraftId,
                    revision,
                    onState
                )
            };

        } finally {
            opening = false;
        }
    }

    async function resumeExisting(
        draftId: string,
        onState?: ControllerOptions["onState"]
    ) {

        if (opening || activeController) {
            throw Error("CUSTOMER_EDIT_ALREADY_OPEN");
        }

        requireDraftId(draftId);

        opening = true;

        try {

            await assertSession();

            const response =
                await editTransport.recoverEditDraft({

                    draftId,

                    customerId:
                        selected.customerId
                });

            assertCurrentScope();

            if (
                response.httpStatus !== 200 ||
                response.data.success !== true
            ) {
                throw Error(
                    "CUSTOMER_EDIT_RECOVERY_FAILED"
                );
            }

            const data = response.data;

            if (
                data.status === "COMMITTED"
            ) {

                if (
                    data.customerId !==
                        selected.customerId
                ) {
                    throw Error(
                        "CUSTOMER_EDIT_COMMIT_TARGET_MISMATCH"
                    );
                }

                return {
                    status: "COMMITTED" as const,
                    customerId: selected.customerId,
                    draftId
                };
            }

            if (
                data.status !== "EDIT_DRAFT_RECOVERED" ||
                data.draftId !== draftId ||
                data.customerId !== selected.customerId
            ) {
                throw Error(
                    "CUSTOMER_EDIT_RECOVERY_TARGET_MISMATCH"
                );
            }

            if (
                data.customerRevision !==
                    selected.customerRevision
            ) {
                throw Error(
                    "CUSTOMER_EDIT_BASE_REVISION_CHANGED"
                );
            }

            const revision =
                requireRevision(data.revision);

            const currentStep = data.currentStep;

            if (
                typeof currentStep !== "number" ||
                !Number.isInteger(currentStep) ||
                currentStep < 1 ||
                currentStep > 3
            ) {
                throw Error(
                    "CUSTOMER_EDIT_STEP_INVALID"
                );
            }

            const fields = data.data;

            if (
                !fields ||
                typeof fields !== "object" ||
                Array.isArray(fields)
            ) {
                throw Error(
                    "CUSTOMER_EDIT_RECOVERED_FIELDS_INVALID"
                );
            }

            return {
                status: "READY" as const,
                draftId,
                revision,
                currentStep,
                profile: selected.profile,
                recoveredFields: structuredClone(
                    fields as Record<string, unknown>
                ),
                controller: attachController(
                    draftId,
                    revision,
                    onState,
                    currentStep
                )
            };

        } finally {
            opening = false;
        }
    }

    function dispose(): void {

        closeActiveDraft();

        disposed = true;
    }

    return Object.freeze({
        scope,
        selected,
        discoverDrafts,
        startNew,
        resumeExisting,
        closeActiveDraft,
        dispose
    });
}
