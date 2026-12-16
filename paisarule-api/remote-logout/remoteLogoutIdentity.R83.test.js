"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const {
    randomUUID,
    randomBytes
}=require("node:crypto");

const {
    createRemoteLogoutIdentity,
    publicDevice
}=require("./remoteLogoutIdentity.R83.js");

function fixture() {

    const now=1800000000000;

    const registrationIntentId=randomUUID();

    const owner={

        owner_id:randomUUID(),

        business_id:randomUUID(),

        branch_id:randomUUID(),

        username:"testuser",

        password_hash:"synthetic-test-hash"
    };

    const recipient={

        verified:true,

        registrationIntentId,

        approvalStatus:"SELF_REGISTERED",

        username:owner.username,

        email:"testuser@gmail.com"
    };

    const session={

        session_id:randomUUID(),

        owner_id:owner.owner_id,

        branch_id:owner.branch_id,

        revoked_at:null,

        created_at:new Date(now-60000),

        updated_at:new Date(now),

        expires_at:new Date(now+3600000),

        device_name:"GIRI",

        device_platform:"WINDOWS_EXE",

        device_os:"Windows 11",

        location_city:"Tirupati",

        location_region:"Andhra Pradesh",

        location_country_code:"IN",

        location_source:
            "CLOUDFLARE_IP_APPROXIMATE",

        token_digest:"private-session-digest"
    };

    const service=createRemoteLogoutIdentity({

        secretHex:randomBytes(32)
            .toString("hex"),

        async verifiedRecipient(client,id) {

            return id===registrationIntentId
                ? recipient
                : null;
        }
    });

    const client={

        async query() {

            return {
                rows:[{
                    now_ms:String(now)
                }]
            };
        }
    };

    const input={

        client,

        owner,

        registrationIntentId,

        session
    };

    return {
        service,
        input,
        owner,
        session,
        recipient,
        now
    };
}

test("Verified owner receives scoped recovery intent",async()=>{

    const f=fixture();

    const result=await f.service.createIntent(f.input);

    assert.equal(
        result.record.ownerId,
        f.owner.owner_id
    );

    assert.equal(
        result.record.targetSessionId,
        f.session.session_id
    );

    assert.equal(
        result.publicData.status,
        "ALREADY_LOGGED_IN"
    );
});

test("Recovery intent expires in ten minutes",async()=>{

    const f=fixture();

    const r=await f.service.createIntent(f.input);

    assert.equal(
        r.record.expiresAt-r.record.createdAt,
        600000
    );
});

test("Recovery token is not stored in database record",async()=>{

    const f=fixture();

    const r=await f.service.createIntent(f.input);

    assert.equal(
        JSON.stringify(r.record)
            .includes(r.publicData.recoveryToken),
        false
    );

    assert.equal(
        f.service.tokenDigest(
            r.publicData.recoveryToken
        ),
        r.record.intentDigest
    );
});

test("Registered Gmail is masked in public response",async()=>{

    const f=fixture();

    const r=await f.service.createIntent(f.input);

    assert.equal(
        r.publicData.maskedEmail,
        "t******@gmail.com"
    );

    assert.equal(
        JSON.stringify(r.publicData)
            .includes(f.recipient.email),
        false
    );
});

test("Password hash and old session token remain private",async()=>{

    const f=fixture();

    const r=await f.service.createIntent(f.input);

    const json=JSON.stringify(r.publicData);

    assert.equal(
        json.includes(f.owner.password_hash),
        false
    );

    assert.equal(
        json.includes(f.session.token_digest),
        false
    );
});

test("Wrong owner session rejected",async()=>{

    const f=fixture();

    f.session.owner_id=randomUUID();

    assert.equal(
        await f.service.createIntent(f.input),
        null
    );
});

test("Wrong branch session rejected",async()=>{

    const f=fixture();

    f.session.branch_id=randomUUID();

    assert.equal(
        await f.service.createIntent(f.input),
        null
    );
});

test("Unverified registered Gmail rejected",async()=>{

    const f=fixture();

    f.recipient.verified=false;

    assert.equal(
        await f.service.createIntent(f.input),
        null
    );
});

test("Different registration recipient rejected",async()=>{

    const f=fixture();

    f.recipient.registrationIntentId=randomUUID();

    assert.equal(
        await f.service.createIntent(f.input),
        null
    );
});

test("Different username rejected",async()=>{

    const f=fixture();

    f.recipient.username="otheruser";

    assert.equal(
        await f.service.createIntent(f.input),
        null
    );
});

test("Non-Gmail recipient rejected",async()=>{

    const f=fixture();

    f.recipient.email="test@example.com";

    assert.equal(
        await f.service.createIntent(f.input),
        null
    );
});

test("Expired previous session rejected",async()=>{

    const f=fixture();

    f.session.expires_at=new Date(f.now);

    assert.equal(
        await f.service.createIntent(f.input),
        null
    );
});

test("Revoked previous session rejected",async()=>{

    const f=fixture();

    f.session.revoked_at=new Date(f.now);

    assert.equal(
        await f.service.createIntent(f.input),
        null
    );
});

test("Changed password invalidates credential binding",async()=>{

    const f=fixture();

    const before=await f.service.resolveIdentity(f.input);

    f.owner.password_hash="changed-hash";

    const after=await f.service.resolveIdentity(f.input);

    assert.notEqual(
        before.credentialBindingDigest,
        after.credentialBindingDigest
    );
});

test("Changed email invalidates recipient binding",async()=>{

    const f=fixture();

    const before=await f.service.resolveIdentity(f.input);

    f.recipient.email="changed@gmail.com";

    const after=await f.service.resolveIdentity(f.input);

    assert.notEqual(
        before.recipientDigest,
        after.recipientDigest
    );
});

test("Device name and approximate location returned",()=>{

    const f=fixture();

    const device=publicDevice(f.session);

    assert.equal(device.deviceName,"GIRI");

    assert.equal(
        device.location.city,
        "Tirupati"
    );

    assert.equal(
        device.location.approximate,
        true
    );
});

test("Missing device data uses honest fallback",()=>{

    const device=publicDevice({});

    assert.equal(
        device.deviceName,
        "Previous Device"
    );

    assert.equal(device.platform,"UNKNOWN");

    assert.equal(
        device.location.approximate,
        false
    );
});

test("Untrusted location omitted",()=>{

    const f=fixture();

    f.session.location_source="CLIENT_INPUT";

    const device=publicDevice(f.session);

    assert.equal(device.location.city,null);

    assert.equal(
        device.location.countryCode,
        null
    );
});

test("Unsafe device display text rejected",()=>{

    const device=publicDevice({

        device_name:"<script>",

        device_os:"Windows\nInjected"
    });

    assert.equal(
        device.deviceName,
        "Previous Device"
    );

    assert.equal(
        device.operatingSystem,
        null
    );
});

test("Recovery token malformed input rejected",()=>{

    const f=fixture();

    assert.equal(
        f.service.tokenDigest("invalid"),
        null
    );
});

test("Missing server secret rejected",()=>{

    assert.throws(
        ()=>createRemoteLogoutIdentity(),
        /RECOVERY_SECURITY_REQUIRED/
    );
});