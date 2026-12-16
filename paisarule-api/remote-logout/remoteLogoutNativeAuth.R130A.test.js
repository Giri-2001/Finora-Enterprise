"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");

const {
    randomUUID,
    randomBytes
}=require("node:crypto");

const token=()=>randomBytes(32).toString("hex");

async function fixture(options={}){

    const {
        createNativeWorkerAuth
    }=await import(
        "../../paisarule-native/worker/nativeWorkerAuth.R130.mjs"
    );

    const calls=[];

    const ownerId=randomUUID();
    const businessId=randomUUID();
    const branchId=randomUUID();

    const sessionToken=token();
    const recoveryToken=token();

    const oldSessionToken=token();

    const future=ms=>
        new Date(Date.now()+ms).toISOString();

    const auth=createNativeWorkerAuth({

        enabled:true,

        secretHex:token(),

        remoteLogoutEnabled:
            options.remoteEnabled!==false,

        async resolveTrustedIngress(){

            return {

                verified:
                    options.trusted!==false,

                clientIp:"192.0.2.130"
            };
        },

        async upstreamFetch(url,init){

            const parsed=new URL(url);

            assert.equal(
                parsed.origin,
                "https://api.paisarule.com"
            );

            calls.push({

                route:parsed.pathname,

                method:init.method
            });

            if(
                parsed.pathname===
                "/owner/auth/login"
            ){

                const credentials=JSON.parse(

                    new TextDecoder()
                        .decode(init.body)
                );

                assert.deepEqual(

                    Object.keys(credentials).sort(),

                    ["password","username"]
                );

                if(options.wrongPassword){

                    return Response.json({

                        success:false,

                        status:"INVALID_CREDENTIALS"

                    },{status:401});
                }

                if(options.normalLogin){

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

                        expiresAt:future(3600000)
                    });
                }

                return Response.json({

                    success:false,

                    status:"ALREADY_LOGGED_IN",

                    recoveryAvailable:true,

                    intentId:randomUUID(),

                    recoveryToken,

                    maskedEmail:
                        "durxxx171@gmail.com",

                    recoveryExpiresAt:
                        future(600000),

                    email:
                        "private.owner171@gmail.com",

                    oldSessionToken,

                    passwordHash:"private-hash",

                    device:{

                        deviceName:"Test Laptop",

                        platform:
                            options.platform ||
                            "WINDOWS_EXE",

                        operatingSystem:"Test OS",

                        loginAt:
                            new Date().toISOString(),

                        rawIp:"192.0.2.130",

                        location:{

                            city:"Test City",

                            region:"Test Region",

                            countryCode:"IN",

                            approximate:true,

                            coordinates:"private"
                        }
                    },

                    ...options.conflict

                },{status:409});
            }

            if(
                parsed.pathname===
                "/owner/auth/session"
            ){

                assert.equal(

                    new Headers(init.headers)
                        .get("authorization"),

                    "Bearer "+sessionToken
                );

                return Response.json({

                    success:true,

                    status:"OWNER_SESSION_VALID",

                    role:"OWNER",

                    ownerId,
                    businessId,
                    branchId,

                    ownerName:"Test Owner",

                    businessName:"Test Business",

                    branchName:"Test Branch",

                    username:"testowner",

                    loginAt:
                        new Date(Date.now()-1000)
                            .toISOString(),

                    databaseNow:
                        new Date().toISOString(),

                    expiresAt:future(3600000),

                    ...options.sessionIdentity
                });
            }

            if(
                parsed.pathname===
                "/owner/auth/session/logout"
            ){

                assert.equal(init.method,"POST");

                assert.equal(

                    new Headers(init.headers)
                        .get("authorization"),

                    "Bearer "+sessionToken
                );

                return Response.json({

                    success:true,

                    status:"OWNER_LOGGED_OUT"
                });
            }

            throw Error("UNEXPECTED_TEST_ROUTE");
        }
    });

    const request=new Request(

        "https://native-api.paisarule.com/native/v1"
    );

    async function login(credentials={

        username:"testowner",

        password:"synthetic-password"
    }){

        return auth.login(

            credentials,

            request
        );
    }

    return {

        auth,
        login,
        calls,

        sessionToken,

        recoveryToken,

        oldSessionToken
    };
}

