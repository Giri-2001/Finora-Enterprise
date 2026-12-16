"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const {randomBytes}=require("node:crypto");

const {EventEmitter}=require("node:events");

const fs=require("node:fs");

const path=require("node:path");

const {

    createOwnerAuthServerBinding

}=require("../ownerAuthServerBinding.R116.js");

const {

    SEND,

    VERIFY,

    EVENTS

}=require("./remoteLogoutGatewayCore.R104.js");

function secret(){

    return randomBytes(32).toString("hex");
}

function fixture(overrides={}){

    // Synthetic environment object only.
    // Never assign these values to process.env.
    // Never connect to Railway.

    const env={

        RAILWAY_PROJECT_ID:
            "f8882895-93dd-41c1-abda-e3a72b66ec75",

        RAILWAY_ENVIRONMENT_ID:
            "f321e654-92cc-437a-9781-241e4a994b45",

        RAILWAY_SERVICE_ID:
            "02f67f89-0d21-42aa-a24f-c54495ba32b2",

        PAISARULE_OWNER_AUTH_RELEASE_APPROVED:"1",

        PAISARULE_OWNER_HANDOVER_RELEASE_APPROVED:"1",

        PAISARULE_CLOUD_ADMIN_REVIEW_RELEASE_APPROVED:"1",

        PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED:"1",

        PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX:
            secret(),

        PAISARULE_OWNER_AUTH_RATE_SECRET_HEX:
            secret(),

        PAISARULE_REMOTE_LOGOUT_GATEWAY_SECRET_HEX:
            secret(),

        PAISARULE_REMOTE_LOGOUT_RECOVERY_SECRET_HEX:
            secret(),

        PAISARULE_RESEND_API_KEY:
            "re_TEST_ONLY_NOT_A_REAL_CREDENTIAL_0001",

        ...overrides
    };

    const calls={

        database:0,

        listener:0
    };

    const pool={

        async connect(){

            calls.database++;

            throw Error(
                "UNEXPECTED_DATABASE_CONNECTION"
            );
        },

        async query(){

            calls.database++;

            throw Error(
                "UNEXPECTED_DATABASE_QUERY"
            );
        }
    };

    const binding=()=>createOwnerAuthServerBinding({

        env,

        pool,

        async connectRemoteListener(){

            calls.listener++;

            throw Error(
                "SYNTHETIC_LISTENER_UNAVAILABLE"
            );
        }
    });

    return {

        env,

        pool,

        calls,

        binding
    };
}

test("Approved binding accepts existing Resend variable",async()=>{

    const f=fixture();

    const binding=f.binding();

    assert.equal(

        binding.remoteLogoutEnabled,

        true
    );

    assert.equal(

        binding.remoteLogoutStatus().enabled,

        true
    );

    assert.equal(

        binding.remoteLogoutStatus().ready,

        false
    );

    assert.equal(f.calls.database,0);

    assert.equal(f.calls.listener,0);

    await binding.stopRemoteLogout();
});

test("Missing existing Resend key blocks enabled runtime",()=>{

    const f=fixture({

        PAISARULE_RESEND_API_KEY:""
    });

    assert.throws(()=>f.binding());

    assert.equal(f.calls.database,0);

    assert.equal(f.calls.listener,0);
});

test("Missing remote gateway secret blocks activation",()=>{

    const f=fixture({

        PAISARULE_REMOTE_LOGOUT_GATEWAY_SECRET_HEX:""
    });

    assert.throws(

        ()=>f.binding(),

        /REMOTE_RUNTIME_DEPENDENCIES_REQUIRED/
    );
});

test("Missing recovery secret blocks activation",()=>{

    const f=fixture({

        PAISARULE_REMOTE_LOGOUT_RECOVERY_SECRET_HEX:""
    });

    assert.throws(

        ()=>f.binding(),

        /REMOTE_RUNTIME_DEPENDENCIES_REQUIRED/
    );
});

