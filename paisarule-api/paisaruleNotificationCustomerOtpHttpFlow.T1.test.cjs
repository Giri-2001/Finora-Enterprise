"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");

const {
    validateInput
}=require("./paisaruleNotificationOwnerHttp.T7.cjs");

const {
    executeOtpHttpAction
}=require("./paisaruleNotificationCustomerOtpHttpFlow.T1.cjs");

const customerId="PAISA-CUS-999999";
const challengeId="a".repeat(32);

const issue={
    action:"otpIssue",
    customerId,
    consentConfirmed:true
};

const verify={
    action:"otpVerify",
    customerId,
    challengeId,
    code:"123456"
};

const received={
    status:"DELIVERY_ACCEPTED",
    challengeId,
    expiresAt:1800000600000
};

const issued={
    status:"ISSUED",
    businessName:"Test Business",
    delivery:{
        email:"customer@example.invalid",
        challengeId,
        code:"123456",
        expiresAt:1800000600000
    }
};

async function responseValidator(){
    return (
        await import(
            "../paisarule-registration-worker/paisaruleNotificationResponseContract.T7.mjs"
        )
    ).validateNotificationResponse;
}

test("01 - valid OTP issue request",()=>{
    assert.deepEqual(validateInput(issue),issue);
});

test("02 - valid OTP verify request",()=>{
    assert.deepEqual(validateInput(verify),verify);
});

test("03 - browser cannot supply recipient email",()=>{
    assert.throws(()=>validateInput({
        ...issue,email:"other@example.invalid"
    }));
});

test("04 - internal delivery action inaccessible",()=>{
    assert.throws(()=>validateInput({
        action:"otpDeliveryInternal",
        customerId,challengeId,accepted:true
    }));
});

test("05 - invalid OTP code denied",()=>{
    assert.throws(()=>validateInput({
        ...verify,code:"12345"
    }));
});

test("06 - invalid consent confirmation denied",()=>{
    assert.throws(()=>validateInput({
        ...issue,consentConfirmed:"true"
    }));
});

test("07 - issue then email then delivery confirmation",async()=>{
    const stages=[];

    const output=await executeOtpHttpAction({
        input:issue,

        execute:async input=>{
            stages.push(input.action);

            if(input.action==="otpIssue") return issued;

            assert.equal(input.accepted,true);

            return received;
        },

        deliver:async data=>{
            stages.push("mail");
            assert.equal(data.code,"123456");
            return true;
        }
    });

    assert.deepEqual(stages,[
        "otpIssue","mail","otpDeliveryInternal"
    ]);

    assert.deepEqual(output,received);
    assert.equal(Object.hasOwn(output,"code"),false);
});

test("08 - provider error invalidates delivery",async()=>{
    const output=await executeOtpHttpAction({
        input:issue,

        execute:async input=>{
            if(input.action==="otpIssue") return issued;

            assert.equal(input.accepted,false);
            return {status:"DELIVERY_INACTIVE"};
        },

        deliver:async()=>{throw Error("MOCK_PROVIDER_ERROR");}
    });

    assert.equal(output.status,"DELIVERY_INACTIVE");
});

test("09 - cooldown never sends mail",async()=>{
    const output=await executeOtpHttpAction({
        input:issue,

        execute:async()=>({
            status:"RESEND_COOLDOWN",
            retryAfterMs:59000
        }),

        deliver:async()=>assert.fail("Unexpected mail")
    });

    assert.equal(output.retryAfterMs,59000);
});

test("10 - already verified never sends another OTP",async()=>{
    const output=await executeOtpHttpAction({
        input:issue,

        execute:async()=>({
            status:"ALREADY_VERIFIED"
        }),

        deliver:async()=>assert.fail("Unexpected mail")
    });

    assert.equal(output.status,"ALREADY_VERIFIED");
});

test("11 - verification response remains OFF",async()=>{
    const output=await executeOtpHttpAction({
        input:verify,

        execute:async()=>({
            status:"VERIFIED",
            customerId,
            enabled:false
        }),

        deliver:async()=>assert.fail("Unexpected mail")
    });

    assert.equal(output.enabled,false);
});

test("12 - incorrect code returns commit-safe domain status",async()=>{
    const output=await executeOtpHttpAction({
        input:verify,

        execute:async()=>({
            status:"OTP_INCORRECT"
        }),

        deliver:async()=>assert.fail("Unexpected mail")
    });

    assert.equal(output.status,"OTP_INCORRECT");
});

test("13 - gateway accepts exact OTP delivery response",async()=>{
    const validate=await responseValidator();

    assert.deepEqual(
        validate(issue,200,{
            success:true,data:received
        }).data,
        received
    );
});

test("14 - gateway rejects plaintext OTP leakage",async()=>{
    const validate=await responseValidator();

    assert.throws(()=>validate(issue,200,{
        success:true,
        data:{...received,code:"123456"}
    }));
});

test("15 - gateway rejects successful automatic enable",async()=>{
    const validate=await responseValidator();

    assert.throws(()=>validate(verify,200,{
        success:true,
        data:{
            status:"VERIFIED",
            customerId,
            enabled:true
        }
    }));
});

test("16 - gateway rejects other customer response",async()=>{
    const validate=await responseValidator();

    assert.throws(()=>validate(verify,200,{
        success:true,
        data:{
            status:"VERIFIED",
            customerId:"PAISA-CUS-999998",
            enabled:false
        }
    }));
});

test("17 - existing notification read response preserved",async()=>{
    const validate=await responseValidator();

    const data={success:true,data:{status:"READ"}};

    assert.deepEqual(
        validate({
            action:"markRead",
            notificationId:"123"
        },200,data),
        data
    );
});

test("18 - existing authorization denial preserved",async()=>{
    const validate=await responseValidator();

    const data={
        success:false,
        error:"NOTIFICATION_SESSION_INVALID"
    };

    assert.deepEqual(validate(issue,401,data),data);
});