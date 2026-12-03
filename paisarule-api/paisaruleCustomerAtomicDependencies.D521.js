"use strict";

const {

    buildProfileForTransaction,

    resolveVerifiedCustomerMedia

} = require("./paisaruleCustomerProfileDependencies.D521.js");

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function requireDraftId(value) {

    if (
        typeof value !== "string" ||
        !UUID.test(value)
    ) {

        throw Error("AUTHORITATIVE_DRAFT_ID_REQUIRED");
    }

    return value.toLowerCase();
}

async function resolveVerifiedMedia(
    client,
    scope,
    draftId,
    draft
) {

    return resolveVerifiedCustomerMedia({

        client,

        scope,

        draftId:requireDraftId(draftId),

        draft

    });
}

async function buildValidatedProfile({

    client,

    scope,

    customerId,

    draftId,

    media,

    draft

} = {}) {

    const verifiedDraftId =
        requireDraftId(draftId);

    if (media === undefined) {

        throw Error("MEDIA_RESOLUTION_REQUIRED");
    }

    if (
        media !== null &&
        media.draftId !== verifiedDraftId
    ) {

        throw Error("ATOMIC_MEDIA_DRAFT_MISMATCH");
    }

    return buildProfileForTransaction({

        client,

        scope,

        customerId,

        draftId:verifiedDraftId,

        draft,

        media

    });
}

module.exports = Object.freeze({

    resolveVerifiedMedia,

    buildValidatedProfile

});