for(const platform of [
    "WINDOWS_EXE",
    "ANDROID_APK"
]){

    test(
        platform+" actual Native Login recovery",
        async()=>{

            const f=await fixture({platform});

            const result=await f.login();

            assert.equal(
                result.success,false
            );

            assert.equal(
                result.status,
                "ALREADY_LOGGED_IN"
            );

            assert.equal(
                result.recoveryAvailable,true
            );

            assert.equal(

                result.maskedEmail,

                "durxxx171@gmail.com"
            );

            assert.equal(

                result.recoveryToken,

                f.recoveryToken
            );

            assert.equal(

                result.device.platform,

                platform
            );

            assert.equal(f.calls.length,1);
        }
    );
}

test("Sensitive Native conflict fields excluded",async()=>{

    const f=await fixture();

    const result=await f.login();

    const output=JSON.stringify(result);

    assert.equal(

        output.includes(
            "private.owner171@gmail.com"
        ),

        false
    );

    assert.equal(

        output.includes(
            f.oldSessionToken
        ),

        false
    );

    assert.equal(

        Object.hasOwn(result,"passwordHash"),

        false
    );

    assert.equal(

        Object.hasOwn(result.device,"rawIp"),

        false
    );

    assert.equal(

        Object.hasOwn(
            result.device.location,
            "coordinates"
        ),

        false
    );
});

test("Disabled recovery preserves ordinary conflict",async()=>{

    const f=await fixture({

        remoteEnabled:false
    });

    const result=await f.login();

    assert.deepEqual(result,{

        success:false,

        status:"ALREADY_LOGGED_IN"
    });
});

test("Expired recovery intent is excluded",async()=>{

    const f=await fixture({

        conflict:{

            recoveryExpiresAt:
                new Date(Date.now()-1000)
                    .toISOString()
        }
    });

    const result=await f.login();

    assert.equal(
        result.status,
        "ALREADY_LOGGED_IN"
    );

    assert.equal(

        Object.hasOwn(
            result,
            "recoveryToken"
        ),

        false
    );
});

test("Excessive recovery lifetime is rejected",async()=>{

    const f=await fixture({

        conflict:{

            recoveryExpiresAt:
                new Date(Date.now()+86400000)
                    .toISOString()
        }
    });

    const result=await f.login();

    assert.equal(

        Object.hasOwn(
            result,
            "recoveryToken"
        ),

        false
    );
});

test("Unmasked Gmail is excluded",async()=>{

    const f=await fixture({

        conflict:{

            maskedEmail:
                "private.owner171@gmail.com"
        }
    });

    const result=await f.login();

    assert.equal(

        Object.hasOwn(
            result,
            "maskedEmail"
        ),

        false
    );

    assert.equal(

        Object.hasOwn(
            result,
            "recoveryToken"
        ),

        false
    );
});

test("Malformed recovery token is excluded",async()=>{

    const f=await fixture({

        conflict:{

            recoveryToken:"invalid"
        }
    });

    const result=await f.login();

    assert.equal(

        Object.hasOwn(
            result,
            "recoveryToken"
        ),

        false
    );
});

test("Wrong password cannot issue recovery",async()=>{

    const f=await fixture({

        wrongPassword:true
    });

    const result=await f.login();

    assert.equal(

        result.status,

        "INVALID_CREDENTIALS"
    );

    assert.equal(

        Object.hasOwn(
            result,
            "recoveryToken"
        ),

        false
    );
});

test("Caller supplied Gmail cannot enter Login",async()=>{

    const f=await fixture();

    const result=await f.login({

        username:"testowner",

        password:"synthetic-password",

        email:"another@gmail.com"
    });

    assert.equal(

        result.status,

        "INVALID_CREDENTIALS"
    );

    assert.equal(f.calls.length,0);
});

