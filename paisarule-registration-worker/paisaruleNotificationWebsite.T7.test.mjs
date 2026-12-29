import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";

import {
    createNotificationGateway
} from "./paisaruleNotificationGateway.T7.mjs";

const require=createRequire(import.meta.url);

const server=require(
    "../paisarule-api/paisaruleNotificationOwnerHttp.T7.cjs"
);

const sourceUrl=new URL(
    "./paisaruleNotificationGateway.T7.mjs",
    import.meta.url
);

const originalSource=await readFile(sourceUrl,"utf8");

const ROUTE="/owner/notifications/customer";
const WEB="https://paisarule.com";
const API="https://api.paisarule.com";

const token="a".repeat(64);
const secret="b".repeat(64);
const authorization="Bearer "+token;

const env=Object.freeze({
    PAISARULE_NOTIFICATION_RELEASE_APPROVED:"1",
    PAISARULE_NOTIFICATION_GATEWAY_SECRET:secret
});

/*
 * Test-only copy of the original module.
 * Production exports and source files remain unchanged.
 */

const isolatedSource=originalSource.replace(
    /(\bfrom\s*["'])(\.\/[^"']+)(["'])/g,
    (_,start,path,end)=>
        start+new URL(path,sourceUrl).href+end
);

const helperSource=isolatedSource+
    "\nexport {cookieToken,bindingFor};\n";

const helpers=await import(
    "data:text/javascript;base64,"+
    Buffer.from(helperSource).toString("base64")
);

assert.equal(typeof helpers.cookieToken,"function");
assert.equal(typeof helpers.bindingFor,"function");

const candidates=new Set();

