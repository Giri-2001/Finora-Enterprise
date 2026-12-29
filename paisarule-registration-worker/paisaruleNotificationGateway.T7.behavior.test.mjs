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

await test("Website exact Notification route",async()=>{
    assert.equal(isNotificationRoute(ROUTE),true);
    assert.equal(
        isNotificationRoute(ROUTE+"/other"),
        false
    );
    assert.equal(
        isNotificationRoute("/owner/storage/customers/save"),
        false
    );
});

await test("Website disabled by default",async()=>{
    await denied(webGateway,websiteRequest(),{},503);
});

await test("Website rejects unrelated route",async()=>{
    await denied(
        webGateway,
        websiteRequest({path:"/unrelated"}),
        env,404
    );
});

await test("Website rejects wrong HTTP method",async()=>{
    await denied(
        webGateway,
        websiteRequest({method:"GET"}),
        env,400
    );
});

await test("Website rejects cross-origin request",async()=>{
    await denied(
        webGateway,
        websiteRequest({
            headers:{Origin:"https://example.invalid"}
        }),
        env,403
    );
});

await test("Website rejects cross-site ingress",async()=>{
    await denied(
        webGateway,
        websiteRequest({
            headers:{"Sec-Fetch-Site":"cross-site"}
        }),
        env,403
    );
});

await test("Website rejects injected bearer",async()=>{
    await denied(
        webGateway,
        websiteRequest({
            headers:{Authorization:authorization}
        }),
        env,400
    );
});

await test("Website rejects injected signing header",async()=>{
    await denied(
        webGateway,
        websiteRequest({
            headers:{
                "X-Paisarule-Notification-Signature":"invalid"
            }
        }),
        env,403
    );
});

await test("Website requires Owner cookie",async()=>{
    await denied(webGateway,websiteRequest(),env,401);
});

await test("Native unrelated route preserved",async()=>{
    const before=fallbackCalls;
    const response=await nativeGateway()(
        nativeRequest({path:"/unrelated"}),
        env
    );

    assert.equal(response.status,202);
    assert.equal(await response.text(),"EXISTING_ROUTE");
    assert.equal(fallbackCalls,before+1);
});

await test("Native disabled by default",async()=>{
    await denied(nativeGateway(),nativeRequest(),{},503);
});

await test("Native release approval required",async()=>{
    await denied(
        nativeGateway(),
        nativeRequest(),
        {...env,PAISARULE_NOTIFICATION_RELEASE_APPROVED:"0"},
        503
    );
});

await test("Native wrong method rejected",async()=>{
    await denied(
        nativeGateway(),
        nativeRequest({method:"GET"}),
        env,405
    );
});

await test("Native query string rejected",async()=>{
    await denied(
        nativeGateway(),
        nativeRequest({path:ROUTE+"?unexpected=1"}),
        env,400
    );
});

await test("Native browser origin rejected",async()=>{
    await denied(
        nativeGateway(),
        nativeRequest({headers:{Origin:WEB}}),
        env,403
    );
});

await test("Native cookie rejected",async()=>{
    await denied(
        nativeGateway(),
        nativeRequest({headers:{Cookie:"test=value"}}),
        env,403
    );
});

await test("Native forged signing header rejected",async()=>{
    await denied(
        nativeGateway(),
        nativeRequest({
            headers:{
                "X-Paisarule-Notification-Nonce":"invalid"
            }
        }),
        env,403
    );
});

await test("Native untrusted ingress rejected",async()=>{
    await denied(
        nativeGateway(),
        nativeRequest({trusted:false}),
        env,403
    );
});

await test("Native invalid connecting IP rejected",async()=>{
    await denied(
        nativeGateway(),
        nativeRequest({
            headers:{"CF-Connecting-IP":"invalid"}
        }),
        env,403
    );
});

await test("Native invalid bearer rejected",async()=>{
    await denied(
        nativeGateway(),
        nativeRequest({
            headers:{Authorization:"Bearer invalid"}
        }),
        env,401
    );
});

await test("Native invalid binding rejected",async()=>{
    await denied(
        nativeGateway(),
        nativeRequest({
            headers:{"X-Paisarule-Session-Binding":"invalid"}
        }),
        env,401
    );
});

