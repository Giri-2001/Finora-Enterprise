import assert from "node:assert/strict";

import {
    validateNotificationResponse
} from "./paisaruleNotificationResponseContract.T7.mjs";

import {
    independentNotificationSecret
} from "./paisaruleNotificationSecret.T7.mjs";

let passed=0;

function test(name,fn){
    fn();
    passed++;
    console.log("PASS "+passed+": "+name);
}

const request={
    action:"toggle",
    customerId:"PAISA-CUS-000001",
    enabled:true
};

const unchanged={
    success:true,
    data:{
        changed:false,
        enabled:true,
        revision:"1",
        lastEnabledAt:null,
        lastDisabledAt:null
    }
};

const changed={
    success:true,
    data:{
        ...unchanged.data,
        changed:true,
        firstEnabledAt:null
    }
};

const validate=value=>
    validateNotificationResponse(request,200,value);

test("Exact unchanged toggle accepted",()=>{
    assert.equal(validate(unchanged),unchanged);
    assert.equal(
        Object.hasOwn(unchanged.data,"firstEnabledAt"),
        false
    );
});

test("Changed toggle preserved",()=>{
    assert.equal(validate(changed),changed);
});

test("Unchanged toggle wrong state denied",()=>{
    assert.throws(()=>validate({
        ...unchanged,
        data:{...unchanged.data,enabled:false}
    }));
});

test("Unchanged toggle private field denied",()=>{
    assert.throws(()=>validate({
        ...unchanged,
        data:{...unchanged.data,ownerId:"PRIVATE"}
    }));
});

test("Unchanged toggle invalid revision denied",()=>{
    assert.throws(()=>validate({
        ...unchanged,
        data:{...unchanged.data,revision:"-1"}
    }));
});

test("Unchanged toggle missing field denied",()=>{
    const data={...unchanged.data};
    delete data.lastDisabledAt;

    assert.throws(()=>validate({
        success:true,data
    }));
});

test("Changed toggle missing firstEnabledAt denied",()=>{
    assert.throws(()=>validate({
        ...unchanged,
        data:{...unchanged.data,changed:true}
    }));
});

const secret="ab".repeat(32);

const env={
    PAISARULE_NOTIFICATION_GATEWAY_SECRET:secret
};

test("Independent secret accepted",()=>{
    assert.equal(
        independentNotificationSecret(env),true
    );
});

test("Missing secret denied",()=>{
    assert.equal(
        independentNotificationSecret({}),false
    );
});

test("Malformed secret denied",()=>{
    assert.equal(
        independentNotificationSecret({
            PAISARULE_NOTIFICATION_GATEWAY_SECRET:"invalid"
        }),false
    );
});

for(const key of [
    "PAISARULE_CUSTOMER_GATEWAY_SECRET",
    "PAISARULE_CUSTOMER_WRITE_GATEWAY_SECRET",
    "PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX",
    "PAISARULE_OWNER_AUTH_RATE_SECRET_HEX"
]){
    test("Secret reuse denied: "+key,()=>{
        assert.equal(
            independentNotificationSecret({
                ...env,[key]:secret
            }),false
        );

        assert.equal(
            independentNotificationSecret({
                ...env,[key]:secret.toUpperCase()
            }),false
        );
    });
}

test("Distinct existing secrets accepted",()=>{
    assert.equal(
        independentNotificationSecret({
            ...env,
            PAISARULE_CUSTOMER_GATEWAY_SECRET:"cd".repeat(32),
            PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX:"ef".repeat(32)
        }),true
    );
});

assert.equal(passed,15);

console.log("TOTAL_PASS="+passed);
console.log("NOTIFICATION_COMPATIBILITY_COMPLETE");