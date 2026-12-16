"use strict";

const {isIP}=require("node:net");

const {
    createRemoteLogoutIdentity
}=require("./remoteLogoutIdentity.R83.js");

const {
    createRemoteLogoutPersistence
}=require("./remoteLogoutPersistence.R84.js");

const {
    createRecoveryLockedIdentity
}=require("../paisaruleRecoveryLockedIdentity.D521.js");

function createRemoteLogoutConflict({

    secretHex,

    identities=createRemoteLogoutIdentity({
        secretHex
    }),

    persistence=createRemoteLogoutPersistence({
        secretHex
    }),

    lockedIdentity=createRecoveryLockedIdentity()

}={}){

    if(

        typeof secretHex!=="string" ||

        !/^[a-f0-9]{64}$/i.test(secretHex) ||

        typeof identities?.createIntent!=="function" ||

        typeof persistence?.consumeLimits!=="function" ||

        typeof persistence?.persistIntent!=="function" ||

        typeof lockedIdentity?.lookupLocked!=="function"

    ){

        throw Error(
            "REMOTE_LOGOUT_CONFLICT_DEPENDENCIES_REQUIRED"
        );
    }

    const unavailable=()=>Object.freeze({

        success:false,

        status:"ALREADY_LOGGED_IN",

        recoveryAvailable:false
    });

    async function prepare({

        client,

        owner,

        targetSessionId,

        context

    }={}){

        // Called ONLY from existing owner login
        // after successful password verification
        // and authoritative owner row locking.
        //
        // Never expose this internal operation
        // directly as an HTTP endpoint.

        if(

            typeof client?.query!=="function" ||

            !owner ||

            typeof owner.owner_id!=="string" ||

            typeof owner.password_hash!=="string" ||

            typeof targetSessionId!=="string" ||

            !/^[0-9a-f-]{36}$/.test(
                targetSessionId
            ) ||

            context?.trustedIngress!==true ||

            typeof context.trustedIp!=="string" ||

            !isIP(context.trustedIp)

        ){

            return unavailable();
        }

        // Registered email comes exclusively
        // from authoritative registration data.

        const account=await client.query(`

            SELECT

                a.registration_intent_id::text
                    AS owner_id,

                a.owner_email,

                a.approval_status

            FROM
            public.paisarule_registration_applications a

            JOIN
            public.paisarule_owner_credentials c

              ON c.registration_intent_id=
                 a.registration_intent_id

            WHERE a.registration_intent_id=$1::uuid

              AND a.business_id::text=$2

              AND a.branch_id::text=$3

              AND a.approval_status IN (
                  'APPROVED',
                  'SELF_REGISTERED'
              )

              AND c.password_hash=$4

              AND c.activated_at IS NOT NULL

              AND c.activated_at<=clock_timestamp()

            FOR UPDATE OF a,c

        `,[

            owner.owner_id,

            owner.business_id,

            owner.branch_id,

            owner.password_hash
        ]);

        if(account.rowCount!==1){

            return unavailable();
        }

        const row=account.rows[0];

        if(row.owner_id!==owner.owner_id){

            return unavailable();
        }

        const verified=
            await lockedIdentity.lookupLocked(

                client,

                {

                    username:owner.username,

                    email:row.owner_email
                }
            );

        if(

            !verified ||

            verified.ownerId!==owner.owner_id ||

            verified.businessId!==owner.business_id ||

            verified.branchId!==owner.branch_id ||

            verified.username!==owner.username ||

            verified.recipientEmail!==row.owner_email ||

            verified.approvalStatus!==row.approval_status

        ){

            return unavailable();
        }

        // Rate counters are committed by the
        // calling login transaction even on denial.

        const admitted=
            await persistence.consumeLimits(

                client,

                {

                    operation:"INTENT",

                    ownerId:owner.owner_id,

                    trustedIp:context.trustedIp
                }
            );

        if(!admitted){

            return Object.freeze({

                success:false,

                status:"ALREADY_LOGGED_IN",

                recoveryAvailable:false,

                recoveryStatus:"RATE_LIMITED"
            });
        }

        const sessions=await client.query(`

            SELECT

                session_id::text,

                owner_id::text,

                branch_id::text,

                revoked_at,

                created_at,

                updated_at,

                expires_at,

                device_name,

                device_platform,

                device_os,

                device_client,

                location_city,

                location_region,

                location_country_code,

                location_source

            FROM public.paisarule_owner_sessions

            WHERE session_id=$1::uuid

              AND owner_id::text=$2

              AND branch_id::text=$3

              AND revoked_at IS NULL

              AND expires_at>clock_timestamp()

            FOR UPDATE

        `,[

            targetSessionId,

            owner.owner_id,

            owner.branch_id
        ]);

        if(sessions.rowCount!==1){

            return unavailable();
        }

        const session=sessions.rows[0];

        if(session.session_id!==targetSessionId){

            return unavailable();
        }

        const prepared=
            await identities.createIntent({

                client,

                owner,

                registrationIntentId:
                    owner.owner_id,

                session
            });

        if(

            !prepared ||

            prepared.identity?.email!==
                verified.recipientEmail ||

            prepared.record.targetSessionId!==
                targetSessionId

        ){

            return unavailable();
        }

        const saved=
            await persistence.persistIntent(

                client,

                prepared.record
            );

        if(

            saved.status!==
                "RECOVERY_INTENT_CREATED" ||

            saved.intentId!==
                prepared.record.intentId

        ){

            return unavailable();
        }

        // Only the allowlisted public response.
        // No password, raw email, old bearer token
        // or internal credential digest.

        return prepared.publicData;
    }

    return Object.freeze({
        prepare
    });
}

module.exports=Object.freeze({

    createRemoteLogoutConflict
});