"use strict";

const {
    buildCustomerProfileCandidate
} = require("./paisaruleCustomerProfileBuilder.D521.js");

const {
    validateCustomerDraft
} = require("./paisaruleCustomerProfileValidation.D521.js");

const {
    resolveVerifiedCustomerMedia
} = require("./paisaruleVerifiedCustomerMedia.D521.js");

async function buildProfileForTransaction({

    client,

    scope,

    customerId,

    draftId,

    draft,

    media

} = {}) {

    if (
        !client ||
        typeof client.query !== "function" ||
        scope?.role !== "OWNER"
    ) {

        throw Error("TRUSTED_PROFILE_CONTEXT_REQUIRED");
    }

    const normalized =
        validateCustomerDraft(draft);

    const business = await client.query(`

        SELECT

            p.business_name,

            clock_timestamp() AS server_now

        FROM public.paisarule_businesses b

        JOIN public
            .paisarule_registration_application_profiles p

          ON p.registration_intent_id =
             b.registration_intent_id

        WHERE b.registration_intent_id=$1::uuid

          AND b.business_id=$2::uuid

          AND b.access_status='ACTIVE'

    `,[

        scope.ownerId,

        scope.businessId

    ]);

    if (business.rowCount !== 1) {

        throw Error("CUSTOMER_BUSINESS_NOT_VERIFIED");
    }

    let linkedNominee = null;

    if (normalized.nomineeCustomerId) {

        const result = await client.query(`

            SELECT

                customer_id,

                profile

            FROM public.paisarule_customers

            WHERE owner_id=$1::uuid

              AND business_id=$2::uuid

              AND branch_id=$3::uuid

              AND customer_id=$4

        `,[

            scope.ownerId,

            scope.businessId,

            scope.branchId,

            normalized.nomineeCustomerId

        ]);

        if (result.rowCount !== 1) {

            throw Error("LINKED_NOMINEE_NOT_FOUND");
        }

        const row=result.rows[0];

        if (
            row.profile?.identity?.customerId !==
                row.customer_id ||
            row.profile?.identity?.isDeleted !== false ||
            row.profile?.identity?.isActive !== true ||
            row.profile?.internal?.isArchived === true
        ) {

            throw Error("LINKED_NOMINEE_UNAVAILABLE");
        }

        linkedNominee={

            ownerId:scope.ownerId,

            businessId:scope.businessId,

            branchId:scope.branchId,

            customerId:row.customer_id,

            fullName:row.profile.basic?.fullName,

            mobileNumber:
                row.profile.basic?.mobileNumber

        };
    }

    const verifiedMedia =
        media === undefined

            ? await resolveVerifiedCustomerMedia({

                client,

                scope,

                draftId,

                draft:normalized

            })

            : media;

    if (
        verifiedMedia &&
        verifiedMedia.draftId !== draftId
    ) {

        throw Error("PROFILE_MEDIA_DRAFT_MISMATCH");
    }

    return buildCustomerProfileCandidate({

        draft:normalized,

        scope,

        customerId,

        businessName:
            business.rows[0].business_name,

        media:verifiedMedia,

        linkedNominee,

        serverNow:
            business.rows[0].server_now

    });
}

module.exports = Object.freeze({

    buildProfileForTransaction,

    resolveVerifiedCustomerMedia

});