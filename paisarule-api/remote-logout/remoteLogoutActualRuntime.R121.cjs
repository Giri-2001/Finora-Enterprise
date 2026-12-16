"use strict";

const {
    createOwnerAuthProductionRuntime
}=require("../ownerAuthProductionRuntime.R114.js");


const {
    randomBytes:randomBytesR109
}=require("node:crypto");

const {
    createRemoteLogoutRuntime
}=require("./remoteLogoutRuntime.R114.js");

const {
    HOST:HOST_R109,
    SEND:SEND_R109,
    VERIFY:VERIFY_R109,
    EVENTS:EVENTS_R109
}=require("./remoteLogoutGatewayCore.R104.js");


async function signedLoginR121(
    base,signer,credentials,options={}
){

    const route="/owner/auth/login";

    const body=Buffer.from(
        JSON.stringify(credentials)
    );

    const signed=await signer.sign({

        path:route,

        verifiedClientIp:"192.0.2.121",

        body
    });

    const headers={

        ...signed.headers,

        host:"api.paisarule.com",

        "content-length":String(body.length)
    };

    if(options.invalidSignature===true){

        headers["x-paisarule-owner-auth-signature"]=
            "0".repeat(64);
    }

    return new Promise((resolve,reject)=>{

        const req=httpR102.request(

            base+route,

            {

                method:"POST",

                agent:false,

                headers
            },

            res=>{

                let text="";

                res.setEncoding("utf8");

                res.on("data",chunk=>{

                    text+=chunk;

                    if(text.length>16384){

                        req.destroy(
                            Error("R121_RESPONSE_TOO_LARGE")
                        );
                    }
                });

                res.on("error",reject);

                res.on("end",()=>{

                    try{

                        resolve({

                            status:res.statusCode,

                            body:JSON.parse(text),

                            headers:res.headers
                        });

                    }catch{

                        reject(
                            Error("R121_INVALID_RESPONSE")
                        );
                    }
                });
            }
        );

        req.setTimeout(20000,()=>{

            req.destroy(
                Error("R121_LOGIN_TIMEOUT")
            );
        });

        req.on("error",reject);

        req.end(body);
    });
}

async function signedRequestR109(
    base,signer,path,payload,token
){

    const stream=path===EVENTS_R109;

    const signed=await signer.sign({

        path,

        verifiedClientIp:"192.0.2.109",

        body:stream

            ?new Uint8Array()

            :Buffer.from(JSON.stringify(payload)),

        authorization:stream

            ?"Bearer "+token

            :""
    });

    return new Promise((resolve,reject)=>{

        const headers={

            ...signed.headers,

            host:HOST_R109
        };

        if(signed.body!==undefined){

            headers["content-length"]=

                String(signed.body.length);
        }

        const req=httpR102.request(

            base+path,

            {

                method:signed.method,

                headers,

                agent:false
            },

            res=>{

                const result={

                    status:res.statusCode,

                    text:"",

                    ended:false,

                    failed:false,

                    eventAt:null,

                    close(){

                        req.destroy();

                        res.destroy();
                    }
                };

                res.setEncoding("utf8");

                res.on("data",chunk=>{

                    result.text+=chunk;

                    if(result.text.length>32768){

                        result.failed=true;

                        result.close();

                        return;
                    }

                    if(

                        result.eventAt===null &&

                        result.text.includes(
                            "event: session-revoked\n"
                        )

                    ){

                        result.eventAt=
                            performance.now();
                    }
                });

                res.on("end",()=>{

                    result.ended=true;

                    if(!stream){

                        try{

                            result.body=
                                JSON.parse(result.text);

                            resolve(result);

                        }catch(error){

                            reject(error);
                        }
                    }
                });

                res.on("error",error=>{

                    result.failed=true;

                    reject(error);
                });

                if(stream){

                    resolve(result);
                }
            }
        );

        req.setTimeout(20000,()=>{

            req.destroy(

                Error("R109_HTTP_TIMEOUT")
            );
        });

        req.on("error",reject);

        req.end(signed.body);
    });
}



const httpR102=require("node:http");

const {
    createOwnerSessionEventHttp,
    ROUTE:HTTP_EVENT_ROUTE
}=require("./remoteLogoutHttpStream.R101.js");

const {
    createPostgresSessionListener:
        createDedicatedListenerR102
}=require("./remoteLogoutEvents.R97.js");

const {
    createEventReconnectSupervisor:
        createSupervisorR102
}=require("./remoteLogoutReconnect.R98.js");

const {
    Client:DedicatedPgClientR102
}=require("pg");

async function waitR102(predicate,timeout=5000){

    const deadline=performance.now()+timeout;

    while(performance.now()<deadline){

        if(predicate()){
            return;
        }

        await new Promise(
            resolve=>setTimeout(resolve,10)
        );
    }

    throw Error("R102_EVENT_TIMEOUT");
}

