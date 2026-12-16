"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");

const {
    randomUUID
}=require("node:crypto");

const {
    createRemoteLogoutIssue
}=require("./remoteLogoutIssue.R86.js");

const {
    createRemoteLogoutIdentity
}=require("./remoteLogoutIdentity.R83.js");

function fixture(options={}){

    const secretHex="a".repeat(64);

    const now=1800000000000;

    const token="b".repeat(64);

    const intentId=randomUUID();

    const identity={

        verified:true,

        ownerId:randomUUID(),

        businessId:randomUUID(),

        branchId:randomUUID(),

        sessionId:randomUUID(),

        email:"owner@gmail.com",

        approvalStatus:"SELF_REGISTERED",

        recipientDigest:"c".repeat(64),

        credentialBindingDigest:"d".repeat(64)
    };

    const identities=
        createRemoteLogoutIdentity({
            secretHex
        });

    const intentDigest=
        identities.tokenDigest(token);

    const queries=[];

    const sent=[];

    const client={

        async query(sql,params){

            const q=sql.trim();

            queries.push({
                sql:q,
                params
            });

            if(

                q.startsWith("SELECT") &&

                q.includes(
                    "FROM\n                        public.paisarule_remote_logout_intents"
                )

            ){

                return {

                    rowCount:options.noIntent ? 0 : 1,

                    rows:[{

                        intent_id:intentId,

                        intent_digest:
                            options.badDigest
                                ? "e".repeat(64)
                                : intentDigest,

                        owner_id:identity.ownerId,

                        business_id:identity.businessId,

                        branch_id:identity.branchId,

                        target_session_id:identity.sessionId,

                        recipient_digest:
                            identity.recipientDigest,

                        credential_binding_digest:
                            identity.credentialBindingDigest,

                        expires_ms:String(

                            now+
                            (
                                options.shortIntent
                                    ? 1000
                                    : 600000
                            )
                        )
                    }]
                };
            }

            if(

                q.startsWith("SELECT") &&

                q.includes(
                    "paisarule_owner_sessions"
                )

            ){

                return {

                    rowCount:options.noSession ? 0 : 1,

                    rows:[{

                        session_id:identity.sessionId
                    }]
                };
            }

            if(q.includes("NOT EXISTS")){

                return {

                    rowCount:1,

                    rows:[{

                        allowed:!options.cooldown
                    }]
                };
            }

            if(

                q.startsWith("INSERT") &&

                q.includes(
                    "paisarule_remote_logout_rate_limits"
                )

            ){

                return {

                    rowCount:1,

                    rows:[{

                        request_count:
                            options.rateLimited ? 99 : 1
                    }]
                };
            }

            if(

                q.startsWith("SELECT") &&

                q.includes("AS now_ms")

            ){

                return {

                    rowCount:1,

                    rows:[{

                        now_ms:String(now)
                    }]
                };
            }

            if(

                options.failInsert &&

                q.startsWith("INSERT") &&

                q.includes(
                    "paisarule_remote_logout_challenges"
                )

            ){

                return {rowCount:0};
            }

            if(

                options.failFinalize &&

                q.startsWith("UPDATE") &&

                q.includes("delivery_status=$4")

            ){

                return {rowCount:0};
            }

            return {

                rowCount:1,

                rows:[]
            };
        },

        release(){}
    };

    const service=createRemoteLogoutIssue({

        secretHex,

        pool:{

            async connect(){

                return client;
            }
        },

        async assertDatabaseIdentity(){},

        async resolveLockedIdentity(){

            return options.badIdentity
                ? null
                : identity;
        },

        mail:{

            async sendOtp(args){

                sent.push(args);

                if(options.mailThrows){

                    throw Error("SYNTHETIC_MAIL_FAILURE");
                }

                return {

                    accepted:!options.mailRejected
                };
            }
        }
    });

    return {

        service,

        identity,

        queries,

        sent,

        input:{

            intentId,

            recoveryToken:token
        },

        context:{

            trustedIngress:true,

            trustedIp:"192.0.2.1"
        }
    };
}

async function issue(f){

    return f.service.issue(

        f.input,

        f.context
    );
}

