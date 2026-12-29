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



import {
    createNativeNotificationConnection
} from "../paisarule-native/worker/nativeNotificationConnection.T7.mjs";

const authApi="https://api.paisarule.com/owner/auth/session";
const notificationApi="https://api.paisarule.com/owner/notifications/customer";

const authEnv=Object.freeze({
    ...env,
    PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX:"e".repeat(64)
});

const databaseNow="2026-12-26T06:00:00.000Z";
const expiresAt="2026-12-26T07:00:00.000Z";

const authValidSession=Object.freeze({
    success:true,
    status:"OWNER_SESSION_VALID",
    role:"OWNER",
    ownerId:"11111111-1111-4111-8111-111111111111",
    businessId:"22222222-2222-4222-8222-222222222222",
    branchId:"33333333-3333-4333-8333-333333333333",
    databaseNow,
    expiresAt
});

let authPassed=0;

async function authTest(name,fn){
    await fn();
    authPassed++;
    console.log("PASS "+authPassed+": "+name);
}

function connected({
    session=authValidSession,
    sessionStatus=200,
    sessionResponse=null,
    sessionFailure=false,
    notificationFailure=false,
    notificationResponse=null
}={}){
    const events=[];
    let ingressAuthorization=null;

    const handle=createNativeNotificationConnection({
        existingFetch:async()=>{
            events.push("FALLBACK");
            return new Response(null,{status:404});
        },

        async upstreamFetch(input,init){
            const url=String(input);
            const headers=new Headers(init.headers);

            assert.equal(init.redirect,"manual");
            assert.equal(init.credentials,"omit");
            assert.equal(init.cache,"no-store");

            if(url===authApi){
                events.push("SESSION");

                assert.equal(init.method,"GET");
                assert.equal(headers.get("authorization"),
                    ingressAuthorization);
                assert.equal(headers.has("cookie"),false);

                if(sessionFailure){
                    throw Error("MOCK_SESSION_FAILURE");
                }

                if(sessionResponse){
                    return sessionResponse();
                }

                return jsonResponse(session,sessionStatus);
            }

            assert.equal(url,notificationApi);

            events.push("NOTIFICATION");

            assert.equal(init.method,"POST");
            assert.equal(headers.get("authorization"),
                ingressAuthorization);
            assert.equal(headers.has("cookie"),false);

            assert.match(
                headers.get("x-paisarule-notification-signature")||"",
                /^[a-f0-9]{64}$/
            );

            assert.match(
                headers.get("x-paisarule-notification-nonce")||"",
                /^[a-f0-9]{32}$/
            );

            const requestData=JSON.parse(
                new TextDecoder().decode(init.body)
            );

            assert.equal(
                Object.hasOwn(requestData,"ownerId"),
                false
            );

            assert.equal(
                Object.hasOwn(requestData,"businessId"),
                false
            );

            assert.equal(
                Object.hasOwn(requestData,"branchId"),
                false
            );

            if(notificationFailure){
                throw Error("MOCK_NOTIFICATION_FAILURE");
            }

            if(notificationResponse){
                return notificationResponse(requestData);
            }

            return jsonResponse({
                success:true,
                data:validNotificationData(requestData)
            });
        }
    });

    return {
        events,

        async run(req=nativeRequest(),environment=authEnv){
            ingressAuthorization=req.headers.get("authorization");
            return handle(req,environment);
        }
    };
}

async function rejectSession(options){
    const connection=connected(options);

    const response=await connection.run();

    assert.ok(
        response.status===401 ||
        response.status===503,
        "Unexpected rejection status: "+response.status
    );

    assert.deepEqual(connection.events,["SESSION"]);

    const body=await response.json();

    assert.equal(body.success,false);

    return body;
}

await authTest("Actual Native authentication chain",async()=>{
    const connection=connected();

    const response=await connection.run();

    assert.equal(response.status,200);

    assert.deepEqual(connection.events,[
        "SESSION","NOTIFICATION"
    ]);

    assert.equal((await response.json()).success,true);
});