await test("Native independent secret required",async()=>{
    await denied(
        nativeGateway(),
        nativeRequest(),
        {
            ...env,
            PAISARULE_NOTIFICATION_GATEWAY_SECRET:undefined,
            PAISARULE_CUSTOMER_WRITE_GATEWAY_SECRET:secret
        },
        503
    );
});

await test("Native malformed JSON rejected",async()=>{
    await denied(
        nativeGateway(),
        nativeRequest({body:"{invalid"}),
        env,400
    );
});

await test("Native array JSON rejected",async()=>{
    await denied(
        nativeGateway(),
        nativeRequest({body:"[]"}),
        env,400
    );
});

await test("Native oversized body rejected",async()=>{
    await denied(
        nativeGateway(),
        nativeRequest({body:"x".repeat(8193)}),
        env,413
    );
});

await test("Native declared length mismatch rejected",async()=>{
    await denied(
        nativeGateway(),
        nativeRequest({
            headers:{"Content-Length":"1"}
        }),
        env,400
    );
});

await test("Native invalid Owner session rejected",async()=>{
    await denied(
        nativeGateway({session:null}),
        nativeRequest(),
        env,401
    );
});

await test("Native non-Owner role rejected",async()=>{
    await denied(
        nativeGateway({
            session:{...validSession,role:"STAFF"}
        }),
        nativeRequest(),
        env,401
    );
});

await test("Native invalid tenant identity rejected",async()=>{
    await denied(
        nativeGateway({
            session:{...validSession,branchId:"invalid"}
        }),
        nativeRequest(),
        env,401
    );
});

await test("Native authenticated exact signed dispatch",async()=>{
    const before=fetchCalls;
    const beforeSession=sessionCalls;
    const beforeNonce=admitted;

    const raw=' { "action" : "list" } ';

    const gateway=nativeGateway({
        inspect(data,init){
            assert.equal(data.action,"list");
            assert.equal(
                new TextDecoder().decode(init.body),
                raw
            );
        }
    });

    const response=await gateway(
        nativeRequest({body:raw}),
        env
    );

    assert.equal(response.status,200);
    assert.equal(fetchCalls,before+1);
    assert.equal(sessionCalls,beforeSession+1);
    assert.equal(admitted,beforeNonce+1);

    assert.equal(
        response.headers.get("cache-control"),
        "private, no-store"
    );

    assert.equal((await response.json()).success,true);
});

await test("Native all five actions transport",async()=>{
    const actions=[
        {action:"list"},
        {
            action:"markRead",
            notificationId:"11111111-1111-4111-8111-111111111111"
        },
        {action:"markAllRead"},
        {action:"preference",customerId:fixtureCustomer},
        {
            action:"toggle",
            customerId:fixtureCustomer,
            enabled:true
        }
    ];

    for(const action of actions){
        const before=fetchCalls;

        const response=await nativeGateway({
            inspect(data){
                assert.deepEqual(data,action);
            }
        })(
            nativeRequest({body:JSON.stringify(action)}),
            env
        );

        assert.equal(response.status,200);
        assert.equal(fetchCalls,before+1);
    }
});

await test("Native redirect status rejected",async()=>{
    const response=await nativeGateway({
        response:()=>new Response(null,{
            status:302,
            headers:{Location:"https://example.invalid"}
        })
    })(nativeRequest(),env);

    assert.equal(response.status,503);
});

await test("Native non-JSON response rejected",async()=>{
    const response=await nativeGateway({
        response:()=>new Response("<html>invalid</html>",{
            headers:{"Content-Type":"text/html"}
        })
    })(nativeRequest(),env);

    assert.equal(response.status,503);
});

await test("Native array response rejected",async()=>{
    const response=await nativeGateway({
        response:()=>jsonResponse([])
    })(nativeRequest(),env);

    assert.equal(response.status,503);
});

await test("Native oversized response rejected",async()=>{
    const response=await nativeGateway({
        response:()=>jsonResponse({
            data:"x".repeat(131073)
        })
    })(nativeRequest(),env);

    assert.equal(response.status,503);
});

await test("Native transport failure never retried",async()=>{
    const before=fetchCalls;

    const response=await nativeGateway({
        upstreamError:true
    })(nativeRequest(),env);

    assert.equal(response.status,503);
    assert.equal(fetchCalls,before+1);

    const data=await response.json();

    assert.equal(
        data.error,
        "RECONCILIATION_REQUIRED"
    );
});

