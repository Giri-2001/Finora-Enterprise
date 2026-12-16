"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");

const {
    createRemoteLogoutAtomic
} = require("./remoteLogoutAtomic.R79.js");

const {
    createRemoteLogoutOtp
} = require("../paisaruleRemoteLogoutOtp.R74.js");

function fixture(options={}) {

    const secretHex = "a".repeat(64);

    const identity = {

        verified:true,

        ownerId:randomUUID(),
        businessId:randomUUID(),
        branchId:randomUUID(),
        sessionId:randomUUID(),

        email:"owner@gmail.com",

        recipientDigest:"b".repeat(64),
        credentialBindingDigest:"c".repeat(64)
    };

    const now=1800000000000;

    const issued =
        createRemoteLogoutOtp({secretHex})
            .create({identity,now});

    const r=issued.record;

    const input={

        intentId:randomUUID(),
        intentDigest:"d".repeat(64),
        challengeId:r.challengeId,
        code:issued.code
    };

    const queries=[];

    const client={

        async query(sql,params) {

            const q=sql.trim();

            queries.push(q);

            if (q.startsWith("SELECT")) {

                if (
                    q.includes(
                        "FROM public.paisarule_remote_logout_intents"
                    )
                ) {

                    return {
                        rowCount:1,
                        rows:[{
                            intent_id:input.intentId,
                            intent_digest:input.intentDigest,
                            owner_id:identity.ownerId,
                            business_id:identity.businessId,
                            branch_id:identity.branchId,
                            target_session_id:identity.sessionId,
                            recipient_digest:identity.recipientDigest,

                            credential_binding_digest:
                                options.wrongCredential
                                    ? "e".repeat(64)
                                    : identity.credentialBindingDigest
                        }]
                    };
                }

                if (
                    q.includes(
                        "FROM public.paisarule_owner_sessions"
                    )
                ) {

                    return {
                        rowCount:options.missingSession ? 0 : 1,
                        rows:[{
                            session_id:identity.sessionId
                        }]
                    };
                }

                if (
                    q.includes(
                        "FROM public.paisarule_remote_logout_challenges"
                    )
                ) {

                    return {
                        rowCount:1,
                        rows:[{
                            challenge_id:r.challengeId,
                            owner_id:r.ownerId,
                            business_id:r.businessId,
                            branch_id:r.branchId,
                            target_session_id:r.sessionId,
                            recipient_digest:identity.recipientDigest,
                            otp_digest:r.codeDigest,
                            otp_salt:r.salt,

                            failed_attempts:options.attempts || 0,

                            delivery_status:
                                options.undelivered
                                    ? "PENDING"
                                    : "SENT",

                            consumed:!!options.consumed,
                            revoked:false,

                            issued_ms:String(r.issuedAt),
                            expires_ms:String(r.expiresAt),
                            resend_ms:String(r.resendAfter)
                        }]
                    };
                }

                return {
                    rowCount:1,
                    rows:[{
                        now_ms:String(
                            now+(options.elapsed || 0)
                        )
                    }]
                };
            }

            if (
                options.failConsumption &&
                q.includes("SET consumed_at=")
            ) {
                return {rowCount:0};
            }

            if (
                options.failIntent &&
                q.startsWith(
                    "UPDATE public.paisarule_remote_logout_intents"
                )
            ) {
                return {rowCount:0};
            }

            return {rowCount:1,rows:[]};
        },

        release() {}
    };

    const service=createRemoteLogoutAtomic({

        secretHex,

        pool:{
            async connect(){
                return client;
            }
        },

        async assertDatabaseIdentity(){},

        async resolveLockedIdentity(){
            return options.invalidIdentity
                ? null
                : identity;
        },

        async admitVerification(){
            return !options.rateLimited;
        }
    });

    return {
        service,
        input,
        queries
    };
}

function writes(f){

    return f.queries.filter(
        q=>q.startsWith("UPDATE ")
    );
}

test("Valid OTP commits three scoped operations",async()=>{

    const f=fixture();

    const result=await f.service.verifyAndLogout(f.input);

    assert.equal(result.success,true);
    assert.equal(writes(f).length,3);
    assert.equal(f.queries.at(-1),"COMMIT");
});

test("Invalid OTP commits only attempt counter",async()=>{

    const f=fixture();

    f.input.code=
        f.input.code==="000000"
            ? "111111"
            : "000000";

    const result=await f.service.verifyAndLogout(f.input);

    assert.equal(result.status,"OTP_INVALID");
    assert.equal(writes(f).length,1);
    assert.match(writes(f)[0],/failed_attempts/);
    assert.equal(f.queries.at(-1),"COMMIT");
});

test("Fifth incorrect OTP is persisted",async()=>{

    const f=fixture({attempts:4});

    f.input.code=
        f.input.code==="000000"
            ? "111111"
            : "000000";

    const result=await f.service.verifyAndLogout(f.input);

    assert.equal(result.status,"OTP_LOCKED");
    assert.equal(writes(f).length,1);
    assert.equal(f.queries.at(-1),"COMMIT");
});

for(const [name,options] of [

    ["Expired OTP",{elapsed:300000}],
    ["Consumed OTP",{consumed:true}],
    ["Undelivered OTP",{undelivered:true}],
    ["Locked OTP",{attempts:5}],
    ["Wrong credential binding",{wrongCredential:true}],
    ["Invalid identity",{invalidIdentity:true}],
    ["Missing target session",{missingSession:true}],
    ["Rate limited request",{rateLimited:true}]

]) {

    test(name+" never revokes session",async()=>{

        const f=fixture(options);

        const result=await f.service.verifyAndLogout(f.input);

        assert.equal(result.success,false);
        assert.equal(writes(f).length,0);
    });
}

for(const option of [
    "failConsumption",
    "failIntent"
]) {

    test(option+" rolls back transaction",async()=>{

        const f=fixture({[option]:true});

        const result=await f.service.verifyAndLogout(f.input);

        assert.equal(
            result.status,
            "REMOTE_LOGOUT_UNCONFIRMED"
        );

        assert.equal(f.queries.at(-1),"ROLLBACK");

        assert.equal(
            f.queries.includes("COMMIT"),
            false
        );
    });
}

test("Missing trusted dependencies rejected",()=>{

    assert.throws(
        ()=>createRemoteLogoutAtomic(),
        /DEPENDENCIES_REQUIRED/
    );
});