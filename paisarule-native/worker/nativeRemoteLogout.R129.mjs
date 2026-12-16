import {
    recoveryConflict,
    validateRecoveryRequest,
    validateReplacement
} from "../../paisarule-api/remote-logout/remoteLogoutClientContract.R122.mjs";

import {
    createRemoteLogoutGatewaySigner
} from "../../paisarule-api/remote-logout/remoteLogoutGatewaySigner.R104.mjs";

const API="https://api.paisarule.com";

const SEND="/owner/auth/remote-logout/send";
const VERIFY="/owner/auth/remote-logout/verify";
const EVENTS="/owner/auth/session/events";

const TOKEN=/^[a-f0-9]{64}$/;

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const ERROR_STATUS=new Set([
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

function failure(status,reason){

    return {
        httpStatus:status,
        body:{
            success:false,
            status:reason
        }
    };
}

function valid(value,pattern){

    return typeof value==="string" &&
        pattern.test(value);
}

async function limitedJson(response){

    const contentType=
        response.headers.get("content-type") || "";

    if(
        !/^application\/json(?:;|$)/i.test(contentType)
    ){

        throw Error("INVALID_RESPONSE_TYPE");
    }

    const declared=
        response.headers.get("content-length");

    if(
        declared!==null &&
        (
            !/^[0-9]+$/.test(declared) ||
            Number(declared)>8192
        )
    ){

        throw Error("RESPONSE_LIMIT");
    }

    const reader=response.body?.getReader();

    if(!reader){

        throw Error("RESPONSE_REQUIRED");
    }

    const chunks=[];

    let length=0;

    try{

        while(true){

            const part=await reader.read();

            if(part.done){
                break;
            }

            length+=part.value.byteLength;

            if(length>8192){
                throw Error("RESPONSE_LIMIT");
            }

            chunks.push(part.value);
        }

        const bytes=new Uint8Array(length);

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

export function createNativeRemoteLogoutTransport({

    enabled=false,

    authenticateIngress,

    fetchImpl=globalThis.fetch

}={}){

    if(
        enabled===true &&
        (
            typeof authenticateIngress!=="function" ||
            typeof fetchImpl!=="function"
        )
    ){

        throw Error(
            "NATIVE_RECOVERY_DEPENDENCIES_REQUIRED"
        );
    }

    function isEnabled(env){

        return enabled===true &&
            env?.PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED==="1";
    }

    function conflict(data,env){

        if(!isEnabled(env)){

            return {
                success:false,
                status:"ALREADY_LOGGED_IN",
                recoveryAvailable:false
            };
        }

        const checked=recoveryConflict(data);

        if(checked.recoveryAvailable!==true){

            return checked;
        }

        const remaining=
            Date.parse(checked.recoveryExpiresAt)-
            Date.now();

        if(remaining<=0 || remaining>660000){

            return {
                success:false,
                status:"ALREADY_LOGGED_IN",
                recoveryAvailable:false
            };
        }

        return checked;
    }

    async function execute({

        operation,

        request,

        env,

        payload,

        sessionToken

    }={}){

        if(!isEnabled(env)){

            return failure(404,"NOT_FOUND");
        }

        const path=
            operation==="SEND"?SEND:
            operation==="VERIFY"?VERIFY:
            operation==="EVENTS"?EVENTS:null;

        if(!path){

            return failure(400,"INVALID_REQUEST");
        }

        const stream=operation==="EVENTS";

        let data=null;

        if(stream){

            if(!valid(sessionToken,TOKEN)){

                return failure(401,"SESSION_INVALID");
            }

        }else{

            data=validateRecoveryRequest(
                operation,payload
            );

            if(!data){

                return failure(400,"INVALID_REQUEST");
            }
        }

        let authority;

        try{

            authority=
                await authenticateIngress(request);

        }catch{

            return failure(
                403,"REQUEST_NOT_AUTHORIZED"
            );
        }

        if(
            authority?.trustedIngress!==true ||
            typeof authority.verifiedClientIp!=="string" ||
            !authority.verifiedClientIp ||
            authority.verifiedClientIp.length>45 ||
            !/^[0-9a-fA-F:.]+$/.test(
                authority.verifiedClientIp
            )
        ){

            return failure(
                403,"REQUEST_NOT_AUTHORIZED"
            );
        }

        const controller=new AbortController();

        const abort=()=>controller.abort();

        request?.signal?.addEventListener(
            "abort",abort,{once:true}
        );

        if(request?.signal?.aborted){

            controller.abort();
        }

        const timer=setTimeout(abort,25000);

        let streaming=false;

        try{

            const signer=
                await createRemoteLogoutGatewaySigner({

                    secretHex:
                        env.PAISARULE_REMOTE_LOGOUT_GATEWAY_SECRET_HEX
                });

            const signed=await signer.sign({

                path,

                verifiedClientIp:
                    authority.verifiedClientIp,

                body:stream
                    ?new Uint8Array()
                    :new TextEncoder().encode(
                        JSON.stringify(data)
                    ),

                authorization:stream
                    ?"Bearer "+sessionToken
                    :""
            });

            const upstream=await fetchImpl(

                API+path,

                {
                    method:signed.method,

                    headers:signed.headers,

                    body:stream
                        ?undefined
                        :signed.body,

                    redirect:"error",

                    signal:controller.signal
                }
            );

            if(stream){

                if(
                    upstream.status!==200 ||
                    !/^text\/event-stream(?:;|$)/i.test(
                        upstream.headers.get("content-type")
                        || ""
                    ) ||
                    !upstream.body
                ){

                    await upstream.body?.cancel()
                        .catch(()=>{});

                    return upstream.status===401

                        ?failure(401,"SESSION_INVALID")

                        :failure(
                            503,"SESSION_STREAM_UNAVAILABLE"
                        );
                }

                const reader=upstream.body.getReader();

                function cleanup(){

                    request?.signal?.removeEventListener(
                        "abort",abort
                    );
                }

                const body=new ReadableStream({

                    async pull(output){

                        try{

                            const part=await reader.read();

                            if(part.done){

                                cleanup();
                                reader.releaseLock();
                                output.close();

                            }else{

                                output.enqueue(part.value);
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

                return {
                    httpStatus:200,
                    stream:body
                };
            }

            const result=await limitedJson(upstream);

            if(upstream.status!==200){

                return failure(

                    [400,401,403,404,409,429,503]
                        .includes(upstream.status)
                        ?upstream.status
                        :503,

                    ERROR_STATUS.has(result?.status)
                        ?result.status
                        :"REMOTE_LOGOUT_UNAVAILABLE"
                );
            }

            if(operation==="SEND"){

                const expiry=Date.parse(result?.expiresAt);
                const resend=Date.parse(result?.resendAfter);
                const now=Date.now();

                if(
                    result?.success!==true ||
                    result.status!=="OTP_SENT" ||
                    !valid(result.challengeId,UUID) ||
                    !Number.isFinite(expiry) ||
                    !Number.isFinite(resend) ||
                    expiry<=now ||
                    expiry>now+330000 ||
                    resend>now+90000 ||
                    resend>=expiry
                ){

                    return failure(
                        503,"REMOTE_LOGOUT_UNAVAILABLE"
                    );
                }

                return {

                    httpStatus:200,

                    body:{
                        success:true,
                        status:"OTP_SENT",
                        challengeId:result.challengeId,
                        expiresAt:result.expiresAt,
                        resendAfter:result.resendAfter
                    }
                };
            }

            const checked=validateReplacement(result);

            if(
                !checked ||
                Date.parse(checked.expiresAt)<=Date.now() ||
                Date.parse(checked.expiresAt)>
                    Date.now()+3660000
            ){

                return failure(
                    503,"REMOTE_LOGOUT_UNCONFIRMED"
                );
            }

            // INTERNAL PRIVILEGED TRANSPORT RESULT.
            // Do not serialize directly to renderer or WebView.

            return {

                httpStatus:200,

                privateReplacement:checked
            };

        }catch{

            return failure(
                503,"REMOTE_LOGOUT_UNAVAILABLE"
            );

        }finally{

            clearTimeout(timer);

            if(!streaming){

                request?.signal?.removeEventListener(
                    "abort",abort
                );
            }
        }
    }

    return Object.freeze({
        conflict,
        execute
    });
}