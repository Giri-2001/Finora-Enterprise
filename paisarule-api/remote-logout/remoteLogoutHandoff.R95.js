"use strict";

const {
    randomUUID,
    randomBytes,
    createHash
}=require("node:crypto");

const UUID=
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function issueReplacementSession(
    client,
    identity
){

    // INTERNAL TRANSACTION PARTICIPANT ONLY.
    //
    // Must run inside the existing verified OTP
    // transaction after exact session revocation
    // and OTP/intent consumption.
    //
    // Caller owns BEGIN, COMMIT and ROLLBACK.
    //
    // Authoritative owner locks must remain held.
    // Never expose this helper as an HTTP route.
    //
    // Never release the session token before COMMIT.

    if(

        typeof client?.query!=="function" ||

        identity?.verified!==true ||

        typeof identity.ownerId!=="string" ||

        !UUID.test(identity.ownerId) ||

        typeof identity.businessId!=="string" ||

        !UUID.test(identity.businessId) ||

        typeof identity.branchId!=="string" ||

        !UUID.test(identity.branchId) ||

        typeof identity.sessionId!=="string" ||

        !UUID.test(identity.sessionId)

    ){

        throw Error("HANDOFF_IDENTITY_INVALID");
    }

    const previous=await client.query(`

        SELECT

            session_id::text,

            revoked_at

        FROM public.paisarule_owner_sessions

        WHERE session_id=$1::uuid

          AND owner_id::text=$2

          AND branch_id::text=$3

          AND revoked_at IS NOT NULL

        FOR UPDATE

    `,[

        identity.sessionId,

        identity.ownerId,

        identity.branchId
    ]);

    if(

        previous.rowCount!==1 ||

        previous.rows[0].session_id!==
            identity.sessionId ||

        !previous.rows[0].revoked_at

    ){

        throw Error("HANDOFF_REVOCATION_REQUIRED");
    }

    const active=await client.query(`

        SELECT session_id::text

        FROM public.paisarule_owner_sessions

        WHERE owner_id::text=$1

          AND revoked_at IS NULL

        FOR UPDATE

    `,[identity.ownerId]);

    if(active.rowCount!==0){

        throw Error("HANDOFF_ACTIVE_SESSION_CONFLICT");
    }

    const usernameResult=await client.query(`

        SELECT p.username

        FROM
        public.paisarule_registration_application_profiles p

        WHERE p.registration_intent_id=$1::uuid

    `,[identity.ownerId]);

    if(

        usernameResult.rowCount!==1 ||

        typeof usernameResult.rows[0].username
            !=="string" ||

        !/^[a-z][a-z0-9._]{3,23}$/.test(

            usernameResult.rows[0].username
        )

    ){

        throw Error("HANDOFF_USERNAME_INVALID");
    }

    const username=usernameResult.rows[0].username;

    const sessionId=randomUUID();

    const sessionToken=randomBytes(32)
        .toString("hex");

    const digest=createHash("sha256")

        .update(sessionToken,"utf8")

        .digest("hex");

    const inserted=await client.query(`

        WITH db_clock AS MATERIALIZED (

            SELECT clock_timestamp() AS now

        )

        INSERT INTO public.paisarule_owner_sessions

        (
            session_id,
            owner_id,
            branch_id,
            token_digest,
            created_at,
            updated_at,
            expires_at
        )

        SELECT

            $1,

            $2,

            $3,

            $4,

            db_clock.now,

            db_clock.now,

            db_clock.now+interval '60 minutes'

        FROM db_clock

        RETURNING

            session_id::text,

            created_at,

            expires_at

    `,[

        sessionId,

        identity.ownerId,

        identity.branchId,

        digest
    ]);

    if(

        inserted.rowCount!==1 ||

        inserted.rows[0].session_id!==sessionId

    ){

        throw Error("HANDOFF_SESSION_INSERT_FAILED");
    }

    const created=new Date(
        inserted.rows[0].created_at
    );

    const expiry=new Date(
        inserted.rows[0].expires_at
    );

    if(

        !Number.isFinite(created.getTime()) ||

        !Number.isFinite(expiry.getTime()) ||

        expiry.getTime()-created.getTime()
            !==3600000

    ){

        throw Error("HANDOFF_SESSION_EXPIRY_INVALID");
    }

    return Object.freeze({

        success:true,

        status:"OWNER_LOGGED_IN",

        role:"OWNER",

        ownerId:identity.ownerId,

        businessId:identity.businessId,

        branchId:identity.branchId,

        username,

        sessionId,

        sessionToken,

        expiresAt:expiry.toISOString()
    });
}

module.exports=Object.freeze({

    issueReplacementSession
});