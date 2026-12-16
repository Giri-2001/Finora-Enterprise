"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const {randomBytes}=require("node:crypto");

const {

    SEND,

    VERIFY,

    EVENTS,

    HOST,

    ORIGIN,

    createRemoteLogoutGatewayCore

}=require("./remoteLogoutGatewayCore.R104.js");

async function fixture(){

    const secret=randomBytes(32);

    const {

        createRemoteLogoutGatewaySigner

    }=await import(
        "./remoteLogoutGatewaySigner.R104.mjs"
    );

    const used=new Set();

    let admissions=0;

    const core=createRemoteLogoutGatewayCore({

        secret,

        nonceAdmission:{

            async admit(input){

                admissions++;

                assert.equal(
                    input.maxClockSkewSeconds,
                    30
                );

                assert.equal(
                    input.ttlSeconds,
                    90
                );

                // Test-only in-memory nonce store.
                // Production must use PostgreSQL.

                const now=Math.floor(Date.now()/1000);

                if(

                    Math.abs(
                        now-input.signedTimestamp
                    )>30 ||

                    used.has(input.nonceKey)

                ){

                    return false;
                }

                used.add(input.nonceKey);

                return true;
            }
        }
    });

    const signer=
        await createRemoteLogoutGatewaySigner({

            secretHex:secret.toString("hex")
        });

    secret.fill(0);

    async function signed(path=SEND){

        const stream=path===EVENTS;

        const request=await signer.sign({

            path,

            verifiedClientIp:"192.0.2.104",

            body:stream

                ?new Uint8Array()

                :Buffer.from('{"test":true}'),

            authorization:stream

                ?"Bearer "+"a".repeat(64)

                :""
        });

        const h=request.headers;

        return {

            request,

            signature:
                h["x-paisarule-remote-auth-signature"],

            input:{

                method:request.method,

                path:request.path,

                host:HOST,

                origin:ORIGIN,

                contentType:
                    h["content-type"] || "",

                accept:h.accept,

                ip:h["x-paisarule-remote-auth-ip"],

                timestamp:
                    h["x-paisarule-remote-auth-time"],

                nonce:
                    h["x-paisarule-remote-auth-nonce"],

                body:Buffer.from(
                    request.body || []
                ),

                authorization:
                    h.authorization || ""
            }
        };
    }

    return {

        core,

        signer,

        signed,

        admissions:()=>admissions
    };
}

for(const route of [SEND,VERIFY,EVENTS]){

    test(
        "Worker signature matches server: "+route,
        async()=>{

            const f=await fixture();

            const r=await f.signed(route);

            const verified=await f.core.verify(

                r.input,

                r.signature
            );

            assert.equal(verified.verified,true);

            assert.equal(verified.path,route);

            assert.equal(

                verified.verifiedIp,

                "192.0.2.104"
            );

            assert.equal(f.admissions(),1);
        }
    );
}

test("Signed request replay rejected",async()=>{

    const f=await fixture();

    const r=await f.signed();

    assert.ok(

        await f.core.verify(
            r.input,r.signature
        )
    );

    assert.equal(

        await f.core.verify(
            r.input,r.signature
        ),

        null
    );
});

test("Concurrent replay admits exactly one request",async()=>{

    const f=await fixture();

    const r=await f.signed();

    const results=await Promise.all([

        f.core.verify(r.input,r.signature),

        f.core.verify(r.input,r.signature)
    ]);

    assert.equal(

        results.filter(Boolean).length,

        1
    );
});

test("Tampered JSON body denied",async()=>{

    const f=await fixture();

    const r=await f.signed();

    r.input.body=Buffer.from('{"test":false}');

    assert.equal(

        await f.core.verify(
            r.input,r.signature
        ),

        null
    );

    assert.equal(f.admissions(),0);
});

test("Bearer substitution denied",async()=>{

    const f=await fixture();

    const r=await f.signed(EVENTS);

    r.input.authorization=

        "Bearer "+"b".repeat(64);

    assert.equal(

        await f.core.verify(
            r.input,r.signature
        ),

        null
    );

    assert.equal(f.admissions(),0);
});

test("Different valid route cannot reuse signature",async()=>{

    const f=await fixture();

    const r=await f.signed(SEND);

    r.input.path=VERIFY;

    assert.equal(

        await f.core.verify(
            r.input,r.signature
        ),

        null
    );
});

