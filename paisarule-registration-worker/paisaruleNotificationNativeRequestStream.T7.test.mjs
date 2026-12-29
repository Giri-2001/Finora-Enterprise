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




const streamAssert=(await import("node:assert/strict")).default;

let streamPassed=0;

async function streamTest(name,operation){
    await operation();
    streamPassed++;
    console.log("STREAM_PASS "+streamPassed+": "+name);
}

function streamGateway(){
    const stats={
        sessions:0,
        upstream:0
    };

    const handler=createNativeNotificationGateway({
        existingFetch:async()=>{
            throw Error("UNEXPECTED_FALLBACK");
        },

        verifyNativeSession:async()=>{
            stats.sessions++;
            throw Error("UNEXPECTED_SESSION");
        },

        fetchUpstream:async()=>{
            stats.upstream++;
            throw Error("UNEXPECTED_UPSTREAM");
        }
    });

    return {handler,stats};
}

function streamedNativeRequest(stream){
    const original=nativeRequest();

    const headers=new Headers(original.headers);

    headers.delete("content-length");

    const request=new Request(original.url,{
        method:"POST",
        headers,
        body:stream,
        duplex:"half"
    });

    Object.defineProperty(request,"cf",{
        value:original.cf,
        configurable:true
    });

    return request;
}

async function streamDenied(response,status,error=null){
    streamAssert.equal(response.status,status);

    const body=await response.json();

    streamAssert.equal(body.success,false);
    streamAssert.equal(typeof body.error,"string");

    if(error!==null){
        streamAssert.equal(body.error,error);
    }
}

function noStreamDispatch(stats){
    streamAssert.equal(stats.sessions,0);
    streamAssert.equal(stats.upstream,0);
}

await streamTest(
    "Native streamed overflow returns HTTP 413",
    async()=>{
        const {handler,stats}=streamGateway();

        const stream=new ReadableStream({
            start(controller){
                controller.enqueue(new Uint8Array(8193));
                controller.close();
            }
        });

        const response=await handler(
            streamedNativeRequest(stream),
            env
        );

        await streamDenied(response,413);
        noStreamDispatch(stats);
    }
);

await streamTest(
    "Native stalled request cancels at production deadline",
    async()=>{
        let cancelled=false;

        const {handler,stats}=streamGateway();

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
            streamedNativeRequest(stream),
            env
        );

        await streamDenied(
            response,
            503,
            "NOTIFICATION_UNAVAILABLE"
        );

        const elapsed=performance.now()-started;

        streamAssert.ok(
            elapsed>=14500 && elapsed<25000,
            "Unexpected deadline duration: "+elapsed
        );

        streamAssert.equal(cancelled,true);
        noStreamDispatch(stats);

        console.log("REQUEST_STREAM_CANCELLED="+cancelled);
    }
);

await streamTest(
    "Native partial request cannot dispatch after deadline",
    async()=>{
        let cancelled=false;
        let pendingController;

        const {handler,stats}=streamGateway();

        const stream=new ReadableStream({
            start(controller){
                pendingController=controller;

                controller.enqueue(
                    new TextEncoder().encode('{"action":')
                );
            },

            pull(){
                return new Promise(()=>{});
            },

            cancel(){
                cancelled=true;
            }
        });

        const response=await handler(
            streamedNativeRequest(stream),
            env
        );

        await streamDenied(
            response,
            503,
            "NOTIFICATION_UNAVAILABLE"
        );

        streamAssert.equal(cancelled,true);

        streamAssert.throws(()=>{
            pendingController.enqueue(
                new TextEncoder().encode('"list"}')
            );
        });

        await new Promise(
            resolve=>setTimeout(resolve,100)
        );

        noStreamDispatch(stats);

        console.log("LATE_REQUEST_DISPATCH=DENIED");
    }
);

streamAssert.equal(streamPassed,3);

console.log("TOTAL_NATIVE_STREAM_PASS="+streamPassed);
console.log("NATIVE_REQUEST_STREAM_SECURITY_COMPLETE");
