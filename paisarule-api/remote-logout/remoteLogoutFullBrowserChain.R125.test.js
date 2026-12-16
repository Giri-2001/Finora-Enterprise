"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const {
    randomUUID,
    randomBytes
}=require("node:crypto");

const ORIGIN="https://paisarule.com";

const API="https://api.paisarule.com";

const LOGIN="/owner/auth/login";

const SEND="/owner/auth/remote-logout/send";

const VERIFY="/owner/auth/remote-logout/verify";

async function fixture(options={}){

    const {
        createOwnerLoginGateway
    }=await import(
        "../../paisarule-registration-worker/ownerLoginGateway.D521.mjs"
    );

    const {
        createBrowserRecoveryIntegration
    }=await import(
        "../../paisarule-registration-worker/ownerRemoteLogoutIntegration.R124.mjs"
    );

    const calls=[];

    const intentId=randomUUID();

    const challengeId=randomUUID();

    const ownerId=randomUUID();

    const businessId=randomUUID();

    const branchId=randomUUID();

    const recoveryToken=
        randomBytes(32).toString("hex");

    const sessionToken=
        randomBytes(32).toString("hex");

    const env={

        PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX:
            randomBytes(32).toString("hex"),

        PAISARULE_REMOTE_LOGOUT_GATEWAY_SECRET_HEX:
            randomBytes(32).toString("hex"),

        PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED:
            options.flag ?? "1"
    };

    async function upstreamFetch(url,init){

        // Test network adapter: no real internet access.

        const route=new URL(url).pathname;

        assert.equal(new URL(url).origin,API);

        assert.equal(init.method,"POST");

        const data=JSON.parse(
            new TextDecoder().decode(init.body)
        );

        calls.push({
            route,
            method:init.method
        });

        if(route===LOGIN){

            assert.equal(
                init.redirect,
                "manual"
            );

            assert.deepEqual(
                Object.keys(data).sort(),
                ["password","username"]
            );

            if(options.redirect){

                return new Response(null,{

                    status:302,

                    headers:{
                        location:
                            "https://example.invalid/"
                    }
                });
            }

            if(options.successLogin){

                return Response.json({

                    success:true,

                    status:"OWNER_LOGGED_IN",

                    role:"OWNER",

                    ownerId,

                    businessId,

                    branchId,

                    sessionId:randomUUID(),

                    sessionToken,

                    username:"testowner",

                    expiresAt:
                        new Date(Date.now()+3600000)
                            .toISOString()
                });
            }

            return Response.json({

                success:false,

                status:"ALREADY_LOGGED_IN",

                recoveryAvailable:true,

                intentId,

                recoveryToken,

                maskedEmail:
                    "durxxx171@gmail.com",

                recoveryExpiresAt:
                    new Date(Date.now()+600000)
                        .toISOString(),

                // Deliberate private test fields.

                email:"private.owner171@gmail.com",

                passwordHash:"private-hash",

                oldSessionToken:
                    "f".repeat(64),

                device:{

                    deviceName:"Test Windows Laptop",

                    platform:"WINDOWS_EXE",

                    operatingSystem:"Windows",

                    loginAt:new Date().toISOString(),

                    rawIp:"192.0.2.125"
                },

                ...options.conflict

            },{status:409});
        }

        assert.equal(
            data.intentId,
            intentId
        );

        assert.equal(
            data.recoveryToken,
            recoveryToken
        );

        assert.equal(
            Object.hasOwn(data,"email"),
            false
        );

        if(route===SEND){

            return Response.json({

                success:true,

                status:"OTP_SENT",

                challengeId,

                expiresAt:
                    new Date(Date.now()+300000)
                        .toISOString(),

                resendAfter:
                    new Date(Date.now()+60000)
                        .toISOString()
            });
        }

        if(route===VERIFY){

            assert.equal(
                data.challengeId,
                challengeId
            );

            if(data.code!=="012345"){

                return Response.json({

                    success:false,

                    status:"OTP_INVALID"

                },{status:409});
            }

            return Response.json({

                success:true,

                status:"OWNER_LOGGED_IN",

                role:"OWNER",

                previousSessionRevoked:true,

                ownerId,

                businessId,

                branchId,

                sessionId:randomUUID(),

                sessionToken,

                username:"testowner",

                expiresAt:
                    new Date(Date.now()+3600000)
                        .toISOString()
            });
        }

        throw Error("UNEXPECTED_UPSTREAM_ROUTE");
    }

    // Existing actual Login gateway and its real signer.

    const loginGateway=createOwnerLoginGateway({

        upstreamFetch
    });

    const handle=createBrowserRecoveryIntegration({

        enabled:options.enabled!==false,

        async verifiedClientIp(){

            return "192.0.2.125";
        },

        fetchImpl:upstreamFetch,

        async existingFetch(request,environment){

            if(
                new URL(request.url).pathname===LOGIN
            ){

                return loginGateway(
                    request,
                    environment
                );
            }

            return new Response(

                "LEGACY_ROUTE",

                {status:200}
            );
        }
    });

    async function request(
        route,
        data,
        headers={}
    ){

        return handle(

            new Request(ORIGIN+route,{

                method:"POST",

                headers:{

                    origin:ORIGIN,

                    "sec-fetch-site":"same-origin",

                    "cf-connecting-ip":"192.0.2.125",

                    "x-paisarule-browser-session":"1",

                    "content-type":"application/json",

                    ...headers
                },

                body:JSON.stringify(data)
            }),

            env,

            {}
        );
    }

    const login=()=>request(LOGIN,{

        username:"testowner",

        password:"synthetic-password"
    });

    return {

        request,

        login,

        calls,

        sessionToken,

        intent:{
            intentId,
            recoveryToken
        }
    };
}

