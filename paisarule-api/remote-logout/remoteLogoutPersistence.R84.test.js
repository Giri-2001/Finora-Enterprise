"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");

const {
    createRemoteLogoutPersistence
}=require("./remoteLogoutPersistence.R84.js");

function fixture(options={}) {

    const now=1800000000000;

    const record={

        intentId:randomUUID(),

        ownerId:randomUUID(),

        businessId:randomUUID(),

        branchId:randomUUID(),

        targetSessionId:randomUUID(),

        intentDigest:"a".repeat(64),

        recipientDigest:"b".repeat(64),

        credentialBindingDigest:"c".repeat(64),

        createdAt:now,

        expiresAt:now+600000
    };

    const queries=[];

    const client={

        async query(sql,params) {

            const q=sql.trim();

            queries.push({
                sql:q,
                params
            });

            if(q.startsWith("SELECT")) {

                return {

                    rowCount:
                        options.noSession ? 0 : 1,

                    rows:[{

                        session_id:
                            record.targetSessionId
                    }]
                };
            }

            if(
                q.includes(
                    "INSERT INTO"
                ) &&
                q.includes(
                    "paisarule_remote_logout_rate_limits"
                )
            ) {

                return {

                    rowCount:1,

                    rows:[{

                        request_count:
                            options.rateCount || 1
                    }]
                };
            }

            if(q.startsWith("INSERT INTO")) {

                return {

                    rowCount:
                        options.failInsert ? 0 : 1,

                    rows:[{

                        intent_id:record.intentId
                    }]
                };
            }

            return {
                rowCount:1,
                rows:[]
            };
        }
    };

    const service=createRemoteLogoutPersistence({

        secretHex:"d".repeat(64)
    });

    return {
        record,
        queries,
        client,
        service
    };
}

test("Recovery intent persisted",async()=>{

    const f=fixture();

    const result=await f.service.persistIntent(
        f.client,
        f.record
    );

    assert.equal(
        result.status,
        "RECOVERY_INTENT_CREATED"
    );
});

test("Existing session never revoked during intent creation",async()=>{

    const f=fixture();

    await f.service.persistIntent(
        f.client,
        f.record
    );

    assert.equal(

        f.queries.some(q=>
            /^UPDATE\s+public\.paisarule_owner_sessions/
                .test(q.sql)
        ),

        false
    );
});

test("Pending challenges and intents invalidated",async()=>{

    const f=fixture();

    await f.service.persistIntent(
        f.client,
        f.record
    );

    const updates=f.queries.filter(q=>
        q.sql.startsWith("UPDATE")
    );

    assert.equal(updates.length,2);

    for(const q of updates) {

        assert.match(q.sql,/consumed_at IS NULL/);

        assert.match(q.sql,/revoked_at IS NULL/);

        assert.equal(
            q.params[0],
            f.record.ownerId
        );
    }
});

test("Missing active session prevents writes",async()=>{

    const f=fixture({
        noSession:true
    });

    const result=await f.service.persistIntent(
        f.client,
        f.record
    );

    assert.equal(
        result.status,
        "PREVIOUS_SESSION_UNAVAILABLE"
    );

    assert.equal(f.queries.length,1);
});

test("Failed intent insertion throws for rollback",async()=>{

    const f=fixture({
        failInsert:true
    });

    await assert.rejects(

        f.service.persistIntent(
            f.client,
            f.record
        ),

        /RECOVERY_INTENT_INSERT_FAILED/
    );
});

test("Invalid recovery lifetime rejected",async()=>{

    const f=fixture();

    f.record.expiresAt+=1000;

    await assert.rejects(

        f.service.persistIntent(
            f.client,
            f.record
        ),

        /INVALID_RECOVERY_INTENT/
    );

    assert.equal(f.queries.length,0);
});

test("Malformed intent digest rejected",async()=>{

    const f=fixture();

    f.record.intentDigest="plaintext";

    await assert.rejects(

        f.service.persistIntent(
            f.client,
            f.record
        ),

        /INVALID_RECOVERY_INTENT/
    );
});

test("Rate limits checked for owner and IP",async()=>{

    const f=fixture();

    const allowed=await f.service.consumeLimits(

        f.client,

        {
            operation:"SEND",

            ownerId:f.record.ownerId,

            trustedIp:"192.0.2.1"
        }
    );

    assert.equal(allowed,true);

    assert.equal(f.queries.length,2);

    assert.equal(
        f.queries[0].params[1],
        "IP"
    );

    assert.equal(
        f.queries[1].params[1],
        "OWNER"
    );
});

test("Rate limit denies excess OTP sends",async()=>{

    const f=fixture({
        rateCount:4
    });

    const allowed=await f.service.consumeLimits(

        f.client,

        {
            operation:"SEND",

            ownerId:f.record.ownerId,

            trustedIp:"192.0.2.1"
        }
    );

    assert.equal(allowed,false);

    assert.equal(f.queries.length,2);
});

test("Rate storage excludes plaintext IP and owner scope",async()=>{

    const f=fixture();

    await f.service.consumeLimits(

        f.client,

        {
            operation:"VERIFY",

            ownerId:f.record.ownerId,

            trustedIp:"192.0.2.1"
        }
    );

    const json=JSON.stringify(f.queries);

    assert.equal(
        json.includes("192.0.2.1"),
        false
    );

    assert.equal(
        json.includes(f.record.ownerId),
        false
    );
});

test("Invalid trusted IP rejected",async()=>{

    const f=fixture();

    await assert.rejects(

        f.service.consumeLimits(

            f.client,

            {
                operation:"SEND",

                ownerId:f.record.ownerId,

                trustedIp:"invalid"
            }
        ),

        /INVALID_RATE_LIMIT_SCOPE/
    );
});

test("Unknown rate operation rejected",async()=>{

    const f=fixture();

    await assert.rejects(

        f.service.consumeLimits(

            f.client,

            {
                operation:"RESET",

                ownerId:f.record.ownerId,

                trustedIp:"192.0.2.1"
            }
        ),

        /INVALID_RATE_LIMIT_SCOPE/
    );
});

test("Missing secret rejected",()=>{

    assert.throws(

        ()=>createRemoteLogoutPersistence(),

        /REMOTE_LOGOUT_SECRET_REQUIRED/
    );
});