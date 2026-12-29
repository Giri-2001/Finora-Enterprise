import assert from "node:assert/strict";
import {createHash,webcrypto} from "node:crypto";
import {createRequire} from "node:module";

import {
    createNotificationGateway,
    isNotificationRoute
} from "./paisaruleNotificationGateway.T7.mjs";

import {
    createNativeNotificationGateway
} from "../paisarule-native/worker/nativeNotificationGateway.T7.mjs";

const require=createRequire(import.meta.url);

const server=require(
    "../paisarule-api/paisaruleNotificationOwnerHttp.T7.cjs"
);

const ROUTE="/owner/notifications/customer";
const NATIVE="https://native-api.paisarule.com/native/v1";
const WEB="https://paisarule.com";
const API="https://api.paisarule.com";

const token="a".repeat(64);
const secret="b".repeat(64);
const authorization="Bearer "+token;

const binding=createHash("sha256")
    .update("PAISARULE_NATIVE_BINDING_V1:"+token)
    .digest("hex");

const env=Object.freeze({
    PAISARULE_NATIVE_ENABLED:"1",
    PAISARULE_NOTIFICATION_RELEASE_APPROVED:"1",
    PAISARULE_NOTIFICATION_GATEWAY_SECRET:secret
});

const validSession=Object.freeze({
    success:true,
    status:"OWNER_SESSION_VALID",
    role:"OWNER",
    ownerId:"11111111-1111-4111-8111-111111111111",
    businessId:"22222222-2222-4222-8222-222222222222",
    branchId:"33333333-3333-4333-8333-333333333333",
    binding
});

let passed=0;
let fetchCalls=0;
let sessionCalls=0;
let fallbackCalls=0;
let admitted=0;

const seen=new Set();

const verifier=server.createNotificationGatewayVerifier({
    secretHex:secret,
    now:Date.now,
    nonceAdmission:{
        async admit(input){
            if(seen.has(input.nonceKey))return false;
            seen.add(input.nonceKey);
            admitted++;
            return true;
        }
    }
});

const fixtureDay="2026-12-26";
const fixtureCustomer="PAISA-CUS-000001";

function validNotificationData(request){
    switch(request.action){
        case "list":
            return {
                today:fixtureDay,
                keepFrom:"2026-11-26",
                selectedDate:request.date??fixtureDay,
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
            throw Error("UNEXPECTED_FIXTURE_ACTION");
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

function nativeRequest({
    path=ROUTE,
    method="POST",
    body='{"action":"list"}',
    headers={},
    trusted=true,
    origin=NATIVE
}={}){
    const h=new Headers({
        "Authorization":authorization,
        "Content-Type":"application/json",
        "X-Paisarule-Session-Binding":binding,
        "CF-Connecting-IP":"192.0.2.10"
    });

    for(const [key,value] of Object.entries(headers)){
        if(value===null)h.delete(key);
        else h.set(key,value);
    }

    const request=new Request(origin+path,{
        method,
        headers:h,
        ...(method==="GET"||method==="HEAD"?{}:{body})
    });

    if(trusted){
        Object.defineProperty(request,"cf",{
            value:Object.freeze({colo:"HYD"})
        });
    }

    return request;
}

function websiteRequest({
    path=ROUTE,
    method="POST",
    headers={},
    body='{"action":"list"}'
}={}){
    const h=new Headers({
        "Origin":WEB,
        "Sec-Fetch-Site":"same-origin",
        "Content-Type":"application/json"
    });

    for(const [key,value] of Object.entries(headers)){
        if(value===null)h.delete(key);
        else h.set(key,value);
    }

    return new Request(WEB+path,{
        method,
        headers:h,
        ...(method==="GET"||method==="HEAD"?{}:{body})
    });
}

async function verifyUpstream(input,init){
    assert.equal(input,API+ROUTE);
    assert.equal(init.method,"POST");
    assert.equal(init.redirect,"manual");

    const headers=Object.fromEntries(
        new Headers(init.headers).entries()
    );

    assert.equal(headers.authorization,authorization);

    assert.equal(
        Object.keys(headers).some(
            h=>h.startsWith("x-pr-write-")
        ),
        false
    );

    assert.equal(
        await verifier({
            method:"POST",
            url:ROUTE,
            headers
        },Buffer.from(init.body)),
        true
    );

    return JSON.parse(
        new TextDecoder().decode(init.body)
    );
}

function nativeGateway({
    session=validSession,
    response=null,
    inspect=null,
    upstreamError=false
}={}){
    return createNativeNotificationGateway({
        async existingFetch(){
            fallbackCalls++;
            return new Response("EXISTING_ROUTE",{status:202});
        },

        async verifyNativeSession(input){
            sessionCalls++;
            assert.equal(input.authorization,authorization);
            return session;
        },

        async fetchUpstream(input,init){
            fetchCalls++;

            const data=await verifyUpstream(input,init);

            if(inspect)inspect(data,init);

            if(upstreamError){
                throw Error("MOCK_TRANSPORT_FAILURE");
            }

            return response
                ? response()
                : jsonResponse({success:true,data:validNotificationData(data)});
        }
    });
}

const webGateway=createNotificationGateway({
    async fetchUpstream(){
        fetchCalls++;
        throw Error("UNEXPECTED_WEBSITE_DISPATCH");
    }
});

async function test(name,fn){
    await fn();
    passed++;
    console.log("PASS "+passed+": "+name);
}

async function denied(handler,request,environment,status){
    const before=fetchCalls;
    const response=await handler(request,environment);

    assert.equal(response.status,status);
    assert.equal(fetchCalls,before);

    return response;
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
        name:"Native invalid status cancels unread body",
        options:{status:500}
    },
    {
        name:"Native invalid MIME cancels unread body",
        options:{mime:"text/plain"}
    },
    {
        name:"Native redirected HTTP 200 cancels body",
        options:{redirected:true}
    },
    {
        name:"Native redirect status cancels body",
        options:{status:302}
    },
    {
        name:"Native stalled cancellation does not block",
        options:{
            mime:"text/plain",
            stalledCancel:true
        }
    }
]){
    await cleanupTest(entry.name,async()=>{
        const f=cleanupFixture(entry.options);

        const handle=nativeGateway({
            response:()=>f.response
        });

        const started=performance.now();

        await cleanupDenied(
            await handle(nativeRequest(),env)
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
    "Native late upstream response is cancelled",
    async()=>{
        const f=cleanupFixture();
        const deferred=cleanupDeferred();

        let dispatched=0;

        const handle=nativeGateway({
            response:()=>{
                dispatched++;
                return deferred.promise;
            }
        });

        const started=performance.now();

        const pending=handle(nativeRequest(),env);

        await cleanupUntil(()=>dispatched===1);

        await cleanupDenied(await pending);

        const elapsed=performance.now()-started;

        cleanupAssert.ok(
            elapsed>=14500 && elapsed<25000
        );

        deferred.resolve(f.response);

        await cleanupUntil(
            ()=>f.cancellations()===1
        );

        cleanupAssert.equal(dispatched,1);

        console.log("NATIVE_LATE_RESPONSE_CANCELLED=true");
    }
);

cleanupAssert.equal(cleanupPassed,6);

console.log(
    "TOTAL_NATIVE_CLEANUP_PASS="+cleanupPassed
);
