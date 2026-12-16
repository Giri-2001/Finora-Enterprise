"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const {

    randomUUID

}=require("node:crypto");

const {

    createRemoteLogoutResend

}=require("./remoteLogoutResend.R110.js");

function fixture(options={}){

    const calls=[];

    const message={

        recipient:{

            verified:true,

            email:"synthetic.owner@gmail.com",

            approvalStatus:"SELF_REGISTERED"
        },

        code:"012345"
    };

    const mail=createRemoteLogoutResend({

        // Synthetic key only.
        // This test never makes a network request.

        apiKey:"re_TEST_ONLY_NOT_A_REAL_CREDENTIAL_0002",

        async fetchImpl(url,request){

            calls.push({

                url,

                request
            });

            if(options.networkFailure){

                throw Error(
                    "PRIVATE_PROVIDER_ERROR"
                );
            }

            return {

                status:options.status ?? 200,

                async json(){

                    if(options.invalidResponse){

                        return {

                            error:"PRIVATE_RESPONSE"
                        };
                    }

                    return {

                        id:randomUUID()
                    };
                }
            };
        }
    });

    return {

        mail,

        message,

        calls
    };
}

test("Actual Resend transport accepts valid verified OTP",async()=>{

    const f=fixture();

    const result=await f.mail.sendOtp(

        f.message
    );

    assert.equal(result.accepted,true);

    assert.equal(f.calls.length,1);

    const call=f.calls[0];

    const body=JSON.parse(
        call.request.body
    );

    assert.equal(

        call.url,

        "https://api.resend.com/emails"
    );

    assert.equal(

        call.request.method,

        "POST"
    );

    assert.equal(

        call.request.redirect,

        "error"
    );

    assert.equal(

        body.from,

        "PAISARULE <noreply@paisarule.com>"
    );

    assert.deepEqual(

        body.to,

        ["synthetic.owner@gmail.com"]
    );

    assert.ok(
        body.text.includes("012345")
    );

    assert.ok(

        call.request.signal

            instanceof AbortSignal
    );

    assert.deepEqual(

        Object.keys(result),

        ["accepted"]
    );
});

test("Approved registered owner supported",async()=>{

    const f=fixture();

    f.message.recipient.approvalStatus=
        "APPROVED";

    assert.equal(

        (
            await f.mail.sendOtp(
                f.message
            )
        ).accepted,

        true
    );
});

test("Unverified recipient cannot reach Resend",async()=>{

    const f=fixture();

    f.message.recipient.verified=false;

    assert.equal(

        (
            await f.mail.sendOtp(
                f.message
            )
        ).accepted,

        false
    );

    assert.equal(f.calls.length,0);
});

test("Pending owner cannot receive remote logout OTP",async()=>{

    const f=fixture();

    f.message.recipient.approvalStatus=
        "PENDING";

    assert.equal(

        (
            await f.mail.sendOtp(
                f.message
            )
        ).accepted,

        false
    );

    assert.equal(f.calls.length,0);
});

test("Non Gmail recipient rejected",async()=>{

    const f=fixture();

    f.message.recipient.email=
        "test@example.com";

    assert.equal(

        (
            await f.mail.sendOtp(
                f.message
            )
        ).accepted,

        false
    );

    assert.equal(f.calls.length,0);
});

test("Malformed OTP rejected before mail transport",async()=>{

    const f=fixture();

    f.message.code="12345";

    assert.equal(

        (
            await f.mail.sendOtp(
                f.message
            )
        ).accepted,

        false
    );

    assert.equal(f.calls.length,0);
});

for(const status of [400,401,403,429,500,503]){

    test(
        "Provider HTTP "+status+" fails closed",
        async()=>{

            const f=fixture({status});

            assert.deepEqual(

                await f.mail.sendOtp(
                    f.message
                ),

                {accepted:false}
            );

            assert.equal(f.calls.length,1);
        }
    );
}

test("Malformed provider success response fails closed",async()=>{

    const f=fixture({

        invalidResponse:true
    });

    assert.deepEqual(

        await f.mail.sendOtp(
            f.message
        ),

        {accepted:false}
    );
});

test("Provider network failure is sanitized",async()=>{

    const f=fixture({

        networkFailure:true
    });

    const result=await f.mail.sendOtp(

        f.message
    );

    assert.deepEqual(

        result,

        {accepted:false}
    );
});

test("Missing Resend credentials rejected",()=>{

    assert.throws(

        ()=>createRemoteLogoutResend({

            apiKey:""
        })
    );
});