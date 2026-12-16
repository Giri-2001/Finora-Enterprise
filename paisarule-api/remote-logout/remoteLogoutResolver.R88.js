"use strict";

const {
    createRemoteLogoutIdentity
}=require("./remoteLogoutIdentity.R83.js");

const {
    createRecoveryLockedIdentity
}=require("../paisaruleRecoveryLockedIdentity.D521.js");

const UUID=
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const HEX64=/^[a-f0-9]{64}$/;

const OWNER_SQL=`

    SELECT

        c.registration_intent_id::text AS owner_id,

        c.password_hash,

        a.owner_email,

        a.approval_status,

        a.business_id::text AS business_id,

        a.branch_id::text AS branch_id,

        p.username

    FROM public.paisarule_owner_credentials c

    JOIN public.paisarule_registration_applications a

      ON a.registration_intent_id=
         c.registration_intent_id

    JOIN public.paisarule_registration_application_profiles p

      ON p.registration_intent_id=
         c.registration_intent_id

    JOIN public.paisarule_owner_username_reservations u

      ON u.registration_intent_id=
         c.registration_intent_id

     AND u.username=p.username

    JOIN public.paisarule_businesses b

      ON b.registration_intent_id=
         c.registration_intent_id

     AND b.business_id=a.business_id

    JOIN public.paisarule_branches br

      ON br.registration_intent_id=
         c.registration_intent_id

     AND br.branch_id=a.branch_id

     AND br.business_id=b.business_id

    WHERE c.registration_intent_id=$1::uuid

      AND a.approval_status IN (
          'APPROVED',
          'SELF_REGISTERED'
      )

      AND c.activated_at IS NOT NULL

      AND c.activated_at<=clock_timestamp()

      AND u.reservation_status='ACTIVE'

      AND b.access_status='ACTIVE'

      AND br.access_status='ACTIVE'

    LIMIT 2

    FOR UPDATE OF c,a,p,u,b,br

`;

