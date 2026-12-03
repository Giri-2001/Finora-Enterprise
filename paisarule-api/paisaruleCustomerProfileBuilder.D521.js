"use strict";

const {
    CustomerStatus,
    CustomerRisk,
    KYCStatus,
    Occupation,
    CustomerTimelineEventType,
    CustomerTimelinePriority,
    toGender,
    toMaritalStatus,
    toOccupation,
    toEducation,
    toNomineeRelation
} = require("./paisaruleCustomerOriginalDomain.D521.js");

const {
    randomUUID,
    randomInt
} = require("node:crypto");

const {
    validateCustomerDraft,
    validateVerifiedMedia
} = require("./paisaruleCustomerProfileValidation.D521.js");

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function text(value) {
    return typeof value === "string"
        ? value.trim()
        : "";
}

function optionalNumber(value) {

    if (!text(value)) {
        return undefined;
    }

    const n = Number(value);

    if (!Number.isFinite(n)) {
        throw Error("INVALID_PROFILE_NUMBER");
    }

    return n;
}

function validUuid(value) {

    return typeof value === "string" &&
        UUID.test(value);
}

function buildCustomerProfileCandidate({

    draft,

    scope,

    customerId,

    businessName,

    media = null,

    linkedNominee = null,

    serverNow = new Date()

} = {}) {

    const d = validateCustomerDraft(draft);

    if (
        scope?.role !== "OWNER" ||
        !validUuid(scope.ownerId) ||
        !validUuid(scope.businessId) ||
        !validUuid(scope.branchId)
    ) {

        throw Error("VERIFIED_OWNER_SCOPE_REQUIRED");
    }

    if (
        typeof customerId !== "string" ||
        !/^[A-Z0-9]+-[A-Z0-9]+-[0-9]{6}$/
            .test(customerId) ||
        customerId.endsWith("-000000")
    ) {

        throw Error("SERVER_CUSTOMER_ID_REQUIRED");
    }

    if (!text(businessName)) {

        throw Error("SERVER_BUSINESS_NAME_REQUIRED");
    }

    if (
        !(serverNow instanceof Date) ||
        !Number.isFinite(serverNow.getTime())
    ) {

        throw Error("SERVER_TIME_INVALID");
    }

    const now = serverNow.toISOString();

    const verifiedMedia =
        validateVerifiedMedia(d,media);

    if (verifiedMedia) {

        if (
            verifiedMedia.ownerId !== scope.ownerId ||
            verifiedMedia.businessId !== scope.businessId ||
            verifiedMedia.branchId !== scope.branchId
        ) {

            throw Error("MEDIA_SCOPE_MISMATCH");
        }
    }

    if (d.nomineeCustomerId) {

        if (
            !linkedNominee ||
            linkedNominee.customerId !==
                d.nomineeCustomerId ||
            linkedNominee.ownerId !== scope.ownerId ||
            linkedNominee.businessId !== scope.businessId ||
            linkedNominee.branchId !== scope.branchId ||
            !text(linkedNominee.fullName)
        ) {

            throw Error("LINKED_NOMINEE_NOT_VERIFIED");
        }

        if (
            linkedNominee.customerId === customerId
        ) {

            throw Error("SELF_NOMINEE_NOT_ALLOWED");
        }
    }

    const address = {

        street:d.currentAddress,

        village:text(d.city),

        city:text(d.city),

        district:text(d.district),

        state:text(d.state),

        country:"India",

        pinCode:text(d.pinCode)

    };

    // Preserve original internal Aadhaar completion.
    // This is not external UIDAI authentication.

    const kycCompleted =
        Boolean(d.aadhaar);

    const nominee = {

        nomineeId:d.nomineeCustomerId ||
            ("NOM-" + randomUUID()),

        fullName:linkedNominee
            ? linkedNominee.fullName
            : d.nomineeName,

        relation:toNomineeRelation(d.nomineeRelationship),

        mobileNumber:linkedNominee
            ? text(linkedNominee.mobileNumber)
            : text(d.nomineePhoneNumber),

        sharePercentage:100,

        isPrimary:true,

        isVerified:false

    };

    function document(number,status=KYCStatus.PENDING) {

        return number
            ? {documentNumber:number,status}
            : undefined;
    }

    return {

        photo:verifiedMedia
            ? "/owner/storage/customers/media/original/" +
                verifiedMedia.mediaId
            : "",

        ...(verifiedMedia
            ? {

                originalPhoto:{

                    mediaId:verifiedMedia.mediaId,

                    originalBytes:
                        verifiedMedia.originalBytes,

                    sha256:verifiedMedia.sha256,

                    originalQuality:true

                }

            }
            : {}),

        identity:{

            id:randomInt(1,281474976710655),

            customerId,

            branchId:scope.branchId,

            businessId:scope.businessId,

            businessName:text(businessName),

            createdAt:now,

            updatedAt:now,

            createdBy:scope.ownerId,

            isActive:true,

            isDeleted:false

        },

        basic:{

            fullName:d.fullName,

            mobileNumber:d.mobileNumber,

            displayName:d.fullName,

            fatherName:text(d.fatherOrSpouseName),

            motherName:"",

            spouseName:text(d.spouseName),

            whatsappNumber:
                d.whatsapp || d.mobileNumber,

            email:text(d.email),

            preferredLanguage:
                d.preferredLanguage,

            emergencyContactName:
                text(d.emergencyContactName),

            emergencyContactNumber:
                text(d.emergencyContactMobile)

        },

        personal:{

            gender:toGender(undefined),

            dateOfBirth:text(d.dateOfBirth),

            maritalStatus:toMaritalStatus(d.maritalStatus),

            occupation:toOccupation(d.occupation),

            occupationOther:
                toOccupation(d.occupation) === Occupation.OTHER
                    ? text(d.occupationOther || d.occupation) || undefined
                    : undefined,

            education:toEducation(d.education),

            monthlyIncome:
                optionalNumber(d.monthlyIncome),

            annualIncome:
                optionalNumber(d.monthlyIncome) !== undefined
                    ? optionalNumber(d.monthlyIncome) * 12
                    : undefined,

            workPlace:text(d.workPlace),

            experience:text(d.experience),

            numberOfFamilyMembers:
                optionalNumber(d.numberOfFamilyMembers),

            isDifferentlyAbled:false

        },

        address:{

            currentAddress:{...address},

            permanentAddress:{

                ...address,

                street:d.permanentAddress

            },

            isPermanentAddressSame:
                d.permanentAddress ===
                d.currentAddress

        },

        kyc:{

            aadhaar:document(d.aadhaar,KYCStatus.VERIFIED),

            pan:document(d.pan),

            voterId:document(d.voterId),

            drivingLicense:
                document(d.drivingLicence),

            overallStatus:
                kycCompleted
                    ? KYCStatus.VERIFIED
                    : KYCStatus.PENDING

        },

        nominee:{nominees:[nominee]},

        documents:{

            folderName:
                "Customer Documents - " +
                customerId,

            documents:[],

            totalDocuments:0,

            updatedAt:now

        },

        internal:{

            status:CustomerStatus.ACTIVE,

            risk:CustomerRisk.LOW,

            tags:[],

            rating:5,

            branchId:scope.branchId,

            customerSince:now,

            totalLoans:0,

            activeLoans:0,

            closedLoans:0,

            totalCollections:0,

            outstandingAmount:0,

            isDeleted:false,

            isArchived:false

        },

        timeline:{

            events:[{

                id:"TIMELINE-" + randomUUID(),

                type:
                    CustomerTimelineEventType.CUSTOMER_CREATED,

                title:"Customer Created",

                description:
                    "Customer profile created through PAISARULE Customer Wizard.",

                priority:
                    CustomerTimelinePriority.MEDIUM,

                occurredAt:now,

                performedBy:scope.ownerId,

                referenceId:customerId

            }],

            updatedAt:now

        },

        statistics:{

            totalLoans:0,

            activeLoans:0,

            closedLoans:0,

            rejectedLoans:0,

            totalBorrowedAmount:0,

            totalInterestPaid:0,

            totalCollections:0,

            outstandingAmount:0,

            averagePaymentDelayDays:0,

            largestLoanAmount:0,

            smallestLoanAmount:0,

            lastLoanAmount:0,

            totalGoldWeight:0,

            estimatedGoldValue:0,

            totalDocuments:0,

            totalTimelineEvents:1,

            profileCompletion:100,

            customerScore:100

        }

    };
}

module.exports = Object.freeze({

    buildCustomerProfileCandidate

});