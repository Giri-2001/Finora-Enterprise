"use strict";

const {TextDecoder}=require("node:util");

const {

    HOST,

    ORIGIN,

    SEND,

    VERIFY,

    EVENTS,

    ROUTES,

    createRemoteLogoutGatewayCore

}=require("./remoteLogoutGatewayCore.R104.js");

const {

    createOwnerAuthNonceRepository

}=require("../ownerAuthNonceRepository.D521.js");

function readHeaders(req){

    if(

        !Array.isArray(req?.rawHeaders) ||

        req.rawHeaders.length%2!==0 ||

        req.rawHeaders.length>200

    ){

        throw Error("INVALID_HEADERS");
    }

    const headers=new Map();

    for(let i=0;i<req.rawHeaders.length;i+=2){

        const name=req.rawHeaders[i];

        const value=req.rawHeaders[i+1];

        if(

            typeof name!=="string" ||

            typeof value!=="string" ||

            /[\r\n\u0000]/.test(value)

        ){

            throw Error("INVALID_HEADER");
        }

        const lower=name.toLowerCase();

        if(headers.has(lower)){

            throw Error("DUPLICATE_HEADER");
        }

        headers.set(lower,value);
    }

    return headers;
}

function readBody(req,expectedLength,timeoutMs){

    return new Promise((resolve,reject)=>{

        const chunks=[];

        let bytes=0;

        let settled=false;

        const timer=setTimeout(()=>{

            fail("BODY_TIMEOUT");

        },timeoutMs);

        function cleanup(){

            clearTimeout(timer);

            req.removeListener("data",onData);

            req.removeListener("end",onEnd);

            req.removeListener("error",onError);

            req.removeListener("aborted",onError);

            req.removeListener("close",onClose);
        }

        function fail(reason){

            if(settled){

                return;
            }

            settled=true;

            cleanup();

            req.pause();

            reject(Error(reason));
        }

        function onError(){

            fail("BODY_UNAVAILABLE");
        }

        function onClose(){

            if(!req.complete){

                fail("BODY_CLOSED");
            }
        }

        function onData(chunk){

            if(!Buffer.isBuffer(chunk)){

                fail("RAW_BUFFER_REQUIRED");

                return;
            }

            bytes+=chunk.length;

            if(bytes>1024){

                fail("BODY_TOO_LARGE");

                return;
            }

            chunks.push(chunk);
        }

        function onEnd(){

            if(settled){

                return;
            }

            if(

                bytes===0 ||

                (

                    expectedLength!==null &&

                    bytes!==expectedLength
                )

            ){

                fail("BODY_LENGTH_INVALID");

                return;
            }

            settled=true;

            cleanup();

            resolve(Buffer.concat(chunks,bytes));
        }

        if(

            req.aborted ||

            req.destroyed ||

            req.readableEnded

        ){

            fail("BODY_UNAVAILABLE");

            return;
        }

        req.on("data",onData);

        req.once("end",onEnd);

        req.once("error",onError);

        req.once("aborted",onError);

        req.once("close",onClose);
    });
}

