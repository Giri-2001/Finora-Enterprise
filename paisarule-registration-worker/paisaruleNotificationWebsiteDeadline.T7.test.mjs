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


const securityAssert = (await import("node:assert/strict")).default;

let securityPassed=0;

async function securityTest(name,operation){
    await operation();
    securityPassed++;
    console.log("SECURITY_PASS "+securityPassed+": "+name);
}

const securityKeys=[
    "PAISARULE_CUSTOMER_GATEWAY_SECRET",
    "PAISARULE_CUSTOMER_WRITE_GATEWAY_SECRET",
    "PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX",
    "PAISARULE_OWNER_AUTH_RATE_SECRET_HEX"
];

const securityBaseEnv={
    PAISARULE_NOTIFICATION_RELEASE_APPROVED:"1",
    PAISARULE_NOTIFICATION_GATEWAY_SECRET:"b".repeat(64)
};

function securityGateway(fetchImplementation){
    return createNotificationGateway({
        fetchUpstream:fetchImplementation
    });
}

async function securityRequest(options={}){
    return await request(options);
}

function securityDelay(ms){
    return new Promise(resolve=>setTimeout(resolve,ms));
}

function securityStreamRequest(base,stream){
    const headers=new Headers(base.headers);
    headers.delete("content-length");

    return new Request(base.url,{
        method:"POST",
        headers,
        body:stream,
        duplex:"half"
    });
}

async function securityError(response,status){
    securityAssert.equal(response.status,status);
    const data=await response.json();
    securityAssert.equal(data.success,false);
    securityAssert.equal(typeof data.error,"string");
    return data;
}

for(const key of securityKeys){
    await securityTest(
        "Website rejects reused secret: "+key,
        async()=>{
            let calls=0;

            const handler=securityGateway(async()=>{
                calls++;
                throw Error("UNEXPECTED_UPSTREAM");
            });

            const response=await handler(
                await securityRequest(),
                {
                    ...securityBaseEnv,
                    [key]:"B".repeat(64)
                }
            );

            await securityError(response,503);
            securityAssert.equal(calls,0);
        }
    );
}

await securityTest(
    "Website streamed overflow returns HTTP 413",
    async()=>{
        let calls=0;

        const handler=securityGateway(async()=>{
            calls++;
            throw Error("UNEXPECTED_UPSTREAM");
        });

        const stream=new ReadableStream({
            start(controller){
                controller.enqueue(new Uint8Array(4096));
                controller.enqueue(new Uint8Array(4097));
                controller.close();
            }
        });

        const response=await handler(
            securityStreamRequest(
                await securityRequest(),
                stream
            ),
            securityBaseEnv
        );

        const data=await securityError(response,413);

        securityAssert.equal(
            data.error,
            "BODY_LIMIT_EXCEEDED"
        );

        securityAssert.equal(calls,0);
    }
);

await securityTest(
    "Website stalled request cancels at production deadline",
    async()=>{
        let calls=0,cancelled=false;

        const handler=securityGateway(async()=>{
            calls++;
            throw Error("UNEXPECTED_UPSTREAM");
        });

        const stream=new ReadableStream({
            pull(){
                return new Promise(()=>{});
            },
            cancel(){
                cancelled=true;
            }
        });

        const started=performance.now();

        const response=await handler(
            securityStreamRequest(
                await securityRequest(),
                stream
            ),
            securityBaseEnv
        );

        await securityError(response,503);

        const elapsed=performance.now()-started;

        securityAssert.ok(elapsed>=14500);
        securityAssert.ok(elapsed<25000);
        securityAssert.equal(calls,0);
        securityAssert.equal(cancelled,true);
    }
);

await securityTest(
    "Website stalled upstream is aborted without retry",
    async()=>{
        let calls=0,aborted=false;

        const handler=securityGateway(async(input,init)=>{
            calls++;

            init.signal.addEventListener(
                "abort",
                ()=>{aborted=true;},
                {once:true}
            );

            return new Promise(()=>{});
        });

        const started=performance.now();

        const response=await handler(
            await securityRequest(),
            securityBaseEnv
        );

        const data=await securityError(response,503);

        securityAssert.equal(
            data.error,
            "RECONCILIATION_REQUIRED"
        );

        securityAssert.ok(performance.now()-started>=14500);
        securityAssert.ok(performance.now()-started<25000);
        securityAssert.equal(calls,1);
        securityAssert.equal(aborted,true);
    }
);

await securityTest(
    "Website stalled response body cancels without retry",
    async()=>{
        let calls=0,cancelled=false;

        const handler=securityGateway(async()=>{
            calls++;

            return new Response(
                new ReadableStream({
                    pull(){
                        return new Promise(()=>{});
                    },
                    cancel(){
                        cancelled=true;
                    }
                }),
                {
                    status:200,
                    headers:{
                        "Content-Type":"application/json"
                    }
                }
            );
        });

        const response=await handler(
            await securityRequest(),
            securityBaseEnv
        );

        const data=await securityError(response,503);

        securityAssert.equal(
            data.error,
            "RECONCILIATION_REQUIRED"
        );

        securityAssert.equal(calls,1);
        securityAssert.equal(cancelled,true);
    }
);

await securityTest(
    "Website late upstream completion cannot change timeout result",
    async()=>{
        let calls=0,complete;

        const handler=securityGateway(async()=>{
            calls++;

            return new Promise(resolve=>{
                complete=resolve;
            });
        });

        const response=await handler(
            await securityRequest(),
            securityBaseEnv
        );

        const data=await securityError(response,503);

        securityAssert.equal(
            data.error,
            "RECONCILIATION_REQUIRED"
        );

        securityAssert.equal(typeof complete,"function");

        complete(
            new Response(
                JSON.stringify({
                    success:true,
                    data:{status:"READ"}
                }),
                {
                    status:200,
                    headers:{
                        "Content-Type":"application/json"
                    }
                }
            )
        );

        await securityDelay(30);

        securityAssert.equal(calls,1);
    }
);

securityAssert.equal(securityPassed,9);

console.log("TOTAL_SECURITY_PASS="+securityPassed);
console.log("WEBSITE_DEADLINE_SECURITY_COMPLETE");
