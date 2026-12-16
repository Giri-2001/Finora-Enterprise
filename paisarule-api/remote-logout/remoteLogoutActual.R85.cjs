"use strict";

const fs=require("node:fs");
const assert=require("node:assert/strict");

const {
    randomUUID,
    randomBytes
}=require("node:crypto");

const {Pool}=require("pg");

const {
    createRemoteLogoutPersistence
}=require("./remoteLogoutPersistence.R84.js");

const {
    checkOwnerOtpCooldown
}=require("./remoteLogoutCooldown.R85.js");

const DB=
    "paisarule_remote_logout_staging_d79727977549";

const hex=()=>randomBytes(32).toString("hex");

async function main(){

    const credentials=
        JSON.parse(fs.readFileSync(0,"utf8"));

    const pool=new Pool({

        host:"127.0.0.1",
        port:5432,
        database:DB,
        user:"postgres",
        password:credentials.password,
        ssl:false,
        max:2,
        connectionTimeoutMillis:5000

    });

    credentials.password="";

    const persistence=
        createRemoteLogoutPersistence({
            secretHex:hex()
        });

    const ownerId=randomUUID();
    const businessId=randomUUID();
    const branchId=randomUUID();
    const sessionId=randomUUID();

    const ip="192.0.2.85";

    let client;
    let begun=false;
    let verifiedDatabase=false;

    async function guard(c){

        const result=await c.query(`

            SELECT

                current_database() AS db,

                host(inet_server_addr()) AS host

        `);

        assert.equal(result.rows[0].db,DB);

        assert.equal(
            result.rows[0].host,
            "127.0.0.1"
        );
    }

    function record(now){

        return {

            intentId:randomUUID(),

            intentDigest:hex(),

            ownerId,
            businessId,
            branchId,

            targetSessionId:sessionId,

            recipientDigest:hex(),

            credentialBindingDigest:hex(),

            createdAt:now,

            expiresAt:now+600000
        };
    }

    try {

        client=await pool.connect();

        await guard(client);

        verifiedDatabase=true;

        console.log(
            "PASS: Exact local staging database"
        );

        await client.query("BEGIN");

        begun=true;

        await client.query(
            "SET LOCAL lock_timeout='5s'"
        );

        await client.query(
            "SET LOCAL statement_timeout='10s'"
        );

        console.log(
            "[50%] ACTUAL RATE LIMIT VALIDATION"
        );

        for(let i=1;i<=4;i++){

            const admitted=
                await persistence.consumeLimits(
                    client,
                    {
                        operation:"SEND",
                        ownerId,
                        trustedIp:ip
                    }
                );

            assert.equal(admitted,i<=3);
        }

        console.log(
            "PASS: First three OTP sends admitted"
        );

        console.log(
            "PASS: Fourth OTP send denied"
        );

        for(let i=1;i<=6;i++){

            const admitted=
                await persistence.consumeLimits(
                    client,
                    {
                        operation:"INTENT",
                        ownerId,
                        trustedIp:ip
                    }
                );

            assert.equal(admitted,i<=5);
        }

        console.log(
            "PASS: Sixth recovery intent denied"
        );

        for(let i=1;i<=16;i++){

            const admitted=
                await persistence.consumeLimits(
                    client,
                    {
                        operation:"VERIFY",
                        ownerId,
                        trustedIp:ip
                    }
                );

            assert.equal(admitted,i<=15);
        }

        console.log(
            "PASS: Sixteenth verification denied"
        );

        console.log(
            "[60%] CREATE SYNTHETIC ACTIVE SESSION"
        );

        await client.query(`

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

            VALUES (

                $1,$2,$3,$4,

                clock_timestamp(),

                clock_timestamp(),

                clock_timestamp()
                    +interval '60 minutes'
            )

        `,[
            sessionId,
            ownerId,
            branchId,
            hex()
        ]);

        const clock=await client.query(`

            SELECT floor(
                extract(epoch FROM clock_timestamp())
                *1000
            )::bigint::text AS now_ms

        `);

        const now=Number(clock.rows[0].now_ms);

        const first=record(now);

        const created=
            await persistence.persistIntent(
                client,
                first
            );

        assert.equal(
            created.status,
            "RECOVERY_INTENT_CREATED"
        );

        console.log(
            "PASS: Actual recovery intent inserted"
        );

        assert.equal(

            await checkOwnerOtpCooldown(
                client,
                ownerId
            ),

            true
        );

        console.log(
            "PASS: First OTP request permitted"
        );

        const challengeId=randomUUID();

        await client.query(`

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

                $1,$2,$3,$4,$5,$6,$7,$8,$9,

                $10,$11,$12,

                'PENDING'
            )

        `,[
            challengeId,
            first.intentId,
            ownerId,
            businessId,
            branchId,
            sessionId,
            first.recipientDigest,
            hex(),
            hex(),
            new Date(now),
            new Date(now+300000),
            new Date(now+60000)
        ]);

        assert.equal(

            await checkOwnerOtpCooldown(
                client,
                ownerId
            ),

            false
        );

        console.log(
            "PASS: Immediate OTP resend denied"
        );

        console.log(
            "[75%] TEST RECOVERY INTENT REPLACEMENT"
        );

        const second=record(now);

        second.recipientDigest=
            first.recipientDigest;

        second.credentialBindingDigest=
            first.credentialBindingDigest;

        const replacement=
            await persistence.persistIntent(
                client,
                second
            );

        assert.equal(
            replacement.status,
            "RECOVERY_INTENT_CREATED"
        );

        const state=await client.query(`

            SELECT

                s.revoked_at IS NOT NULL
                    AS session_revoked,

                i.revoked_at IS NOT NULL
                    AS intent_revoked,

                c.revoked_at IS NOT NULL
                    AS challenge_revoked

            FROM public.paisarule_owner_sessions s

            JOIN
            public.paisarule_remote_logout_intents i
              ON i.target_session_id=s.session_id

            JOIN
            public.paisarule_remote_logout_challenges c
              ON c.intent_id=i.intent_id

            WHERE s.session_id=$1
              AND i.intent_id=$2
              AND c.challenge_id=$3

        `,[
            sessionId,
            first.intentId,
            challengeId
        ]);

        assert.equal(state.rowCount,1);

        assert.equal(
            state.rows[0].session_revoked,
            false
        );

        assert.equal(
            state.rows[0].intent_revoked,
            true
        );

        assert.equal(
            state.rows[0].challenge_revoked,
            true
        );

        console.log(
            "PASS: Previous recovery intent invalidated"
        );

        console.log(
            "PASS: Previous OTP invalidated"
        );

        console.log(
            "PASS: Active owner session preserved"
        );

        assert.equal(

            await checkOwnerOtpCooldown(
                client,
                ownerId
            ),

            false
        );

        console.log(
            "PASS: New recovery intent cannot bypass cooldown"
        );

        console.log(
            "[85%] VERIFY COOLDOWN TIME BOUNDARY"
        );

        // Backdate synthetic challenge only.
        // All test writes are rolled back.

        await client.query(`

            UPDATE
            public.paisarule_remote_logout_challenges

            SET

                issued_at=issued_at-interval '61 seconds',

                expires_at=expires_at-interval '61 seconds',

                resend_after=resend_after-interval '61 seconds'

            WHERE challenge_id=$1

              AND owner_id=$2

        `,[
            challengeId,
            ownerId
        ]);

        assert.equal(

            await checkOwnerOtpCooldown(
                client,
                ownerId
            ),

            true
        );

        console.log(
            "PASS: Resend allowed after cooldown"
        );

        console.log(
            "ACTUAL_PERSISTENCE_TEST=PASS"
        );

    } finally {

        try {

            if(client && begun){

                await client.query("ROLLBACK");

                begun=false;

                console.log(
                    "PASS: Synthetic transaction rolled back"
                );
            }

            if(client && verifiedDatabase){

                await guard(client);

                const check=await client.query(`

                    SELECT count(*)::int AS total

                    FROM public.paisarule_owner_sessions

                    WHERE session_id=$1

                `,[sessionId]);

                assert.equal(
                    check.rows[0].total,
                    0
                );

                console.log(
                    "PASS: No synthetic session remains"
                );
            }

        } finally {

            if(client){
                client.release();
            }

            await pool.end();
        }
    }
}

main().catch(error=>{

    console.log("R85_ACTUAL_DATABASE_TEST=FAIL");

    console.log(
        "ERROR="+error.message
    );

    process.exitCode=1;
});