test("Actual upstream Login gateway preserves recovery",async()=>{

    const f=await fixture();

    const response=await f.login();

    assert.equal(response.status,409);

    const data=await response.json();

    assert.equal(
        data.recoveryAvailable,true
    );

    assert.equal(
        data.maskedEmail,
        "durxxx171@gmail.com"
    );

    assert.equal(
        data.device.deviceName,
        "Test Windows Laptop"
    );

    assert.equal(
        Object.hasOwn(data,"email"),
        false
    );

    assert.equal(
        Object.hasOwn(data,"passwordHash"),
        false
    );

    assert.equal(
        Object.hasOwn(data,"oldSessionToken"),
        false
    );

    assert.equal(
        Object.hasOwn(data.device,"rawIp"),
        false
    );

    assert.equal(
        response.headers.get("set-cookie"),
        null
    );

    assert.equal(f.calls.length,1);
});

test("Complete Login OTP Verify cookie chain",async()=>{

    const f=await fixture();

    const conflict=await (
        await f.login()
    ).json();

    assert.equal(
        conflict.recoveryAvailable,true
    );

    const intent={

        intentId:conflict.intentId,

        recoveryToken:conflict.recoveryToken
    };

    const sentResponse=await f.request(

        SEND,

        intent
    );

    assert.equal(sentResponse.status,200);

    const sent=await sentResponse.json();

    const wrong=await f.request(VERIFY,{

        ...intent,

        challengeId:sent.challengeId,

        code:"999999"
    });

    assert.equal(wrong.status,409);

    assert.equal(
        wrong.headers.get("set-cookie"),
        null
    );

    const verified=await f.request(VERIFY,{

        ...intent,

        challengeId:sent.challengeId,

        code:"012345"
    });

    assert.equal(verified.status,200);

    const result=await verified.json();

    assert.equal(
        result.previousSessionRevoked,true
    );

    assert.equal(
        Object.hasOwn(result,"sessionToken"),
        false
    );

    assert.match(
        result.binding,
        /^[a-f0-9]{64}$/
    );

    const cookie=verified.headers.get(
        "set-cookie"
    );

    assert.ok(cookie.includes("HttpOnly"));

    assert.ok(cookie.includes("Secure"));

    assert.ok(
        cookie.startsWith(
            "__Host-paisarule_owner="+
            f.sessionToken
        )
    );

    assert.deepEqual(

        f.calls.map(c=>c.route),

        [LOGIN,SEND,VERIFY,VERIFY]
    );
});

test("Normal Login success remains compatible",async()=>{

    const f=await fixture({

        successLogin:true
    });

    const response=await f.login();

    assert.equal(response.status,200);

    const data=await response.json();

    assert.equal(
        data.status,
        "OWNER_LOGGED_IN"
    );

    assert.equal(
        Object.hasOwn(data,"sessionToken"),
        false
    );

    assert.ok(

        response.headers.get("set-cookie")
            .includes("HttpOnly")
    );
});

test("Disabled recovery keeps ordinary Login conflict",async()=>{

    const f=await fixture({enabled:false});

    const response=await f.login();

    assert.equal(response.status,409);

    assert.equal(

        Object.hasOwn(
            await response.json(),
            "recoveryToken"
        ),

        false
    );
});

test("Unmasked upstream Gmail is not exposed",async()=>{

    const f=await fixture({

        conflict:{

            maskedEmail:
                "private.owner171@gmail.com"
        }
    });

    const response=await f.login();

    assert.equal(response.status,409);

    const data=await response.json();

    assert.equal(
        Object.hasOwn(data,"maskedEmail"),
        false
    );

    assert.equal(
        Object.hasOwn(data,"recoveryToken"),
        false
    );
});

test("Upstream redirect cannot issue recovery",async()=>{

    const f=await fixture({redirect:true});

    const response=await f.login();

    assert.notEqual(response.status,200);

    assert.equal(

        Object.hasOwn(
            await response.json(),
            "recoveryToken"
        ),

        false
    );

    assert.equal(
        response.headers.get("set-cookie"),
        null
    );
});

test("Cross origin Login never reaches upstream",async()=>{

    const f=await fixture();

    const response=await f.request(

        LOGIN,

        {
            username:"testowner",
            password:"synthetic-password"
        },

        {
            origin:"https://example.invalid"
        }
    );

    assert.equal(response.status,403);

    assert.equal(f.calls.length,0);
});

test("Caller supplied OTP recipient never reaches upstream",async()=>{

    const f=await fixture();

    const response=await f.request(SEND,{

        ...f.intent,

        email:"another@gmail.com"
    });

    assert.equal(response.status,400);

    assert.equal(f.calls.length,0);
});