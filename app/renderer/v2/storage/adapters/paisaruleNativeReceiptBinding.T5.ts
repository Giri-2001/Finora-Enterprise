import {
    getPaisaruleVerifiedNumberingScope
} from "../../services/business/businessContextService";

import {
    requireCollectionCloudScope,
    assertCollectionCloudScope
} from "./paisaruleCollectionRefresh.D521";

export function nativeReceiptScope(): string {
    return requireCollectionCloudScope();
}

export function nativeReceiptArguments<T extends object>(
    expectedScope: string,
    options: T
): T & { binding: string } {

    assertCollectionCloudScope(expectedScope);

    const current = getPaisaruleVerifiedNumberingScope();

    if (!current ||
        typeof current.binding !== "string" ||
        !/^[a-f0-9]{64}$/.test(current.binding)) {
        throw Error("NATIVE_RECEIPT_BINDING_DENIED");
    }

    if (Object.prototype.hasOwnProperty.call(options, "binding")) {
        throw Error("NATIVE_RECEIPT_BINDING_OVERRIDE_DENIED");
    }

    return { ...options, binding: current.binding };
}
