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


const deadlineAssert=(await import("node:assert/strict")).default;

let deadlinePassed=0;

async function deadlineTest(name,operation){
    await operation();
    deadlinePassed++;
    console.log("DEADLINE_PASS "+deadlinePassed+": "+name);
}

const deadlineKeys=[
    "PAISARULE_CUSTOMER_GATEWAY_SECRET",
    "PAISARULE_CUSTOMER_WRITE_GATEWAY_SECRET",
    "PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX",
    "PAISARULE_OWNER_AUTH_RATE_SECRET_HEX"
];

function deadlineSleep(ms){
    return new Promise(resolve=>setTimeout(resolve,ms));
}

async function deadlineErrorResponse(response,status,error=null){
    deadlineAssert.equal(response.status,status);

    const data=await response.json();

    deadlineAssert.equal(data.success,false);
    deadlineAssert.equal(typeof data.error,"string");

    if(error!==null){
        deadlineAssert.equal(data.error,error);
    }

    return data;
}

function deadlineGateway({
    sessionOperation=null,
    upstreamOperation=null
}={}){
    const stats={
        sessions:0,
        upstream:0
    };

    const handler=createNativeNotificationGateway({
        existingFetch:async()=>{
            throw Error("UNEXPECTED_FALLBACK");
        },

        verifyNativeSession:async input=>{
            stats.sessions++;

            if(sessionOperation){
                return await sessionOperation(input);
            }

            return {
                success:true,
                status:"OWNER_SESSION_VALID",
                role:"OWNER",
                ownerId:"11111111-1111-4111-8111-111111111111",
                businessId:"22222222-2222-4222-8222-222222222222",
                branchId:"33333333-3333-4333-8333-333333333333",
                binding:input.request.headers.get(
                    "x-paisarule-session-binding"
                )
            };
        },

        fetchUpstream:async(input,init)=>{
            stats.upstream++;

            if(!upstreamOperation){
                throw Error("UNEXPECTED_UPSTREAM");
            }

            return await upstreamOperation(input,init);
        }
    });

    return {handler,stats};
}

function deadlineNativeBinding(req){
    const names=[...req.headers.keys()].filter(
        name=>name.includes("binding")
    );

    deadlineAssert.equal(
        names.length,1,
        "Expected exactly one Native binding header"
    );

    return req.headers.get(names[0]);
}

function deadlineValidSession(req){
    return {
        success:true,
        status:"OWNER_SESSION_VALID",
        role:"OWNER",
        ownerId:"11111111-1111-4111-8111-111111111111",
        businessId:"22222222-2222-4222-8222-222222222222",
        branchId:"33333333-3333-4333-8333-333333333333",
        binding:deadlineNativeBinding(req)
    };
}

function deadlineCheckElapsed(started){
    const elapsed=performance.now()-started;

    deadlineAssert.ok(
        elapsed>=14500,
        "Deadline returned too early: "+elapsed
    );

    deadlineAssert.ok(
        elapsed<25000,
        "Deadline exceeded expected test window: "+elapsed
    );
}

const deadlineSecret=env.PAISARULE_NOTIFICATION_GATEWAY_SECRET;

deadlineAssert.match(
    deadlineSecret,
    /^[a-fA-F0-9]{64}$/
);

for(const key of deadlineKeys){
    await deadlineTest(
        "Native rejects reused secret: "+key,
        async()=>{
            const {handler,stats}=deadlineGateway();

            const response=await handler(
                nativeRequest(),
                {
                    ...env,
                    [key]:deadlineSecret.toUpperCase()
                }
            );

            await deadlineErrorResponse(response,503);

            deadlineAssert.equal(stats.sessions,0);
            deadlineAssert.equal(stats.upstream,0);
        }
    );
}

await deadlineTest(
    "Native valid session reaches upstream exactly once",
    async()=>{
        const req=nativeRequest();

        const {handler,stats}=deadlineGateway({
            sessionOperation:async()=>{
                return deadlineValidSession(req);
            },
            upstreamOperation:async()=>{
                return new Response(
                    JSON.stringify({
                        success:false,
                        error:"NOTIFICATION_UNAVAILABLE"
                    }),
                    {
                        status:503,
                        headers:{
                            "Content-Type":"application/json"
                        }
                    }
                );
            }
        });

        await deadlineErrorResponse(
            await handler(req,env),
            503,
            "NOTIFICATION_UNAVAILABLE"
        );

        deadlineAssert.equal(stats.sessions,1);
        deadlineAssert.equal(stats.upstream,1);
    }
);

