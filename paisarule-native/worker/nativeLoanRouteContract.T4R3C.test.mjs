import assert from "node:assert/strict";

import {
    NATIVE_LOAN_OPERATIONS,
    resolveNativeLoanRoute
} from "./nativeLoanRouteContract.T4R3C.mjs";

const base =
    "https://native-api.paisarule.com/native/v1";

const loanPrefix =
    "/owner/storage/loans/draft/";

const expected = [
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
];

assert.deepEqual(
    [...NATIVE_LOAN_OPERATIONS].sort(),
    [...expected].sort()
);

assert.equal(
    Object.isFrozen(NATIVE_LOAN_OPERATIONS),
    true
);

for (const operation of expected) {
    const originalPath = loanPrefix + operation;

    assert.equal(
        resolveNativeLoanRoute(
            base + originalPath,
            "POST"
        ),
        originalPath
    );
}

console.log("PASS: Exact 17 original loan routes");

const collectionPrefix =
    "/owner/storage/collections/";

for (const operation of [
    "list", "quote", "save", "recover"
]) {
    const route = collectionPrefix + operation;

    assert.equal(
        resolveNativeLoanRoute(base + route, "POST"),
        route
    );

    for (const method of [
        "GET", "PUT", "PATCH", "DELETE", "OPTIONS"
    ]) {
        assert.equal(
            resolveNativeLoanRoute(base + route, method),
            null
        );
    }
}

console.log("PASS: Exact Collection routes 4/4");
console.log("PASS: Collection non-POST denials 20/20");

const valid = base + loanPrefix + "portfolio";

for (const method of [
    "GET",
    "PUT",
    "PATCH",
    "DELETE",
    "OPTIONS",
    "post",
    undefined
]) {
    assert.equal(
        resolveNativeLoanRoute(valid, method),
        null
    );
}

console.log("PASS: Non-POST requests denied");

const deniedUrls = [
    "https://paisarule.com" + loanPrefix + "portfolio",
    "https://api.paisarule.com" + loanPrefix + "portfolio",
    valid.replace(":443", "") + "?branchId=other",
    valid + "?",
    valid + "#fragment",
    valid + "/",
    valid + "x",
    valid.replace("portfolio", "%70ortfolio"),
    valid.replace("portfolio", "unknown"),
    valid.replace("portfolio", "../portfolio"),
    valid.replace("/native/v1", "/native/v2"),
    valid.replace("https://", "http://"),
    valid.replace(
        "native-api.paisarule.com",
        "example.com"
    ),
    base + "/owner/storage/collections/delete",
    base + "/owner/storage/collections/update",
    base + "/owner/storage/customers/save",
    "",
    null,
    undefined
];

for (const url of deniedUrls) {
    assert.equal(
        resolveNativeLoanRoute(url, "POST"),
        null
    );
}

console.log("PASS: Alternate origins denied");
console.log("PASS: Unknown routes denied");
console.log("PASS: Encoded and altered routes denied");
console.log("PASS: Query and fragment denied");
console.log("PASS: Unknown Collection routes denied");
console.log("PASS: Customer routes denied");
console.log("PASS: No network or database required");
console.log("T4R3C_OFFLINE_TEST=PASS");