async function openHttpR102(base,token){

    return new Promise((resolve,reject)=>{

        const req=httpR102.request(

            base+HTTP_EVENT_ROUTE,

            {
                method:"GET",
                agent:false,
                headers:{
                    Accept:"text/event-stream",
                    Authorization:"Bearer "+token
                }
            },

            res=>{

                const result={

                    status:res.statusCode,

                    headers:res.headers,

                    text:"",

                    ended:false,

                    failed:false,

                    eventAt:null,

                    close(){
                        req.destroy();
                        res.destroy();
                    }
                };

                res.setEncoding("utf8");

                res.on("data",chunk=>{

                    result.text+=chunk;

                    if(result.text.length>32768){

                        result.failed=true;

                        result.close();

                        return;
                    }

                    if(
                        result.eventAt===null &&
                        result.text.includes(
                            "event: session-revoked\n"
                        )
                    ){

                        result.eventAt=
                            performance.now();
                    }
                });

                res.on("end",()=>{

                    result.ended=true;
                });

                res.on("error",()=>{

                    result.failed=true;
                });

                resolve(result);
            }
        );

        req.setTimeout(10000,()=>{

            req.destroy(
                Error("R102_HTTP_TIMEOUT")
            );
        });

        req.on("error",reject);

        req.end();
    });
}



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
}=require("./remoteLogoutAtomic.R96.js");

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

                if (
                    table === "paisarule_remote_logout_rate_limits" ||
                    table === "paisarule_owner_auth_nonces"
                ) {

                    console.log(
                        "SECURITY_RECORDS_PRESERVED="+
                        table+
                        " COUNT="+
                        r.rows[0].n
                    );

                } else {

                    assert.equal(
                        r.rows[0].n,
                        0,
                        "Unexpected records in "+table
                    );
                }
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

    const {

        createOwnerEligibleSessionRepository

    }=require(
        "../ownerEligibleSessionRepository.R100.js"
    );

    const {

        CHANNEL,

        createSessionEventHub

    }=require("./remoteLogoutEvents.R97.js");

    const {

        createAuthenticatedSessionStream

    }=require("./remoteLogoutStream.R100.js");

    const sessionAuthority=
        createOwnerEligibleSessionRepository({

            pool,

            assertDatabaseIdentity:guard
        });

    const streamHub=createSessionEventHub();

    streamHub.setReady(true);

    let runtimeR109=null;

    let serverR109=null;

    let streamR109=null;

    let newStreamR109=null;

    let signerR109=null;

    let baseR109=null;

    const mailR109=[];

    const gatewaySecretR109=

        randomBytesR109(32).toString("hex");

    let loginSignerR121=null;

    let authRuntimeR121=null;

    const loginGatewaySecretR121=hex();

    const loginRateSecretR121=hex();

    async function startRuntimeR109(){

        const {

            createRemoteLogoutGatewaySigner

        }=await import(

            "./remoteLogoutGatewaySigner.R104.mjs"
        );

        signerR109=

            await createRemoteLogoutGatewaySigner({

                secretHex:gatewaySecretR109
            });

        runtimeR109=createRemoteLogoutRuntime({

            enabled:true,

            pool,

            assertDatabaseIdentity:guard,

            gatewaySecretHex:gatewaySecretR109,

            recoverySecretHex:secretHex,

            async connectListener(){

                const client=new DedicatedPgClientR102({

                    host:"127.0.0.1",

                    port:55442,

                    database:DB,

                    user:"postgres",

                    password:pool.options.password,

                    ssl:false,

                    connectionTimeoutMillis:5000,

                    statement_timeout:5000,

                    keepAlive:true
                });

                client.on("error",()=>{});

                try{

                    await client.connect();

                    return client;

                }catch(error){

                    await client.end().catch(()=>{});

                    throw error;
                }
            },

            mail:{

                async sendOtp(message){

                    // Isolated staging only.
                    // Never send an actual email.
                    // Never print the OTP.

                    mailR109.push({

                        recipient:message.recipient,

                        code:message.code
                    });

                    return {accepted:true};
                }
            }
        });

        assert.equal(

            await runtimeR109.start(),

            true
        );

        const {
            createOwnerAuthCloudflareSigner
        }=await import(
            "../../paisarule-registration-worker/ownerAuthCloudflareSigner.D521.mjs"
        );

        loginSignerR121=
            await createOwnerAuthCloudflareSigner({

                secretHex:loginGatewaySecretR121
            });

        authRuntimeR121=
            createOwnerAuthProductionRuntime({

                enabled:true,

                pool,

                assertDatabaseIdentity:guard,

                gatewaySecretHex:
                    loginGatewaySecretR121,

                rateSecretHex:
                    loginRateSecretR121,

                recoveryEnabled:false,

                remoteLogoutRuntime:runtimeR109
            });

        assert.equal(authRuntimeR121.enabled,true);

        serverR109=httpR102.createServer(

            async(req,res)=>{

                try{

                    if(

                        !await authRuntimeR121.handle(req,res) &&
                        !await runtimeR109.handle(req,res)

                    ){

                        res.statusCode=404;

                        res.end("NOT_FOUND");
                    }

                }catch{

                    res.destroy();
                }
            }
        );

        await new Promise((resolve,reject)=>{

            serverR109.once("error",reject);

            serverR109.listen(

                0,

                "127.0.0.1",

                resolve
            );
        });

        baseR109=

            "http://127.0.0.1:"+

            serverR109.address().port;
    }



    // Separate HTTP event hub.
    // Original R100 internal stream tests remain intact.

    const httpHubR102=createSessionEventHub();

    const dedicatedR102=createDedicatedListenerR102({

        hub:httpHubR102,

        assertDatabaseIdentity:guard,

        async connect(){

            const client=new DedicatedPgClientR102({

                host:"127.0.0.1",

                port:55442,

                database:DB,

                user:"postgres",

                password:pool.options.password,

                ssl:false,

                connectionTimeoutMillis:5000,

                statement_timeout:5000,

                keepAlive:true
            });

            client.on("error",()=>{});

            try{

                await client.connect();

                return client;

            }catch(error){

                await client.end().catch(()=>{});

                throw error;
            }
        }
    });

    const supervisorR102=createSupervisorR102({

        listener:dedicatedR102,

        hub:httpHubR102
    });

    const httpServiceR102=
        createAuthenticatedSessionStream({

            hub:httpHubR102,

            authenticateSession:digest=>

                sessionAuthority
                    .lookupByTokenDigest(digest)
        });

    const httpRouteR102=createOwnerSessionEventHttp({

        enabled:true,

        streamService:httpServiceR102,

        async authenticateIngress(req){

            // LOCAL TEST HARNESS ONLY.
            // Actual production gateway signing
            // is intentionally not bypassed.

            return {

                verified:
                    req.socket.remoteAddress===
                    "127.0.0.1"
            };
        }
    });

    const httpServerR102=
        httpR102.createServer(async(req,res)=>{

            try{

                if(
                    !await httpRouteR102.handle(
                        req,res
                    )
                ){

                    res.statusCode=404;

                    res.end("NOT_FOUND");
                }

            }catch{

                res.destroy();
            }
        });

    let httpOldR102=null;
    let httpNewR102=null;
    let httpBaseR102=null;



    let streamAuthorityCalls=0;

    const streamService=
        createAuthenticatedSessionStream({

            hub:streamHub,

            async authenticateSession(digest){

                streamAuthorityCalls++;

                return sessionAuthority
                    .lookupByTokenDigest(digest);
            }
        });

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
            "PASS: Exact isolated database and fixture guards"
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

        // Real database lookup using the existing
        // eligible-session repository contract.

        const streamIdentity=

            await sessionAuthority
                .lookupByTokenDigest(tokenDigest);

        assert.equal(
            streamIdentity.active,
            true
        );

        assert.equal(
            streamIdentity.sessionId,
            firstSession
        );

        assert.equal(
            streamIdentity.ownerId,
            ownerId
        );

        assert.equal(
            streamIdentity.branchId,
            branchId
        );

        assert.equal(
            streamIdentity.businessId,
            businessId
        );

        const initialExpiry=

            streamIdentity.expiresAt;

        assert.equal(

            await supervisorR102.start(),

            true
        );

        await new Promise((resolve,reject)=>{

            const fail=error=>reject(error);

            httpServerR102.once("error",fail);

            httpServerR102.listen(

                0,

                "127.0.0.1",

                ()=>{

                    httpServerR102.removeListener(
                        "error",fail
                    );

                    resolve();
                }
            );
        });

        httpBaseR102=

            "http://127.0.0.1:"+

            httpServerR102.address().port;

        httpOldR102=await openHttpR102(

            httpBaseR102,

            login.sessionToken
        );

        assert.equal(httpOldR102.status,200);

        await waitR102(()=>

            httpOldR102.text.includes(
                "event: session-ready\n"
            )
        );

        assert.match(

            httpOldR102.headers["content-type"],

            /^text\/event-stream/
        );

        assert.equal(

            httpHubR102.status().subscribers,

            1
        );

        console.log(
            "PASS: Actual database-authenticated HTTP stream"
        );

        console.log(
            "PASS: Dedicated PostgreSQL listener connected"
        );



        const initialUpdate=await pool.query(`

            SELECT updated_at

            FROM public.paisarule_owner_sessions

            WHERE session_id=$1

        `,[firstSession]);

        const streamEvents=[];

        let streamClosed=false;

        const oldStream=

            await streamService.open({

                sessionToken:login.sessionToken,

                context,

                sink:{

                    send(event){

                        streamEvents.push(event);

                        return true;
                    },

                    close(){

                        streamClosed=true;
                    }
                }
            });

        assert.equal(

            oldStream.success,

            true,

            oldStream.status
        );

        assert.equal(
            streamAuthorityCalls,
            2
        );

        assert.equal(
            streamEvents[0].type,
            "SESSION_STREAM_READY"
        );

        const afterStream=

            await sessionAuthority
                .lookupByTokenDigest(tokenDigest);

        assert.equal(
            afterStream.expiresAt,
            initialExpiry
        );

        const afterUpdate=await pool.query(`

            SELECT updated_at

            FROM public.paisarule_owner_sessions

            WHERE session_id=$1

        `,[firstSession]);

        assert.equal(

            afterUpdate.rows[0].updated_at.getTime(),

            initialUpdate.rows[0].updated_at.getTime()
        );

        console.log(
            "PASS: Actual token-derived session identity"
        );

        console.log(
            "PASS: Authenticated old device stream opened"
        );

        console.log(
            "PASS: Stream authentication does not renew session"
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

        // Force failure specifically at the replacement INSERT.
        // Only the isolated test client's query is intercepted.
        // Real PostgreSQL revocation and consumption must rollback.

        let injectedFailure=false;

        const failingPool={

            async connect(){

                const real=await pool.connect();

                return {

                    async query(sql,params){

                        if(
                            typeof sql==="string" &&

                            sql.includes(
                                "INSERT INTO public.paisarule_owner_sessions"
                            )
                        ){

                            injectedFailure=true;

                            throw Error(
                                "R96_TEST_REPLACEMENT_INSERT_FAILURE"
                            );
                        }

                        return real.query(sql,params);
                    },

                    release(discard){

                        real.release(discard);
                    }
                };
            }
        };

        const failingAtomic=createRemoteLogoutAtomic({

            secretHex,

            pool:failingPool,

            assertDatabaseIdentity:guard,

            resolveLockedIdentity:
                resolver.resolveLockedIdentity,

            // Fault-injection test only.
            async admitVerification(){

                return true;
            }
        });

        const failed=await failingAtomic.verifyAndLogout(

            verifyInput,

            context
        );

        assert.equal(injectedFailure,true);

        assert.equal(failed.success,false);

        assert.equal(
            failed.status,
            "REMOTE_LOGOUT_UNCONFIRMED"
        );

        assert.equal(
            Object.hasOwn(failed,"sessionToken"),
            false
        );

        const rollbackState=await pool.query(`

            SELECT

                s.revoked_at IS NULL AS session_active,

                i.consumed_at IS NULL AS intent_unused,

                c.consumed_at IS NULL AS otp_unused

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

        assert.equal(rollbackState.rowCount,1);

        assert.equal(
            rollbackState.rows[0].session_active,
            true
        );

        assert.equal(
            rollbackState.rows[0].intent_unused,
            true
        );

        assert.equal(
            rollbackState.rows[0].otp_unused,
            true
        );

        console.log(
            "PASS: Replacement insertion failure rolled back all writes"
        );

        console.log(
            "PASS: Original session and OTP preserved after rollback"
        );

        await new Promise(
            resolve=>setTimeout(resolve,150)
        );

        assert.equal(
            httpOldR102.ended,
            false
        );

        assert.equal(
            httpOldR102.failed,
            false
        );

        assert.equal(

            httpOldR102.text.includes(
                "event: session-revoked\n"
            ),

            false
        );

        assert.equal(

            httpHubR102.status().subscribers,

            1
        );

        console.log(
            "PASS: Failed handoff preserves actual HTTP stream"
        );



        // Dedicated PostgreSQL notification listener.
        // Tests commit-aware delivery, not device UI delivery.

        const listener=await pool.connect();

        let notification;
        let notificationCount=0;

        const onNotification=message=>{

            if(
                message.channel===
                "paisarule_owner_session_revoked_v1"
            ){

                notificationCount++;
                streamHub.acceptNotification(message);

                notification=JSON.parse(
                    message.payload
                );
            }
        };

        listener.on("notification",onNotification);

        let result;
        let elapsed;

        try{

            await guard(listener);

            await listener.query(
                "LISTEN paisarule_owner_session_revoked_v1"
            );

            const start=performance.now();

            // Two simultaneous valid requests.
            // Only one must receive a replacement session.

            const results=await Promise.all([

                atomic.verifyAndLogout(
                    verifyInput,
                    context
                ),

                atomic.verifyAndLogout(
                    verifyInput,
                    context
                )
            ]);

            elapsed=Math.round(
                performance.now()-start
            );

            const successful=results.filter(
                r=>r.success===true
            );

            assert.equal(successful.length,1);

            result=successful[0];

            const denied=results.find(
                r=>r.success!==true
            );

            assert.ok(denied);

            assert.equal(
                Object.hasOwn(denied,"sessionToken"),
                false
            );

            const deadline=performance.now()+3000;

            while(
                !notification &&
                performance.now()<deadline
            ){

                await new Promise(
                    resolve=>setTimeout(resolve,25)
                );
            }

            assert.ok(
                notification,
                "Committed revocation notification missing"
            );

            assert.equal(
                notification.sessionId,
                firstSession
            );

            assert.equal(
                notification.reason,
                "VERIFIED_REMOTE_LOGOUT"
            );

            assert.deepEqual(
                Object.keys(notification).sort(),
                ["reason","sessionId"]
            );

            assert.equal(notificationCount,1);

            console.log(
                "PASS: Exactly one concurrent handoff succeeded"
            );

            console.log(
                "PASS: Committed PostgreSQL notification received"
            );

        }finally{

            listener.removeListener(
                "notification",
                onNotification
            );

            try{

                await listener.query("UNLISTEN *");

                listener.release();

            }catch{

                listener.release(true);
            }
        }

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
            "ATOMIC_HANDOFF_CONCURRENT_MS="+elapsed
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

        // No additional password login.
        // Replacement comes directly from verified OTP.

        const next=result;

        assert.equal(
            next.status,
            "OWNER_LOGGED_IN"
        );

        assert.equal(
            next.previousSessionRevoked,
            true
        );

        assert.equal(next.ownerId,ownerId);
        assert.equal(next.businessId,businessId);
        assert.equal(next.branchId,branchId);
        assert.equal(next.username,username);

        assert.match(
            next.sessionToken,
            /^[a-f0-9]{64}$/
        );

        assert.notEqual(
            next.sessionToken,
            login.sessionToken
        );

        const replacementDigest=createHash("sha256")
            .update(next.sessionToken,"utf8")
            .digest("hex");

        const replacementRow=await pool.query(`

            SELECT

                token_digest,

                revoked_at,

                expires_at-created_at=
                    interval '60 minutes'
                    AS lifetime_valid

            FROM public.paisarule_owner_sessions

            WHERE session_id=$1

              AND owner_id::text=$2

              AND branch_id::text=$3

        `,[

            next.sessionId,

            ownerId,

            branchId
        ]);

        assert.equal(replacementRow.rowCount,1);

        assert.equal(
            replacementRow.rows[0].token_digest,
            replacementDigest
        );

        assert.equal(
            replacementRow.rows[0].revoked_at,
            null
        );

        assert.equal(
            replacementRow.rows[0].lifetime_valid,
            true
        );

        const oldTokenState=await pool.query(`

            SELECT count(*)::int AS n

            FROM public.paisarule_owner_sessions

            WHERE token_digest=$1

              AND revoked_at IS NULL

              AND expires_at>clock_timestamp()

        `,[tokenDigest]);

        assert.equal(
            oldTokenState.rows[0].n,
            0
        );

        console.log(
            "PASS: Previous token fails active-session lookup"
        );

        assert.equal(
            streamEvents.at(-1).type,
            "SESSION_REVOKED"
        );

        assert.equal(streamClosed,true);

        assert.equal(
            streamHub.status().subscribers,
            0
        );

        const oldAuthority=
            await sessionAuthority
                .lookupByTokenDigest(tokenDigest);

        assert.equal(oldAuthority,null);

        const rejectedStream=
            await streamService.open({
                sessionToken:login.sessionToken,
                context,
                sink:{
                    send(){
                        assert.fail(
                            "Revoked token received event"
                        );
                    },
                    close(){}
                }
            });

        assert.equal(
            rejectedStream.success,
            false
        );

        assert.equal(
            rejectedStream.status,
            "OWNER_SESSION_INVALID"
        );

        const replacementAuthority=
            await sessionAuthority
                .lookupByTokenDigest(
                    replacementDigest
                );

        assert.equal(
            replacementAuthority.sessionId,
            next.sessionId
        );

        const newEvents=[];

        const newStream=
            await streamService.open({
                sessionToken:next.sessionToken,
                context,
                sink:{
                    send(event){
                        newEvents.push(event);
                        return true;
                    },
                    close(){}
                }
            });

        try{

            assert.equal(
                newStream.success,
                true
            );

            assert.equal(
                newEvents[0].type,
                "SESSION_STREAM_READY"
            );

            assert.equal(
                streamHub.acceptNotification({
                    channel:CHANNEL,
                    payload:JSON.stringify({
                        sessionId:firstSession,
                        reason:"VERIFIED_REMOTE_LOGOUT"
                    })
                }),
                0
            );

            assert.equal(newEvents.length,1);

        }finally{

            newStream.close?.();
        }

        console.log(
            "PASS: Committed notification closed exact old stream"
        );

        console.log(
            "PASS: Revoked token cannot reconnect"
        );

        console.log(
            "PASS: Replacement session authenticated"
        );

        console.log(
            "PASS: Old notification cannot affect replacement stream"
        );

        await waitR102(()=>

            httpOldR102.ended===true ||

            httpOldR102.failed===true
        );

        assert.equal(
            httpOldR102.failed,
            false
        );

        assert.equal(
            httpOldR102.ended,
            true
        );

        assert.ok(

            httpOldR102.text.includes(
                "event: session-revoked\n"
            )
        );

        assert.ok(

            Number.isFinite(
                httpOldR102.eventAt
            )
        );

        assert.equal(

            httpOldR102.text.includes(
                login.sessionToken
            ),

            false
        );

        assert.equal(

            httpHubR102.status().subscribers,

            0
        );

        const deniedHttpR102=
            await openHttpR102(

                httpBaseR102,

                login.sessionToken
            );

        try{

            assert.equal(
                deniedHttpR102.status,
                401
            );

            await waitR102(
                ()=>deniedHttpR102.ended
            );

            assert.equal(

                deniedHttpR102.text.includes(
                    "event: session-ready"
                ),

                false
            );

        }finally{

            deniedHttpR102.close();
        }

        httpNewR102=await openHttpR102(

            httpBaseR102,

            next.sessionToken
        );

        assert.equal(
            httpNewR102.status,
            200
        );

        await waitR102(()=>

            httpNewR102.text.includes(
                "event: session-ready\n"
            )
        );

        assert.equal(

            httpHubR102.status().subscribers,

            1
        );

        // Repeat old notification using the
        // real isolated PostgreSQL connection.

        await guard(pool);

        await pool.query(

            "SELECT pg_notify($1,$2)",

            [

                CHANNEL,

                JSON.stringify({

                    sessionId:firstSession,

                    reason:"VERIFIED_REMOTE_LOGOUT"
                })
            ]
        );

        await new Promise(
            resolve=>setTimeout(resolve,150)
        );

        assert.equal(
            httpNewR102.ended,
            false
        );

        assert.equal(
            httpNewR102.failed,
            false
        );

        assert.equal(

            httpNewR102.text.includes(
                "event: session-revoked\n"
            ),

            false
        );

        httpNewR102.close();

        await waitR102(()=>

            httpHubR102.status().subscribers===0
        );

        console.log(
            "PASS: Actual PostgreSQL commit reached HTTP client"
        );

        console.log(
            "PASS: Actual revoked bearer rejected over HTTP"
        );

        console.log(
            "PASS: Actual replacement bearer authenticated"
        );

        console.log(
            "PASS: Duplicate old event preserves new HTTP stream"
        );

        console.log(
            "PASS: HTTP client disconnect releases subscriber"
        );

        console.log(
            "ACTUAL_DATABASE_TO_HTTP_SSE=PASS"
        );



        console.log(
            "PASS: Replacement token and 60-minute lifetime verified"
        );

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
            "PASS: New session issued without repeated password"
        );

        console.log(
            "PASS: Exactly one active owner session"
        );


        // R102 already validated the first handoff.
        // Now use the replacement token as the old
        // device for an independent R108 handoff.

        await startRuntimeR109();

        streamR109=await signedRequestR109(

            baseR109,

            signerR109,

            EVENTS_R109,

            null,

            next.sessionToken
        );

        assert.equal(streamR109.status,200);

        await waitR102(()=>

            streamR109.text.includes(
                "event: session-ready\n"
            )
        );

        console.log(

            "PASS: Actual signed runtime SSE authenticated"
        );

        const unauthorizedR121=await signedLoginR121(

            baseR109,

            loginSignerR121,

            {username,password},

            {invalidSignature:true}
        );

        assert.equal(
            unauthorizedR121.status,
            403
        );

        assert.equal(
            Object.hasOwn(
                unauthorizedR121.body,
                "recoveryToken"
            ),
            false
        );

        console.log(
            "PASS: Invalid signed Login rejected"
        );

        const wrongPasswordR121=
            await signedLoginR121(

                baseR109,

                loginSignerR121,

                {
                    username,
                    password:password+"Wrong"
                }
            );

        assert.equal(
            wrongPasswordR121.status,
            401
        );

        assert.equal(
            Object.hasOwn(
                wrongPasswordR121.body,
                "recoveryToken"
            ),
            false
        );

        console.log(
            "PASS: Signed incorrect password rejected"
        );

        const extraEmailR121=
            await signedLoginR121(

                baseR109,

                loginSignerR121,

                {

                    username,

                    password,

                    email:"untrusted@example.invalid"
                }
            );

        assert.equal(
            extraEmailR121.status,
            400
        );

        assert.equal(
            Object.hasOwn(
                extraEmailR121.body,
                "recoveryToken"
            ),
            false
        );

        console.log(
            "PASS: Caller supplied recipient rejected"
        );

        const loginConflictR121=
            await signedLoginR121(

                baseR109,

                loginSignerR121,

                {username,password}
            );

        console.log(
            "R121_SIGNED_LOGIN_HTTP_STATUS="+
            loginConflictR121.status
        );

        assert.equal(
            loginConflictR121.status,
            409
        );

        assert.equal(
            loginConflictR121.headers["cache-control"],
            "no-store"
        );

        const conflictR109=loginConflictR121.body;

        const localPart=email.split("@")[0];

        const expectedMask=
            localPart.slice(0,3)+
            "xxx"+
            localPart.slice(-3)+
            "@gmail.com";

        assert.equal(
            conflictR109.maskedEmail===expectedMask,
            true
        );

        assert.equal(
            JSON.stringify(conflictR109).includes(email),
            false
        );

        for(const key of [
            "email",
            "password",
            "passwordHash",
            "sessionToken",
            "oldSessionToken"
        ]){

            assert.equal(
                Object.hasOwn(conflictR109,key),
                false
            );
        }

        assert.equal(
            streamR109.ended,
            false
        );

        console.log(
            "PASS: Actual signed Login conflict"
        );

        console.log(
            "PASS: Actual registered Gmail masking"
        );

        console.log(
            "PASS: Full registered Gmail not exposed"
        );

        console.log(
            "PASS: Login conflict preserves old session"
        );


        assert.equal(

            conflictR109.status,

            "ALREADY_LOGGED_IN"
        );

        assert.equal(

            conflictR109.recoveryAvailable,

            true
        );

        console.log(

            "PASS: Runtime login conflict resolved"
        );

        const payloadR109={

            intentId:conflictR109.intentId,

            recoveryToken:

                conflictR109.recoveryToken
        };

        let sentR109=await signedRequestR109(

            baseR109,

            signerR109,

            SEND_R109,

            payloadR109
        );

        function reportSendR109(result){

            const status=result.body?.status;

            console.log(

                "R109A_SEND_HTTP_STATUS="+

                result.status
            );

            console.log(

                "R109A_SEND_SERVICE_STATUS="+

                (

                    typeof status==="string" &&

                    /^[A-Z_]{1,80}$/.test(status)

                        ?status

                        :"UNKNOWN"
                )
            );
        }

        reportSendR109(sentR109);

        if(

            sentR109.status===429 &&

            sentR109.body?.status===

                "OTP_RESEND_COOLDOWN"

        ){

            assert.equal(

                mailR109.length,

                0
            );

            assert.equal(

                streamR109.ended,

                false
            );

            console.log(

                "PASS: Owner-wide OTP cooldown enforced"
            );

            console.log(

                "PASS: Cooldown rejection preserves active session"
            );

            // Allow the actual sixty-second security
            // cooldown to expire. Do not modify any
            // database timestamps or security settings.

            streamR109.close();

            await waitR102(()=>

                runtimeR109.status().subscribers===0
            );

            console.log(

                "TEST_COOLDOWN_WAIT_SECONDS=61"
            );

            await new Promise(

                resolve=>setTimeout(resolve,61000)
            );

            // Establish a fresh authenticated stream
            // before submitting the next OTP request.

            streamR109=await signedRequestR109(

                baseR109,

                signerR109,

                EVENTS_R109,

                null,

                next.sessionToken
            );

            assert.equal(

                streamR109.status,

                200
            );

            await waitR102(()=>

                streamR109.text.includes(

                    "event: session-ready\n"
                )
            );

            assert.equal(

                mailR109.length,

                0
            );

            sentR109=await signedRequestR109(

                baseR109,

                signerR109,

                SEND_R109,

                payloadR109
            );

            reportSendR109(sentR109);

            if(sentR109.status===200){

                console.log(

                    "PASS: OTP send accepted after real cooldown"
                );
            }

        }

        assert.equal(

            sentR109.status,

            200,

            sentR109.body?.status
        );

        assert.equal(

            sentR109.body.status,

            "OTP_SENT"
        );

        assert.equal(mailR109.length,1);

        assert.equal(
            mailR109[0].recipient.email===email,
            true
        );

        console.log(
            "PASS: OTP recipient exactly matches verified registration"
        );

        assert.equal(

            mailR109[0].recipient.verified,

            true
        );

        assert.equal(

            Object.hasOwn(sentR109.body,"code"),

            false
        );

        assert.equal(

            Object.hasOwn(sentR109.body,"email"),

            false
        );

        console.log(

            "PASS: Signed OTP sent to verified synthetic recipient"
        );

        const correctCodeR109=

            mailR109[0].code;

        assert.match(

            correctCodeR109,

            /^[0-9]{6}$/
        );

        const wrongCodeR109=

            correctCodeR109==="000000"

                ?"111111"

                :"000000";

        const verifyPayloadR109={

            ...payloadR109,

            challengeId:

                sentR109.body.challengeId,

            code:wrongCodeR109
        };

        const wrongR109=

            await signedRequestR109(

                baseR109,

                signerR109,

                VERIFY_R109,

                verifyPayloadR109
            );

        assert.equal(

            wrongR109.status,

            409
        );

        assert.equal(

            wrongR109.body.status,

            "OTP_INVALID"
        );

        assert.equal(

            Object.hasOwn(

                wrongR109.body,

                "sessionToken"
            ),

            false
        );

        assert.equal(

            streamR109.ended,

            false
        );

        console.log(

            "PASS: Signed incorrect OTP preserves old session"
        );

        const correctPayloadR109={

            ...verifyPayloadR109,

            code:correctCodeR109
        };

        const handoffStartedR109=

            performance.now();

        const resultsR109=await Promise.all([

            signedRequestR109(

                baseR109,

                signerR109,

                VERIFY_R109,

                correctPayloadR109
            ),

            signedRequestR109(

                baseR109,

                signerR109,

                VERIFY_R109,

                correctPayloadR109
            )
        ]);

        const winnersR109=

            resultsR109.filter(

                r=>r.status===200 &&

                    r.body?.success===true
            );

        assert.equal(winnersR109.length,1);

        const replacementR109=

            winnersR109[0].body;

        assert.equal(

            replacementR109.status,

            "OWNER_LOGGED_IN"
        );

        assert.equal(

            replacementR109.previousSessionRevoked,

            true
        );

        assert.equal(

            replacementR109.ownerId,

            ownerId
        );

        assert.equal(

            replacementR109.branchId,

            branchId
        );

        assert.equal(

            replacementR109.businessId,

            businessId
        );

        assert.notEqual(

            replacementR109.sessionToken,

            next.sessionToken
        );

        await waitR102(()=>

            streamR109.ended ||

            streamR109.failed
        );

        assert.equal(

            streamR109.failed,

            false
        );

        assert.ok(

            streamR109.text.includes(

                "event: session-revoked\n"
            )
        );

        console.log(

            "SIGNED_VERIFY_TO_HTTP_EVENT_MS="+

            Math.round(

                streamR109.eventAt-

                handoffStartedR109
            )
        );

        console.log(

            "PASS: Exactly one signed handoff succeeded"
        );

        console.log(

            "PASS: Actual committed logout reached old signed stream"
        );

        const revokedR109=

            await signedRequestR109(

                baseR109,

                signerR109,

                EVENTS_R109,

                null,

                next.sessionToken
            );

        try{

            assert.equal(revokedR109.status,401);

        }finally{

            revokedR109.close();
        }

        newStreamR109=

            await signedRequestR109(

                baseR109,

                signerR109,

                EVENTS_R109,

                null,

                replacementR109.sessionToken
            );

        assert.equal(newStreamR109.status,200);

        await waitR102(()=>

            newStreamR109.text.includes(

                "event: session-ready\n"
            )
        );

        console.log(

            "PASS: Revoked token denied by signed runtime"
        );

        console.log(

            "PASS: Replacement session authenticated without password"
        );

        const activeR109=await pool.query(`

            SELECT count(*)::int AS total

            FROM public.paisarule_owner_sessions

            WHERE owner_id=$1

              AND revoked_at IS NULL

              AND expires_at>clock_timestamp()

        `,[ownerId]);

        assert.equal(

            activeR109.rows[0].total,

            1
        );

        console.log(

            "PASS: Exactly one active owner session"
        );

        newStreamR109.close();

        await waitR102(()=>

            runtimeR109.status().subscribers===0
        );

        console.log(

            "PASS: Signed HTTP subscriber cleanup"
        );

        console.log(

            "ACTUAL_SIGNED_LOGIN_AND_HANDOFF=PASS"
        );

        console.log(
            "ACTUAL_FULL_HTTP_HANDOFF_FLOW=PASS"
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
                    "PASS: Required non-security tables empty after cleanup"
                );

                console.log(
                    "R94_SYNTHETIC_CLEANUP=PASS"
                );
            }

        }finally{

            streamHub.invalidate();

            streamR109?.close();

            newStreamR109?.close();

            try{

                if(runtimeR109){

                    await runtimeR109.stop();
                }

            }finally{

                if(serverR109){

                    serverR109.closeAllConnections();

                    if(serverR109.listening){

                        await new Promise(resolve=>

                            serverR109.close(resolve)
                        );
                    }
                }

                mailR109.length=0;
            }



            httpOldR102?.close();

            httpNewR102?.close();

            try{

                await supervisorR102.stop();

            }finally{

                httpServerR102.closeAllConnections();

                if(httpServerR102.listening){

                    await new Promise(resolve=>

                        httpServerR102.close(resolve)
                    );
                }
            }



            messages.length=0;

            await pool.end();
        }
    }
}

main().catch(error=>{

    console.log("R121_ACTUAL_RUNTIME_FLOW=FAIL");

    console.log(
        "ERROR_CODE="+(error.code || "TEST_FAILED")
    );

    // Avoid dumping query parameters,
    // password hashes or recovery tokens.

    console.log(
        "ERROR_TYPE="+error.name
    );

    if(error.name==="AssertionError"){

        for(const key of ["expected","actual"]){

            const value=error[key];

            if(

                typeof value==="number" ||

                typeof value==="boolean"

            ){

                console.log(

                    "ASSERT_"+key.toUpperCase()+

                    "="+String(value)
                );

            }else if(

                typeof value==="string" &&

                /^[A-Z_]{1,80}$/.test(value)

            ){

                console.log(

                    "ASSERT_"+key.toUpperCase()+

                    "="+value
                );
            }
        }
    }


    if(error.name==="AssertionError"){

        console.log(
            "ASSERTION_LINE="+

            String(error.stack || "")
                .split("\n")
                .find(line=>
                    line.includes(
                        "remoteLogoutActualRuntime.R121.cjs:"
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