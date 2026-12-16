import {

    validateRecoveryRequest,

    validateReplacement,

    publicReplacement

} from "./remoteLogoutClientContract.R122.mjs";

import {

    createRemoteLogoutGatewaySigner

} from "./remoteLogoutGatewaySigner.R104.mjs";

const ORIGIN="https://paisarule.com";

const API="https://api.paisarule.com";

const COOKIE="__Host-paisarule_owner";

const SEND="/owner/auth/remote-logout/send";

const VERIFY="/owner/auth/remote-logout/verify";

const EVENTS="/owner/auth/session/events";

const ROUTES=new Set([SEND,VERIFY,EVENTS]);

const TOKEN=/^[a-f0-9]{64}$/;

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

function valid(value,pattern){

    return typeof value==="string" &&
        pattern.test(value);
}

function reply(status,data,cookie=null){

    const headers=new Headers({

        "Content-Type":
            "application/json; charset=utf-8",

        "Cache-Control":"no-store",

        "Pragma":"no-cache",

        "Referrer-Policy":"no-referrer",

        "X-Content-Type-Options":"nosniff",

        "Vary":"Cookie"
    });

    if(cookie){

        headers.set("Set-Cookie",cookie);
    }

    return new Response(

        JSON.stringify(data),

        {status,headers}
    );
}

function deny(status,reason){

    return reply(status,{

        success:false,

        status:reason
    });
}

function readCookie(request){

    const raw=request.headers.get("cookie") || "";

    const values=[];

    for(const part of raw.split(";")){

        const entry=part.trim();

        const index=entry.indexOf("=");

        if(index<0){

            continue;
        }

        if(entry.slice(0,index).trim()===COOKIE){

            values.push(
                entry.slice(index+1)
            );
        }
    }

    if(values.length===0){

        return {kind:"NONE"};
    }

    if(
        values.length!==1 ||
        !valid(values[0],TOKEN)
    ){

        return {kind:"INVALID"};
    }

    return {

        kind:"VALID",

        token:values[0]
    };
}

async function bindingFor(token){

    const digest=await crypto.subtle.digest(

        "SHA-256",

        new TextEncoder().encode(

            "PAISARULE_BROWSER_BINDING_V1:"+token
        )
    );

    return Array.from(

        new Uint8Array(digest),

        b=>b.toString(16).padStart(2,"0")

    ).join("");
}

async function limitedJson(message,maximum){

    const declared=message.headers.get(
        "content-length"
    );

    if(
        declared!==null &&
        (
            !/^[0-9]+$/.test(declared) ||
            Number(declared)>maximum
        )
    ){

        throw Error("BODY_LIMIT");
    }

    if(!message.body){

        throw Error("BODY_REQUIRED");
    }

    const reader=message.body.getReader();

    const chunks=[];

    let size=0;

    try{

        while(true){

            const result=await reader.read();

            if(result.done){

                break;
            }

            size+=result.value.byteLength;

            if(size>maximum){

                throw Error("BODY_LIMIT");
            }

            chunks.push(result.value);
        }

        const bytes=new Uint8Array(size);

        let offset=0;

        for(const chunk of chunks){

            bytes.set(chunk,offset);

            offset+=chunk.byteLength;
        }

        return JSON.parse(

            new TextDecoder(
                "utf-8",
                {fatal:true}
            ).decode(bytes)
        );

    }catch(error){

        await reader.cancel().catch(()=>{});

        throw error;

    }finally{

        reader.releaseLock();
    }
}

function safeDate(value){

    return typeof value==="string" &&
        Number.isFinite(Date.parse(value));
}

