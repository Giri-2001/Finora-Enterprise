"use strict";

const fs=require("node:fs");

const assert=require("node:assert/strict");

const {
    randomUUID,
    randomBytes,
    createHmac
}=require("node:crypto");

const {Pool}=require("pg");

const {
    createRemoteLogoutIdentity
}=require("./remoteLogoutIdentity.R83.js");

const {
    createRemoteLogoutPersistence
}=require("./remoteLogoutPersistence.R84.js");

const {
    createRemoteLogoutIssue
}=require("./remoteLogoutIssue.R86.js");

const {
    createRemoteLogoutAtomic
}=require("./remoteLogoutAtomic.R79.js");

const {
    createRemoteLogoutMail
}=require("../paisaruleRemoteLogoutMail.R74.js");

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

        max:6,

        connectionTimeoutMillis:5000

    });

    credentials.password="";

    const secretHex=hex();

    const registrationIntentId=randomUUID();

    const owner={

        owner_id:randomUUID(),

        business_id:randomUUID(),

        branch_id:randomUUID(),

        username:"r87testowner",

        password_hash:"synthetic-r87-hash"
    };

    const recipient={

        verified:true,

        registrationIntentId,

        username:owner.username,

        email:"r87-test@gmail.com",

        approvalStatus:"SELF_REGISTERED"
    };

    const sessionId=randomUUID();

    const otherSessionId=randomUUID();

    const otherOwnerId=randomUUID();

    const tokenDigest=hex();

    const trustedIp="192.0.2.87";

    const context={

        trustedIngress:true,

        trustedIp
    };

    const messages=[];

    let prepared=null;

    let databaseVerified=false;

    let fixtureCommitted=false;

    const identityService=
        createRemoteLogoutIdentity({

            secretHex,

            // Synthetic registration evidence only.
            // No actual registered owner is queried.

            async verifiedRecipient(client,id){

                return id===registrationIntentId
                    ? recipient
                    : null;
            }
        });

    const persistence=
        createRemoteLogoutPersistence({

            secretHex
        });

    async function guard(client){

        const r=await client.query(`

            SELECT

                current_database() AS db,

                host(inet_server_addr()) AS host

        `);

        assert.equal(r.rows[0].db,DB);

        assert.equal(
            r.rows[0].host,
            "127.0.0.1"
        );
    }

    async function tx(work){

        const client=await pool.connect();

        let begun=false;
        let discard=false;

        try{

            await guard(client);

            await client.query("BEGIN");

            begun=true;

            await client.query(
                "SET LOCAL lock_timeout='5s'"
            );

            await client.query(
                "SET LOCAL statement_timeout='10s'"
            );

            const r=await work(client);

            await client.query("COMMIT");

            begun=false;

            return r;

        }catch(error){

            discard=true;

            if(begun){

                try{
                    await client.query("ROLLBACK");
                }catch{}
            }

            throw error;

        }finally{

            client.release(
                discard ? true : undefined
            );
        }
    }

    // Test-only owner serialization.
    // Production will use authoritative owner row locks.

    async function lockOwner(client){

        await client.query(`

            SELECT pg_advisory_xact_lock(

                hashtextextended($1::text,0)

            )

        `,[owner.owner_id]);
    }

    async function readSession(client){

        const r=await client.query(`

            SELECT *

            FROM public.paisarule_owner_sessions

            WHERE session_id=$1::uuid

              AND owner_id::text=$2

              AND revoked_at IS NULL

              AND expires_at>clock_timestamp()

            FOR UPDATE

        `,[
            sessionId,
            owner.owner_id
        ]);

        return r.rowCount===1
            ? r.rows[0]
            : null;
    }

    async function resolveLockedIdentity(
        client,
        intentId,
        digest
    ){

        if(

            !prepared ||

            intentId!==prepared.record.intentId ||

            !identityService.equalDigest(
                digest,
                prepared.record.intentDigest
            )

        ){
            return null;
        }

        await lockOwner(client);

        const session=await readSession(client);

        if(!session){

            return null;
        }

        return identityService.resolveIdentity({

            client,

            owner,

            registrationIntentId,

            session
        });
    }

    async function readState(){

        const r=await pool.query(`

            SELECT

                s.revoked_at IS NOT NULL
                    AS session_revoked,

                i.consumed_at IS NOT NULL
                    AS intent_consumed,

                c.consumed_at IS NOT NULL
                    AS otp_consumed,

                c.failed_attempts,

                c.delivery_status

            FROM public.paisarule_owner_sessions s

            JOIN
            public.paisarule_remote_logout_intents i

              ON i.target_session_id=s.session_id

            JOIN
            public.paisarule_remote_logout_challenges c

              ON c.intent_id=i.intent_id

            WHERE s.session_id=$1::uuid

              AND i.intent_id=$2::uuid

        `,[
            sessionId,
            prepared.record.intentId
        ]);

        assert.equal(r.rowCount,1);

        return r.rows[0];
    }

    const mail=createRemoteLogoutMail({

        transport:{

            // Simulated mail provider.
            // No external network requests.

            async sendMail(message){

                const committed=await pool.query(`

                    SELECT delivery_status

                    FROM
                    public.paisarule_remote_logout_challenges

                    WHERE owner_id=$1::uuid

                      AND intent_id=$2::uuid

                      AND revoked_at IS NULL

                `,[
                    owner.owner_id,
                    prepared.record.intentId
                ]);

                assert.equal(committed.rowCount,1);

                assert.equal(
                    committed.rows[0].delivery_status,
                    "PENDING"
                );

                messages.push(message);

                return {accepted:true};
            }
        }
    });

    const issuance=createRemoteLogoutIssue({

        secretHex,

        pool,

        assertDatabaseIdentity:guard,

        resolveLockedIdentity,

        mail
    });

    const atomic=createRemoteLogoutAtomic({

        secretHex,

        pool,

        assertDatabaseIdentity:guard,

        resolveLockedIdentity,

        async admitVerification(input,ctx){

            if(

                ctx?.trustedIngress!==true ||

                ctx.trustedIp!==trustedIp ||

                !prepared ||

                input.intentId!==
                    prepared.record.intentId ||

                !identityService.equalDigest(

                    input.intentDigest,

                    prepared.record.intentDigest
                )

            ){
                return false;
            }

            // Commit rate counters independently,
            // including denied requests.

            return tx(client=>

                persistence.consumeLimits(

                    client,

                    {

                        operation:"VERIFY",

                        ownerId:owner.owner_id,

                        trustedIp
                    }
                )
            );
        }
    });

    function rateDigest(type,value){

        return createHmac(
            "sha256",
            Buffer.from(secretHex,"hex")
        )

        .update(JSON.stringify([

            "PAISARULE_REMOTE_LOGOUT_RATE_V1",

            type,

            value

        ]))

        .digest("hex");
    }

    try{

        await guard(pool);

        databaseVerified=true;

        console.log(
            "PASS: Exact local staging database"
        );

        console.log(
            "[45%] CREATE SYNTHETIC OWNER SESSIONS"
        );

        await tx(async client=>{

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

                VALUES

                (

                    $1,$2,$3,$4,

                    clock_timestamp(),

                    clock_timestamp(),

                    clock_timestamp()
                        +interval '60 minutes'

                ),

                (

                    $5,$6,$7,$8,

                    clock_timestamp(),

                    clock_timestamp(),

                    clock_timestamp()
                        +interval '60 minutes'

                )

            `,[

                sessionId,

                owner.owner_id,

                owner.branch_id,

                tokenDigest,

                otherSessionId,

                otherOwnerId,

                randomUUID(),

                hex()
            ]);

            await client.query(`

                UPDATE public.paisarule_owner_sessions

                SET

                    device_name='R87 Test Laptop',

                    device_platform='WINDOWS_EXE',

                    device_os='Windows 11',

                    device_client='PAISARULE',

                    device_metadata_at=clock_timestamp(),

                    location_city='Test City',

                    location_region='Test Region',

                    location_country_code='IN',

                    location_source=
                        'CLOUDFLARE_IP_APPROXIMATE',

                    location_recorded_at=
                        clock_timestamp()

                WHERE session_id=$1

            `,[sessionId]);
        });

        fixtureCommitted=true;

        console.log(
            "PASS: Two isolated synthetic owners"
        );

        console.log(
            "[50%] CREATE SECURE RECOVERY INTENT"
        );

        prepared=await tx(async client=>{

            await lockOwner(client);

            const admitted=
                await persistence.consumeLimits(

                    client,

                    {

                        operation:"INTENT",

                        ownerId:owner.owner_id,

                        trustedIp
                    }
                );

            assert.equal(admitted,true);

            const session=await readSession(client);

            assert.ok(session);

            const result=
                await identityService.createIntent({

                    client,

                    owner,

                    registrationIntentId,

                    session
                });

            assert.ok(result);

            const saved=
                await persistence.persistIntent(

                    client,

                    result.record
                );

            assert.equal(

                saved.status,

                "RECOVERY_INTENT_CREATED"
            );

            return result;
        });

        assert.equal(

            prepared.publicData.device.deviceName,

            "R87 Test Laptop"
        );

        assert.equal(

            prepared.publicData.device.location.city,

            "Test City"
        );

        assert.equal(

            prepared.publicData.maskedEmail,

            "r******@gmail.com"
        );

        console.log(
            "PASS: Recovery intent committed"
        );

        console.log(
            "PASS: Device and location response"
        );

        console.log(
            "PASS: Registered Gmail masked"
        );

        const input={

            intentId:prepared.record.intentId,

            recoveryToken:
                prepared.publicData.recoveryToken
        };

        console.log(
            "[60%] CONCURRENT OTP ISSUANCE"
        );

        const issued=await Promise.all([

            issuance.issue(input,context),

            issuance.issue(input,context)

        ]);

        const successful=issued.filter(
            r=>r.success===true
        );

        assert.equal(successful.length,1);

        assert.equal(messages.length,1);

        assert.ok(issued.some(

            r=>r.status==="OTP_RESEND_COOLDOWN"

        ));

        const sent=successful[0];

        const message=messages[0];

        assert.equal(
            message.to,
            recipient.email
        );

        const match=String(message.text)
            .match(/\b[0-9]{6}\b/);

        assert.ok(match);

        const code=match[0];

        assert.equal(sent.success,true);

        console.log(
            "PASS: Exactly one concurrent OTP issued"
        );

        console.log(
            "PASS: Mail invoked after database commit"
        );

        console.log(
            "PASS: Registered recipient only"
        );

        const stored=await pool.query(`

            SELECT

                otp_digest,

                otp_salt,

                delivery_status,

                expires_at-issued_at=
                    interval '5 minutes'
                    AS five_minutes

            FROM
            public.paisarule_remote_logout_challenges

            WHERE challenge_id=$1

        `,[sent.challengeId]);

        assert.equal(stored.rowCount,1);

        assert.equal(
            stored.rows[0].delivery_status,
            "SENT"
        );

        assert.equal(
            stored.rows[0].five_minutes,
            true
        );

        assert.match(
            stored.rows[0].otp_digest,
            /^[a-f0-9]{64}$/
        );

        assert.notEqual(
            stored.rows[0].otp_digest,
            code
        );

        let state=await readState();

        assert.equal(state.session_revoked,false);

        assert.equal(state.otp_consumed,false);

        console.log(
            "PASS: OTP digest storage"
        );

        console.log(
            "PASS: Old session remains active before OTP verification"
        );

        console.log(
            "[70%] VERIFY WRONG OTP"
        );

        const verifyInput={

            intentId:input.intentId,

            intentDigest:
                identityService.tokenDigest(
                    input.recoveryToken
                ),

            challengeId:sent.challengeId,

            code:code==="000000"
                ? "111111"
                : "000000"
        };

        const wrong=
            await atomic.verifyAndLogout(

                verifyInput,

                context
            );

        assert.equal(
            wrong.status,
            "OTP_INVALID"
        );

        state=await readState();

        assert.equal(state.failed_attempts,1);

        assert.equal(state.session_revoked,false);

        console.log(
            "PASS: Incorrect OTP committed without logout"
        );

        console.log(
            "[80%] VERIFY CORRECT OTP AND REVOKE"
        );

        verifyInput.code=code;

        const start=performance.now();

        const result=
            await atomic.verifyAndLogout(

                verifyInput,

                context
            );

        const elapsed=Math.round(

            performance.now()-start
        );

        assert.equal(result.success,true);

        assert.equal(

            result.status,

            "PREVIOUS_SESSION_LOGGED_OUT"
        );

        state=await readState();

        assert.equal(state.session_revoked,true);

        assert.equal(state.intent_consumed,true);

        assert.equal(state.otp_consumed,true);

        console.log(
            "PASS: Exact previous session revoked"
        );

        console.log(
            "PASS: OTP and recovery intent consumed"
        );

        console.log(
            "LOCAL_VERIFY_AND_LOGOUT_MS="+elapsed
        );

        const other=await pool.query(`

            SELECT revoked_at

            FROM public.paisarule_owner_sessions

            WHERE session_id=$1

              AND owner_id::text=$2

        `,[otherSessionId,otherOwnerId]);

        assert.equal(other.rowCount,1);

        assert.equal(
            other.rows[0].revoked_at,
            null
        );

        console.log(
            "PASS: Unrelated owner session preserved"
        );

        const replay=
            await atomic.verifyAndLogout(

                verifyInput,

                context
            );

        assert.equal(replay.success,false);

        console.log(
            "PASS: OTP replay rejected"
        );

        console.log(
            "[85%] VERIFY COMMITTED RATE COUNTERS"
        );

        for(let n=2;n<=5;n++){

            const allowed=await tx(client=>

                persistence.consumeLimits(

                    client,

                    {

                        operation:"SEND",

                        ownerId:owner.owner_id,

                        trustedIp
                    }
                )
            );

            assert.equal(allowed,n<=3);
        }

        const counts=await pool.query(`

            SELECT request_count

            FROM
            public.paisarule_remote_logout_rate_limits

            WHERE operation='SEND'

              AND scope_type='OWNER'

              AND scope_digest=$1

        `,[rateDigest("OWNER",owner.owner_id)]);

        assert.equal(counts.rowCount,1);

        assert.equal(
            counts.rows[0].request_count,
            4
        );

        console.log(
            "PASS: Rate limits survive separate transactions"
        );

        console.log(
            "PASS: Denied counter committed and capped"
        );

        console.log(
            "COMPLETE_RECOVERY_FLOW=PASS"
        );

    }finally{

        try{

            if(databaseVerified && fixtureCommitted){

                await tx(async client=>{

                    await client.query(`

                        DELETE FROM
                        public.paisarule_remote_logout_challenges

                        WHERE owner_id=$1::uuid

                          AND target_session_id=$2::uuid

                    `,[owner.owner_id,sessionId]);

                    await client.query(`

                        DELETE FROM
                        public.paisarule_remote_logout_intents

                        WHERE owner_id=$1::uuid

                          AND target_session_id=$2::uuid

                    `,[owner.owner_id,sessionId]);

                    await client.query(`

                        DELETE FROM
                        public.paisarule_owner_sessions

                        WHERE

                            (

                                session_id=$1::uuid

                                AND owner_id::text=$2
                            )

                            OR

                            (

                                session_id=$3::uuid

                                AND owner_id::text=$4
                            )

                    `,[

                        sessionId,

                        owner.owner_id,

                        otherSessionId,

                        otherOwnerId
                    ]);

                    await client.query(`

                        DELETE FROM
                        public.paisarule_remote_logout_rate_limits

                        WHERE

                            (

                                scope_type='OWNER'

                                AND scope_digest=$1
                            )

                            OR

                            (

                                scope_type='IP'

                                AND scope_digest=$2
                            )

                    `,[

                        rateDigest(
                            "OWNER",
                            owner.owner_id
                        ),

                        rateDigest(
                            "IP",
                            trustedIp
                        )
                    ]);
                });

                console.log(
                    "PASS: R87 synthetic fixtures removed"
                );
            }

        }finally{

            messages.length=0;

            await pool.end();
        }
    }
}

main().catch(error=>{

    console.log(
        "R87_COMPLETE_FLOW=FAIL"
    );

    console.log(
        "ERROR="+error.message
    );

    process.exitCode=1;
});