"use strict";

const fs=require("node:fs");

const {
    randomInt
}=require("node:crypto");

const {

    createRemoteLogoutResend

}=require("./remoteLogoutResend.R110.js");

async function main(){

    const input=JSON.parse(

        fs.readFileSync(0,"utf8")
    );

    if(

        input.confirmed!==true ||

        typeof input.email!=="string" ||

        !/^[a-z0-9][a-z0-9._+-]*@gmail\.com$/
            .test(input.email) ||

        input.email.length>254 ||

        typeof input.apiKey!=="string" ||

        !/^re_[^\s]{16,}$/
            .test(input.apiKey)

    ){

        throw Error("INVALID_TEST_INPUT");
    }

    const mail=createRemoteLogoutResend({

        apiKey:input.apiKey,

        timeoutMs:8000
    });

    input.apiKey="";

    const code=String(

        randomInt(0,1000000)

    ).padStart(6,"0");

    console.log(
        "PASS: Secure random test OTP generated"
    );

    console.log(
        "LIVE_RESEND_REQUESTS=1"
    );

    const started=performance.now();

    // Explicitly authorized transport smoke test.
    // This is NOT an actual database-verified Owner.
    // The test OTP cannot authorize any session.

    const result=await mail.sendOtp({

        recipient:{

            verified:true,

            email:input.email,

            approvalStatus:"SELF_REGISTERED"
        },

        code
    });

    input.email="";

    console.log(

        "RESEND_RESPONSE_MS="+

        Math.round(

            performance.now()-started
        )
    );

    if(result?.accepted!==true){

        console.log(
            "LIVE_RESEND_ACCEPTANCE=UNCONFIRMED"
        );

        console.log(
            "AUTOMATIC_RETRY=NO"
        );

        process.exitCode=1;

        return;
    }

    console.log(
        "LIVE_RESEND_ACCEPTANCE=PASS"
    );

    console.log(
        "TEST_EMAIL_ACCEPTED=1"
    );

    console.log(
        "GMAIL_INBOX_CONFIRMATION=PENDING"
    );

    console.log(
        "TEST_OTP_AUTHORIZES_REAL_SESSION=NO"
    );

    console.log(
        "DATABASE_CONNECTIONS=0"
    );
}

main().catch(()=>{

    console.log(
        "LIVE_RESEND_TEST=FAIL"
    );

    console.log(
        "SECRET_DIAGNOSTICS_SUPPRESSED=YES"
    );

    process.exitCode=1;
});