test("Untrusted IP substitution denied",async()=>{

    const f=await fixture();

    const r=await f.signed();

    r.input.ip="192.0.2.105";

    assert.equal(

        await f.core.verify(
            r.input,r.signature
        ),

        null
    );

    assert.equal(f.admissions(),0);
});

for(const [name,change] of [

    ["Wrong method",i=>i.method="DELETE"],

    ["Wrong host",i=>i.host="example.com"],

    ["Wrong origin",i=>i.origin="https://example.com"],

    ["Wrong Accept",i=>i.accept="application/json"],

    ["Query string",i=>i.path+="?token=invalid"],

    ["Missing bearer",i=>i.authorization=""],

    ["GET body",i=>i.body=Buffer.from("invalid")],

    ["Timestamp tampering",i=>i.timestamp=
        String(Number(i.timestamp)-1)],

    ["Nonce tampering",i=>i.nonce=
        randomBytes(16).toString("hex")]

]){

    test(name+" rejected",async()=>{

        const f=await fixture();

        const r=await f.signed(EVENTS);

        change(r.input);

        assert.equal(

            await f.core.verify(
                r.input,r.signature
            ),

            null
        );

        assert.equal(f.admissions(),0);
    });
}

test("Incorrect signature rejected before database",async()=>{

    const f=await fixture();

    const r=await f.signed();

    const bad=

        (r.signature[0]==="0"?"1":"0")+

        r.signature.slice(1);

    assert.equal(

        await f.core.verify(
            r.input,bad
        ),

        null
    );

    assert.equal(f.admissions(),0);
});

test("Unlisted legacy login route denied by new signer",async()=>{

    const f=await fixture();

    await assert.rejects(

        f.signer.sign({

            path:"/owner/auth/login",

            verifiedClientIp:"192.0.2.104",

            body:Buffer.from("{}")
        }),

        /INVALID_REMOTE_SIGNING_INPUT/
    );
});

test("Oversized OTP request rejected",async()=>{

    const f=await fixture();

    await assert.rejects(

        f.signer.sign({

            path:SEND,

            verifiedClientIp:"192.0.2.104",

            body:Buffer.alloc(1025)
        }),

        /INVALID_REMOTE_POST_BODY/
    );
});

test("GET signer requires exact bearer token",async()=>{

    const f=await fixture();

    await assert.rejects(

        f.signer.sign({

            path:EVENTS,

            verifiedClientIp:"192.0.2.104"
        }),

        /INVALID_EVENT_AUTHORIZATION/
    );
});

test("Malformed client IP denied",async()=>{

    const f=await fixture();

    await assert.rejects(

        f.signer.sign({

            path:SEND,

            verifiedClientIp:"999.1.1.1",

            body:Buffer.from("{}")
        }),

        /INVALID_REMOTE_SIGNING_INPUT/
    );
});

test("Database admission failure fails closed",async()=>{

    const secret=randomBytes(32);

    const {

        createRemoteLogoutGatewaySigner

    }=await import(
        "./remoteLogoutGatewaySigner.R104.mjs"
    );

    const signer=
        await createRemoteLogoutGatewaySigner({

            secretHex:secret.toString("hex")
        });

    const core=createRemoteLogoutGatewayCore({

        secret,

        nonceAdmission:{

            async admit(){

                throw Error("PRIVATE_DB_FAILURE");
            }
        }
    });

    secret.fill(0);

    const r=await signer.sign({

        path:SEND,

        verifiedClientIp:"192.0.2.104",

        body:Buffer.from("{}")
    });

    const h=r.headers;

    assert.equal(

        await core.verify({

            method:r.method,

            path:r.path,

            host:HOST,

            origin:ORIGIN,

            contentType:h["content-type"],

            accept:h.accept,

            ip:h["x-paisarule-remote-auth-ip"],

            timestamp:
                h["x-paisarule-remote-auth-time"],

            nonce:
                h["x-paisarule-remote-auth-nonce"],

            body:Buffer.from(r.body),

            authorization:""

        },h["x-paisarule-remote-auth-signature"]),

        null
    );
});

test("Missing nonce authority rejected",()=>{

    assert.throws(

        ()=>createRemoteLogoutGatewayCore({

            secret:randomBytes(32)
        }),

        /REMOTE_GATEWAY_DEPENDENCIES_REQUIRED/
    );
});