await deadlineTest(
    "Native stalled session expires without dispatch",
    async()=>{
        let finishSession;
        let sessionAborted=false;

        const req=nativeRequest();

        const {handler,stats}=deadlineGateway({
            sessionOperation:async input=>{
                deadlineAssert.ok(input.signal);

                input.signal.addEventListener(
                    "abort",
                    ()=>{sessionAborted=true;},
                    {once:true}
                );

                return new Promise(resolve=>{
                    finishSession=resolve;
                });
            }
        });

        const started=performance.now();

        const response=await handler(req,env);

        await deadlineErrorResponse(
            response,
            503,
            "NOTIFICATION_UNAVAILABLE"
        );

        deadlineCheckElapsed(started);

        deadlineAssert.equal(stats.sessions,1);
        deadlineAssert.equal(stats.upstream,0);
        deadlineAssert.equal(sessionAborted,true);

        deadlineAssert.equal(
            typeof finishSession,"function"
        );

        finishSession(deadlineValidSession(req));

        await deadlineSleep(50);

        deadlineAssert.equal(stats.upstream,0);
    }
);

await deadlineTest(
    "Native stalled upstream aborts without retry",
    async()=>{
        let aborted=false;

        const req=nativeRequest();

        const {handler,stats}=deadlineGateway({
            sessionOperation:async()=>{
                return deadlineValidSession(req);
            },

            upstreamOperation:async(input,init)=>{
                init.signal.addEventListener(
                    "abort",
                    ()=>{aborted=true;},
                    {once:true}
                );

                return new Promise(()=>{});
            }
        });

        const started=performance.now();

        await deadlineErrorResponse(
            await handler(req,env),
            503,
            "RECONCILIATION_REQUIRED"
        );

        deadlineCheckElapsed(started);

        deadlineAssert.equal(stats.sessions,1);
        deadlineAssert.equal(stats.upstream,1);
        deadlineAssert.equal(aborted,true);
    }
);

await deadlineTest(
    "Native stalled response body cancels",
    async()=>{
        let cancelled=false;

        const req=nativeRequest();

        const {handler,stats}=deadlineGateway({
            sessionOperation:async()=>{
                return deadlineValidSession(req);
            },

            upstreamOperation:async()=>{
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
            }
        });

        const started=performance.now();

        await deadlineErrorResponse(
            await handler(req,env),
            503,
            "RECONCILIATION_REQUIRED"
        );

        deadlineCheckElapsed(started);

        deadlineAssert.equal(cancelled,true);
        deadlineAssert.equal(stats.upstream,1);
    }
);

await deadlineTest(
    "Native late upstream completion cannot change timeout",
    async()=>{
        let finishUpstream;

        const req=nativeRequest();

        const {handler,stats}=deadlineGateway({
            sessionOperation:async()=>{
                return deadlineValidSession(req);
            },

            upstreamOperation:async()=>{
                return new Promise(resolve=>{
                    finishUpstream=resolve;
                });
            }
        });

        const started=performance.now();

        await deadlineErrorResponse(
            await handler(req,env),
            503,
            "RECONCILIATION_REQUIRED"
        );

        deadlineCheckElapsed(started);

        deadlineAssert.equal(
            typeof finishUpstream,"function"
        );

        finishUpstream(
            new Response(
                JSON.stringify({
                    success:false,
                    error:"NOTIFICATION_UNAVAILABLE"
                }),
                {
                    status:503,
                    headers:{
                        "Content-Type":"application/json"
                    }
                }
            )
        );

        await deadlineSleep(50);

        deadlineAssert.equal(stats.upstream,1);
    }
);

await deadlineTest(
    "Native redirected success response rejected",
    async()=>{
        const req=nativeRequest();

        const {handler,stats}=deadlineGateway({
            sessionOperation:async()=>{
                return deadlineValidSession(req);
            },

            upstreamOperation:async()=>{
                const response=new Response(
                    JSON.stringify({
                        success:false,
                        error:"NOTIFICATION_UNAVAILABLE"
                    }),
                    {
                        status:503,
                        headers:{
                            "Content-Type":"application/json"
                        }
                    }
                );

                Object.defineProperty(
                    response,
                    "redirected",
                    {value:true}
                );

                return response;
            }
        });

        await deadlineErrorResponse(
            await handler(req,env),
            503,
            "RECONCILIATION_REQUIRED"
        );

        deadlineAssert.equal(stats.upstream,1);
    }
);

deadlineAssert.equal(deadlinePassed,10);

console.log("TOTAL_NATIVE_DEADLINE_PASS="+deadlinePassed);
console.log("NATIVE_DEADLINE_SECURITY_COMPLETE");