export function createRemoteLogoutBrowserGateway({

    enabled=false,

    existingFetch,

    verifiedClientIp,

    fetchImpl=(input,init)=>globalThis.fetch(input,init),

    validateSession

}={}){

    if(typeof existingFetch!=="function"){

        throw Error(
            "EXISTING_BROWSER_GATEWAY_REQUIRED"
        );
    }

    if(

        enabled===true &&

        (

            typeof verifiedClientIp!=="function" ||

            typeof fetchImpl!=="function" ||

            typeof validateSession!=="function"
        )

    ){

        throw Error(
            "REMOTE_BROWSER_DEPENDENCIES_REQUIRED"
        );
    }

    return async function handle(request,env,ctx){

        const url=new URL(request.url);

        const path=url.pathname;

        if(!ROUTES.has(path)){

            return existingFetch(request,env,ctx);
        }

        if(

            enabled!==true ||

            env?.PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED
                !=="1"

        ){

            return deny(404,"NOT_FOUND");
        }

        if(

            url.origin!==ORIGIN ||

            url.href.includes("?") ||

            url.hash ||

            request.headers.has("authorization") ||

            request.headers.has("content-encoding") ||

            request.headers.has("transfer-encoding")

        ){

            return deny(400,"INVALID_REQUEST");
        }

        const stream=path===EVENTS;

        const method=stream?"GET":"POST";

        if(request.method!==method){

            return deny(405,"METHOD_NOT_ALLOWED");
        }

        const origin=request.headers.get("origin");

        if(

            request.headers.get("sec-fetch-site")
                !=="same-origin" ||

            (!stream && origin!==ORIGIN) ||

            (stream && origin!==null &&
                origin!==ORIGIN) ||

            request.headers.get(
                "x-paisarule-browser-session"
            )!=="1"

        ){

            return deny(
                403,
                "REQUEST_NOT_AUTHORIZED"
            );
        }

        const cookie=readCookie(request);

        if(cookie.kind==="INVALID"){

            return deny(400,"INVALID_REQUEST");
        }

        let data=null;

        let bearer="";

        if(stream){

            if(

                request.headers.get("accept")
                    !=="text/event-stream" ||

                request.body!==null ||

                cookie.kind!=="VALID"

            ){

                return deny(401,"SESSION_INVALID");
            }

            const binding=await bindingFor(
                cookie.token
            );

            if(

                request.headers.get(
                    "x-paisarule-session-binding"
                )!==binding

            ){

                return deny(409,"SESSION_CHANGED");
            }

            bearer="Bearer "+cookie.token;

        }else{

            if(

                request.headers.get("content-type")
                    ?.split(";")[0]
                    ?.trim()
                    ?.toLowerCase()
                    !=="application/json"

            ){

                return deny(
                    415,
                    "INVALID_CONTENT_TYPE"
                );
            }

            try{

                data=validateRecoveryRequest(

                    path===SEND?"SEND":"VERIFY",

                    await limitedJson(request,1024)
                );

            }catch{

                return deny(400,"INVALID_REQUEST");
            }

            if(!data){

                return deny(400,"INVALID_REQUEST");
            }

            // Never overwrite an unrelated active
            // browser account with a recovery result.

            if(cookie.kind==="VALID"){

                let checked;

                try{

                    checked=await validateSession({

                        token:cookie.token,

                        request,

                        env,

                        ctx
                    });

                }catch{

                    return deny(
                        503,
                        "SESSION_CHECK_UNAVAILABLE"
                    );
                }

                if(checked?.active===true){

                    return deny(
                        409,
                        "BROWSER_SESSION_ACTIVE"
                    );
                }

                if(checked?.definitivelyInvalid!==true){

                    return deny(
                        503,
                        "SESSION_CHECK_UNAVAILABLE"
                    );
                }
            }
        }

        const controller=new AbortController();

        const abort=()=>controller.abort();

        request.signal.addEventListener(

            "abort",

            abort,

            {once:true}
        );

        if(request.signal.aborted){

            controller.abort();
        }

        const timeout=setTimeout(

            abort,

            25000
        );

        let streaming=false;

        try{

            const ip=await verifiedClientIp(
                request
            );

            if(typeof ip!=="string" || !ip){

                return deny(
                    403,
                    "REQUEST_NOT_AUTHORIZED"
                );
            }

            const signer=

                await createRemoteLogoutGatewaySigner({

                    secretHex:
                        env.PAISARULE_REMOTE_LOGOUT_GATEWAY_SECRET_HEX
                });

            const signed=await signer.sign({

                path,

                verifiedClientIp:ip,

                body:stream

                    ?new Uint8Array()

                    :new TextEncoder().encode(

                        JSON.stringify(data)
                    ),

                authorization:bearer
            });

            const upstream=await fetchImpl(

                API+path,

                {

                    method:signed.method,

                    headers:signed.headers,

                    body:stream
                        ?undefined
                        :signed.body,

                    redirect:"manual",

                    signal:controller.signal
                }
            );

            if(upstream.status>=300 && upstream.status<400){
                try{
                    await upstream.body?.cancel();
                }catch{}
                return deny(503,"REMOTE_LOGOUT_UNAVAILABLE");
            }

            if(stream){

                if(

                    upstream.status===200 &&

                    upstream.headers.get(
                        "content-type"
                    )?.split(";")[0]
                        ?.trim()
                        ==="text/event-stream" &&

                    upstream.body

                ){

                    clearTimeout(timeout);

                    const reader=upstream.body.getReader();

                    function cleanup(){

                        request.signal.removeEventListener(

                            "abort",

                            abort
                        );
                    }

                    const body=new ReadableStream({

                        async pull(output){

                            try{

                                const result=
                                    await reader.read();

                                if(result.done){

                                    cleanup();

                                    output.close();

                                }else{

                                    output.enqueue(
                                        result.value
                                    );
                                }

                            }catch{

                                cleanup();

                                output.error(
                                    Error("SESSION_STREAM_CLOSED")
                                );
                            }
                        },

                        async cancel(){

                            cleanup();

                            controller.abort();

                            await reader.cancel()
                                .catch(()=>{});
                        }
                    });

                    streaming=true;

                    return new Response(body,{

                        status:200,

                        headers:{

                            "Content-Type":
                                "text/event-stream",

                            "Cache-Control":
                                "no-store, no-cache, no-transform",

                            "X-Accel-Buffering":"no",

                            "Referrer-Policy":"no-referrer",

                            "X-Content-Type-Options":"nosniff",

                            "Vary":"Cookie"
                        }
                    });
                }

                await upstream.body?.cancel()
                    .catch(()=>{});

                return upstream.status===401

                    ?deny(401,"SESSION_INVALID")

                    :deny(
                        503,
                        "SESSION_STREAM_UNAVAILABLE"
                    );
            }

            const result=await limitedJson(

                upstream,

                8192
            );

            if(upstream.status!==200){

                const statuses=new Set([

                    "OTP_RESEND_COOLDOWN",

                    "OTP_RATE_LIMITED",

                    "REMOTE_LOGOUT_RATE_LIMITED",

                    "RECOVERY_INTENT_EXPIRED",

                    "OTP_DELIVERY_FAILED",

                    "OTP_INVALID",

                    "OTP_EXPIRED",

                    "OTP_LOCKED",

                    "OTP_UNAVAILABLE",

                    "REMOTE_LOGOUT_INVALID",

                    "REMOTE_LOGOUT_UNAVAILABLE",

                    "REMOTE_LOGOUT_UNCONFIRMED",

                    "REQUEST_NOT_AUTHORIZED",

                    "INVALID_REQUEST",

                    "NOT_FOUND"
                ]);

                return deny(

                    [400,401,403,404,409,429,503]
                        .includes(upstream.status)

                        ?upstream.status

                        :503,

                    statuses.has(result?.status)

                        ?result.status

                        :"REMOTE_LOGOUT_UNAVAILABLE"
                );
            }

            if(path===SEND){

                if(

                    result?.success!==true ||

                    result.status!=="OTP_SENT" ||

                    !valid(result.challengeId,UUID) ||

                    !safeDate(result.expiresAt) ||

                    !safeDate(result.resendAfter)

                ){

                    return deny(
                        503,
                        "REMOTE_LOGOUT_UNAVAILABLE"
                    );
                }

                return reply(200,{

                    success:true,

                    status:"OTP_SENT",

                    challengeId:
                        result.challengeId,

                    expiresAt:result.expiresAt,

                    resendAfter:result.resendAfter
                });
            }

            const replacement=validateReplacement(
                result
            );

            if(

                !replacement ||

                Date.parse(replacement.expiresAt)
                    <=Date.now() ||

                Date.parse(replacement.expiresAt)
                    >Date.now()+3660000

            ){

                return deny(
                    503,
                    "REMOTE_LOGOUT_UNCONFIRMED"
                );
            }

            const binding=await bindingFor(

                replacement.sessionToken
            );

            const response=publicReplacement(

                replacement,

                binding
            );

            if(!response){

                return deny(
                    503,
                    "REMOTE_LOGOUT_UNCONFIRMED"
                );
            }

            const sessionCookie=

                COOKIE+"="+replacement.sessionToken+

                "; Path=/"+

                "; Max-Age=2592000"+

                "; Secure"+

                "; HttpOnly"+

                "; SameSite=Strict";

            return reply(

                200,

                response,

                sessionCookie
            );

        }catch{

            return deny(
                503,
                "REMOTE_LOGOUT_UNAVAILABLE"
            );

        }finally{

            clearTimeout(timeout);

            if(!streaming){

                request.signal.removeEventListener(

                    "abort",

                    abort
                );
            }
        }
    };
}