function createRemoteLogoutResolver({

    secretHex,

    lockedIdentity=
        createRecoveryLockedIdentity(),

    identities=
        createRemoteLogoutIdentity({
            secretHex
        })

}={}){

    if(

        typeof secretHex!=="string" ||

        !/^[a-f0-9]{64}$/i.test(secretHex) ||

        typeof lockedIdentity?.lookupLocked!=="function" ||

        typeof identities?.resolveIdentity!=="function" ||

        typeof identities?.equalDigest!=="function"

    ){

        throw Error(
            "AUTHORITATIVE_RESOLVER_DEPENDENCIES_REQUIRED"
        );
    }

    function single(result){

        return (

            result?.rowCount===1 &&

            Array.isArray(result.rows) &&

            result.rows.length===1

        ) ? result.rows[0] : null;
    }

    async function resolveLockedIdentity(

        client,

        intentId,

        intentDigest

    ){

        // INTERNAL SERVER TRANSACTION ONLY.
        //
        // All caller credentials must be parsed
        // by a trusted HTTP gateway.
        //
        // Never accept owner scope or Gmail
        // directly from the new device.

        if(

            typeof client?.query!=="function" ||

            typeof intentId!=="string" ||

            !UUID.test(intentId) ||

            typeof intentDigest!=="string" ||

            !HEX64.test(intentDigest)

        ){
            return null;
        }

        // Nonlocking read identifies the owner.
        // Authenticate the opaque recovery token
        // before locking the authoritative owner.

        const initial=single(
            await client.query(`

                SELECT

                    intent_id::text,

                    intent_digest,

                    owner_id::text,

                    business_id::text,

                    branch_id::text,

                    target_session_id::text

                FROM
                public.paisarule_remote_logout_intents

                WHERE intent_id=$1::uuid

                  AND consumed_at IS NULL

                  AND revoked_at IS NULL

                  AND expires_at>clock_timestamp()

            `,[intentId])
        );

        if(

            !initial ||

            initial.intent_id!==intentId ||

            !identities.equalDigest(

                initial.intent_digest,

                intentDigest
            ) ||

            !UUID.test(initial.owner_id || "") ||

            !UUID.test(initial.business_id || "") ||

            !UUID.test(initial.branch_id || "") ||

            !UUID.test(initial.target_session_id || "")

        ){
            return null;
        }

        // Same authoritative owner tables
        // used by the existing owner login.

        const owner=single(
            await client.query(

                OWNER_SQL,

                [initial.owner_id]
            )
        );

        if(

            !owner ||

            owner.owner_id!==initial.owner_id ||

            owner.business_id!==initial.business_id ||

            owner.branch_id!==initial.branch_id

        ){
            return null;
        }

        // Gmail obtained from the server only.
        // Existing recovery service locks and
        // verifies historical registration evidence.

        const verified=
            await lockedIdentity.lookupLocked(

                client,

                {

                    username:owner.username,

                    email:owner.owner_email
                }
            );

        if(

            !verified ||

            verified.ownerId!==owner.owner_id ||

            verified.businessId!==owner.business_id ||

            verified.branchId!==owner.branch_id ||

            verified.username!==owner.username ||

            verified.recipientEmail!==owner.owner_email ||

            verified.approvalStatus!==owner.approval_status

        ){
            return null;
        }

        // Owner lock acquired first.
        // Recheck and lock the exact recovery intent.

        const intent=single(
            await client.query(`

                SELECT

                    intent_id::text,

                    intent_digest,

                    owner_id::text,

                    business_id::text,

                    branch_id::text,

                    target_session_id::text,

                    recipient_digest,

                    credential_binding_digest

                FROM
                public.paisarule_remote_logout_intents

                WHERE intent_id=$1::uuid

                  AND consumed_at IS NULL

                  AND revoked_at IS NULL

                  AND expires_at>clock_timestamp()

                FOR UPDATE

            `,[intentId])
        );

        if(

            !intent ||

            intent.intent_id!==intentId ||

            !identities.equalDigest(

                intent.intent_digest,

                intentDigest

            ) ||

            intent.owner_id!==owner.owner_id ||

            intent.business_id!==owner.business_id ||

            intent.branch_id!==owner.branch_id ||

            intent.target_session_id!==
                initial.target_session_id

        ){
            return null;
        }

        // Lock only the original target session.
        // Never select a replacement session.

        const session=single(
            await client.query(`

                SELECT

                    session_id::text,

                    owner_id::text,

                    branch_id::text,

                    revoked_at,

                    expires_at

                FROM public.paisarule_owner_sessions

                WHERE session_id=$1::uuid

                  AND owner_id::text=$2

                  AND branch_id::text=$3

                  AND revoked_at IS NULL

                  AND expires_at>clock_timestamp()

                FOR UPDATE

            `,[

                intent.target_session_id,

                owner.owner_id,

                owner.branch_id
            ])
        );

        if(

            !session ||

            session.session_id!==
                intent.target_session_id

        ){
            return null;
        }

        const identity=
            await identities.resolveIdentity({

                client,

                owner,

                registrationIntentId:
                    owner.owner_id,

                session
            });

        if(

            identity?.verified!==true ||

            identity.email!==verified.recipientEmail ||

            identity.ownerId!==owner.owner_id ||

            identity.businessId!==owner.business_id ||

            identity.branchId!==owner.branch_id ||

            identity.sessionId!==session.session_id ||

            !identities.equalDigest(

                identity.recipientDigest,

                intent.recipient_digest

            ) ||

            !identities.equalDigest(

                identity.credentialBindingDigest,

                intent.credential_binding_digest

            )

        ){
            return null;
        }

        return identity;
    }

    return Object.freeze({

        resolveLockedIdentity
    });
}

module.exports=Object.freeze({

    createRemoteLogoutResolver
});