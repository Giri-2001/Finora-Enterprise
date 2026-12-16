"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const {

    randomUUID,

    randomBytes

}=require("node:crypto");

const {

    createVerificationAdmission,

    normalizeResult,

    createRemoteLogoutRuntime

}=require("./remoteLogoutRuntime.R108.js");

function fixture(options={}){

    const ownerId=randomUUID();

    const queries=[];

    const admissions=[];

    let acquired=0;

    let releases=0;

    let discarded=false;

    const client={

        async query(sql){

            queries.push(sql);

            if(

                options.rollbackFailure &&

                sql==="ROLLBACK"

            ){

                throw Error(
                    "TEST_ROLLBACK_FAILURE"
                );
            }

            return {rows:[]};
        },

        release(value){

            releases++;

            discarded=value===true;
        }
    };

    const admit=createVerificationAdmission({

        pool:{

            async connect(){

                acquired++;

                if(options.connectFailure){

                    throw Error(
                        "TEST_CONNECT_FAILURE"
                    );
                }

                return client;
            }
        },

        async assertDatabaseIdentity(){

            if(options.guardFailure){

                throw Error(
                    "TEST_GUARD_FAILURE"
                );
            }
        },

        resolver:{

            async resolveLockedIdentity(){

                if(options.invalidIdentity){

                    return null;
                }

                return {

                    verified:true,

                    ownerId
                };
            }
        },

        persistence:{

            async consumeLimits(
                receivedClient,input
            ){

                assert.equal(
                    receivedClient,
                    client
                );

                admissions.push(input);

                if(options.rateFailure){

                    throw Error(
                        "TEST_RATE_FAILURE"
                    );
                }

                return options.deny!==true;
            }
        }
    });

    return {

        admit,

        ownerId,

        queries,

        admissions,

        acquired:()=>acquired,

        releases:()=>releases,

        discarded:()=>discarded,

        input:{

            intentId:randomUUID(),

            intentDigest:"a".repeat(64),

            challengeId:randomUUID(),

            code:"123456"
        },

        context:{

            trustedIngress:true,

            trustedIp:"192.0.2.108"
        }
    };
}

test("Verified owner receives database rate admission",async()=>{

    const f=fixture();

    assert.equal(

        await f.admit(

            f.input,

            f.context
        ),

        true
    );

    assert.deepEqual(

        f.admissions,

        [{

            operation:"VERIFY",

            ownerId:f.ownerId,

            trustedIp:"192.0.2.108"
        }]
    );

    assert.equal(
        f.queries.at(-1),
        "COMMIT"
    );

    assert.equal(f.releases(),1);
});

test("Caller supplied owner ID cannot change rate scope",async()=>{

    const f=fixture();

    f.input.ownerId=randomUUID();

    assert.equal(

        await f.admit(
            f.input,f.context
        ),

        true
    );

    assert.equal(

        f.admissions[0].ownerId,

        f.ownerId
    );
});

test("Denied rate admission remains committed",async()=>{

    const f=fixture({deny:true});

    assert.equal(

        await f.admit(
            f.input,f.context
        ),

        false
    );

    assert.equal(
        f.queries.at(-1),
        "COMMIT"
    );
});

test("Untrusted ingress blocked before database",async()=>{

    const f=fixture();

    f.context.trustedIngress=false;

    assert.equal(

        await f.admit(
            f.input,f.context
        ),

        false
    );

    assert.equal(f.acquired(),0);
});

test("Malformed IP blocked before database",async()=>{

    const f=fixture();

    f.context.trustedIp="invalid";

    assert.equal(

        await f.admit(
            f.input,f.context
        ),

        false
    );

    assert.equal(f.acquired(),0);
});

test("Malformed OTP blocked before database",async()=>{

    const f=fixture();

    f.input.code="123";

    assert.equal(

        await f.admit(
            f.input,f.context
        ),

        false
    );

    assert.equal(f.acquired(),0);
});

test("Invalid recovery identity never consumes owner rate",async()=>{

    const f=fixture({

        invalidIdentity:true
    });

    assert.equal(

        await f.admit(
            f.input,f.context
        ),

        false
    );

    assert.equal(
        f.admissions.length,
        0
    );

    assert.equal(
        f.queries.at(-1),
        "ROLLBACK"
    );

    assert.equal(f.releases(),1);
});