test("Identical recovery and gateway secrets denied",()=>{

    const same=secret();

    const f=fixture({

        PAISARULE_REMOTE_LOGOUT_GATEWAY_SECRET_HEX:same,

        PAISARULE_REMOTE_LOGOUT_RECOVERY_SECRET_HEX:same
    });

    assert.throws(

        ()=>f.binding(),

        /REMOTE_RUNTIME_DEPENDENCIES_REQUIRED/
    );
});

test("Remote runtime requires dedicated listener dependency",()=>{

    const f=fixture();

    assert.throws(

        ()=>createOwnerAuthServerBinding({

            env:f.env,

            pool:f.pool
        }),

        /REMOTE_RUNTIME_DEPENDENCIES_REQUIRED/
    );
});

test("Remote feature remains optional for approved legacy login",async()=>{

    const f=fixture({

        PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED:"0",

        PAISARULE_REMOTE_LOGOUT_GATEWAY_SECRET_HEX:"",

        PAISARULE_REMOTE_LOGOUT_RECOVERY_SECRET_HEX:""
    });

    const binding=f.binding();

    assert.equal(

        binding.remoteLogoutEnabled,

        false
    );

    assert.equal(

        await binding.startRemoteLogout(),

        false
    );

    assert.equal(f.calls.database,0);

    assert.equal(f.calls.listener,0);

    await binding.stopRemoteLogout();
});

test("Remote release cannot bypass login approval",()=>{

    const f=fixture({

        PAISARULE_OWNER_AUTH_RELEASE_APPROVED:"0"
    });

    assert.throws(

        ()=>f.binding(),

        /REMOTE_LOGOUT_RELEASE_GATE_DENIED/
    );
});

test("Remote release cannot bypass handover approval",()=>{

    const f=fixture({

        PAISARULE_OWNER_HANDOVER_RELEASE_APPROVED:"0"
    });

    assert.throws(

        ()=>f.binding(),

        /OWNER_AUTH_RELEASE_GATE_DENIED/
    );
});

test("Remote release cannot bypass admin review approval",()=>{

    const f=fixture({

        PAISARULE_CLOUD_ADMIN_REVIEW_RELEASE_APPROVED:"0"
    });

    assert.throws(

        ()=>f.binding(),

        /OWNER_AUTH_RELEASE_GATE_DENIED/
    );
});

test("Listener failure does not falsely report ready",async()=>{

    const f=fixture();

    const binding=f.binding();

    try{

        await binding.startRemoteLogout();

        assert.ok(f.calls.listener>=1);

        assert.equal(

            binding.remoteLogoutStatus().ready,

            false
        );

        assert.equal(f.calls.database,0);

    }finally{

        await binding.stopRemoteLogout();
    }
});

test("Enabled unsigned OTP requests fail before database",async()=>{

    const f=fixture();

    const binding=f.binding();

    try{

        for(const route of [SEND,VERIFY]){

            const req={

                url:route,

                method:"POST",

                rawHeaders:[],

                aborted:false
            };

            const res={

                destroyed:false,

                writableEnded:false,

                headersSent:false,

                setHeader(){},

                end(value){

                    this.body=JSON.parse(value);

                    this.writableEnded=true;
                }
            };

            assert.equal(

                await binding.handle(req,res),

                true
            );

            assert.equal(res.statusCode,403);

            assert.equal(

                res.body.status,

                "REQUEST_NOT_AUTHORIZED"
            );
        }

        assert.equal(f.calls.database,0);

    }finally{

        await binding.stopRemoteLogout();
    }
});

test("Unknown route remains untouched",async()=>{

    const f=fixture();

    const binding=f.binding();

    try{

        assert.equal(

            await binding.handle({

                url:"/unrelated-test-route",

                method:"GET"

            },{}),

            false
        );

    }finally{

        await binding.stopRemoteLogout();
    }
});

test("Only established Resend environment variable is used",()=>{

    const source=fs.readFileSync(

        path.join(

            __dirname,

            "../ownerAuthServerBinding.R116.js"
        ),

        "utf8"
    );

    assert.ok(

        source.includes(

            "apiKey:env.PAISARULE_RESEND_API_KEY"
        )
    );

    assert.equal(

        source.includes(

            "apiKey:env.RESEND_API_KEY"
        ),

        false
    );
});