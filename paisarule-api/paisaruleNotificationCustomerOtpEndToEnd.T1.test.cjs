"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const http=require("node:http");

const {
    createOwnerNotificationHttp,
    createNotificationGatewayVerifier
}=require("./paisaruleNotificationOwnerHttp.T7.cjs");

const {
    createRepository
}=require("./paisaruleNotificationCustomerOtpRepository.T1.cjs");

const {
    createOtpMail
}=require("./paisaruleNotificationCustomerOtpHttpFlow.T1.cjs");

const {
    createCustomerProductionAuthority
}=require("./paisaruleCustomerProductionAuthority.D521.js");

const {
    assertDatabaseIdentity
}=require("./ownerProductionReviewRuntime.D521.js");

const ownerId="10000000-0000-4000-8000-000000000001";
const businessId="10000000-0000-4000-8000-000000000002";
const branchId="10000000-0000-4000-8000-000000000003";

const customerId="PAISA-CUS-999999";
const email="Customer@Example.invalid";

const route="/owner/notifications/customer";

const token=crypto.randomBytes(32).toString("hex");

const tokenDigest=crypto.createHash("sha256")
    .update(token)
    .digest("hex");

const secretHex=crypto.randomBytes(32).toString("hex");

const now=Date.now();

const session={
    owner_id:ownerId,
    business_id:businessId,
    branch_id:branchId,
    owner_name:"Fixture Owner",
    business_name:"Fixture Business",
    revoked_at:null,
    expires_at:new Date(now+3600000),
    database_now:new Date(now),
    login_at:new Date(now-60000)
};

const data={
    state:null,
    preference:null,
    consentEvents:[],
    preferenceEvents:[],
    welcomeEvents:[],
    mailCount:0,
    lastCode:null,
    clock:now,
    openTransactions:0,
    revoked:false
};

const profile={
    identity:{
        customerId,
        businessId,
        branchId,
        isActive:true,
        isDeleted:false
    },

    basic:{
        email,
        fullName:"Fixture Customer",
        mobileNumber:""
    },

    internal:{
        isDeleted:false
    }
};

function one(row){
    return {rowCount:1,rows:[row]};
}

function empty(){
    return {rowCount:0,rows:[]};
}

function scoped(args){
    assert.deepEqual(
        args.slice(0,4),
        [ownerId,businessId,branchId,customerId]
    );
}

function clone(value){
    return structuredClone(value);
}

