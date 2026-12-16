"use strict";

const fs = require("node:fs");
const assert = require("node:assert/strict");
const {randomUUID, randomBytes} = require("node:crypto");
const {Pool} = require("pg");

const {
    createRemoteLogoutAtomic
} = require("./remoteLogoutAtomic.R79.js");

const {
    createRemoteLogoutOtp
} = require("../paisaruleRemoteLogoutOtp.R74.js");

const DB =
    "paisarule_remote_logout_staging_d79727977549";

async function main() {

    const credentials =
        JSON.parse(fs.readFileSync(0,"utf8"));

    const pool = new Pool({
        host:"127.0.0.1",
        port:5432,
        user:"postgres",
        database:DB,
        password:credentials.password,
        ssl:false,
        max:4,
        connectionTimeoutMillis:5000,
        idleTimeoutMillis:5000
    });

    credentials.password="";

    const secretHex =
        randomBytes(32).toString("hex");

    const otp =
        createRemoteLogoutOtp({secretHex});

    const fixtures=[];

    async function guard(client) {

        const result=await client.query(`
            SELECT
                current_database() AS db,
                host(inet_server_addr()) AS host
        `);

        const row=result.rows[0];

        assert.equal(row.db,DB);
        assert.equal(row.host,"127.0.0.1");
    }

    async function fixture() {

        const identity={
            verified:true,
            ownerId:randomUUID(),
            businessId:randomUUID(),
            branchId:randomUUID(),
            sessionId:randomUUID(),
            email:"r80-test@gmail.com",
            recipientDigest:randomBytes(32).toString("hex"),
            credentialBindingDigest:randomBytes(32).toString("hex")
        };

        const intentId=randomUUID();

        const intentDigest=
            randomBytes(32).toString("hex");

        const clock=await pool.query(`
            SELECT floor(
                extract(epoch FROM clock_timestamp())*1000
            )::bigint::text AS now_ms
        `);

        const now=Number(clock.rows[0].now_ms);

        const issued=otp.create({
            identity,
            now
        });

        const r=issued.record;

        const f={
            identity,
            intentId,
            intentDigest,
            challengeId:r.challengeId,
            code:issued.code
        };

        fixtures.push(f);

        const client=await pool.connect();

        try {

            await client.query("BEGIN");
            await guard(client);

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
                    clock_timestamp()+interval '60 minutes'
                )
            `,[
                identity.sessionId,
                identity.ownerId,
                identity.branchId,
                randomBytes(32).toString("hex")
            ]);

            await client.query(`
                INSERT INTO public.paisarule_remote_logout_intents
                (
                    intent_id,
                    intent_digest,
                    owner_id,
                    business_id,
                    branch_id,
                    target_session_id,
                    recipient_digest,
                    credential_binding_digest,
                    created_at,
                    expires_at
                )
                VALUES (
                    $1,$2,$3,$4,$5,$6,$7,$8,$9,$10
                )
            `,[
                intentId,
                intentDigest,
                identity.ownerId,
                identity.businessId,
                identity.branchId,
                identity.sessionId,
                identity.recipientDigest,
                identity.credentialBindingDigest,
                new Date(now),
                new Date(now+600000)
            ]);

            await client.query(`
                INSERT INTO public.paisarule_remote_logout_challenges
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
                    delivery_status,
                    delivered_at
                )
                VALUES (
                    $1,$2,$3,$4,$5,$6,$7,$8,$9,
                    $10,$11,$12,'SENT',$10
                )
            `,[
                r.challengeId,
                intentId,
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

            await client.query("COMMIT");

        } catch(error) {

            await client.query("ROLLBACK");
            throw error;

        } finally {

            client.release();
        }

        return f;
    }

    function service(f) {

        return createRemoteLogoutAtomic({
            secretHex,
            pool,
            assertDatabaseIdentity:guard,

            // Staging fixture only.
            // Not a production identity resolver.
            async resolveLockedIdentity(client,id,digest) {

                if (
                    id!==f.intentId ||
                    digest!==f.intentDigest
                ) {
                    return null;
                }

                return f.identity;
            },

            // Staging only.
            async admitVerification() {
                return true;
            }
        });
    }

    function input(f,code=f.code) {

        return {
            intentId:f.intentId,
            intentDigest:f.intentDigest,
            challengeId:f.challengeId,
            code
        };
    }

    async function state(f) {

        const r=await pool.query(`
            SELECT
                s.revoked_at IS NOT NULL AS session_revoked,
                i.consumed_at IS NOT NULL AS intent_consumed,
                c.consumed_at IS NOT NULL AS otp_consumed,
                c.failed_attempts
            FROM public.paisarule_owner_sessions s
            JOIN public.paisarule_remote_logout_intents i
              ON i.target_session_id=s.session_id
            JOIN public.paisarule_remote_logout_challenges c
              ON c.intent_id=i.intent_id
            WHERE s.session_id=$1
              AND i.intent_id=$2
              AND c.challenge_id=$3
        `,[
            f.identity.sessionId,
            f.intentId,
            f.challengeId
        ]);

        assert.equal(r.rowCount,1);

        return r.rows[0];
    }

    try {

        await guard(pool);

        console.log("PASS: Exact local staging database");

        console.log("[50%] ACTUAL OTP ATTEMPT PERSISTENCE");

        const a=await fixture();

        const wrong=a.code==="000000"
            ? "111111"
            : "000000";

        const bad=await service(a)
            .verifyAndLogout(input(a,wrong));

        assert.equal(bad.status,"OTP_INVALID");

        let saved=await state(a);

        assert.equal(saved.failed_attempts,1);
        assert.equal(saved.session_revoked,false);
        assert.equal(saved.otp_consumed,false);

        console.log("PASS: Incorrect OTP attempt committed");

        console.log("[60%] ACTUAL ATOMIC SESSION REVOCATION");

        const start=performance.now();

        const good=await service(a)
            .verifyAndLogout(input(a));

        const elapsed=Math.round(
            performance.now()-start
        );

        assert.equal(good.success,true);

        saved=await state(a);

        assert.equal(saved.session_revoked,true);
        assert.equal(saved.intent_consumed,true);
        assert.equal(saved.otp_consumed,true);

        console.log("PASS: Previous session revoked");
        console.log("PASS: OTP consumed");
        console.log("PASS: Intent consumed");

        console.log("LOCAL_TRANSACTION_MS="+elapsed);

        console.log("[70%] OTP REPLAY PROTECTION");

        const replay=await service(a)
            .verifyAndLogout(input(a));

        assert.equal(replay.success,false);

        console.log("PASS: Consumed OTP cannot be reused");

        console.log("[80%] CONCURRENT VERIFICATION");

        const b=await fixture();

        const results=await Promise.all([
            service(b).verifyAndLogout(input(b)),
            service(b).verifyAndLogout(input(b))
        ]);

        assert.equal(
            results.filter(r=>r.success===true).length,
            1
        );

        const final=await state(b);

        assert.equal(final.session_revoked,true);
        assert.equal(final.intent_consumed,true);
        assert.equal(final.otp_consumed,true);

        console.log("PASS: Concurrent OTP succeeds exactly once");

        console.log("[85%] FIVE ATTEMPT LOCK");

        const c=await fixture();

        const incorrect=c.code==="000000"
            ? "111111"
            : "000000";

        for(let i=1;i<=5;i++) {

            const r=await service(c)
                .verifyAndLogout(input(c,incorrect));

            assert.equal(
                r.status,
                i===5 ? "OTP_LOCKED" : "OTP_INVALID"
            );
        }

        const locked=await service(c)
            .verifyAndLogout(input(c));

        assert.equal(locked.status,"OTP_LOCKED");

        const lockedState=await state(c);

        assert.equal(lockedState.failed_attempts,5);
        assert.equal(lockedState.session_revoked,false);

        console.log("PASS: Five attempts permanently persisted");

        console.log("ACTUAL_ATOMIC_DATABASE_TEST=PASS");

    } finally {

        // Remove only R80-generated synthetic fixtures.
        // Existing R78 fixture is never targeted.

        const client=await pool.connect();

        try {

            await client.query("BEGIN");
            await guard(client);

            for(const f of fixtures) {

                await client.query(`
                    DELETE FROM public.paisarule_remote_logout_challenges
                    WHERE challenge_id=$1
                      AND intent_id=$2
                      AND owner_id=$3
                `,[
                    f.challengeId,
                    f.intentId,
                    f.identity.ownerId
                ]);

                await client.query(`
                    DELETE FROM public.paisarule_remote_logout_intents
                    WHERE intent_id=$1
                      AND owner_id=$2
                `,[
                    f.intentId,
                    f.identity.ownerId
                ]);

                await client.query(`
                    DELETE FROM public.paisarule_owner_sessions
                    WHERE session_id=$1
                      AND owner_id=$2
                `,[
                    f.identity.sessionId,
                    f.identity.ownerId
                ]);
            }

            await client.query("COMMIT");

            console.log("R80_SYNTHETIC_FIXTURE_CLEANUP=PASS");

        } catch(error) {

            await client.query("ROLLBACK");
            throw error;

        } finally {

            client.release();
            await pool.end();
        }
    }
}

main().catch(error=>{

    console.log("ACTUAL_DATABASE_TEST=FAIL");
    console.log("ERROR="+error.message);
    process.exitCode=1;
});