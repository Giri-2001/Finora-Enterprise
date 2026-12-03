"use strict";

const {
    normalizeIdentity
} = require("./paisaruleRecoveryIdentity.D521.js");

const {
    loadRecoveryVerifiedRecipient
} = require("./paisaruleRecoveryVerifiedRecipient.D521.js");

const UUID =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const USERNAME =
    /^[a-z][a-z0-9._]{3,23}$/;

const ALLOWED_STATES = Object.freeze([
    "APPROVED",
    "SELF_REGISTERED"
]);

// Internal transaction-only module.
//
// The caller must use one existing transaction
// through the trusted Transaction Service.
//
// Do not expose returned internal identity
// objects directly to HTTP clients.
//
// Until entitlement and administrative lock
// reasons can be distinguished, ACTIVE business
// and branch access are required.

const OWNER_LOCK_SQL = `

    SELECT

        c.registration_intent_id::text AS owner_id,

        a.owner_email,

        a.approval_status,

        u.username,

        b.business_id::text AS business_id,

        br.branch_id::text AS branch_id

    FROM public.paisarule_owner_credentials c

    JOIN public.paisarule_registration_applications a
      ON a.registration_intent_id =
         c.registration_intent_id

    JOIN public.paisarule_registration_application_profiles p
      ON p.registration_intent_id =
         c.registration_intent_id

    JOIN public.paisarule_owner_username_reservations u
      ON u.registration_intent_id =
         c.registration_intent_id
     AND u.username=p.username

    JOIN public.paisarule_businesses b
      ON b.registration_intent_id =
         c.registration_intent_id
     AND b.business_id=a.business_id

    JOIN public.paisarule_branches br
      ON br.registration_intent_id =
         c.registration_intent_id
     AND br.branch_id=a.branch_id
     AND br.business_id=b.business_id

    WHERE u.username=$1
      AND a.owner_email=$2

      AND a.approval_status IN (
          'APPROVED',
          'SELF_REGISTERED'
      )

      AND c.activated_at IS NOT NULL
      AND c.activated_at <= clock_timestamp()

      AND u.reservation_status='ACTIVE'

      AND b.access_status='ACTIVE'
      AND br.access_status='ACTIVE'

    LIMIT 2

    FOR UPDATE OF c,a,p,u,b,br

`;

const EVIDENCE_LOCK_SQL = `

    SELECT

        i.registration_intent_id::text AS owner_id,

        o.challenge_id::text AS challenge_id,

        d.request_id::text AS request_id

    FROM public.paisarule_registration_intents i

    JOIN public.paisarule_registration_otp o
      ON o.registration_intent_id =
         i.registration_intent_id
     AND o.email=i.email

    JOIN public.paisarule_otp_request_events d
      ON d.request_id=o.request_id
     AND d.challenge_id=o.challenge_id

    WHERE i.registration_intent_id=$1::uuid
      AND i.email=$2

    LIMIT 2

    FOR SHARE OF i,o,d

`;

function createRecoveryLockedIdentity({

    verifiedRecipient =
        loadRecoveryVerifiedRecipient

} = {}) {

    if (typeof verifiedRecipient !== "function") {

        throw Error(
            "VERIFIED_RECIPIENT_DEPENDENCY_REQUIRED"
        );

    }

    function validResult(result) {

        if (

            !result ||

            !Array.isArray(result.rows) ||

            !Number.isInteger(result.rowCount)

        ) {

            throw Error(
                "INVALID_IDENTITY_DATABASE_RESULT"
            );

        }

        return result.rowCount === 1 &&
               result.rows.length === 1;

    }

    async function lookupLocked(client,input) {

        if (

            !client ||

            typeof client.query !== "function"

        ) {

            throw Error(
                "TRANSACTION_CLIENT_REQUIRED"
            );

        }

        const normalized = normalizeIdentity(

            input?.username,

            input?.email

        );

        if (

            !normalized ||

            !USERNAME.test(normalized.username)

        ) {

            return null;

        }

        const params = [

            normalized.username,

            normalized.email

        ];

        // Lock credential and Owner eligibility
        // rows before recovery operations.

        const result = await client.query(

            OWNER_LOCK_SQL,

            params

        );

        if (!validResult(result)) {

            return null;

        }

        const row = result.rows[0];

        if (

            typeof row.owner_id !== "string" ||

            !UUID.test(row.owner_id) ||

            typeof row.business_id !== "string" ||

            !UUID.test(row.business_id) ||

            typeof row.branch_id !== "string" ||

            !UUID.test(row.branch_id) ||

            row.username !== normalized.username ||

            row.owner_email !== normalized.email ||

            !ALLOWED_STATES.includes(
                row.approval_status
            )

        ) {

            return null;

        }

        // Protect historical Gmail evidence
        // against concurrent modification.

        const evidence = await client.query(

            EVIDENCE_LOCK_SQL,

            [
                row.owner_id,
                normalized.email
            ]

        );

        if (!validResult(evidence)) {

            return null;

        }

        if (

            evidence.rows[0].owner_id !== row.owner_id ||

            !UUID.test(
                evidence.rows[0].challenge_id || ""
            ) ||

            !UUID.test(
                evidence.rows[0].request_id || ""
            )

        ) {

            return null;

        }

        // Recheck complete historical evidence
        // after obtaining the required row locks.

        const recipient = await verifiedRecipient(

            client,

            row.owner_id

        );

        if (

            !recipient ||

            recipient.verified !== true ||

            recipient.registrationIntentId !==
                row.owner_id ||

            recipient.username !==
                normalized.username ||

            recipient.email !==
                normalized.email ||

            recipient.approvalStatus !==
                row.approval_status

        ) {

            return null;

        }

        // Revalidate Owner identity after
        // acquiring all evidence locks.

        const recheck = await client.query(

            OWNER_LOCK_SQL,

            params

        );

        if (!validResult(recheck)) {

            return null;

        }

        const current = recheck.rows[0];

        for (const field of [

            "owner_id",

            "owner_email",

            "approval_status",

            "username",

            "business_id",

            "branch_id"

        ]) {

            if (current[field] !== row[field]) {

                return null;

            }

        }

        return Object.freeze({

            ownerId: row.owner_id,

            username: row.username,

            recipientEmail: recipient.email,

            approvalStatus: row.approval_status,

            businessId: row.business_id,

            branchId: row.branch_id

        });

    }

    return Object.freeze({

        lookupLocked

    });

}

module.exports = Object.freeze({

    createRecoveryLockedIdentity

});