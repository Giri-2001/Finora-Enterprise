"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const {
    randomUUID,
    createHash
}=require("node:crypto");

const {
    issueReplacementSession
}=require("./remoteLogoutHandoff.R95.js");

function fixture(options={}){

    const now=1800000000000;

    const identity={

        verified:true,

        ownerId:randomUUID(),

        businessId:randomUUID(),

        branchId:randomUUID(),

        sessionId:randomUUID()
    };

    const queries=[];

    const client={

        async query(sql,params){

            const q=sql.trim();

            queries.push({

                sql:q,

                params
            });

            if(q.includes("WITH db_clock")){

                if(options.insertThrows){

                    throw Error(
                        "SYNTHETIC_INSERT_FAILURE"
                    );
                }

                return {

                    rowCount:options.noInsert ? 0 : 1,

                    rows:[{

                        session_id:params[0],

                        created_at:new Date(now),

                        expires_at:new Date(

                            now+

                            (
                                options.badExpiry
                                    ? 1000
                                    : 3600000
                            )
                        )
                    }]
                };
            }

            if(q.includes(
                "paisarule_registration_application_profiles"
            )){

                return {

                    rowCount:options.noUsername ? 0 : 1,

                    rows:[{

                        username:"testowner"
                    }]
                };
            }

            if(q.includes(
                "revoked_at IS NOT NULL"
            )){

                return {

                    rowCount:options.noRevocation ? 0 : 1,

                    rows:[{

                        session_id:identity.sessionId,

                        revoked_at:new Date(now)
                    }]
                };
            }

            if(q.includes(
                "revoked_at IS NULL"
            )){

                return {

                    rowCount:
                        options.activeConflict ? 1 : 0,

                    rows:[]
                };
            }

            throw Error("UNEXPECTED_QUERY");
        }
    };

    return {

        identity,

        queries,

        client
    };
}

test("Replacement session returned with same owner scope",async()=>{

    const f=fixture();

    const r=await issueReplacementSession(

        f.client,

        f.identity
    );

    assert.equal(r.success,true);

    assert.equal(r.status,"OWNER_LOGGED_IN");

    assert.equal(r.ownerId,f.identity.ownerId);

    assert.equal(r.businessId,f.identity.businessId);

    assert.equal(r.branchId,f.identity.branchId);

    assert.equal(r.username,"testowner");

    assert.notEqual(r.sessionId,f.identity.sessionId);
});

test("Replacement token uses secure 256-bit format",async()=>{

    const f=fixture();

    const r=await issueReplacementSession(

        f.client,

        f.identity
    );

    assert.match(
        r.sessionToken,
        /^[a-f0-9]{64}$/
    );
});

test("Only token digest is passed to PostgreSQL",async()=>{

    const f=fixture();

    const r=await issueReplacementSession(

        f.client,

        f.identity
    );

    const inserted=f.queries.at(-1);

    const expected=createHash("sha256")

        .update(r.sessionToken,"utf8")

        .digest("hex");

    assert.equal(
        inserted.params[3],
        expected
    );

    assert.equal(

        inserted.params.includes(
            r.sessionToken
        ),

        false
    );
});

test("Existing sixty-minute lifetime preserved",async()=>{

    const f=fixture();

    const r=await issueReplacementSession(

        f.client,

        f.identity
    );

    assert.equal(

        new Date(r.expiresAt).getTime(),

        1800003600000
    );
});

test("Unverified identity cannot issue session",async()=>{

    const f=fixture();

    f.identity.verified=false;

    await assert.rejects(

        issueReplacementSession(

            f.client,

            f.identity
        ),

        /HANDOFF_IDENTITY_INVALID/
    );

    assert.equal(f.queries.length,0);
});

test("Malformed owner scope rejected",async()=>{

    const f=fixture();

    f.identity.ownerId="invalid";

    await assert.rejects(

        issueReplacementSession(

            f.client,

            f.identity
        ),

        /HANDOFF_IDENTITY_INVALID/
    );

    assert.equal(f.queries.length,0);
});

test("Old session must already be revoked",async()=>{

    const f=fixture({

        noRevocation:true
    });

    await assert.rejects(

        issueReplacementSession(

            f.client,

            f.identity
        ),

        /HANDOFF_REVOCATION_REQUIRED/
    );

    assert.equal(f.queries.length,1);
});

test("Another active session blocks handoff",async()=>{

    const f=fixture({

        activeConflict:true
    });

    await assert.rejects(

        issueReplacementSession(

            f.client,

            f.identity
        ),

        /HANDOFF_ACTIVE_SESSION_CONFLICT/
    );

    assert.equal(f.queries.length,2);
});

test("Missing authoritative username blocks handoff",async()=>{

    const f=fixture({

        noUsername:true
    });

    await assert.rejects(

        issueReplacementSession(

            f.client,

            f.identity
        ),

        /HANDOFF_USERNAME_INVALID/
    );
});

test("Failed session insert throws for transaction rollback",async()=>{

    const f=fixture({

        noInsert:true
    });

    await assert.rejects(

        issueReplacementSession(

            f.client,

            f.identity
        ),

        /HANDOFF_SESSION_INSERT_FAILED/
    );
});

test("Database insert error propagates to rollback owner",async()=>{

    const f=fixture({

        insertThrows:true
    });

    await assert.rejects(

        issueReplacementSession(

            f.client,

            f.identity
        ),

        /SYNTHETIC_INSERT_FAILURE/
    );
});

test("Invalid session expiry requires rollback",async()=>{

    const f=fixture({

        badExpiry:true
    });

    await assert.rejects(

        issueReplacementSession(

            f.client,

            f.identity
        ),

        /HANDOFF_SESSION_EXPIRY_INVALID/
    );
});

test("Helper never opens or commits independent transaction",async()=>{

    const f=fixture();

    await issueReplacementSession(

        f.client,

        f.identity
    );

    assert.equal(

        f.queries.some(q=>

            /^(BEGIN|COMMIT|ROLLBACK)\b/i
                .test(q.sql)
        ),

        false
    );
});

test("Old device metadata is not copied to replacement",async()=>{

    const f=fixture();

    f.identity.deviceName="Old Laptop";

    await issueReplacementSession(

        f.client,

        f.identity
    );

    const inserted=f.queries.at(-1);

    assert.equal(

        inserted.params.includes("Old Laptop"),

        false
    );
});