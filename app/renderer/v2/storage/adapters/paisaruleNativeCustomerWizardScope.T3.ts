import {
    isNativeCustomerPlatform,
    readNativeCustomerOwnerSession,
    subscribeNativeCustomerSession
} from "./paisaruleCloudCustomerTransport.D521";

import {
    getBusinessContext
} from "../../services/business/businessContextService";

import { storageManager } from "../storageManager";

export type NativeCustomerWizardScope = Readonly<{
    ownerId: string;
    businessId: string;
    branchId: string;
    binding: string;
    revision: number;
}>;

type ExpectedIdentity = Readonly<{
    ownerId: string;
    businessId: string;
    branchId: string;
}>;

function sameIdentity(
    left: ExpectedIdentity,
    right: ExpectedIdentity
): boolean {
    return left.ownerId === right.ownerId &&
        left.businessId === right.businessId &&
        left.branchId === right.branchId;
}

function validUuid(value: unknown): value is string {
    return typeof value === "string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
}

export async function openNativeCustomerWizardScope(
    expected: NativeCustomerWizardScope
) {
    const scope = Object.freeze({
        ownerId: expected.ownerId,
        businessId: expected.businessId,
        branchId: expected.branchId,
        binding: expected.binding,
        revision: expected.revision
    });

    if (!isNativeCustomerPlatform() ||
        !validUuid(scope.ownerId) ||
        !validUuid(scope.businessId) ||
        !validUuid(scope.branchId) ||
        !/^[a-f0-9]{64}$/.test(scope.binding) ||
        !Number.isSafeInteger(scope.revision) ||
        scope.revision < 0) {
        throw Error("NATIVE_WIZARD_SCOPE_INVALID");
    }

    let disposed = false;
    let unsubscribe: (() => void) | undefined;

    function dispose(): void {
        disposed = true;
        const release = unsubscribe;
        unsubscribe = undefined;
        release?.();
    }

    function getCurrentScope(): NativeCustomerWizardScope {
        try {
            return readCurrentScope();
        } catch (error) {
            dispose();
            throw error;
        }
    }

    function readCurrentScope(): NativeCustomerWizardScope {
        const context = getBusinessContext();
        const configuration = storageManager.getConfiguration();

        if (disposed ||
            !isNativeCustomerPlatform() ||
            !storageManager.isInitialized() ||
            storageManager.getStorageMode() !== "CLOUD" ||
            storageManager.getDataContext() !== "REAL" ||
            storageManager.getLifecycleRevision() !== scope.revision ||
            !context ||
            context.dataContext !== "REAL" ||
            context.ownerId !== scope.ownerId ||
            context.businessId !== scope.businessId ||
            context.branchId !== scope.branchId ||
            configuration.ownerId !== scope.ownerId ||
            configuration.businessId !== scope.businessId ||
            configuration.branchId !== scope.branchId) {
            throw Error("NATIVE_WIZARD_SCOPE_CHANGED");
        }

        return scope;
    }

    async function verifyCurrentScope(): Promise<NativeCustomerWizardScope> {
        try {
            getCurrentScope();

            const session = await readNativeCustomerOwnerSession();

            if (!sameIdentity(session, scope) ||
                session.binding !== scope.binding) {
                throw Error("NATIVE_WIZARD_SESSION_CHANGED");
            }

            return getCurrentScope();
        } catch (error) {
            dispose();
            throw error;
        }
    }

    try {
        getCurrentScope();

        unsubscribe = subscribeNativeCustomerSession(raw => {
            if (!raw || typeof raw !== "object") return;

            const event = raw as Record<string, unknown>;

            if (event.binding === scope.binding &&
                (event.status === "SESSION_REVOKED" ||
                 event.status === "SESSION_REVALIDATION_REQUIRED")) {
                dispose();
            }
        });

        await verifyCurrentScope();

        return Object.freeze({
            getCurrentScope,
            verifyCurrentScope,
            dispose
        });
    } catch (error) {
        dispose();
        throw error;
    }
}
