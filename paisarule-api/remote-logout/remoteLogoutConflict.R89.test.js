"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const {randomUUID}=require("node:crypto");

const {
    createRemoteLogoutConflict
}=require("./remoteLogoutConflict.R89.js");

function fixture(options={}){

    const owner={

        owner_id:randomUUID(),

        business_id:randomUUID(),

        branch_id:randomUUID(),

        username:"testowner",

        password_hash:"synthetic-hash"
    };

    const sessionId=randomUUID();

    const intentId=randomUUID();

    const calls=[];

    const email="testowner@gmail.com";

    const publicData={

        success:false,

        status:"ALREADY_LOGGED_IN",

        recoveryAvailable:true,

        maskedEmail:"t******@gmail.com",

        recoveryToken:"b".repeat(64),

        intentId
    };

    const client={

        async query(sql,params){

            calls.push({
                operation:"QUERY",
                sql,
                params
            });

            if(sql.includes(
                "paisarule_registration_applications"
            )){

                return {

                    rowCount:options.noAccount ? 0 : 1,

                    rows:[{

                        owner_id:owner.owner_id,

                        owner_email:email,

                        approval_status:
                            "SELF_REGISTERED"
                    }]
                };
            }

            return {

                rowCount:options.noSession ? 0 : 1,

                rows:[{

                    session_id:sessionId,

                    owner_id:owner.owner_id,

                    branch_id:owner.branch_id
                }]
            };
        }
    };

    const service=createRemoteLogoutConflict({

        secretHex:"a".repeat(64),

        lockedIdentity:{

            async lookupLocked(c,input){

                calls.push({

                    operation:"VERIFY_GMAIL",

                    email:input.email
                });

                if(options.noEvidence){

                    return null;
                }

                return {

                    ownerId:owner.owner_id,

                    businessId:owner.business_id,

                    branchId:owner.branch_id,

                    username:owner.username,

                    recipientEmail:
                        options.wrongEmail
                            ? "other@gmail.com"
                            : email,

                    approvalStatus:
                        "SELF_REGISTERED"
                };
            }
        },

        persistence:{

            async consumeLimits(){

                calls.push({
                    operation:"RATE_LIMIT"
                });

                return !options.rateLimited;
            },

            async persistIntent(){

                calls.push({
                    operation:"PERSIST_INTENT"
                });

                if(options.persistThrows){

                    throw Error(
                        "TEST_PERSISTENCE_FAILURE"
                    );
                }

                return {

                    status:options.persistFailed
                        ? "PREVIOUS_SESSION_UNAVAILABLE"
                        : "RECOVERY_INTENT_CREATED",

                    intentId
                };
            }
        },

        identities:{

            async createIntent(){

                calls.push({
                    operation:"CREATE_INTENT"
                });

                return {

                    identity:{
                        email
                    },

                    record:{

                        intentId,

                        targetSessionId:sessionId
                    },

                    publicData
                };
            }
        }
    });

    const input={

        client,

        owner,

        targetSessionId:sessionId,

        context:{

            trustedIngress:true,

            trustedIp:"192.0.2.89"
        }
    };

    return {

        service,

        input,

        calls,

        publicData
    };
}

test("Valid conflict returns persisted recovery details",async()=>{

    const f=fixture();

    const result=await f.service.prepare(f.input);

    assert.deepEqual(
        result,
        f.publicData
    );

    assert.equal(

        f.calls.at(-1).operation,

        "PERSIST_INTENT"
    );
});

test("Untrusted ingress cannot create recovery",async()=>{

    const f=fixture();

    f.input.context.trustedIngress=false;

    const result=await f.service.prepare(f.input);

    assert.equal(
        result.recoveryAvailable,
        false
    );

    assert.equal(f.calls.length,0);
});

test("Invalid IP rejected before database access",async()=>{

    const f=fixture();

    f.input.context.trustedIp="invalid";

    const result=await f.service.prepare(f.input);

    assert.equal(
        result.recoveryAvailable,
        false
    );

    assert.equal(f.calls.length,0);
});

for(const option of [

    "noAccount",

    "noEvidence",

    "wrongEmail",

    "noSession",

    "rateLimited"

]){

    test(option+" prevents intent persistence",async()=>{

        const f=fixture({
            [option]:true
        });

        const result=await f.service.prepare(f.input);

        assert.equal(
            result.recoveryAvailable,
            false
        );

        assert.equal(

            f.calls.some(c=>

                c.operation==="PERSIST_INTENT"
            ),

            false
        );
    });
}

test("Rate limit preserves ALREADY_LOGGED_IN status",async()=>{

    const f=fixture({
        rateLimited:true
    });

    const r=await f.service.prepare(f.input);

    assert.equal(
        r.status,
        "ALREADY_LOGGED_IN"
    );

    assert.equal(
        r.recoveryStatus,
        "RATE_LIMITED"
    );
});

test("Failed intent persistence cannot expose recovery token",async()=>{

    const f=fixture({
        persistFailed:true
    });

    const r=await f.service.prepare(f.input);

    assert.equal(
        r.recoveryAvailable,
        false
    );

    assert.equal(
        Object.hasOwn(r,"recoveryToken"),
        false
    );
});

test("Persistence exception requires caller rollback",async()=>{

    const f=fixture({
        persistThrows:true
    });

    await assert.rejects(

        f.service.prepare(f.input),

        /TEST_PERSISTENCE_FAILURE/
    );
});

test("Caller supplied email is ignored",async()=>{

    const f=fixture();

    f.input.email="other@gmail.com";

    await f.service.prepare(f.input);

    const evidence=f.calls.find(c=>

        c.operation==="VERIFY_GMAIL"
    );

    assert.equal(

        evidence.email,

        "testowner@gmail.com"
    );
});

test("Conflict handler does not revoke session",async()=>{

    const f=fixture();

    await f.service.prepare(f.input);

    const queries=f.calls.filter(c=>

        c.operation==="QUERY"
    );

    assert.equal(

        queries.every(q=>

            q.sql.trim().startsWith("SELECT")
        ),

        true
    );
});

test("New login repository remains opt-in",()=>{

    const {

        createOwnerLoginRepository

    }=require("../ownerLoginRepository.R89.js");

    const repo=createOwnerLoginRepository({

        async assertDatabaseIdentity(){}
    });

    assert.equal(

        typeof repo.login,

        "function"
    );
});

test("Invalid conflict handler configuration rejected",()=>{

    const {

        createOwnerLoginRepository

    }=require("../ownerLoginRepository.R89.js");

    assert.throws(

        ()=>createOwnerLoginRepository({

            async assertDatabaseIdentity(){},

            remoteLogoutConflict:{}
        }),

        /INVALID_REMOTE_LOGOUT_CONFIGURATION/
    );
});