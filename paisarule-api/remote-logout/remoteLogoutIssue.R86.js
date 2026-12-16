"use strict";

const {
    createRemoteLogoutOtp
}=require("../paisaruleRemoteLogoutOtp.R74.js");

const {
    createRemoteLogoutPersistence
}=require("./remoteLogoutPersistence.R84.js");

const {
    createRemoteLogoutIdentity
}=require("./remoteLogoutIdentity.R83.js");

const {
    checkOwnerOtpCooldown
}=require("./remoteLogoutCooldown.R85.js");

const {isIP}=require("node:net");

const UUID=
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function createRemoteLogoutIssue({

    secretHex,

    pool,

    assertDatabaseIdentity,

    resolveLockedIdentity,

    mail

}={}) {

    if (

        typeof pool?.connect!=="function" ||

        typeof assertDatabaseIdentity!=="function" ||

        typeof resolveLockedIdentity!=="function" ||

        typeof mail?.sendOtp!=="function"

    ) {
        throw Error("OTP_ISSUANCE_DEPENDENCIES_REQUIRED");
    }

    const otp=createRemoteLogoutOtp({
        secretHex
    });

    const persistence=createRemoteLogoutPersistence({
        secretHex
    });

    const identities=createRemoteLogoutIdentity({
        secretHex
    });

    const failure=status=>Object.freeze({

        success:false,

        status
    });

    async function transaction(work){

        const client=await pool.connect();

        let begun=false;

        let discard=false;

        try {

            await client.query("BEGIN");

            begun=true;

            await assertDatabaseIdentity(client);

            await client.query(
                "SET LOCAL search_path=pg_catalog,public"
            );

            await client.query(
                "SET LOCAL lock_timeout='5s'"
            );

            await client.query(
                "SET LOCAL statement_timeout='10s'"
            );

            const result=await work(client);

            await client.query("COMMIT");

            begun=false;

            return result;

        } catch(error){

            discard=true;

            if(begun){

                try {
                    await client.query("ROLLBACK");
                } catch {}
            }

            throw error;

        } finally {

            client.release(
                discard ? true : undefined
            );
        }
    }

    async function issue(input,context){

        // This service must only be called by
        // the trusted server gateway.
        // Never accept IP or recipient from HTTP JSON.

        if (

            !input ||

            !UUID.test(input.intentId || "") ||

            typeof input.recoveryToken!=="string" ||

            !/^[a-f0-9]{64}$/.test(
                input.recoveryToken
            ) ||

            context?.trustedIngress!==true ||

            typeof context.trustedIp!=="string" ||

            !isIP(context.trustedIp)

        ) {
            return failure("REMOTE_LOGOUT_INVALID");
        }

        const intentDigest=
            identities.tokenDigest(
                input.recoveryToken
            );

        let prepared;

        try {

            prepared=await transaction(
                async client=>{

                    // Mandatory authoritative owner lock.
                    // Resolver must recheck credentials,
                    // recipient and account eligibility.

                    const identity=
                        await resolveLockedIdentity(

                            client,

                            input.intentId,

                            intentDigest
                        );

                    if(identity?.verified!==true){

                        return failure(
                            "REMOTE_LOGOUT_INVALID"
                        );
                    }

                    const intents=await client.query(`

                        SELECT

                            intent_id::text,

                            intent_digest,

                            owner_id::text,

                            business_id::text,

                            branch_id::text,

                            target_session_id::text,

                            recipient_digest,

                            credential_binding_digest,

                            floor(
                                extract(epoch FROM expires_at)
                                *1000
                            )::bigint::text AS expires_ms

                        FROM
                        public.paisarule_remote_logout_intents

                        WHERE intent_id=$1::uuid

                          AND consumed_at IS NULL

                          AND revoked_at IS NULL

                          AND expires_at>clock_timestamp()

                        FOR UPDATE

                    `,[input.intentId]);

                    if(intents.rowCount!==1){

                        return failure(
                            "REMOTE_LOGOUT_INVALID"
                        );
                    }

                    const row=intents.rows[0];

                    if(

                        !identities.equalDigest(
                            row.intent_digest,
                            intentDigest
                        ) ||

                        row.owner_id!==identity.ownerId ||

                        row.business_id!==identity.businessId ||

                        row.branch_id!==identity.branchId ||

                        row.target_session_id!==identity.sessionId ||

                        !identities.equalDigest(
                            row.recipient_digest,
                            identity.recipientDigest
                        ) ||

                        !identities.equalDigest(
                            row.credential_binding_digest,
                            identity.credentialBindingDigest
                        )

                    ) {

                        return failure(
                            "REMOTE_LOGOUT_INVALID"
                        );
                    }

                    const session=await client.query(`

                        SELECT session_id::text

                        FROM
                        public.paisarule_owner_sessions

                        WHERE session_id=$1::uuid

                          AND owner_id::text=$2

                          AND branch_id::text=$3

                          AND revoked_at IS NULL

                          AND expires_at>clock_timestamp()

                        FOR UPDATE

                    `,[

                        identity.sessionId,

                        identity.ownerId,

                        identity.branchId
                    ]);

                    if(session.rowCount!==1){

                        return failure(
                            "PREVIOUS_SESSION_UNAVAILABLE"
                        );
                    }

                    const cooldown=
                        await checkOwnerOtpCooldown(

                            client,

                            identity.ownerId
                        );

                    if(!cooldown){

                        return failure(
                            "OTP_RESEND_COOLDOWN"
                        );
                    }

                    const admitted=
                        await persistence.consumeLimits(

                            client,

                            {

                                operation:"SEND",

                                ownerId:identity.ownerId,

                                trustedIp:context.trustedIp
                            }
                        );

                    if(!admitted){

                        return failure(
                            "RATE_LIMITED"
                        );
                    }

                    const clock=await client.query(`

                        SELECT floor(

                            extract(
                                epoch FROM clock_timestamp()
                            )*1000

                        )::bigint::text AS now_ms

                    `);

                    const now=Number(
                        clock.rows[0].now_ms
                    );

                    if(

                        Number(row.expires_ms) <
                            now+300000

                    ) {

                        return failure(
                            "RECOVERY_RESTART_REQUIRED"
                        );
                    }

                    const issued=otp.create({

                        identity,

                        now
                    });

                    const r=issued.record;

                    // Invalidate earlier unused OTPs.
                    // Never revoke an owner session here.

                    await client.query(`

                        UPDATE
                        public.paisarule_remote_logout_challenges

                        SET revoked_at=clock_timestamp()

                        WHERE owner_id=$1::uuid

                          AND consumed_at IS NULL

                          AND revoked_at IS NULL

                    `,[identity.ownerId]);

                    const inserted=await client.query(`

                        INSERT INTO
                        public.paisarule_remote_logout_challenges

                        (

                            challenge_id,

                            intent_id,

                            owner_id,

                            business_id,

                            branch_id,

                            target_session_id,

                            recipient_digest,

                            otp_digest,

                            otp_salt,

                            issued_at,

                            expires_at,

                            resend_after,

                            delivery_status

                        )

                        VALUES (

                            $1,$2,$3,$4,$5,$6,$7,

                            $8,$9,$10,$11,$12,

                            'PENDING'
                        )

                    `,[

                        r.challengeId,

                        input.intentId,

                        identity.ownerId,

                        identity.businessId,

                        identity.branchId,

                        identity.sessionId,

                        identity.recipientDigest,

                        r.codeDigest,

                        r.salt,

                        new Date(r.issuedAt),

                        new Date(r.expiresAt),

                        new Date(r.resendAfter)
                    ]);

                    if(inserted.rowCount!==1){

                        throw Error(
                            "OTP_INSERT_FAILED"
                        );
                    }

                    return {

                        success:true,

                        challengeId:r.challengeId,

                        intentId:input.intentId,

                        ownerId:identity.ownerId,

                        expiresAt:r.expiresAt,

                        resendAfter:r.resendAfter,

                        code:issued.code,

                        recipient:{

                            verified:true,

                            email:identity.email,

                            approvalStatus:
                                identity.approvalStatus
                        }
                    };
                }
            );

        } catch {

            return failure(
                "OTP_ISSUANCE_UNCONFIRMED"
            );
        }

        if(prepared.success!==true){

            return prepared;
        }

        // Mail delivery happens after database commit.
        // No database locks are held during Gmail delivery.

        let accepted=false;

        try {

            const result=await mail.sendOtp({

                recipient:prepared.recipient,

                code:prepared.code
            });

            accepted=result?.accepted===true;

        } catch {

            accepted=false;

        } finally {

            prepared.code=null;
        }

        try {

            const finalized=await transaction(
                async client=>{

                    const result=await client.query(`

                        UPDATE
                        public.paisarule_remote_logout_challenges c

                        SET

                            delivery_status=$4,

                            delivered_at=CASE

                                WHEN $4='SENT'

                                THEN clock_timestamp()

                                ELSE NULL

                            END

                        WHERE c.challenge_id=$1::uuid

                          AND c.intent_id=$2::uuid

                          AND c.owner_id=$3::uuid

                          AND c.delivery_status='PENDING'

                          AND c.revoked_at IS NULL

                          AND c.consumed_at IS NULL

                          AND c.expires_at>clock_timestamp()

                          AND EXISTS (

                              SELECT 1

                              FROM
                              public.paisarule_remote_logout_intents i

                              WHERE i.intent_id=c.intent_id

                                AND i.revoked_at IS NULL

                                AND i.consumed_at IS NULL

                                AND i.expires_at>clock_timestamp()
                          )

                    `,[

                        prepared.challengeId,

                        prepared.intentId,

                        prepared.ownerId,

                        accepted ? "SENT" : "FAILED"
                    ]);

                    return result.rowCount===1;
                }
            );

            if(!finalized){

                return failure(
                    "OTP_DELIVERY_UNCONFIRMED"
                );
            }

        } catch {

            return failure(
                "OTP_DELIVERY_UNCONFIRMED"
            );
        }

        if(!accepted){

            return failure(
                "OTP_DELIVERY_FAILED"
            );
        }

        // No plaintext OTP, Gmail, password hash,
        // session bearer or internal scope returned.

        return Object.freeze({

            success:true,

            status:"REMOTE_LOGOUT_OTP_SENT",

            challengeId:prepared.challengeId,

            expiresAt:
                new Date(prepared.expiresAt)
                    .toISOString(),

            resendAfter:
                new Date(prepared.resendAfter)
                    .toISOString()
        });
    }

    return Object.freeze({
        issue
    });
}

module.exports=Object.freeze({

    createRemoteLogoutIssue
});