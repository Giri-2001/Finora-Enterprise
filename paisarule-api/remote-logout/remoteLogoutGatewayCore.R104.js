"use strict";

const {
    createHash,
    createHmac,
    timingSafeEqual
}=require("node:crypto");

const {isIP}=require("node:net");

const DOMAIN=
    "PAISARULE_REMOTE_LOGOUT_GATEWAY_V1";

const HOST="api.paisarule.com";

const ORIGIN="https://paisarule.com";

const SEND=
    "/owner/auth/remote-logout/send";

const VERIFY=
    "/owner/auth/remote-logout/verify";

const EVENTS=
    "/owner/auth/session/events";

const ROUTES=Object.freeze([
    SEND,VERIFY,EVENTS
]);

function sha256(value){

    return createHash("sha256")
        .update(value)
        .digest("hex");
}

function validInput(input){

    if(

        !input ||

        !ROUTES.includes(input.path) ||

        input.host!==HOST ||

        input.origin!==ORIGIN ||

        typeof input.ip!=="string" ||

        input.ip!==input.ip.trim() ||

        input.ip.length>45 ||

        isIP(input.ip)===0 ||

        typeof input.timestamp!=="string" ||

        !/^[0-9]{10}$/.test(input.timestamp) ||

        typeof input.nonce!=="string" ||

        !/^[a-f0-9]{32}$/.test(input.nonce) ||

        !Buffer.isBuffer(input.body)

    ){

        return false;
    }

    if(input.path===EVENTS){

        return (

            input.method==="GET" &&

            input.contentType==="" &&

            input.accept==="text/event-stream" &&

            input.body.length===0 &&

            typeof input.authorization==="string" &&

            /^Bearer [a-f0-9]{64}$/
                .test(input.authorization)
        );
    }

    return (

        input.method==="POST" &&

        input.contentType==="application/json" &&

        input.accept==="application/json" &&

        input.authorization==="" &&

        input.body.length>=1 &&

        input.body.length<=1024
    );
}

function canonical(input){

    return JSON.stringify([

        DOMAIN,

        input.method,

        input.path,

        input.host,

        input.origin,

        input.contentType,

        input.accept,

        input.ip,

        input.timestamp,

        input.nonce,

        sha256(input.body),

        sha256(input.authorization)
    ]);
}

function createRemoteLogoutGatewayCore({

    secret,

    nonceAdmission

}={}){

    if(

        !Buffer.isBuffer(secret) ||

        secret.length!==32 ||

        typeof nonceAdmission?.admit!=="function"

    ){

        throw Error(
            "REMOTE_GATEWAY_DEPENDENCIES_REQUIRED"
        );
    }

    const key=Buffer.from(secret);

    async function verify(input,signature){

        try{

            if(

                !validInput(input) ||

                typeof signature!=="string" ||

                !/^[a-f0-9]{64}$/.test(signature)

            ){

                return null;
            }

            const snapshot=Object.freeze({

                method:input.method,

                path:input.path,

                host:input.host,

                origin:input.origin,

                contentType:input.contentType,

                accept:input.accept,

                ip:input.ip,

                timestamp:input.timestamp,

                nonce:input.nonce,

                body:Buffer.from(input.body),

                authorization:input.authorization
            });

            const expected=createHmac(

                "sha256",

                key

            ).update(

                canonical(snapshot),

                "utf8"

            ).digest();

            const supplied=Buffer.from(
                signature,
                "hex"
            );

            if(!timingSafeEqual(
                expected,supplied
            )){

                return null;
            }

            const nonceKey=createHmac(

                "sha256",

                key

            ).update(

                DOMAIN+"\0NONCE\0"

            ).update(

                snapshot.nonce,

                "utf8"

            ).digest("hex");

            // Production dependency must enforce
            // PostgreSQL clock freshness and replay
            // protection atomically.

            const admitted=await nonceAdmission.admit({

                nonceKey,

                signedTimestamp:
                    Number(snapshot.timestamp),

                maxClockSkewSeconds:30,

                ttlSeconds:90
            });

            if(admitted!==true){

                return null;
            }

            return Object.freeze({

                verified:true,

                verifiedIp:snapshot.ip,

                method:snapshot.method,

                path:snapshot.path,

                body:Buffer.from(snapshot.body),

                authorization:snapshot.authorization
            });

        }catch{

            return null;
        }
    }

    return Object.freeze({verify});
}

module.exports=Object.freeze({

    DOMAIN,

    HOST,

    ORIGIN,

    SEND,

    VERIFY,

    EVENTS,

    ROUTES,

    createRemoteLogoutGatewayCore
});