test("Untrusted ingress cannot create recovery",async()=>{

    const f=await fixture({

        trusted:false
    });

    const result=await f.login();

    assert.equal(

        result.status,

        "TRUSTED_INGRESS_REQUIRED"
    );

    assert.equal(f.calls.length,0);
});

test("Normal Native Login still verifies session",async()=>{

    const f=await fixture({

        normalLogin:true
    });

    const result=await f.login();

    assert.equal(result.success,true);

    assert.deepEqual(

        f.calls.map(call=>call.route),

        [

            "/owner/auth/login",

            "/owner/auth/session"
        ]
    );
});

test("Recovery does not revoke old session during Login",async()=>{

    const f=await fixture();

    const result=await f.login();

    assert.equal(

        result.recoveryAvailable,

        true
    );

    assert.deepEqual(

        f.calls.map(call=>call.route),

        ["/owner/auth/login"]
    );

    assert.equal(

        Object.hasOwn(
            result,
            "sessionToken"
        ),

        false
    );
});

test("Normal Native Login returns complete owner identity",async()=>{

    const f=await fixture({
        normalLogin:true
    });

    const result=await f.login();

    assert.equal(
        result.success,
        true,
        result.status
    );

    assert.equal(result.role,"OWNER");
    assert.equal(result.ownerName,"Test Owner");
    assert.equal(result.businessName,"Test Business");
    assert.equal(result.branchName,"Test Branch");
    assert.equal(result.username,"testowner");

    assert.equal(

        result.sessionToken,

        f.sessionToken
    );

    assert.ok(

        Date.parse(result.loginAt)<=
        Date.parse(result.databaseNow)
    );

    assert.ok(

        Date.parse(result.expiresAt)>
        Date.parse(result.databaseNow)
    );

    assert.deepEqual(

        f.calls.map(call=>call.route),

        [
            "/owner/auth/login",
            "/owner/auth/session"
        ]
    );
});

test("Missing authoritative owner identity rejects Login",async()=>{

    const f=await fixture({

        normalLogin:true,

        sessionIdentity:{

            ownerName:undefined
        }
    });

    const result=await f.login();

    assert.equal(result.success,false);

    assert.equal(

        result.status,

        "SESSION_VERIFICATION_FAILED"
    );

    assert.equal(

        Object.hasOwn(result,"sessionToken"),

        false
    );

    assert.deepEqual(

        f.calls.map(call=>call.route),

        [
            "/owner/auth/login",
            "/owner/auth/session",
            "/owner/auth/session/logout"
        ]
    );
});

test("Mismatched authoritative username rejects Login",async()=>{

    const f=await fixture({

        normalLogin:true,

        sessionIdentity:{

            username:"differentowner"
        }
    });

    const result=await f.login();

    assert.equal(result.success,false);

    assert.equal(

        result.status,

        "SESSION_VERIFICATION_FAILED"
    );

    assert.equal(

        Object.hasOwn(result,"sessionToken"),

        false
    );

    assert.deepEqual(

        f.calls.map(call=>call.route),

        [
            "/owner/auth/login",
            "/owner/auth/session",
            "/owner/auth/session/logout"
        ]
    );
});

test("Mismatched authoritative branch rejects Login",async()=>{

    const f=await fixture({

        normalLogin:true,

        sessionIdentity:{

            branchId:randomUUID()
        }
    });

    const result=await f.login();

    assert.equal(result.success,false);

    assert.equal(

        result.status,

        "SESSION_VERIFICATION_FAILED"
    );

    assert.equal(

        Object.hasOwn(result,"sessionToken"),

        false
    );

    assert.deepEqual(

        f.calls.map(call=>call.route),

        [
            "/owner/auth/login",
            "/owner/auth/session",
            "/owner/auth/session/logout"
        ]
    );
});
