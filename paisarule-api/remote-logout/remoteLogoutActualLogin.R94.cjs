"use strict";

const fs=require("node:fs");
const assert=require("node:assert/strict");

const {
    randomUUID,
    randomBytes,
    createHmac,
    createHash
}=require("node:crypto");

const {Pool}=require("pg");

const {
    hashOwnerPassword,
    verifyOwnerPassword
}=require("../ownerPasswordSecurity.js");

const {
    createOwnerLoginRepository
}=require("../ownerLoginRepository.R89.js");

const {
    createRemoteLogoutConflict
}=require("./remoteLogoutConflict.R89.js");

const {
    createRemoteLogoutResolver
}=require("./remoteLogoutResolver.R88.js");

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

const {
    loadRecoveryVerifiedRecipient
}=require("../paisaruleRecoveryVerifiedRecipient.D521.js");

const DB=
    "paisarule_remote_logout_staging_r92_c0d1c679b3ef";

const TABLES=[

    "paisarule_registration_intents",

    "paisarule_otp_request_events",

    "paisarule_registration_otp",

    "paisarule_registration_applications",

    "paisarule_registration_application_profiles",

    "paisarule_owner_username_reservations",

    "paisarule_businesses",

    "paisarule_branches",

    "paisarule_owner_credentials",

    "paisarule_owner_sessions",

    "paisarule_remote_logout_intents",

    "paisarule_remote_logout_challenges",

    "paisarule_remote_logout_rate_limits"
];

const hex=()=>randomBytes(32).toString("hex");