const pool={
    async connect(){

        let active=false;
        let snapshot=null;

        return {
            async query(sql,args=[]){

                const q=sql.replace(/\s+/g," ").trim();

                if(q==="BEGIN"){
                    active=true;
                    data.openTransactions++;

                    snapshot={
                        state:clone(data.state),
                        preference:clone(data.preference),
                        consentEvents:clone(data.consentEvents),
                        preferenceEvents:clone(data.preferenceEvents),
                        welcomeEvents:clone(data.welcomeEvents)
                    };

                    return empty();
                }

                if(q==="COMMIT" || q==="ROLLBACK"){

                    if(q==="ROLLBACK" && snapshot){
                        Object.assign(data,snapshot);
                    }

                    if(active){
                        active=false;
                        data.openTransactions--;
                    }

                    return empty();
                }

                if(q.startsWith("SET LOCAL") ||
                   q.startsWith("SELECT set_config(")){
                    return empty();
                }

                if(q.includes("current_database() AS db")){
                    return one({
                        db:"railway",
                        role:"paisarule_api_login",
                        rolsuper:false,
                        rolbypassrls:false
                    });
                }

                if(q.includes("AS runtime_inherited")){
                    return one({
                        role:"paisarule_api_login",
                        runtime_inherited:true,
                        rolsuper:false,
                        rolbypassrls:false,
                        owner_id:ownerId,
                        business_id:businessId,
                        branch_id:branchId
                    });
                }

                if(
                    q.includes("current_setting(") &&
                    q.includes("FROM pg_roles")
                ){
                    return one({
                        rolsuper:false,
                        rolbypassrls:false,
                        owner_id:ownerId,
                        business_id:businessId,
                        branch_id:branchId
                    });
                }

                if(
                    q.includes("FOR UPDATE OF c,a,p,u,b,br")
                ){
                    return one({
                        owner_id:ownerId,
                        branch_id:branchId
                    });
                }

                if(
                    q.includes("FROM public.paisarule_owner_sessions") &&
                    q.includes("FOR UPDATE")
                ){
                    return data.revoked ||
                        args[0]!==tokenDigest
                        ? empty()
                        : one({
                            owner_id:ownerId,
                            branch_id:branchId
                        });
                }

                if(
                    q.includes("FROM public.paisarule_owner_sessions s")
                ){
                    return data.revoked ||
                        args[0]!==tokenDigest
                        ? empty()
                        : one(session);
                }

                if(q.includes("FROM public.paisarule_customers")){
                    scoped(args);

                    return one({
                        customer_id:customerId,
                        profile
                    });
                }

                if(q.startsWith("SELECT floor(")){
                    return one({
                        now_ms:String(data.clock)
                    });
                }

                if(q.startsWith(
                    "INSERT INTO public.paisarule_customer_notification_otp_t1"
                )){
                    scoped(args);
                    return {rowCount:1,rows:[]};
                }

                if(q.startsWith(
                    "SELECT state FROM public.paisarule_customer_notification_otp_t1"
                )){
                    scoped(args);
                    return one({state:data.state});
                }

                if(q.startsWith(
                    "UPDATE public.paisarule_customer_notification_otp_t1"
                )){
                    scoped(args);
                    data.state=JSON.parse(args[4]);

                    return {rowCount:1,rows:[]};
                }

                if(
                    q.startsWith("SELECT enabled,verified_email,") ||
                    q.startsWith(
                        "SELECT * FROM public.paisarule_notification_preferences"
                    )
                ){
                    scoped(args);

                    return data.preference
                        ? one(data.preference)
                        : empty();
                }

                if(q.startsWith(
                    "INSERT INTO public.paisarule_notification_preferences"
                )){
                    scoped(args);

                    data.preference??={
                        enabled:false,
                        verified_email:null,
                        consent_at:null,
                        email_verified_at:null,
                        first_enabled_at:null,
                        last_enabled_at:null,
                        last_disabled_at:null,
                        revision:0
                    };

                    return {rowCount:1,rows:[]};
                }

                if(q.startsWith(
                    "UPDATE public.paisarule_notification_preferences SET verified_email"
                )){
                    scoped(args);

                    assert.equal(data.preference.enabled,false);

                    data.preference.verified_email=args[4];
                    data.preference.consent_at=new Date(args[5]);
                    data.preference.email_verified_at=new Date(args[5]);
                    data.preference.revision++;

                    return one({
                        enabled:false,
                        revision:data.preference.revision
                    });
                }

                if(q.startsWith(
                    "UPDATE public.paisarule_notification_preferences SET enabled="
                )){
                    scoped(args);

                    data.preference.enabled=args[4];
                    data.preference.revision++;

                    if(args[4]){
                        data.preference.first_enabled_at??=new Date();
                        data.preference.last_enabled_at=new Date();
                    }else{
                        data.preference.last_disabled_at=new Date();
                    }

                    return one(data.preference);
                }

                if(q.startsWith(
                    "INSERT INTO public.paisarule_customer_notification_consent_t1"
                )){
                    scoped(args);
                    data.consentEvents.push(args);

                    return {rowCount:1,rows:[]};
                }

                if(q.startsWith(
                    "INSERT INTO public.paisarule_notification_preference_events"
                )){
                    scoped(args);
                    data.preferenceEvents.push(args[4]);

                    return {rowCount:1,rows:[]};
                }

                if(q.startsWith(
                    "INSERT INTO public.paisarule_notification_outbox"
                )){
                    scoped(args);

                    if(!data.welcomeEvents.length){
                        data.welcomeEvents.push("MEMBERSHIP_WELCOME");
                    }

                    return {rowCount:1,rows:[]};
                }

                if(q.startsWith(
                    "UPDATE public.paisarule_notification_outbox"
                )){
                    scoped(args);
                    return {rowCount:0,rows:[]};
                }

                throw Error("UNEXPECTED_FIXTURE_QUERY");
            },

            release(){
                assert.equal(active,false);
            }
        };
    }
};

const nonceSet=new Set();

const verifyGateway=createNotificationGatewayVerifier({
    secretHex,

    nonceAdmission:{
        async admit({nonceKey}){
            if(nonceSet.has(nonceKey)) return false;
            nonceSet.add(nonceKey);
            return true;
        }
    }
});

const otpRepository=createRepository({
    secret:crypto.randomBytes(32)
});

