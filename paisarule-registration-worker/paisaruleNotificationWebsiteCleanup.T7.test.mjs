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



const cleanupAssert=(await import("node:assert/strict")).default;

const cleanupWait=ms=>
    new Promise(resolve=>setTimeout(resolve,ms));

function cleanupDeferred(){
    let resolve;

    const promise=new Promise(r=>{
        resolve=r;
    });

    return {promise,resolve};
}

function cleanupFixture({
    status=200,
    mime="application/json",
    redirected=false,
    stalledCancel=false
}={}){
    let cancellations=0;

    const stream=new ReadableStream({
        cancel(){
            cancellations++;

            if(stalledCancel){
                return new Promise(()=>{});
            }
        }
    });

    const response=new Response(stream,{
        status,
        headers:{"Content-Type":mime}
    });

    if(redirected){
        Object.defineProperty(
            response,
            "redirected",
            {value:true}
        );
    }

    return {
        response,
        cancellations:()=>cancellations
    };
}

async function cleanupUntil(predicate){
    const end=performance.now()+3000;

    while(!predicate()){
        if(performance.now()>=end){
            throw Error("CLEANUP_OBSERVATION_TIMEOUT");
        }

        await cleanupWait(10);
    }
}

async function cleanupDenied(response){
    cleanupAssert.equal(response.status,503);

    const data=await response.json();

    cleanupAssert.equal(data.success,false);
    cleanupAssert.equal(
        data.error,
        "RECONCILIATION_REQUIRED"
    );
}

let cleanupPassed=0;

async function cleanupTest(name,fn){
    await fn();

    cleanupPassed++;

    console.log(
        "INTEGRATED_CLEANUP_PASS "+
        cleanupPassed+": "+name
    );
}


for(const entry of [
    {
        name:"Website invalid status cancels unread body",
        options:{status:500}
    },
    {
        name:"Website invalid MIME cancels unread body",
        options:{mime:"text/plain"}
    },
    {
        name:"Website redirected HTTP 200 cancels body",
        options:{redirected:true}
    },
    {
        name:"Website redirect status cancels body",
        options:{status:302}
    },
    {
        name:"Website stalled cancellation does not block",
        options:{
            mime:"text/plain",
            stalledCancel:true
        }
    }
]){
    await cleanupTest(entry.name,async()=>{
        const f=cleanupFixture(entry.options);

        const handle=gateway({
            response:()=>f.response
        });

        const started=performance.now();

        await cleanupDenied(
            await handle(request(),env)
        );

        cleanupAssert.equal(
            f.cancellations(),1
        );

        cleanupAssert.ok(
            performance.now()-started<5000
        );
    });
}

await cleanupTest(
    "Website late upstream response is cancelled",
    async()=>{
        const f=cleanupFixture();
        const deferred=cleanupDeferred();

        let dispatched=0;

        const handle=gateway({
            response:()=>{
                dispatched++;
                return deferred.promise;
            }
        });

        const started=performance.now();

        const pending=handle(request(),env);

        await cleanupUntil(()=>dispatched===1);

        await cleanupDenied(await pending);

        const elapsed=performance.now()-started;

        cleanupAssert.ok(
            elapsed>=14500 && elapsed<25000,
            "Original production deadline required"
        );

        deferred.resolve(f.response);

        await cleanupUntil(
            ()=>f.cancellations()===1
        );

        cleanupAssert.equal(dispatched,1);

        console.log("WEBSITE_LATE_RESPONSE_CANCELLED=true");
    }
);

cleanupAssert.equal(cleanupPassed,6);

console.log(
    "TOTAL_WEBSITE_CLEANUP_PASS="+cleanupPassed
);
