import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
import {createRequire} from "node:module";

import {
    signNotificationRequest,
    ROUTE,
    DOMAIN,
    MAX_BODY
} from "./paisaruleNotificationGatewaySigner.T7.mjs";

const require = createRequire(import.meta.url);

const server = require(
    "../paisarule-api/paisaruleNotificationOwnerHttp.T7.cjs"
);

const secretHex = "b".repeat(64);
const authorization = "Bearer "+"a".repeat(64);
const time = 1798284300000;
const seen = new Set();

let admitted = 0;
let passed = 0;

const verifier = server.createNotificationGatewayVerifier({
    secretHex,
    now:()=>time,
    nonceAdmission:{
        async admit(input){
            assert.equal(input.maxClockSkewSeconds,30);
            assert.equal(input.ttlSeconds,90);

            if(seen.has(input.nonceKey)) return false;

            seen.add(input.nonceKey);
            admitted++;
            return true;
        }
    }
});

const base = {
    authorization,
    secretHex,
    now:()=>time,
    cryptoImpl:webcrypto
};

const encode = value =>
    new TextEncoder().encode(JSON.stringify(value));

async function sign(input={action:"list"}){
    return signNotificationRequest({
        ...base,
        raw:encode(input)
    });
}

function request(signed,overrides={}){
    return {
        method:"POST",
        url:ROUTE,
        headers:Object.fromEntries(
            Object.entries(signed.headers)
                .map(([k,v])=>[k.toLowerCase(),v])
        ),
        ...overrides
    };
}

async function verify(signed,req=request(signed)){
    return verifier(req,Buffer.from(signed.body));
}

async function test(name,fn){
    await fn();
    passed++;
    console.log("PASS "+passed+": "+name);
}

await test("Exact server route and domain",async()=>{
    assert.equal(ROUTE,server.ROUTE);
    assert.equal(DOMAIN,server.DOMAIN);
});

await test("Server accepts dedicated signer",async()=>{
    assert.equal(await verify(await sign()),true);
});

await test("Replay denied",async()=>{
    const signed=await sign();
    assert.equal(await verify(signed),true);
    assert.equal(await verify(signed),false);
});

await test("Body substitution denied before nonce admission",async()=>{
    const signed=await sign();
    const before=admitted;

    assert.equal(
        await verifier(
            request(signed),
            Buffer.from('{"action":"markAllRead"}')
        ),
        false
    );

    assert.equal(admitted,before);
});

await test("Wrong method denied",async()=>{
    const signed=await sign();
    assert.equal(
        await verify(signed,request(signed,{method:"GET"})),
        false
    );
});

await test("Wrong route denied",async()=>{
    const signed=await sign();
    assert.equal(
        await verify(signed,request(signed,{url:ROUTE+"?x=1"})),
        false
    );
});

await test("Wrong signing secret denied",async()=>{
    const signed=await signNotificationRequest({
        ...base,
        secretHex:"c".repeat(64),
        raw:encode({action:"list"})
    });

    assert.equal(await verify(signed),false);
});

await test("Authorization substitution denied",async()=>{
    const signed=await sign();
    const req=request(signed);
    req.headers.authorization="Bearer "+"d".repeat(64);

    assert.equal(await verify(signed,req),false);
});

await test("Expired signature denied",async()=>{
    const signed=await signNotificationRequest({
        ...base,
        now:()=>time-30001,
        raw:encode({action:"list"})
    });

    assert.equal(await verify(signed),false);
});

await test("Future signature denied",async()=>{
    const signed=await signNotificationRequest({
        ...base,
        now:()=>time+30001,
        raw:encode({action:"list"})
    });

    assert.equal(await verify(signed),false);
});

await test("Invalid bearer rejected locally",async()=>{
    await assert.rejects(
        signNotificationRequest({
            ...base,
            authorization:"Bearer invalid",
            raw:encode({action:"list"})
        }),
        /NOTIFICATION_SESSION_REQUIRED/
    );
});

await test("Invalid secret rejected locally",async()=>{
    await assert.rejects(
        signNotificationRequest({
            ...base,
            secretHex:"invalid",
            raw:encode({action:"list"})
        }),
        /NOTIFICATION_GATEWAY_SECRET_REQUIRED/
    );
});

await test("Oversized body rejected locally",async()=>{
    await assert.rejects(
        signNotificationRequest({
            ...base,
            raw:new Uint8Array(MAX_BODY+1)
        }),
        /INVALID_NOTIFICATION_BODY/
    );
});

await test("Empty body rejected locally",async()=>{
    await assert.rejects(
        signNotificationRequest({
            ...base,
            raw:new Uint8Array(0)
        }),
        /INVALID_NOTIFICATION_BODY/
    );
});

await test("Exact 8192 byte signing boundary",async()=>{
    const raw=new Uint8Array(MAX_BODY).fill(32);

    const signed=await signNotificationRequest({
        ...base,raw
    });

    assert.equal(signed.body.length,MAX_BODY);
    assert.equal(await verify(signed),true);
});

await test("Original input mutation cannot change signed body",async()=>{
    const raw=encode({action:"list"});

    const pending=signNotificationRequest({
        ...base,raw
    });

    raw.fill(0);

    const signed=await pending;

    assert.equal(
        new TextDecoder().decode(signed.body),
        '{"action":"list"}'
    );

    assert.equal(await verify(signed),true);
});

await test("All five notification actions sign correctly",async()=>{
    const actions=[
        {action:"list"},
        {
            action:"markRead",
            notificationId:"11111111-1111-4111-8111-111111111111"
        },
        {action:"markAllRead"},
        {action:"preference",customerId:"PAISA-CUS-100001"},
        {
            action:"toggle",
            customerId:"PAISA-CUS-100001",
            enabled:true
        }
    ];

    for(const action of actions){
        assert.equal(await verify(await sign(action)),true);
    }
});

await test("Duplicate protected headers denied",async()=>{
    const signed=await sign();

    const req=request(signed,{
        rawHeaders:[
            "Authorization",authorization,
            "authorization",authorization
        ]
    });

    assert.equal(await verify(signed,req),false);
});

await test("Unique nonce generated for each request",async()=>{
    const a=await sign();
    const b=await sign();

    assert.notEqual(
        a.headers["X-Paisarule-Notification-Nonce"],
        b.headers["X-Paisarule-Notification-Nonce"]
    );
});

await test("Customer signature headers never emitted",async()=>{
    const signed=await sign();

    assert.equal(
        Object.keys(signed.headers).some(
            key=>key.toLowerCase().includes("paisarule-customer")
        ),
        false
    );
});

assert.equal(passed,20);
console.log("TOTAL_PASS="+passed);
console.log("NOTIFICATION_SIGNER_REGRESSION_COMPLETE");