await authTest("All five actions verify session first",async()=>{
    const actions=[
        {action:"list"},
        {action:"markRead",notificationId:"1"},
        {action:"markAllRead"},
        {action:"preference",customerId:fixtureCustomer},
        {
            action:"toggle",
            customerId:fixtureCustomer,
            enabled:true
        }
    ];

    for(const action of actions){
        const connection=connected();

        const response=await connection.run(
            nativeRequest({
                body:JSON.stringify(action)
            })
        );

        assert.equal(response.status,200);

        assert.deepEqual(connection.events,[
            "SESSION","NOTIFICATION"
        ]);

        assert.deepEqual(await response.json(),{
            success:true,
            data:validNotificationData(action)
        });
    }
});

await authTest("Expired session denied",async()=>{
    await rejectSession({
        session:{
            ...authValidSession,
            expiresAt:"2026-12-26T05:59:59.000Z"
        }
    });
});

await authTest("Equal expiry boundary denied",async()=>{
    await rejectSession({
        session:{
            ...authValidSession,
            expiresAt:databaseNow
        }
    });
});

await authTest("Invalid database time denied",async()=>{
    await rejectSession({
        session:{
            ...authValidSession,
            databaseNow:"INVALID_TIME"
        }
    });
});

await authTest("Noncanonical expiry denied",async()=>{
    await rejectSession({
        session:{
            ...authValidSession,
            expiresAt:"2026-12-26T07:00:00Z"
        }
    });
});

await authTest("Non-Owner role denied",async()=>{
    await rejectSession({
        session:{
            ...authValidSession,
            role:"EMPLOYEE"
        }
    });
});

await authTest("Invalid Owner identity denied",async()=>{
    await rejectSession({
        session:{
            ...authValidSession,
            ownerId:"INVALID_OWNER"
        }
    });
});

await authTest("Invalid Business identity denied",async()=>{
    await rejectSession({
        session:{
            ...authValidSession,
            businessId:"INVALID_BUSINESS"
        }
    });
});

await authTest("Invalid Branch identity denied",async()=>{
    await rejectSession({
        session:{
            ...authValidSession,
            branchId:"INVALID_BRANCH"
        }
    });
});

await authTest("Invalid session status denied",async()=>{
    await rejectSession({
        session:{
            ...authValidSession,
            status:"OWNER_LOGGED_OUT"
        }
    });
});

await authTest("Revoked session denied",async()=>{
    await rejectSession({
        sessionStatus:401,
        session:{
            success:false,
            error:"SESSION_INVALID"
        }
    });
});

await authTest("Session service unavailable denied",async()=>{
    await rejectSession({
        sessionStatus:503,
        session:{
            success:false,
            error:"SESSION_SERVICE_UNAVAILABLE"
        }
    });
});

await authTest("Session transport failure never retried",async()=>{
    await rejectSession({
        sessionFailure:true
    });
});

await authTest("Non-JSON session response denied",async()=>{
    await rejectSession({
        sessionResponse:()=>new Response(
            "INVALID_RESPONSE",
            {
                status:200,
                headers:{"Content-Type":"text/plain"}
            }
        )
    });
});

await authTest("Session private fields not propagated",async()=>{
    const connection=connected({
        session:{
            ...authValidSession,
            sessionToken:"PRIVATE_TEST_VALUE",
            passwordHash:"PRIVATE_TEST_VALUE"
        }
    });

    const response=await connection.run();

    assert.equal(response.status,200);

    assert.deepEqual(connection.events,[
        "SESSION","NOTIFICATION"
    ]);

    assert.equal(
        (await response.text()).includes("PRIVATE_TEST_VALUE"),
        false
    );
});

await authTest("Missing original authentication secret denied",async()=>{
    const connection=connected();

    const response=await connection.run(
        nativeRequest(),
        {
            ...authEnv,
            PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX:undefined
        }
    );

    assert.ok(response.status>=400);

    assert.deepEqual(connection.events,[]);
});

await authTest("Notification failure never retried",async()=>{
    const connection=connected({
        notificationFailure:true
    });

    const response=await connection.run();

    assert.equal(response.status,503);

    assert.deepEqual(connection.events,[
        "SESSION","NOTIFICATION"
    ]);
});

assert.equal(authPassed,18);

console.log("TOTAL_AUTH_PASS="+authPassed);
console.log("NATIVE_AUTH_CONNECTION_COMPLETE");