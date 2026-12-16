"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const {randomUUID}=require("node:crypto");

const load=()=>import(
    "./remoteLogoutClientContract.R122.mjs"
);

function conflict(){

    return {

        success:false,

        status:"ALREADY_LOGGED_IN",

        recoveryAvailable:true,

        intentId:randomUUID(),

        recoveryToken:"a".repeat(64),

        maskedEmail:"durxxx171@gmail.com",

        recoveryExpiresAt:
            new Date(Date.now()+600000)
                .toISOString(),

        email:"private.owner171@gmail.com",

        oldSessionToken:"b".repeat(64),

        passwordHash:"private-hash",

        device:{

            deviceName:"Test Laptop",

            platform:"WINDOWS_EXE",

            rawIp:"192.0.2.122",

            location:{

                city:"Test City",

                region:"Test Region",

                countryCode:"IN",

                approximate:true,

                coordinates:"private"
            }
        }
    };
}

function replacement(){

    return {

        success:true,

        status:"OWNER_LOGGED_IN",

        role:"OWNER",

        previousSessionRevoked:true,

        ownerId:randomUUID(),

        businessId:randomUUID(),

        branchId:randomUUID(),

        sessionId:randomUUID(),

        sessionToken:"c".repeat(64),

        username:"testowner",

        expiresAt:
            new Date(Date.now()+3600000)
                .toISOString()
    };
}

for(const platform of [
    "WEBSITE",
    "WINDOWS_EXE",
    "ANDROID_APK"
]){

    test(
        platform+" recovery contract",
        async()=>{

            const m=await load();

            const data=conflict();

            data.device.platform=platform;

            const result=m.recoveryConflict(data);

            assert.equal(
                result.recoveryAvailable,true
            );

            assert.equal(
                result.maskedEmail,
                "durxxx171@gmail.com"
            );

            assert.equal(
                result.device.platform,
                platform
            );

            assert.equal(
                Object.hasOwn(result,"email"),
                false
            );
        }
    );
}

test("Sensitive conflict fields excluded",async()=>{

    const m=await load();

    const data=conflict();

    const result=m.recoveryConflict(data);

    const text=JSON.stringify(result);

    assert.equal(
        text.includes(data.email),
        false
    );

    assert.equal(
        text.includes(data.oldSessionToken),
        false
    );

    assert.equal(
        text.includes(data.passwordHash),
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

test("Unmasked Gmail denied",async()=>{

    const m=await load();

    const data=conflict();

    data.maskedEmail=data.email;

    assert.equal(
        m.recoveryConflict(data)
            .recoveryAvailable,
        false
    );
});

test("Malformed recovery token denied",async()=>{

    const m=await load();

    const data=conflict();

    data.recoveryToken="invalid";

    const result=m.recoveryConflict(data);

    assert.equal(
        result.recoveryAvailable,
        false
    );

    assert.equal(
        Object.hasOwn(result,"recoveryToken"),
        false
    );
});

test("Unknown device uses honest fallback",async()=>{

    const m=await load();

    const data=conflict();

    data.device={};

    const result=m.recoveryConflict(data);

    assert.equal(
        result.device.deviceName,
        "Unknown Device"
    );

    assert.equal(
        result.device.location,
        null
    );
});

test("Untrusted location excluded",async()=>{

    const m=await load();

    const data=conflict();

    data.device.location.approximate=false;

    assert.equal(
        m.recoveryConflict(data)
            .device.location,
        null
    );
});

test("Valid OTP send request accepted",async()=>{

    const m=await load();

    const data={

        intentId:randomUUID(),

        recoveryToken:"a".repeat(64)
    };

    assert.deepEqual(
        m.validateRecoveryRequest("SEND",data),
        data
    );
});

test("Caller supplied Gmail blocked",async()=>{

    const m=await load();

    assert.equal(
        m.validateRecoveryRequest("SEND",{

            intentId:randomUUID(),

            recoveryToken:"a".repeat(64),

            email:"another@gmail.com"
        }),
        null
    );
});

test("Caller supplied owner or session blocked",async()=>{

    const m=await load();

    for(const key of ["ownerId","sessionId"]){

        assert.equal(
            m.validateRecoveryRequest("SEND",{

                intentId:randomUUID(),

                recoveryToken:"a".repeat(64),

                [key]:randomUUID()
            }),
            null
        );
    }
});

test("Six digit OTP preserves leading zero",async()=>{

    const m=await load();

    const data={

        intentId:randomUUID(),

        recoveryToken:"a".repeat(64),

        challengeId:randomUUID(),

        code:"012345"
    };

    assert.deepEqual(
        m.validateRecoveryRequest("VERIFY",data),
        data
    );
});

test("Numeric OTP and malformed code denied",async()=>{

    const m=await load();

    for(const code of [
        123456,"12345","1234567","abcdef"
    ]){

        assert.equal(
            m.validateRecoveryRequest("VERIFY",{

                intentId:randomUUID(),

                recoveryToken:"a".repeat(64),

                challengeId:randomUUID(),

                code
            }),
            null
        );
    }
});

test("Privileged replacement validates Owner scope",async()=>{

    const m=await load();

    const data=replacement();

    assert.deepEqual(
        m.validateReplacement(data),
        data
    );
});

test("Unconfirmed old session revocation denied",async()=>{

    const m=await load();

    const data=replacement();

    data.previousSessionRevoked=false;

    assert.equal(
        m.validateReplacement(data),
        null
    );
});

test("Public response never exposes replacement token",async()=>{

    const m=await load();

    const data=replacement();

    const result=m.publicReplacement(
        data,"d".repeat(64)
    );

    assert.equal(
        result.success,true
    );

    assert.equal(
        result.ownerId,data.ownerId
    );

    assert.equal(
        Object.hasOwn(result,"sessionToken"),
        false
    );

    assert.equal(
        Object.hasOwn(result,"sessionId"),
        false
    );

    assert.equal(
        JSON.stringify(result)
            .includes(data.sessionToken),
        false
    );
});

test("Missing private session binding denied",async()=>{

    const m=await load();

    assert.equal(
        m.publicReplacement(replacement(),null),
        null
    );
});

test("Malformed replacement Owner scope denied",async()=>{

    const m=await load();

    const data=replacement();

    data.branchId="invalid";

    assert.equal(
        m.validateReplacement(data),
        null
    );
});