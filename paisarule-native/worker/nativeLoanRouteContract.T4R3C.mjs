import {
    ROUTES
} from "../../paisarule-registration-worker/paisaruleLoanDraftSigner.D521.mjs";

const NATIVE_ORIGIN =
    "https://native-api.paisarule.com";

const NATIVE_PREFIX =
    "/native/v1";

const LOAN_PREFIX =
    "/owner/storage/loans/draft/";

const OPERATIONS = Object.freeze([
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

const ORIGINAL_PATHS = Object.freeze(
    OPERATIONS.map(operation =>
        LOAN_PREFIX + operation
    )
);

if (!Array.isArray(ROUTES)) {
    throw new Error(
        "ORIGINAL_LOAN_ROUTE_AUTHORITY_INVALID"
    );
}

const websiteLoanPaths = ROUTES.filter(
    route =>
        typeof route === "string"
);

const originalLoanPaths = websiteLoanPaths.filter(
    route => route.startsWith(LOAN_PREFIX)
);

if (originalLoanPaths.length !== ORIGINAL_PATHS.length) {
    throw new Error(
        "ORIGINAL_LOAN_ROUTE_COUNT_CHANGED"
    );
}

for (const path of ORIGINAL_PATHS) {
    if (!originalLoanPaths.includes(path)) {
        throw new Error(
            "ORIGINAL_LOAN_ROUTE_MISSING"
        );
    }
}

const COLLECTION_PREFIX =
    "/owner/storage/collections/";

const COLLECTION_PATHS = Object.freeze(
    ["list", "quote", "save", "recover"].map(
        operation => COLLECTION_PREFIX + operation
    )
);

for (const path of COLLECTION_PATHS) {
    if (!websiteLoanPaths.includes(path)) {
        throw new Error(
            "ORIGINAL_COLLECTION_ROUTE_MISSING"
        );
    }
}

const nativeRoutes = new Map(
    [...ORIGINAL_PATHS, ...COLLECTION_PATHS].map(path => [
        NATIVE_ORIGIN + NATIVE_PREFIX + path,
        path
    ])
);

export const NATIVE_LOAN_OPERATIONS = OPERATIONS;

export function resolveNativeLoanRoute(
    requestUrl,
    method
) {
    if (method !== "POST") {
        return null;
    }

    if (typeof requestUrl !== "string") {
        return null;
    }

    return nativeRoutes.get(requestUrl) ?? null;
}