async function main(){

    const config=JSON.parse(
        fs.readFileSync(0,"utf8")
    );

    const pool=new Pool({

        host:"127.0.0.1",

        port:55442,

        database:DB,

        user:"postgres",

        password:config.password,

        ssl:false,

        max:6,

        connectionTimeoutMillis:5000,

        statement_timeout:15000
    });

    config.password="";

    const secretHex=hex();

    const ownerId=randomUUID();

    const businessId=randomUUID();

    const branchId=randomUUID();

    const registrationChallenge=randomUUID();

    const registrationRequest=randomUUID();

    const suffix=randomBytes(6)
        .toString("hex");

    const username="r94owner"+suffix;

    const email=username+"@gmail.com";

    const password="R94!"+hex()+"aZ9";

    const trustedIp="192.0.2.94";

    const context={

        trustedIngress:true,

        trustedIp
    };

    const messages=[];

    let seeded=false;

    let databaseVerified=false;

    let prepared=null;

    async function guard(client){

        const result=await client.query(`

            SELECT

                current_database() AS db,

                host(inet_server_addr()) AS host,

                inet_server_port() AS port,

                current_setting(
                    'server_version_num'
                ) AS version

        `);

        const row=result.rows[0];

        assert.equal(row.db,DB);

        assert.equal(row.host,"127.0.0.1");

        assert.equal(Number(row.port),55442);

        assert.equal(
            Math.floor(Number(row.version)/10000),
            18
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
                "SET LOCAL statement_timeout='15s'"
            );

            const result=await work(client);

            await client.query("COMMIT");

            begun=false;

            return result;

        }catch(error){

            discard=true;

            if(begun){

                await client.query("ROLLBACK")
                    .catch(()=>{});
            }

            throw error;

        }finally{

            client.release(
                discard ? true : undefined
            );
        }
    }

    async function assertEmpty(){

        await tx(async client=>{

            for(const table of TABLES){

                const r=await client.query(

                    "SELECT count(*)::int AS n "+
                    "FROM public."+table
                );

                assert.equal(

                    r.rows[0].n,

                    0,

                    "Unexpected records in "+table
                );
            }
        });
    }

    function rateDigest(type,value){

        return createHmac(

            "sha256",

            Buffer.from(secretHex,"hex")

        ).update(JSON.stringify([

            "PAISARULE_REMOTE_LOGOUT_RATE_V1",

            type,

            value

        ])).digest("hex");
    }

    const identities=
        createRemoteLogoutIdentity({
            secretHex
        });

    const persistence=
        createRemoteLogoutPersistence({
            secretHex
        });

    const conflict=
        createRemoteLogoutConflict({
            secretHex
        });

    const resolver=
        createRemoteLogoutResolver({
            secretHex
        });

    const repository=
        createOwnerLoginRepository({

            assertDatabaseIdentity:guard,

            remoteLogoutConflict:conflict
        });

    const mail=createRemoteLogoutMail({

        transport:{

            async sendMail(message){

                // No network request.
                // Synthetic mailbox only.

                assert.equal(
                    message.to,
                    email
                );

                messages.push(message);

                return {
                    accepted:true
                };
            }
        }
    });

    const issuance=createRemoteLogoutIssue({

        secretHex,

        pool,

        assertDatabaseIdentity:guard,

        resolveLockedIdentity:
            resolver.resolveLockedIdentity,

        mail
    });

    const atomic=createRemoteLogoutAtomic({

        secretHex,

        pool,

        assertDatabaseIdentity:guard,

        resolveLockedIdentity:
            resolver.resolveLockedIdentity,

        async admitVerification(input,ctx){

            // Test-only admission wrapper.
            // Production HTTP admission pending.

            if(

                ctx?.trustedIngress!==true ||

                ctx.trustedIp!==trustedIp ||

                !prepared ||

                input.intentId!==prepared.intentId ||

                !identities.equalDigest(

                    input.intentDigest,

                    identities.tokenDigest(
                        prepared.recoveryToken
                    )
                )

            ){

                return false;
            }

            return tx(client=>

                persistence.consumeLimits(

                    client,

                    {

                        operation:"VERIFY",

                        ownerId,

                        trustedIp
                    }
                )
            );
        }
    });

    try{

        await guard(pool);

        databaseVerified=true;

        await assertEmpty();

        console.log(
            "PASS: Exact empty isolated database"
        );

        console.log(
            "[45%] CREATE SYNTHETIC REGISTRATION EVIDENCE"
        );

        const passwordHash=
            await hashOwnerPassword(password);

        assert.equal(

            await verifyOwnerPassword(
                password,
                passwordHash
            ),

            true
        );

        assert.equal(

            await verifyOwnerPassword(
                password+"Wrong",
                passwordHash
            ),

            false
        );

        console.log(
            "PASS: Actual password security service"
        );

        await tx(async client=>{

            const clock=await client.query(

                "SELECT clock_timestamp() AS now"
            );

            const now=clock.rows[0].now.getTime();

            const issued=new Date(now-180000);

            const verified=new Date(now-120000);

            const submitted=new Date(now-90000);

            const consumed=new Date(now-60000);

            const expiry=new Date(

                issued.getTime()+600000
            );

            await client.query(`

                INSERT INTO
                public.paisarule_registration_intents

                (
                    registration_intent_id,
                    email,
                    token_digest,
                    created_at,
                    expires_at,
                    consumed_at,
                    updated_at
                )

                VALUES (
                    $1,$2,$3,$4,$5,$6,$6
                )

            `,[

                ownerId,
                email,
                hex(),
                issued,
                expiry,
                consumed
            ]);

            await client.query(`

                INSERT INTO
                public.paisarule_otp_request_events

                (
                    request_id,
                    challenge_id,
                    gmail_key,
                    ip_key,
                    requested_at,
                    delivery_status,
                    delivery_updated_at
                )

                VALUES (

                    $1,$2,$3,$4,$5,

                    'SENT',

                    $5
                )

            `,[

                registrationRequest,
                registrationChallenge,
                hex(),
                hex(),
                issued
            ]);

            await client.query(`

                INSERT INTO
                public.paisarule_registration_otp

                (
                    registration_intent_id,
                    email,
                    challenge_id,
                    request_id,
                    otp_salt,
                    otp_digest,
                    issued_at,
                    expires_at,
                    resend_after,
                    verified_at,
                    consumed_at,
                    updated_at
                )

                VALUES (

                    $1,$2,$3,$4,$5,$6,
                    $7,$8,$9,$10,$11,$11
                )

            `,[

                ownerId,

                email,

                registrationChallenge,

                registrationRequest,

                randomBytes(16).toString("hex"),

                hex(),

                issued,

                expiry,

                new Date(issued.getTime()+60000),

                verified,

                consumed
            ]);

            await client.query(`

                INSERT INTO
                public.paisarule_registration_applications

                (
                    registration_intent_id,
                    owner_email,
                    business_id,
                    branch_id,
                    approval_status,
                    submitted_at,
                    review_due_at,
                    created_at,
                    updated_at
                )

                VALUES (

                    $1,$2,$3,$4,

                    'SELF_REGISTERED',

                    $5,

                    $5::timestamptz+
                        interval '24 hours',

                    $5,$5
                )

            `,[

                ownerId,

                email,

                businessId,

                branchId,

                submitted
            ]);

            await client.query(`

                INSERT INTO
                public.paisarule_registration_application_profiles

                (
                    registration_intent_id,
                    business_name,
                    branch_area,
                    owner_name,
                    whatsapp,
                    username
                )

                VALUES (

                    $1,

                    'R94 Synthetic Business',

                    'R94 Test Branch',

                    'R94 Synthetic Owner',

                    '6000000094',

                    $2
                )

            `,[ownerId,username]);

            await client.query(`

                INSERT INTO
                public.paisarule_owner_username_reservations

                (
                    username,
                    registration_intent_id,
                    reservation_status
                )

                VALUES ($1,$2,'ACTIVE')

            `,[username,ownerId]);

            await client.query(`

                INSERT INTO public.paisarule_businesses

                (
                    business_id,
                    registration_intent_id,
                    access_status
                )

                VALUES ($1,$2,'ACTIVE')

            `,[businessId,ownerId]);

            await client.query(`

                INSERT INTO public.paisarule_branches

                (
                    branch_id,
                    business_id,
                    registration_intent_id,
                    access_status
                )

                VALUES ($1,$2,$3,'ACTIVE')

            `,[branchId,businessId,ownerId]);

            await client.query(`

                INSERT INTO
                public.paisarule_owner_credentials

                (
                    registration_intent_id,
                    password_hash
                )

                VALUES ($1,$2)

            `,[ownerId,passwordHash]);
        });

        seeded=true;

        console.log(
            "PASS: Synthetic owner registration committed"
        );

        const evidence=await tx(client=>

            loadRecoveryVerifiedRecipient(

                client,

                ownerId
            )
        );

        assert.equal(evidence?.verified,true);

        assert.equal(evidence.email,email);

        console.log(
            "PASS: Actual registered Gmail evidence query"
        );

        console.log(
            "[55%] ACTUAL FIRST OWNER LOGIN"
        );

        const login=await repository.login({

            pool,

            username,

            password,

            context
        });

        assert.equal(login.success,true);

        assert.equal(
            login.status,
            "OWNER_LOGGED_IN"
        );

        assert.equal(login.ownerId,ownerId);

        assert.equal(login.businessId,businessId);

        assert.equal(login.branchId,branchId);

        assert.match(
            login.sessionToken,
            /^[a-f0-9]{64}$/
        );

        const firstSession=login.sessionId;

        const tokenDigest=createHash("sha256")

            .update(login.sessionToken,"utf8")

            .digest("hex");

        await tx(async client=>{

            const r=await client.query(`

                SELECT token_digest

                FROM public.paisarule_owner_sessions

                WHERE session_id=$1

                  AND owner_id::text=$2

                  AND revoked_at IS NULL

            `,[firstSession,ownerId]);

            assert.equal(r.rowCount,1);

            assert.equal(

                r.rows[0].token_digest,

                tokenDigest
            );

            await client.query(`

                UPDATE public.paisarule_owner_sessions

                SET

                    device_name='R94 Test Laptop',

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

                  AND owner_id::text=$2

            `,[firstSession,ownerId]);
        });

        console.log(
            "PASS: First real repository login"
        );

        console.log(
            "PASS: Owner business and branch scope"
        );

        console.log(
            "PASS: Session token digest storage"
        );

        console.log(
            "[60%] INCORRECT PASSWORD PROTECTION"
        );

        const invalid=await repository.login({

            pool,

            username,

            password:password+"Wrong",

            context
        });

        assert.equal(invalid.success,false);

        assert.equal(

            invalid.status,

            "INVALID_CREDENTIALS"
        );

        assert.equal(

            Object.hasOwn(invalid,"recoveryToken"),

            false
        );

        const before=await pool.query(`

            SELECT count(*)::int AS n

            FROM public.paisarule_remote_logout_intents

            WHERE owner_id=$1::uuid

        `,[ownerId]);

        assert.equal(before.rows[0].n,0);

        console.log(
            "PASS: Wrong password cannot create intent"
        );

        console.log(
            "[65%] SECOND LOGIN CONFLICT"
        );

        prepared=await repository.login({

            pool,

            username,

            password,

            context
        });

        assert.equal(prepared.success,false);

        assert.equal(

            prepared.status,

            "ALREADY_LOGGED_IN"
        );

        assert.equal(

            prepared.recoveryAvailable,

            true
        );

        assert.equal(

            prepared.device.deviceName,

            "R94 Test Laptop"
        );

        assert.equal(

            prepared.maskedEmail,

            "r******@gmail.com"
        );

        assert.match(

            prepared.recoveryToken,

            /^[a-f0-9]{64}$/
        );

        const resolved=await tx(client=>

            resolver.resolveLockedIdentity(

                client,

                prepared.intentId,

                identities.tokenDigest(
                    prepared.recoveryToken
                )
            )
        );

        assert.equal(resolved?.verified,true);

        assert.equal(

            resolved.sessionId,

            firstSession
        );

        assert.equal(resolved.email,email);

        console.log(
            "PASS: Actual ALREADY_LOGGED_IN response"
        );

        console.log(
            "PASS: Recovery token committed"
        );

        console.log(
            "PASS: Authoritative database resolver"
        );

        console.log(
            "[70%] ISSUE REGISTERED GMAIL OTP"
        );

        const issuedOtp=await issuance.issue({

            intentId:prepared.intentId,

            recoveryToken:
                prepared.recoveryToken

        },context);

        assert.equal(

            issuedOtp.success,

            true,

            issuedOtp.status
        );

        assert.equal(messages.length,1);

        const match=String(
            messages[0].text
        ).match(/\b[0-9]{6}\b/);

        assert.ok(match);

        const code=match[0];

        const verifyInput={

            intentId:prepared.intentId,

            intentDigest:
                identities.tokenDigest(
                    prepared.recoveryToken
                ),

            challengeId:
                issuedOtp.challengeId,

            code:code==="000000"
                ? "111111"
                : "000000"
        };

        const wrong=await atomic.verifyAndLogout(

            verifyInput,

            context
        );

        assert.equal(

            wrong.status,

            "OTP_INVALID"
        );

        const stillActive=await pool.query(`

            SELECT count(*)::int AS n

            FROM public.paisarule_owner_sessions

            WHERE session_id=$1

              AND revoked_at IS NULL

        `,[firstSession]);

        assert.equal(

            stillActive.rows[0].n,

            1
        );

        console.log(
            "PASS: Simulated registered Gmail delivery"
        );

        console.log(
            "PASS: Incorrect OTP preserves old session"
        );

        console.log(
            "[80%] ACTUAL AUTHORITATIVE SESSION REVOCATION"
        );

        verifyInput.code=code;

        const start=performance.now();

        const result=await atomic.verifyAndLogout(

            verifyInput,

            context
        );

        const elapsed=Math.round(

            performance.now()-start
        );

        assert.equal(

            result.success,

            true,

            result.status
        );

        const revoked=await pool.query(`

            SELECT

                s.revoked_at IS NOT NULL
                    AS session_revoked,

                i.consumed_at IS NOT NULL
                    AS intent_consumed,

                c.consumed_at IS NOT NULL
                    AS otp_consumed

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

            firstSession,

            prepared.intentId,

            issuedOtp.challengeId
        ]);

        assert.equal(revoked.rowCount,1);

        assert.equal(

            revoked.rows[0].session_revoked,

            true
        );

        assert.equal(

            revoked.rows[0].intent_consumed,

            true
        );

        assert.equal(

            revoked.rows[0].otp_consumed,

            true
        );

        console.log(
            "PASS: Actual owner session revoked"
        );

        console.log(
            "PASS: OTP and intent consumed"
        );

        console.log(
            "AUTHORITATIVE_VERIFY_LOGOUT_MS="+elapsed
        );

        const replay=await atomic.verifyAndLogout(

            verifyInput,

            context
        );

        assert.equal(replay.success,false);

        console.log(
            "PASS: Consumed OTP replay rejected"
        );

        console.log(
            "[85%] VERIFY NEW LOGIN SLOT"
        );

        // Baseline password login after revocation.
        // Atomic password-free handoff is a later step.

        const next=await repository.login({

            pool,

            username,

            password,

            context
        });

        assert.equal(next.success,true);

        assert.notEqual(

            next.sessionId,

            firstSession
        );

        const active=await pool.query(`

            SELECT count(*)::int AS n

            FROM public.paisarule_owner_sessions

            WHERE owner_id::text=$1

              AND revoked_at IS NULL

        `,[ownerId]);

        assert.equal(active.rows[0].n,1);

        console.log(
            "PASS: New login succeeds after revocation"
        );

        console.log(
            "PASS: Exactly one active owner session"
        );

        console.log(
            "ACTUAL_AUTHORITATIVE_LOGIN_FLOW=PASS"
        );

    }finally{

        try{

            if(databaseVerified && seeded){

                await tx(async client=>{

                    const cleanup=[

                        [
                            "paisarule_remote_logout_challenges",
                            "owner_id"
                        ],

                        [
                            "paisarule_remote_logout_intents",
                            "owner_id"
                        ],

                        [
                            "paisarule_owner_sessions",
                            "owner_id"
                        ],

                        [
                            "paisarule_owner_credentials",
                            "registration_intent_id"
                        ],

                        [
                            "paisarule_branches",
                            "registration_intent_id"
                        ],

                        [
                            "paisarule_businesses",
                            "registration_intent_id"
                        ],

                        [
                            "paisarule_owner_username_reservations",
                            "registration_intent_id"
                        ],

                        [
                            "paisarule_registration_application_profiles",
                            "registration_intent_id"
                        ],

                        [
                            "paisarule_registration_applications",
                            "registration_intent_id"
                        ],

                        [
                            "paisarule_registration_otp",
                            "registration_intent_id"
                        ]
                    ];

                    for(const [table,column] of cleanup){

                        await client.query(

                            "DELETE FROM public."+table+

                            " WHERE "+column+"::text=$1",

                            [ownerId]
                        );
                    }

                    await client.query(`

                        DELETE FROM
                        public.paisarule_otp_request_events

                        WHERE request_id=$1

                          AND challenge_id=$2

                    `,[

                        registrationRequest,

                        registrationChallenge
                    ]);

                    await client.query(`

                        DELETE FROM
                        public.paisarule_registration_intents

                        WHERE registration_intent_id=$1

                    `,[ownerId]);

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

                        rateDigest("OWNER",ownerId),

                        rateDigest("IP",trustedIp)
                    ]);
                });

                await assertEmpty();

                console.log(
                    "PASS: All 13 required tables empty after cleanup"
                );

                console.log(
                    "R94_SYNTHETIC_CLEANUP=PASS"
                );
            }

        }finally{

            messages.length=0;

            await pool.end();
        }
    }
}

main().catch(error=>{

    console.log("R94_ACTUAL_LOGIN_FLOW=FAIL");

    console.log(
        "ERROR_CODE="+(error.code || "TEST_FAILED")
    );

    // Avoid dumping query parameters,
    // password hashes or recovery tokens.

    console.log(
        "ERROR_TYPE="+error.name
    );

    if(error.name==="AssertionError"){

        console.log(
            "ASSERTION_LINE="+

            String(error.stack || "")
                .split("\n")
                .find(line=>
                    line.includes(
                        "remoteLogoutActualLogin.R94.cjs:"
                    )
                )
        );
    }

    if(error.constraint){

        console.log(
            "FAILED_CONSTRAINT="+error.constraint
        );
    }

    if(error.table){

        console.log(
            "FAILED_TABLE="+error.table
        );
    }

    if(error.column){

        console.log(
            "FAILED_COLUMN="+error.column
        );
    }

    process.exitCode=1;
});