const otpMail=createOtpMail({
    apiKey:"re_"+"x".repeat(24),

    fetchImpl:async(url,options)=>{

        assert.equal(
            url,
            "https://api.resend.com/emails"
        );

        // Provider requests must occur outside DB transactions.
        assert.equal(data.openTransactions,0);

        const message=JSON.parse(options.body);

        assert.equal(
            message.from,
            "Paisarule <noreply@paisarule.com>"
        );

        assert.deepEqual(message.to,[email]);

        const code=message.text.match(
            /Your verification code:\s*(\d{6})/
        );

        assert.ok(code);

        data.lastCode=code[1];
        data.mailCount++;

        return {
            status:200,

            json:async()=>({
                id:"10000000-0000-4000-8000-000000000004"
            })
        };
    }
});

// Synthetic authority values exercise the original
// authorization checks without contacting Railway.

const authorizeWrite=createCustomerProductionAuthority({
    kind:"NOTIFICATION",

    env:{
        RAILWAY_PROJECT_ID:"f8882895-93dd-41c1-abda-e3a72b66ec75",
        RAILWAY_ENVIRONMENT_ID:"f321e654-92cc-437a-9781-241e4a994b45",
        RAILWAY_SERVICE_ID:"02f67f89-0d21-42aa-a24f-c54495ba32b2",
        PAISARULE_NOTIFICATION_RELEASE_APPROVED:"1",
        PAISARULE_CUSTOMER_WRITE_RELEASE_APPROVED:"1",
        PAISARULE_OWNER_AUTH_RELEASE_APPROVED:"1",
        PAISARULE_OWNER_HANDOVER_RELEASE_APPROVED:"1",
        PAISARULE_CLOUD_ADMIN_REVIEW_RELEASE_APPROVED:"1"
    }
});

const binding=createOwnerNotificationHttp({
    pool,
    assertDatabaseIdentity,
    verifyGateway,
    authorizeWrite,
    otpRepository,
    otpMail
});

const server=http.createServer((req,res)=>{
    binding.handle(req,res).catch(()=>{
        if(!res.headersSent){
            res.writeHead(500);
        }
        res.end();
    });
});

let gateway;
let localUrl;
let challengeId;

test.before(async()=>{

    await new Promise((resolve,reject)=>{
        server.once("error",reject);
        server.listen(0,"127.0.0.1",resolve);
    });

    localUrl=
        "http://127.0.0.1:"+
        server.address().port+
        route;

    const {createNotificationGateway}=await import(
        "../paisarule-registration-worker/paisaruleNotificationGateway.T7.mjs"
    );

    gateway=createNotificationGateway({
        fetchUpstream:async(url,init)=>{
            assert.equal(
                url,
                "https://api.paisarule.com"+route
            );

            return fetch(localUrl,init);
        }
    });
});

test.after(async()=>{
    await new Promise(resolve=>server.close(resolve));
});

async function browser(
    action,
    {
        sessionToken=token,
        cookie=true,
        origin="https://paisarule.com"
    }={}
){

    const sessionBinding=crypto.createHash("sha256")
        .update("PAISARULE_BROWSER_BINDING_V1:"+sessionToken)
        .digest("hex");

    const headers={
        "Content-Type":"application/json",
        "Origin":origin,
        "Sec-Fetch-Site":"same-origin",
        "X-Paisarule-Session-Binding":sessionBinding
    };

    if(cookie){
        headers.Cookie=
            "__Host-paisarule_owner="+sessionToken;
    }

    const response=await gateway(
        new Request(
            "https://paisarule.com"+route,
            {
                method:"POST",
                headers,
                body:JSON.stringify(action)
            }
        ),

        {
            PAISARULE_NOTIFICATION_RELEASE_APPROVED:"1",
            PAISARULE_NOTIFICATION_GATEWAY_SECRET:secretHex
        }
    );

    return {
        status:response.status,
        body:await response.json()
    };
}

const issue={
    action:"otpIssue",
    customerId,
    consentConfirmed:true
};

test("01 - direct unsigned HTTP request denied",async()=>{
    const response=await fetch(localUrl,{
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify(issue)
    });

    assert.equal(response.status,401);
    assert.equal(data.mailCount,0);
});

test("02 - missing Website session cookie denied",async()=>{
    const response=await browser(issue,{cookie:false});

    assert.equal(response.status,401);
    assert.equal(data.mailCount,0);
});