async function rejectPrivateResponse(request,response){
    const before=fetchCalls;

    const result=await nativeGateway({
        response:()=>jsonResponse(response)
    })(
        nativeRequest({
            body:JSON.stringify(request)
        }),
        env
    );

    assert.equal(result.status,503);
    assert.equal(fetchCalls,before+1);

    const body=await result.json();

    assert.equal(body.success,false);
    assert.equal(
        JSON.stringify(body).includes("PRIVATE_TEST_VALUE"),
        false
    );
}

await test("Integrated response envelope private field denied",async()=>{
    const request={action:"list"};

    await rejectPrivateResponse(request,{
        success:true,
        data:validNotificationData(request),
        token:"PRIVATE_TEST_VALUE"
    });
});

await test("Integrated inbox private field denied",async()=>{
    const request={action:"list"};

    await rejectPrivateResponse(request,{
        success:true,
        data:{
            ...validNotificationData(request),
            ownerId:"PRIVATE_TEST_VALUE"
        }
    });
});

await test("Integrated preference private field denied",async()=>{
    const request={
        action:"preference",
        customerId:fixtureCustomer
    };

    await rejectPrivateResponse(request,{
        success:true,
        data:{
            ...validNotificationData(request),
            sessionToken:"PRIVATE_TEST_VALUE"
        }
    });
});

await test("Integrated foreign customer denied",async()=>{
    const request={
        action:"preference",
        customerId:fixtureCustomer
    };

    await rejectPrivateResponse(request,{
        success:true,
        data:{
            ...validNotificationData(request),
            customerId:"PAISA-CUS-000002"
        }
    });
});

await test("Integrated toggle state mismatch denied",async()=>{
    const request={
        action:"toggle",
        customerId:fixtureCustomer,
        enabled:true
    };

    await rejectPrivateResponse(request,{
        success:true,
        data:{
            ...validNotificationData(request),
            enabled:false
        }
    });
});

await test("Integrated incomplete success denied",async()=>{
    await rejectPrivateResponse(
        {action:"list"},
        {success:true}
    );
});

await test("Integrated wrong action response denied",async()=>{
    await rejectPrivateResponse(
        {action:"list"},
        {
            success:true,
            data:{status:"READ"}
        }
    );
});

await test("Integrated legitimate consent error preserved",async()=>{
    const before=fetchCalls;

    const response=await nativeGateway({
        response:()=>jsonResponse({
            success:false,
            error:"CONSENT_REQUIRED"
        },409)
    })(
        nativeRequest({
            body:JSON.stringify({
                action:"toggle",
                customerId:fixtureCustomer,
                enabled:true
            })
        }),
        env
    );

    assert.equal(response.status,409);
    assert.equal(fetchCalls,before+1);

    assert.deepEqual(await response.json(),{
        success:false,
        error:"CONSENT_REQUIRED"
    });
});

await test("Integrated server 413 compatibility",async()=>{
    const response=await nativeGateway({
        response:()=>jsonResponse({
            success:false,
            error:"NOTIFICATION_BODY_TOO_LARGE"
        },413)
    })(nativeRequest(),env);

    assert.equal(response.status,413);

    assert.deepEqual(await response.json(),{
        success:false,
        error:"NOTIFICATION_BODY_TOO_LARGE"
    });
});

await test("Integrated upstream error private field denied",async()=>{
    const before=fetchCalls;

    const response=await nativeGateway({
        response:()=>jsonResponse({
            success:false,
            error:"NOTIFICATION_UNAVAILABLE",
            stack:"PRIVATE_TEST_VALUE"
        },503)
    })(nativeRequest(),env);

    assert.equal(response.status,503);
    assert.equal(fetchCalls,before+1);

    const body=await response.json();

    assert.equal(body.success,false);

    assert.equal(
        JSON.stringify(body).includes("PRIVATE_TEST_VALUE"),
        false
    );
});

assert.equal(passed,46);

console.log("TOTAL_PASS="+passed);
console.log("MOCK_UPSTREAM_CALLS="+fetchCalls);
console.log("MOCK_SESSION_CALLS="+sessionCalls);
console.log("CRYPTO_NONCE_ADMISSIONS="+admitted);
console.log("NOTIFICATION_GATEWAY_BEHAVIOR_COMPLETE");