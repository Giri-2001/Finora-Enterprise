import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";

import {
    createNativeLoanGateway
} from "./nativeLoanGateway.T4R3D.mjs";

globalThis.crypto ??= webcrypto;

const token="a".repeat(64);

const digest=await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(
        "PAISARULE_NATIVE_BINDING_V1:"+token
    )
);

const binding=Array.from(
    new Uint8Array(digest),
    value=>value.toString(16).padStart(2,"0")
).join("");

const base=
    "https://native-api.paisarule.com/native/v1";

const prefix="/owner/storage/loans/draft/";

const env={
    PAISARULE_NATIVE_LOAN_GATEWAY_ENABLED:"1",
    PAISARULE_LOAN_DRAFT_GATEWAY_ENABLED:"1",
    PAISARULE_LOAN_DRAFT_GATEWAY_SECRET:"b".repeat(64)
};

let verifyCalls=0;
let upstreamCalls=0;

let verifiedSession={
    success:true,
    status:"OWNER_SESSION_VALID",
    role:"OWNER",
    binding,
    ownerId:"mock-owner",
    businessId:"mock-business",
    branchId:"mock-branch"
};

const gate=createNativeLoanGateway({
    verifyNativeSession:async input=>{
        verifyCalls++;

        assert.equal(
            input.authorization,
            "Bearer "+token
        );

        return verifiedSession;
    },

    fetchUpstream:async(input,init)=>{
        upstreamCalls++;

        assert.equal(
            String(input),
            "https://api.paisarule.com"+prefix+"portfolio"
        );

        assert.equal(init.method,"POST");
        assert.equal(init.redirect,"manual");

        const headers=new Headers(init.headers);

        assert.equal(
            headers.get("authorization"),
            "Bearer "+token
        );

        assert.equal(headers.has("cookie"),false);

        return new Response(
            JSON.stringify({success:true}),
            {
                status:200,
                headers:{
                    "content-type":"application/json"
                }
            }
        );
    }
});

function request(
    operation="portfolio",
    changes={}
){
    return new Request(
        base+prefix+operation,
        {
            method:"POST",
            headers:{
                "authorization":"Bearer "+token,
                "content-type":"application/json",
                "x-paisarule-session-binding":binding,
                "cf-connecting-ip":"192.0.2.1",
                ...changes
            },
            body:JSON.stringify({})
        }
    );
}

async function denied(req,environment,status){
    const before=upstreamCalls;

    const response=await gate(
        req,
        environment
    );

    assert.equal(response.status,status);
    assert.equal(upstreamCalls,before);
}

await denied(
    request(),
    {},
    503
);

await denied(
    request(),
    {
        ...env,
        PAISARULE_LOAN_DRAFT_GATEWAY_ENABLED:"0"
    },
    503
);

console.log("PASS: Native and Website release controls");

await denied(
    request("commit"),
    env,
    503
);

console.log("PASS: Final Loan Commit release control");

await denied(
    request("portfolio",{cookie:"test"}),
    env,
    403
);

await denied(
    request("portfolio",{
        origin:"https://paisarule.com"
    }),
    env,
    403
);

console.log("PASS: Browser credential isolation");

await denied(
    request("portfolio",{authorization:""}),
    env,
    401
);

await denied(
    request("portfolio",{
        "x-paisarule-session-binding":"0".repeat(64)
    }),
    env,
    409
);

console.log("PASS: Bearer and binding restrictions");

verifiedSession={
    ...verifiedSession,
    role:"CUSTOMER"
};

await denied(
    request(),
    env,
    401
);

verifiedSession={
    ...verifiedSession,
    role:"OWNER",
    branchId:""
};

await denied(
    request(),
    env,
    401
);

verifiedSession={
    ...verifiedSession,
    branchId:"mock-branch"
};

console.log("PASS: Owner role and scope required");

await denied(
    request("unknown"),
    env,
    404
);

console.log("PASS: Unknown Loan route denied");

const result=await gate(
    request(),
    env
);

assert.equal(result.status,200);
assert.equal(upstreamCalls,1);
assert.ok(verifyCalls>=3);

console.log("PASS: Verified Owner signed forwarding");
console.log("PASS: Fixed Original Railway Loan route");
console.log("PASS: No cookie forwarded");
console.log("PASS: No live upstream request");
console.log("T4R3D_OFFLINE_TEST=PASS");