function createRemoteLogoutGatewayHttp({

    secret,

    nonceAdmission,

    bodyTimeoutMs=5000

}={}){

    if(

        !Number.isInteger(bodyTimeoutMs) ||

        bodyTimeoutMs<100 ||

        bodyTimeoutMs>10000

    ){

        throw Error("INVALID_BODY_TIMEOUT");
    }

    const core=createRemoteLogoutGatewayCore({

        secret,

        nonceAdmission
    });

    // Private request ownership.
    // A caller cannot manufacture verified ingress.

    const verifiedRequests=new WeakMap();

    const attemptedRequests=new WeakSet();

    async function authenticate(req){

        try{

            if(

                !req ||

                typeof req!=="object" ||

                attemptedRequests.has(req) ||

                !ROUTES.includes(req.url)

            ){

                return null;
            }

            attemptedRequests.add(req);

            const headers=readHeaders(req);

            if(

                headers.get("host")!==HOST ||

                headers.get("origin")!==ORIGIN ||

                headers.has("cookie") ||

                headers.has("content-encoding") ||

                headers.has("expect") ||

                headers.has("trailer")

            ){

                return null;
            }

            const stream=req.url===EVENTS;

            const authorization=

                headers.get("authorization") || "";

            const contentType=

                headers.get("content-type") || "";

            const accept=

                headers.get("accept") || "";

            const length=

                headers.get("content-length");

            const transfer=

                headers.get("transfer-encoding");

            let body;

            if(stream){

                if(

                    req.method!=="GET" ||

                    headers.has("content-type") ||

                    accept!=="text/event-stream" ||

                    !/^Bearer [a-f0-9]{64}$/
                        .test(authorization) ||

                    transfer!==undefined ||

                    (

                        length!==undefined &&

                        length!=="0"
                    )

                ){

                    return null;
                }

                body=Buffer.alloc(0);

            }else{

                if(

                    req.method!=="POST" ||

                    headers.has("authorization") ||

                    contentType!=="application/json" ||

                    accept!=="application/json"

                ){

                    return null;
                }

                if(

                    transfer!==undefined &&

                    transfer!=="chunked"

                ){

                    return null;
                }

                let expectedLength=null;

                if(length!==undefined){

                    if(

                        !/^[1-9][0-9]{0,3}$/
                            .test(length) ||

                        Number(length)>1024 ||

                        transfer!==undefined

                    ){

                        return null;
                    }

                    expectedLength=Number(length);
                }

                body=await readBody(

                    req,

                    expectedLength,

                    bodyTimeoutMs
                );
            }

            const verified=await core.verify({

                method:req.method,

                path:req.url,

                host:headers.get("host"),

                origin:headers.get("origin"),

                contentType,

                accept,

                ip:headers.get(
                    "x-paisarule-remote-auth-ip"
                ),

                timestamp:headers.get(
                    "x-paisarule-remote-auth-time"
                ),

                nonce:headers.get(
                    "x-paisarule-remote-auth-nonce"
                ),

                body,

                authorization

            },headers.get(

                "x-paisarule-remote-auth-signature"
            ));

            if(

                !verified ||

                req.aborted ||

                (

                    req.destroyed &&

                    !req.complete
                )

            ){

                return null;
            }

            let payload=null;

            if(!stream){

                payload=JSON.parse(

                    new TextDecoder(

                        "utf-8",

                        {fatal:true}

                    ).decode(verified.body)
                );

                if(

                    !payload ||

                    typeof payload!=="object" ||

                    Array.isArray(payload)

                ){

                    return null;
                }

                Object.freeze(payload);
            }

            const context=Object.freeze({

                trustedIngress:true,

                trustedIp:verified.verifiedIp
            });

            const result=Object.freeze({

                verified:true,

                method:verified.method,

                path:verified.path,

                context,

                payload
            });

            verifiedRequests.set(req,result);

            return result;

        }catch{

            return null;
        }
    }

    function verifiedContext(req){

        return verifiedRequests.get(req)?.context
            || null;
    }

    return Object.freeze({

        authenticate,

        verifiedContext
    });
}

function createRemoteLogoutDatabaseGateway({

    secretHex,

    pool,

    assertDatabaseIdentity,

    bodyTimeoutMs=5000

}={}){

    if(

        typeof secretHex!=="string" ||

        !/^[a-fA-F0-9]{64}$/.test(secretHex) ||

        typeof pool?.connect!=="function" ||

        typeof assertDatabaseIdentity!=="function"

    ){

        throw Error(
            "REMOTE_DATABASE_GATEWAY_REQUIRED"
        );
    }

    const nonceAdmission=

        createOwnerAuthNonceRepository({

            pool,

            assertDatabaseIdentity
        });

    const secret=Buffer.from(secretHex,"hex");

    try{

        return createRemoteLogoutGatewayHttp({

            secret,

            nonceAdmission,

            bodyTimeoutMs
        });

    }finally{

        secret.fill(0);
    }
}

module.exports=Object.freeze({

    createRemoteLogoutGatewayHttp,

    createRemoteLogoutDatabaseGateway
});