test("03 - cross origin request denied",async()=>{
    const response=await browser(issue,{
        origin:"https://example.invalid"
    });

    assert.equal(response.status,403);
    assert.equal(data.mailCount,0);
});

test("04 - invalid authenticated session denied",async()=>{
    const response=await browser(issue,{
        sessionToken:crypto.randomBytes(32).toString("hex")
    });

    assert.equal(response.status,401);
    assert.equal(data.mailCount,0);
});

test("05 - manual enable denied before verification",async()=>{
    const response=await browser({
        action:"toggle",
        customerId,
        enabled:true
    });

    assert.equal(response.status,409);
    assert.equal(data.welcomeEvents.length,0);
});

test("06 - actual signed issue and mock email delivery",async()=>{
    const response=await browser(issue);

    assert.equal(response.status,200);
    assert.equal(response.body.data.status,"DELIVERY_ACCEPTED");
    assert.equal(data.mailCount,1);
    assert.equal(data.state.status,"ACTIVE");

    challengeId=response.body.data.challengeId;

    assert.match(challengeId,/^[a-f0-9]{32}$/);

    assert.deepEqual(
        Object.keys(response.body.data).sort(),
        ["challengeId","expiresAt","status"]
    );
});

test("07 - resend cooldown enforced through HTTP",async()=>{
    const response=await browser(issue);

    assert.equal(response.status,200);
    assert.equal(response.body.data.status,"RESEND_COOLDOWN");
    assert.equal(data.mailCount,1);
});

test("08 - wrong OTP attempt committed",async()=>{
    const response=await browser({
        action:"otpVerify",
        customerId,
        challengeId,
        code:data.lastCode==="000000"
            ?"111111":"000000"
    });

    assert.equal(response.status,200);
    assert.equal(response.body.data.status,"OTP_INCORRECT");
    assert.equal(data.state.failedAttempts,1);
});

test("09 - correct OTP verifies consent without auto-enable",async()=>{
    const response=await browser({
        action:"otpVerify",
        customerId,
        challengeId,
        code:data.lastCode
    });

    assert.equal(response.status,200);

    assert.deepEqual(response.body.data,{
        status:"VERIFIED",
        customerId,
        enabled:false
    });

    assert.equal(data.preference.enabled,false);
    assert.equal(data.consentEvents.length,1);
    assert.equal(data.welcomeEvents.length,0);
});

test("10 - authenticated preference reflects verification",async()=>{
    const response=await browser({
        action:"preference",
        customerId
    });

    assert.equal(response.status,200);
    assert.equal(response.body.data.eligibleToEnable,true);
    assert.equal(response.body.data.verificationRequired,false);
    assert.equal(response.body.data.enabled,false);
});

test("11 - replay denied through signed HTTP",async()=>{
    const response=await browser({
        action:"otpVerify",
        customerId,
        challengeId,
        code:data.lastCode
    });

    assert.equal(response.status,200);
    assert.equal(response.body.data.status,"OTP_NOT_ACTIVE");
    assert.equal(data.consentEvents.length,1);
});

test("12 - manual enable creates original welcome event",async()=>{
    const response=await browser({
        action:"toggle",
        customerId,
        enabled:true
    });

    assert.equal(response.status,200);
    assert.equal(response.body.data.enabled,true);

    assert.deepEqual(
        data.welcomeEvents,
        ["MEMBERSHIP_WELCOME"]
    );
});

test("13 - repeated enable does not duplicate welcome",async()=>{
    const response=await browser({
        action:"toggle",
        customerId,
        enabled:true
    });

    assert.equal(response.status,200);
    assert.equal(response.body.data.changed,false);
    assert.equal(data.welcomeEvents.length,1);
});

test("14 - manual OFF remains available",async()=>{
    const response=await browser({
        action:"toggle",
        customerId,
        enabled:false
    });

    assert.equal(response.status,200);
    assert.equal(response.body.data.enabled,false);
});

test("15 - verified customer cannot request duplicate OTP",async()=>{
    const response=await browser(issue);

    assert.equal(response.status,200);
    assert.equal(response.body.data.status,"ALREADY_VERIFIED");
    assert.equal(data.mailCount,1);
});

test("16 - revoked session cannot access OTP operation",async()=>{

    data.revoked=true;

    try{
        const response=await browser(issue);

        assert.equal(response.status,401);
        assert.equal(data.mailCount,1);

    }finally{
        data.revoked=false;
    }
});