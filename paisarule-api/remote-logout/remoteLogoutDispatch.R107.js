"use strict";

const {

    SEND,

    VERIFY,

    EVENTS,

    ROUTES

}=require("./remoteLogoutGatewayCore.R104.js");

const {

    createOwnerSessionEventHttp

}=require("./remoteLogoutHttpStream.R101.js");

const UUID=
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const HEX64=/^[a-f0-9]{64}$/;

function exactKeys(value,keys){

    return (

        value!==null &&

        typeof value==="object" &&

        !Array.isArray(value) &&

        Object.keys(value).length===keys.length &&

        keys.every(key=>

            Object.hasOwn(value,key)
        )
    );
}

function matches(value,pattern){

    return (

        typeof value==="string" &&

        pattern.test(value)
    );
}

function validSend(value){

    return (

        exactKeys(value,[

            "intentId",

            "recoveryToken"
        ]) &&

        matches(value.intentId,UUID) &&

        matches(value.recoveryToken,HEX64)
    );
}

function validVerify(value){

    return (

        exactKeys(value,[

            "intentId",

            "recoveryToken",

            "challengeId",

            "code"
        ]) &&

        matches(value.intentId,UUID) &&

        matches(value.recoveryToken,HEX64) &&

        matches(value.challengeId,UUID) &&

        matches(value.code,/^[0-9]{6}$/)
    );
}

function respond(res,status,body){

    if(res.destroyed || res.writableEnded){

        return true;
    }

    if(res.headersSent){

        res.end();

        return true;
    }

    res.statusCode=status;

    res.setHeader(

        "Content-Type",

        "application/json; charset=utf-8"
    );

    res.setHeader(

        "Cache-Control",

        "no-store"
    );

    res.setHeader(

        "Pragma",

        "no-cache"
    );

    res.setHeader(

        "X-Content-Type-Options",

        "nosniff"
    );

    res.setHeader(

        "Referrer-Policy",

        "no-referrer"
    );

    res.end(JSON.stringify(body));

    return true;
}

function deny(res,status,reason){

    return respond(res,status,{

        success:false,

        status:reason
    });
}