for(const match of originalSource.matchAll(
    /["']([A-Za-z_][A-Za-z0-9_.-]{1,100})["']/g
)){
    const name=match[1];

    if(/session|owner|auth|cookie|paisarule/i.test(name)){
        candidates.add(name);
    }
}

for(const match of originalSource.matchAll(
    /([A-Za-z_][A-Za-z0-9_.-]{1,100})=/g
)){
    candidates.add(match[1]);
}

const validCookies=[];

for(const name of candidates){
    const request=new Request(WEB+ROUTE,{
        headers:{Cookie:name+"="+token}
    });

    try{
        if(await helpers.cookieToken(request)===token){
            validCookies.push(name);
        }
    }catch{}
}

assert.equal(
    validCookies.length,
    1,
    "Exact cookie name not uniquely resolved"
);

const cookieName=validCookies[0];
const cookie=cookieName+"="+token;

const binding=await helpers.bindingFor(token);

assert.equal(typeof binding,"string");
assert.match(binding,/^[a-f0-9]{64}$/);

console.log("PASS: Original cookie authority resolved");
console.log("PASS: Original binding authority reused");

let passed=0;
let calls=0;
let admissions=0;

const seen=new Set();

const verifier=server.createNotificationGatewayVerifier({
    secretHex:secret,
    now:Date.now,
    nonceAdmission:{
        async admit(input){
            if(seen.has(input.nonceKey))return false;
            seen.add(input.nonceKey);
            admissions++;
            return true;
        }
    }
});

const day="2026-12-26";
const customerId="PAISA-CUS-000001";

function validData(request){
    switch(request.action){
        case "list":
            return {
                today:day,
                keepFrom:"2026-11-26",
                selectedDate:request.date??day,
                unreadCount:"0",
                totalCount:"0",
                sentCount:"0",
                failedCount:"0",
                deliveredCount:"0",
                rows:[]
            };

        case "markRead":
            return {status:"READ"};

        case "markAllRead":
            return {status:"READ",markedCount:0};

        case "preference":
            return {
                customerId:request.customerId,
                registeredEmail:"customer@example.invalid",
                enabled:false,
                eligibleToEnable:true,
                verificationRequired:false,
                verificationReason:null,
                emailVerifiedAt:null,
                consentAt:null,
                firstEnabledAt:null,
                lastEnabledAt:null,
                lastDisabledAt:null,
                revision:"0"
            };

        case "toggle":
            return {
                changed:true,
                enabled:request.enabled,
                revision:"1",
                firstEnabledAt:null,
                lastEnabledAt:null,
                lastDisabledAt:null
            };

        default:
            throw Error("INVALID_FIXTURE_ACTION");
    }
}

function jsonResponse(data,status=200){
    return new Response(JSON.stringify(data),{
        status,
        headers:{
            "Content-Type":"application/json; charset=utf-8"
        }
    });
}

function request({
    raw='{"action":"list"}',
    headers={},
    path=ROUTE
}={}){
    const h=new Headers({
        Origin:WEB,
        "Sec-Fetch-Site":"same-origin",
        "Content-Type":"application/json",
        Cookie:cookie,
        "X-Paisarule-Session-Binding":binding
    });

    for(const [key,value] of Object.entries(headers)){
        if(value===null)h.delete(key);
        else h.set(key,value);
    }

    return new Request(WEB+path,{
        method:"POST",
        headers:h,
        body:raw
    });
}

function gateway({
    inspect=null,
    response=null,
    fail=false
}={}){
    return createNotificationGateway({
        async fetchUpstream(input,init){
            calls++;

            assert.equal(input,API+ROUTE);
            assert.equal(init.method,"POST");
            assert.equal(init.redirect,"manual");

            const headers=Object.fromEntries(
                new Headers(init.headers).entries()
            );

            assert.equal(headers.authorization,authorization);
            assert.equal(headers.cookie,undefined);

            assert.equal(
                await verifier({
                    method:"POST",
                    url:ROUTE,
                    headers
                },Buffer.from(init.body)),
                true
            );

            const raw=new TextDecoder().decode(init.body);
            const data=JSON.parse(raw);

            if(inspect)inspect(data,raw,headers);

            if(fail)throw Error("MOCK_TRANSPORT_FAILURE");

            return response
                ? response(data)
                : jsonResponse({
                    success:true,
                    data:validData(data)
                });
        }
    });
}

async function test(name,fn){
    await fn();
    passed++;
    console.log("PASS "+passed+": "+name);
}

async function deny(req,environment=env){
    const before=calls;
    const result=await gateway()(req,environment);

    assert.ok(result.status>=400);
    assert.equal(calls,before);

    return result;
}

await test("Authenticated exact signed Website dispatch",async()=>{
    const before=calls;
    const beforeAdmissions=admissions;
    const raw=' { "action" : "list" } ';

    const result=await gateway({
        inspect(data,actual){
            assert.equal(data.action,"list");
            assert.equal(actual,raw);
        }
    })(request({raw}),env);

    assert.equal(result.status,200);
    assert.equal(calls,before+1);
    assert.equal(admissions,beforeAdmissions+1);

    assert.deepEqual(await result.json(),{
        success:true,
        data:validData({action:"list"})
    });
});

await test("Website all five actions authenticated",async()=>{
    const actions=[
        {action:"list"},
        {action:"markRead",notificationId:"1"},
        {action:"markAllRead"},
        {action:"preference",customerId},
        {action:"toggle",customerId,enabled:true}
    ];

    for(const action of actions){
        const before=calls;

        const result=await gateway({
            inspect(data){
                assert.deepEqual(data,action);
            }
        })(
            request({raw:JSON.stringify(action)}),
            env
        );

        assert.equal(result.status,200);
        assert.equal(calls,before+1);

        assert.deepEqual(await result.json(),{
            success:true,
            data:validData(action)
        });
    }
});

await test("Missing Website cookie denied",async()=>{
    await deny(request({
        headers:{Cookie:null}
    }));
});

await test("Malformed Website cookie denied",async()=>{
    await deny(request({
        headers:{Cookie:cookieName+"=invalid"}
    }));
});

await test("Missing Website binding denied",async()=>{
    await deny(request({
        headers:{"X-Paisarule-Session-Binding":null}
    }));
});

await test("Invalid Website binding denied",async()=>{
    await deny(request({
        headers:{
            "X-Paisarule-Session-Binding":"0".repeat(64)
        }
    }));
});

await test("Foreign cookie binding denied",async()=>{
    await deny(request({
        headers:{
            Cookie:cookieName+"="+"c".repeat(64)
        }
    }));
});

await test("Notification release approval required",async()=>{
    await deny(request(),{
        ...env,
        PAISARULE_NOTIFICATION_RELEASE_APPROVED:"0"
    });
});

await test("Dedicated signing secret required",async()=>{
    await deny(request(),{
        ...env,
        PAISARULE_NOTIFICATION_GATEWAY_SECRET:undefined,
        PAISARULE_CUSTOMER_WRITE_GATEWAY_SECRET:secret
    });
});

await test("Forged notification signature denied",async()=>{
    await deny(request({
        headers:{
            "X-Paisarule-Notification-Signature":
                "0".repeat(64)
        }
    }));
});

await test("Malformed Website JSON denied",async()=>{
    await deny(request({raw:"{invalid"}));
});

await test("Oversized Website request denied",async()=>{
    await deny(request({raw:"x".repeat(8193)}));
});

await test("Website response private field denied",async()=>{
    const before=calls;

    const result=await gateway({
        response:data=>jsonResponse({
            success:true,
            data:{
                ...validData(data),
                ownerId:"PRIVATE_TEST_VALUE"
            }
        })
    })(request(),env);

    assert.equal(result.status,503);
    assert.equal(calls,before+1);

    assert.equal(
        (await result.text()).includes("PRIVATE_TEST_VALUE"),
        false
    );
});

await test("Website incomplete response denied",async()=>{
    const result=await gateway({
        response:()=>jsonResponse({success:true})
    })(request(),env);

    assert.equal(result.status,503);
});

await test("Website foreign customer response denied",async()=>{
    const result=await gateway({
        response:data=>jsonResponse({
            success:true,
            data:{
                ...validData(data),
                customerId:"PAISA-CUS-000002"
            }
        })
    })(
        request({
            raw:JSON.stringify({
                action:"preference",
                customerId
            })
        }),
        env
    );

    assert.equal(result.status,503);
});

await test("Website legitimate consent error preserved",async()=>{
    const result=await gateway({
        response:()=>jsonResponse({
            success:false,
            error:"CONSENT_REQUIRED"
        },409)
    })(
        request({
            raw:JSON.stringify({
                action:"toggle",
                customerId,
                enabled:true
            })
        }),
        env
    );

    assert.equal(result.status,409);

    assert.deepEqual(await result.json(),{
        success:false,
        error:"CONSENT_REQUIRED"
    });
});

await test("Website upstream redirect denied",async()=>{
    const result=await gateway({
        response:()=>new Response(null,{
            status:302,
            headers:{
                Location:"https://example.invalid"
            }
        })
    })(request(),env);

    assert.equal(result.status,503);
});

await test("Website transport failure never retried",async()=>{
    const before=calls;

    const result=await gateway({
        fail:true
    })(request(),env);

    assert.equal(result.status,503);
    assert.equal(calls,before+1);
});

assert.equal(passed,18);
assert.equal(admissions,calls);

console.log("TOTAL_PASS="+passed);
console.log("MOCK_UPSTREAM_CALLS="+calls);
console.log("CRYPTO_NONCE_ADMISSIONS="+admissions);
console.log("WEBSITE_AUTH_TRANSPORT_COMPLETE");