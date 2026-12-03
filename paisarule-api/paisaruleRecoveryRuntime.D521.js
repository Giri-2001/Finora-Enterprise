"use strict";

const {TextDecoder}=require("node:util");
const {isIP}=require("node:net");

const {
    createRecoveryCryptoRepository
}=require("./paisaruleRecoveryCryptoRepository.D521.js");

const {
    createRecoveryLockedIdentity
}=require("./paisaruleRecoveryLockedIdentity.D521.js");

const {
    createRecoveryTransactionService
}=require("./paisaruleRecoveryTransactionService.D521.js");

const {
    createRecoveryRequestService
}=require("./paisaruleRecoveryRequestService.D521.js");

const {
    createRecoveryAtomicResetRepository
}=require("./paisaruleRecoveryAtomicResetRepository.D521.js");

const {
    createRegistrationOtpResendTransport
}=require("./registrationOtpResendTransport.js");

const {
    normalizeIdentity
}=require("./paisaruleRecoveryIdentity.D521.js");

const ROUTES=Object.freeze([

    "/owner/auth/recovery/request",

    "/owner/auth/recovery/verify",

    "/owner/auth/recovery/reset"

]);

const USERNAME=/^[a-z][a-z0-9._]{3,23}$/;

function respond(res,status,body){

    res.statusCode=status;

    res.setHeader(
        "Content-Type",
        "application/json; charset=utf-8"
    );

    res.setHeader("Cache-Control","no-store");
    res.setHeader("Pragma","no-cache");
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Referrer-Policy","no-referrer");

    res.end(JSON.stringify(body));

}

async function readBody(req){

    const chunks=[];
    let size=0;

    for await(const chunk of req){

        if(!Buffer.isBuffer(chunk)){
            throw Error("INVALID_BODY");
        }

        size+=chunk.length;

        if(size>1024){
            throw Error("INVALID_BODY");
        }

        chunks.push(chunk);

    }

    const body=JSON.parse(

        new TextDecoder(
            "utf-8",{fatal:true}
        ).decode(Buffer.concat(chunks))

    );

    if(!body || typeof body!=="object"
        || Array.isArray(body)){

        throw Error("INVALID_BODY");

    }

    return body;

}

function createPaisaruleRecoveryRuntime({

    pool,

    assertDatabaseIdentity,

    recoverySecretHex,

    resendApiKey

}={}){

    const repository=
        createRecoveryCryptoRepository({

            secretHex:recoverySecretHex

        });

    const identityService=
        createRecoveryLockedIdentity();

    const transactions=
        createRecoveryTransactionService({

            pool,

            assertDatabaseIdentity,

            repository

        });

    const atomicReset=
        createRecoveryAtomicResetRepository({

            secretHex:recoverySecretHex

        });

    const transport=
        createRegistrationOtpResendTransport({

            apiKey:resendApiKey

        });

    const mailTransport=Object.freeze({

        async sendOtp(args){

            return transport.sendMail({

                from:
                    "PAISARULE <noreply@paisarule.com>",

                to:args.recipientEmail,

                subject:
                    "PAISARULE - Password Recovery OTP",

                text:
                    "Your PAISARULE password recovery code is: "+
                    args.code+
                    "\n\nThis code expires in 10 minutes."+
                    "\nDo not share this code with anyone."+
                    "\nIf you did not request this code, ignore this email."

            });

        }

    });

    const requestService=
        createRecoveryRequestService({

            transactions,

            identityService,

            repository,

            mailTransport

        });

    async function reset(body,context){

        const username=

            typeof body.username==="string"

            ? body.username.trim().toLowerCase()

            : "";

        const accountScope=

            USERNAME.test(username)

            ? "USERNAME:"+username

            : "INVALID_USERNAME";

        const allowed=
            await transactions.consumeRateLimit({

                operation:"RESET",

                accountScope,

                trustedIp:context.trustedIp

            });

        if(allowed!==true){

            return {status:"INVALID"};

        }

        const normalized=normalizeIdentity(

            body.username,

            body.email

        );

        if(!normalized){

            return {status:"INVALID"};

        }

        const outcome=
            await transactions.runTransaction(

                async client=>{

                    const identity=
                        await identityService.lookupLocked(

                            client,

                            normalized

                        );

                    if(!identity){

                        return {status:"INVALID"};

                    }

                    return atomicReset.resetPassword(

                        client,{

                            identity,

                            challengeId:body.challengeId,

                            authorizationId:
                                body.authorizationId,

                            authorizationToken:
                                body.authorizationToken,

                            newPassword:body.newPassword,

                            confirmPassword:
                                body.confirmPassword

                        }

                    );

                }

            );

        if(outcome?.status==="INVALID_PASSWORD"){

            return {status:"INVALID_PASSWORD"};

        }

        if(outcome?.status==="PASSWORD_REUSED"){

            return {status:"PASSWORD_REUSED"};

        }

        if(outcome?.status!=="RESET"){

            return {status:"INVALID"};

        }

        // Password reset transaction has committed.
        // Notification failure must not report that
        // the already committed reset has failed.

        let notified=false;

        try{

            const result=await transport.sendMail({

                from:
                    "PAISARULE <noreply@paisarule.com>",

                to:outcome.recipientEmail,

                subject:
                    "PAISARULE - Password Changed Successfully",

                text:
                    "Your PAISARULE password has been changed."+
                    "\n\nExisting login sessions have been signed out."+
                    "\nPlease log in using your new password."+
                    "\nIf you did not make this change, contact PAISARULE support."

            });

            notified=result?.accepted===true;

        }catch{

            notified=false;

        }

        return Object.freeze({

            status:"RESET",

            notificationAccepted:notified,

            message:
                "Password changed successfully. Please log in again."

        });

    }

    // INTERNAL DISPATCH ONLY.
    // verifiedIp must be the existing authenticated
    // gateway's WeakMap-backed verifiedIp function.
    // Never bind this handler directly to raw HTTP.

    async function handle(req,res,gateway){

        if(!ROUTES.includes(req?.url)){

            return false;

        }

        if(req.method!=="POST"){

            respond(res,404,{status:"INVALID"});

            return true;

        }

        let trustedIp;

        try{

            trustedIp=gateway.verifiedIp(req);

            if(typeof trustedIp!=="string"
                || isIP(trustedIp)===0){

                throw Error("INVALID_GATEWAY");

            }

        }catch{

            respond(res,403,{status:"INVALID"});

            return true;

        }

        try{

            const body=await readBody(req);

            const context=Object.freeze({

                trustedIp

            });

            let result;

            if(req.url===ROUTES[0]){

                result=await requestService.requestOtp(
                    body,context
                );

            }else if(req.url===ROUTES[1]){

                result=await requestService.verifyOtp(
                    body,context
                );

            }else{

                result=await reset(body,context);

            }

            respond(res,200,result);

        }catch{

            if(!res.headersSent && !res.writableEnded){

                respond(res,503,{

                    status:"UNAVAILABLE"

                });

            }else if(!res.writableEnded){

                res.destroy();

            }

        }

        return true;

    }

    return Object.freeze({handle});

}

module.exports=Object.freeze({

    ROUTES,

    createPaisaruleRecoveryRuntime

});