function createRemoteLogoutDispatch({

    enabled=false,

    gateway,

    issueService,

    atomicService,

    identities,

    streamService

}={}){

    if(

        enabled===true &&

        (

            typeof gateway?.authenticate!=="function" ||

            typeof gateway?.verifiedContext!=="function" ||

            typeof issueService?.issue!=="function" ||

            typeof atomicService?.verifyAndLogout!=="function" ||

            typeof identities?.tokenDigest!=="function" ||

            typeof streamService?.open!=="function"

        )

    ){

        throw Error(
            "REMOTE_DISPATCH_DEPENDENCIES_REQUIRED"
        );
    }

    // R101 authenticates exactly once through
    // the same signed gateway used by POST routes.

    const eventRoute=createOwnerSessionEventHttp({

        enabled,

        streamService,

        async authenticateIngress(req){

            const result=await gateway.authenticate(
                req
            );

            return {

                verified:

                    result?.verified===true &&

                    result.path===EVENTS &&

                    gateway.verifiedContext(req)
                        ?.trustedIngress===true
            };
        }
    });

    async function handle(req,res){

        const url=String(req?.url || "");

        const path=url.split("?")[0];

        if(!ROUTES.includes(path)){

            return false;
        }

        if(enabled!==true){

            return deny(res,404,"NOT_FOUND");
        }

        if(url!==path){

            return deny(
                res,400,"INVALID_REQUEST"
            );
        }

        if(path===EVENTS){

            return eventRoute.handle(req,res);
        }

        if(req.method!=="POST"){

            return deny(
                res,405,"INVALID_METHOD"
            );
        }

        try{

            const auth=
                await gateway.authenticate(req);

            const context=
                gateway.verifiedContext(req);

            if(

                auth?.verified!==true ||

                auth.path!==path ||

                auth.method!=="POST" ||

                context?.trustedIngress!==true ||

                typeof context.trustedIp!=="string"

            ){

                return deny(
                    res,403,"REQUEST_NOT_AUTHORIZED"
                );
            }

            if(res.destroyed || req.aborted){

                return true;
            }

            const payload=auth.payload;

            if(path===SEND){

                if(!validSend(payload)){

                    return deny(
                        res,400,"INVALID_REQUEST"
                    );
                }

                const result=
                    await issueService.issue({

                        intentId:payload.intentId,

                        recoveryToken:
                            payload.recoveryToken

                    },context);

                if(result?.success!==true){

                    const allowed=new Set([

                        "OTP_RESEND_COOLDOWN",

                        "OTP_RATE_LIMITED",

                        "REMOTE_LOGOUT_RATE_LIMITED",

                        "RECOVERY_INTENT_EXPIRED",

                        "OTP_DELIVERY_FAILED",

                        "REMOTE_LOGOUT_INVALID",

                        "REMOTE_LOGOUT_UNAVAILABLE"
                    ]);

                    const status=allowed.has(
                        result?.status
                    )

                        ?result.status

                        :"REMOTE_LOGOUT_UNAVAILABLE";

                    return deny(

                        res,

                        status.includes("RATE_LIMITED") ||

                        status.includes("COOLDOWN")

                            ?429

                            :409,

                        status
                    );
                }

                if(

                    !matches(
                        result.challengeId,
                        UUID
                    ) ||

                    !Number.isFinite(
                        Date.parse(result.expiresAt)
                    ) ||

                    !Number.isFinite(
                        Date.parse(result.resendAfter)
                    )

                ){

                    return deny(

                        res,503,

                        "REMOTE_LOGOUT_UNAVAILABLE"
                    );
                }

                // Public response allowlist.
                // Never return plaintext OTP,
                // recipient email or database metadata.

                return respond(res,200,{

                    success:true,

                    status:"OTP_SENT",

                    challengeId:
                        result.challengeId,

                    expiresAt:
                        result.expiresAt,

                    resendAfter:
                        result.resendAfter
                });
            }

            if(path===VERIFY){

                if(!validVerify(payload)){

                    return deny(
                        res,400,"INVALID_REQUEST"
                    );
                }

                // Raw recovery token becomes
                // an internal HMAC digest only.

                const intentDigest=
                    identities.tokenDigest(
                        payload.recoveryToken
                    );

                if(!matches(intentDigest,HEX64)){

                    return deny(

                        res,400,

                        "INVALID_REQUEST"
                    );
                }

                const result=

                    await atomicService.verifyAndLogout({

                        intentId:payload.intentId,

                        intentDigest,

                        challengeId:
                            payload.challengeId,

                        code:payload.code

                    },context);

                if(result?.success!==true){

                    const allowed=new Set([

                        "OTP_INVALID",

                        "OTP_EXPIRED",

                        "OTP_LOCKED",

                        "OTP_UNAVAILABLE",

                        "REMOTE_LOGOUT_INVALID",

                        "REMOTE_LOGOUT_RATE_LIMITED",

                        "REMOTE_LOGOUT_UNCONFIRMED"
                    ]);

                    const status=allowed.has(
                        result?.status
                    )

                        ?result.status

                        :"REMOTE_LOGOUT_UNCONFIRMED";

                    return deny(

                        res,

                        status==="REMOTE_LOGOUT_RATE_LIMITED"

                            ?429

                            :409,

                        status
                    );
                }

                if(

                    result.status!=="OWNER_LOGGED_IN" ||

                    result.role!=="OWNER" ||

                    result.previousSessionRevoked!==true ||

                    !matches(result.ownerId,UUID) ||

                    !matches(result.businessId,UUID) ||

                    !matches(result.branchId,UUID) ||

                    !matches(result.sessionId,UUID) ||

                    !matches(result.sessionToken,HEX64) ||

                    typeof result.username!=="string" ||

                    result.username.length<4 ||

                    result.username.length>24 ||

                    !Number.isFinite(
                        Date.parse(result.expiresAt)
                    )

                ){

                    return deny(

                        res,503,

                        "REMOTE_LOGOUT_UNCONFIRMED"
                    );
                }

                // INTERNAL API RESPONSE TO TRUSTED WORKER.
                //
                // Browser gateway must convert the token
                // to its existing HttpOnly session cookie.
                //
                // Native gateway must deliver it only to
                // the privileged native token vault.
                //
                // Never expose token to browser renderer.

                return respond(res,200,{

                    success:true,

                    status:"OWNER_LOGGED_IN",

                    previousSessionRevoked:true,

                    role:"OWNER",

                    ownerId:result.ownerId,

                    businessId:result.businessId,

                    branchId:result.branchId,

                    username:result.username,

                    sessionId:result.sessionId,

                    sessionToken:result.sessionToken,

                    expiresAt:result.expiresAt
                });
            }

            return deny(
                res,404,"NOT_FOUND"
            );

        }catch{

            return deny(

                res,503,

                "REMOTE_LOGOUT_UNAVAILABLE"
            );
        }
    }

    return Object.freeze({

        handle
    });
}

module.exports=Object.freeze({

    createRemoteLogoutDispatch
});