test("Database identity failure rolls back",async()=>{

    const f=fixture({

        guardFailure:true
    });

    assert.equal(

        await f.admit(
            f.input,f.context
        ),

        false
    );

    assert.equal(
        f.admissions.length,
        0
    );

    assert.equal(
        f.queries.at(-1),
        "ROLLBACK"
    );
});

test("Rate repository exception fails closed",async()=>{

    const f=fixture({

        rateFailure:true
    });

    assert.equal(

        await f.admit(
            f.input,f.context
        ),

        false
    );

    assert.equal(
        f.queries.at(-1),
        "ROLLBACK"
    );
});

test("Failed rollback discards database client",async()=>{

    const f=fixture({

        rateFailure:true,

        rollbackFailure:true
    });

    assert.equal(

        await f.admit(
            f.input,f.context
        ),

        false
    );

    assert.equal(f.discarded(),true);

    assert.equal(f.releases(),1);
});

test("Pool connection failure fails closed",async()=>{

    const f=fixture({

        connectFailure:true
    });

    assert.equal(

        await f.admit(
            f.input,f.context
        ),

        false
    );

    assert.equal(f.releases(),0);
});

test("Atomic rate status matches dispatcher contract",()=>{

    assert.deepEqual(

        normalizeResult({

            success:false,

            status:"RATE_LIMITED"
        }),

        {

            success:false,

            status:"REMOTE_LOGOUT_RATE_LIMITED"
        }
    );
});

test("Successful service response is preserved",()=>{

    const result={

        success:true,

        status:"OWNER_LOGGED_IN"
    };

    assert.equal(

        normalizeResult(result),

        result
    );
});

test("Runtime disabled by default",async()=>{

    const runtime=

        createRemoteLogoutRuntime();

    assert.equal(
        runtime.enabled,
        false
    );

    assert.equal(
        await runtime.start(),
        false
    );

    assert.equal(
        await runtime.handle({},{}),
        false
    );

    await runtime.stop();
});

test("Enabled runtime requires real dependencies",()=>{

    assert.throws(

        ()=>createRemoteLogoutRuntime({

            enabled:true
        }),

        /REMOTE_RUNTIME_DEPENDENCIES_REQUIRED/
    );
});

test("Gateway and recovery secrets must differ",()=>{

    assert.throws(

        ()=>createRemoteLogoutRuntime({

            enabled:true,

            pool:{connect(){}},

            assertDatabaseIdentity(){},

            connectListener(){},

            mail:{sendOtp(){}},

            gatewaySecretHex:"a".repeat(64),

            recoverySecretHex:"a".repeat(64)
        }),

        /REMOTE_RUNTIME_DEPENDENCIES_REQUIRED/
    );
});

test("Actual runtime factories bind without startup side effects",async()=>{

    let dbConnections=0;

    let listenerConnections=0;

    let mailCalls=0;

    const runtime=

        createRemoteLogoutRuntime({

            enabled:true,

            pool:{

                async connect(){

                    dbConnections++;

                    throw Error(
                        "UNEXPECTED_DATABASE_CONNECTION"
                    );
                },

                async query(){

                    throw Error(
                        "UNEXPECTED_DATABASE_QUERY"
                    );
                }
            },

            async assertDatabaseIdentity(){},

            async connectListener(){

                listenerConnections++;

                throw Error(
                    "UNEXPECTED_LISTENER_CONNECTION"
                );
            },

            mail:{

                async sendOtp(){

                    mailCalls++;

                    throw Error(
                        "UNEXPECTED_MAIL_DELIVERY"
                    );
                }
            },

            gatewaySecretHex:

                randomBytes(32).toString("hex"),

            recoverySecretHex:

                randomBytes(32).toString("hex")
        });

    assert.equal(runtime.enabled,true);

    assert.equal(

        typeof runtime.loginRepository.login,

        "function"
    );

    assert.equal(

        typeof runtime.handle,

        "function"
    );

    assert.equal(runtime.status().ready,false);

    assert.equal(dbConnections,0);

    assert.equal(listenerConnections,0);

    assert.equal(mailCalls,0);

    await runtime.stop();
});

test("Missing verification dependencies rejected",()=>{

    assert.throws(

        ()=>createVerificationAdmission(),

        /VERIFY_ADMISSION_DEPENDENCIES_REQUIRED/
    );
});