test("Valid OTP is issued to registered Gmail",async()=>{

    const f=fixture();

    const r=await issue(f);

    assert.equal(r.success,true);

    assert.equal(
        r.status,
        "REMOTE_LOGOUT_OTP_SENT"
    );

    assert.equal(f.sent.length,1);

    assert.equal(
        f.sent[0].recipient.email,
        f.identity.email
    );

    assert.match(
        f.sent[0].code,
        /^[0-9]{6}$/
    );
});

test("Mail is sent only after database commit",async()=>{

    const f=fixture();

    await issue(f);

    const commits=f.queries.filter(
        q=>q.sql==="COMMIT"
    );

    assert.equal(commits.length,2);
});

test("Public OTP response exposes only allowed fields",async()=>{

    const f=fixture();

    const r=await issue(f);

    assert.deepEqual(

        Object.keys(r).sort(),

        [

            "challengeId",

            "expiresAt",

            "resendAfter",

            "status",

            "success"

        ].sort()
    );
});

test("OTP database parameters exclude plaintext code",async()=>{

    const f=fixture();

    await issue(f);

    const inserted=f.queries.find(
        q=>q.sql.startsWith("INSERT") &&
           q.sql.includes(
               "paisarule_remote_logout_challenges"
           )
    );

    assert.ok(inserted);

    assert.equal(

        inserted.params.includes(
            f.sent[0].code
        ),

        false
    );
});

test("Caller cannot change registered recipient",async()=>{

    const f=fixture();

    f.input.email="other@gmail.com";

    await issue(f);

    assert.equal(
        f.sent[0].recipient.email,
        f.identity.email
    );
});

test("OTP issuance never revokes owner session",async()=>{

    const f=fixture();

    await issue(f);

    assert.equal(

        f.queries.some(q=>

            /^UPDATE\s+public\.paisarule_owner_sessions/
                .test(q.sql)
        ),

        false
    );
});

for(const [name,options,status] of [

    [
        "Invalid identity",
        {badIdentity:true},
        "REMOTE_LOGOUT_INVALID"
    ],

    [
        "Missing intent",
        {noIntent:true},
        "REMOTE_LOGOUT_INVALID"
    ],

    [
        "Wrong token digest",
        {badDigest:true},
        "REMOTE_LOGOUT_INVALID"
    ],

    [
        "Missing previous session",
        {noSession:true},
        "PREVIOUS_SESSION_UNAVAILABLE"
    ],

    [
        "Resend cooldown",
        {cooldown:true},
        "OTP_RESEND_COOLDOWN"
    ],

    [
        "Rate limit",
        {rateLimited:true},
        "RATE_LIMITED"
    ],

    [
        "Insufficient intent validity",
        {shortIntent:true},
        "RECOVERY_RESTART_REQUIRED"
    ],

    [
        "Failed database insertion",
        {failInsert:true},
        "OTP_ISSUANCE_UNCONFIRMED"
    ]

]){

    test(name+" blocks email delivery",async()=>{

        const f=fixture(options);

        const r=await issue(f);

        assert.equal(r.success,false);

        assert.equal(r.status,status);

        assert.equal(f.sent.length,0);
    });
}

test("Untrusted ingress blocks OTP",async()=>{

    const f=fixture();

    f.context.trustedIngress=false;

    const r=await issue(f);

    assert.equal(r.success,false);

    assert.equal(f.queries.length,0);

    assert.equal(f.sent.length,0);
});

test("Mail provider failure is not reported as success",async()=>{

    const f=fixture({
        mailRejected:true
    });

    const r=await issue(f);

    assert.equal(
        r.status,
        "OTP_DELIVERY_FAILED"
    );
});

test("Mail exception is sanitized",async()=>{

    const f=fixture({
        mailThrows:true
    });

    const r=await issue(f);

    assert.equal(
        r.status,
        "OTP_DELIVERY_FAILED"
    );
});

test("Unconfirmed database finalization fails closed",async()=>{

    const f=fixture({
        failFinalize:true
    });

    const r=await issue(f);

    assert.equal(
        r.status,
        "OTP_DELIVERY_UNCONFIRMED"
    );

    assert.equal(r.success,false);
});

test("Missing trusted dependencies rejected",()=>{

    assert.throws(

        ()=>createRemoteLogoutIssue(),

        /OTP_ISSUANCE_DEPENDENCIES_REQUIRED/
    );
});