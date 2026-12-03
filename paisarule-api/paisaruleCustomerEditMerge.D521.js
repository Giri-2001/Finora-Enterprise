"use strict";

function sameValue(a,b) {
    return String(a ?? "") === String(b ?? "");
}

function mergeCustomerEditSections(original,candidate) {

    if (
        !original?.kyc ||
        !candidate?.kyc ||
        !original?.nominee ||
        !candidate?.nominee
    ) {
        throw Error("CUSTOMER_EDIT_SECTIONS_REQUIRED");
    }

    const kyc = {...original.kyc};

    for(const key of [
        "aadhaar",
        "pan",
        "voterId",
        "drivingLicense"
    ]) {

        const before = original.kyc[key];
        const after = candidate.kyc[key];

        const oldNumber =
            before?.documentNumber || "";

        const newNumber =
            after?.documentNumber || "";

        if (sameValue(oldNumber,newNumber)) {
            continue;
        }

        if (!newNumber) {

            if (key === "aadhaar") {
                throw Error("CUSTOMER_AADHAAR_REQUIRED");
            }

            delete kyc[key];
            continue;
        }

        // A changed document must not inherit stale
        // verification metadata from the old document.
        kyc[key] = {...after};
    }

    kyc.overallStatus =
        candidate.kyc.overallStatus;

    const previousNominees =
        original.nominee.nominees;

    const nextNominees =
        candidate.nominee.nominees;

    if (
        !Array.isArray(previousNominees) ||
        previousNominees.length !== 1 ||
        !Array.isArray(nextNominees) ||
        nextNominees.length !== 1
    ) {
        throw Error("CUSTOMER_NOMINEE_EDIT_REVIEW_REQUIRED");
    }

    const before = previousNominees[0];
    const after = nextNominees[0];

    if (
        typeof before?.nomineeId !== "string" ||
        typeof after?.nomineeId !== "string" ||
        !after.nomineeId ||
        !after.fullName ||
        !after.relation
    ) {
        throw Error("CUSTOMER_NOMINEE_INVALID");
    }

    const beforeLinked =
        !before.nomineeId.startsWith("NOM-");

    const afterLinked =
        !after.nomineeId.startsWith("NOM-");

    const changed =
        beforeLinked !== afterLinked ||
        (
            afterLinked &&
            before.nomineeId !== after.nomineeId
        ) ||
        !sameValue(before.fullName,after.fullName) ||
        !sameValue(before.relation,after.relation) ||
        !sameValue(
            before.mobileNumber,
            after.mobileNumber
        );

    let nominee = before;

    if (changed) {

        // Do not transfer old verification metadata
        // to a changed nominee identity.
        nominee = {
            ...after,

            nomineeId:
                !beforeLinked && !afterLinked
                    ? before.nomineeId
                    : after.nomineeId,

            sharePercentage:
                before.sharePercentage ?? 100,

            isPrimary:
                before.isPrimary ?? true,

            isVerified:false
        };
    }

    return {
        kyc,

        nominee:{
            ...original.nominee,
            nominees:[nominee]
        }
    };
}

module.exports = Object.freeze({
    mergeCustomerEditSections
});