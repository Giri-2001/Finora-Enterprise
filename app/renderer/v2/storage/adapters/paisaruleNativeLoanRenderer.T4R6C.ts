import {
    createNativeLoanFetch
} from "./paisaruleNativeLoanFetch.T4R6B";

import {
    isNativeCustomerPlatform
} from "./paisaruleCloudCustomerTransport.D521";

type LoanBridge = {
    requestLoan(
        operation: string,
        rawBody: string,
        binding: string
    ): Promise<unknown>;
};

function getBridge(): LoanBridge | undefined {

    if (!isNativeCustomerPlatform()) {
        return undefined;
    }

    const current = (
        window as unknown as Record<string, unknown>
    )["paisaruleNativeCustomers"];

    if (
        !current ||
        typeof current !== "object"
    ) {
        return undefined;
    }

    const bridge = current as LoanBridge;

    if (typeof bridge.requestLoan !== "function") {
        return undefined;
    }

    return bridge;
}

export function nativeLoanRendererOrigin(): string {

    if (!isNativeCustomerPlatform() || !getBridge()) {
        throw Error("NATIVE_LOAN_PLATFORM_REQUIRED");
    }

    return "https://paisarule.com";
}

export const nativeLoanRendererFetch =
    createNativeLoanFetch({
        isNativePlatform: isNativeCustomerPlatform,
        getBridge
    });