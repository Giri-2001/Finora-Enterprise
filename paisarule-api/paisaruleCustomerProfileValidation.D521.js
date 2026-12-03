"use strict";

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const LANGUAGES = new Set([
    "Telugu",
    "English",
    "Hindi",
    "Tamil",
    "Kannada",
    "Marathi",
    "Other"
]);

const FIELDS = new Set([

    "fullName",
    "mobileNumber",
    "whatsapp",
    "email",
    "dateOfBirth",
    "preferredLanguage",

    "fatherOrSpouseName",
    "occupation",
    "occupationOther",
    "monthlyIncome",
    "education",
    "maritalStatus",
    "workPlace",
    "experience",
    "spouseName",
    "numberOfFamilyMembers",
    "emergencyContactName",
    "emergencyContactMobile",

    "address",
    "currentAddress",
    "permanentAddress",
    "city",
    "district",
    "state",
    "pinCode",

    "aadhaar",
    "pan",
    "voterId",
    "drivingLicence",

    "nomineeCustomerId",
    "nomineeName",
    "nomineeRelationship",
    "nomineePhoneNumber",

    "photoMediaId"

]);

function fail(code) {

    throw Error(code);
}

function normalizeDraft(input) {

    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.getPrototypeOf(input) !== Object.prototype
    ) {

        fail("INVALID_CUSTOMER_DRAFT");
    }

    const result = {};

    for (const [key,value] of Object.entries(input)) {

        if (!FIELDS.has(key)) {

            fail("UNSUPPORTED_CUSTOMER_FIELD");
        }

        if (
            typeof value !== "string" ||
            /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value) ||
            /^(data:|blob:)/i.test(value.trim())
        ) {

            fail("INVALID_CUSTOMER_FIELD_VALUE");
        }

        result[key] = value.trim();
    }

    return result;
}

function validateCustomerDraft(input) {

    const d = normalizeDraft(input);

    if (d.pinCode && !/^[0-9]{6}$/.test(d.pinCode)) {
        fail("CUSTOMER_PIN_CODE_INVALID");
    }

    if (!d.fullName) {

        fail("CUSTOMER_NAME_REQUIRED");
    }

    if (!/^[0-9]{10}$/.test(d.mobileNumber || "")) {

        fail("CUSTOMER_MOBILE_INVALID");
    }

    for (const key of [
        "whatsapp",
        "emergencyContactMobile",
        "nomineePhoneNumber"
    ]) {

        if (
            d[key] &&
            !/^[0-9]{10}$/.test(d[key])
        ) {

            fail("OPTIONAL_MOBILE_INVALID");
        }
    }

    d.currentAddress =
        d.currentAddress || d.address || "";

    if (!d.currentAddress) {

        fail("CUSTOMER_ADDRESS_REQUIRED");
    }

    if (
        d.address &&
        d.address !== d.currentAddress
    ) {

        fail("CUSTOMER_ADDRESS_CONFLICT");
    }

    d.address = d.currentAddress;

    d.permanentAddress =
        d.permanentAddress || d.currentAddress;

    if (!d.aadhaar) {

        fail("CUSTOMER_AADHAAR_REQUIRED");
    }

    if (
        !d.nomineeName &&
        !d.nomineeCustomerId
    ) {

        fail("CUSTOMER_NOMINEE_REQUIRED");
    }

    if (!d.nomineeRelationship) {

        fail("NOMINEE_RELATIONSHIP_REQUIRED");
    }

    d.preferredLanguage =
        d.preferredLanguage || "Telugu";

    if (!LANGUAGES.has(d.preferredLanguage)) {

        fail("CUSTOMER_LANGUAGE_INVALID");
    }

    if (
        d.photoMediaId &&
        !UUID.test(d.photoMediaId)
    ) {

        fail("CUSTOMER_MEDIA_REFERENCE_INVALID");
    }

    if (d.monthlyIncome) {

        const income = Number(d.monthlyIncome);

        if (
            !Number.isFinite(income) ||
            income < 0
        ) {

            fail("CUSTOMER_MONTHLY_INCOME_INVALID");
        }
    }

    if (d.numberOfFamilyMembers) {

        const count =
            Number(d.numberOfFamilyMembers);

        if (
            !Number.isSafeInteger(count) ||
            count < 0
        ) {

            fail("CUSTOMER_FAMILY_COUNT_INVALID");
        }
    }

    if (d.dateOfBirth) {

        if (
            !/^\d{4}-\d{2}-\d{2}$/.test(d.dateOfBirth)
        ) {

            fail("CUSTOMER_DOB_INVALID");
        }

        const date = new Date(
            d.dateOfBirth + "T00:00:00.000Z"
        );

        if (
            !Number.isFinite(date.getTime()) ||
            date.toISOString().slice(0,10) !==
                d.dateOfBirth
        ) {

            fail("CUSTOMER_DOB_INVALID");
        }
    }

    return Object.freeze(d);
}

function validateVerifiedMedia(draft,media) {

    if (!draft.photoMediaId) {

        if (media !== null && media !== undefined) {

            fail("UNEXPECTED_CUSTOMER_MEDIA");
        }

        return null;
    }

    if (
        !media ||
        media.mediaId !== draft.photoMediaId ||
        media.status !== "VERIFIED" ||
        media.originalBytesPreserved !== true ||
        media.sha256Verified !== true
    ) {

        fail("CUSTOMER_ORIGINAL_MEDIA_NOT_VERIFIED");
    }

    return media;
}

module.exports = Object.freeze({

    normalizeDraft,

    validateCustomerDraft,

    validateVerifiedMedia

});