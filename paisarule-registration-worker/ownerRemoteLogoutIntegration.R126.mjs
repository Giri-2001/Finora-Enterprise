import {
  prepareBrowserOtpRequest
} from "./ownerRecoveryTransport.R198V26K.mjs";

import {
  clearRecoveryCookie
} from "./ownerRecoveryCookie.R198V26I.mjs";

import {
    createBrowserSessionGateway
} from "./ownerBrowserSessionGateway.R126.mjs";

import {
    createRemoteLogoutBrowserGateway
} from "../paisarule-api/remote-logout/remoteLogoutBrowserGateway.R123.mjs";

const ORIGIN="https://paisarule.com";

const SESSION="/owner/auth/session";

const TOKEN=/^[a-f0-9]{64}$/;


const BROWSER_OTP_ROUTES=new Map([
  ["/owner/auth/remote-logout/send","SEND"],
  ["/owner/auth/remote-logout/verify","VERIFY"],
  ["/owner/auth/remote-logout/cancel","CANCEL"]
]);

function browserOtpReply(httpStatus,status,cookie=null){

  const headers=new Headers({
    "Content-Type":"application/json; charset=utf-8",
    "Cache-Control":"no-store",
    "Pragma":"no-cache",
    "Referrer-Policy":"no-referrer",
    "X-Content-Type-Options":"nosniff",
    "Vary":"Cookie"
  });

  if(cookie){
    headers.append("Set-Cookie",cookie);
  }

  return new Response(
    JSON.stringify({
      success:httpStatus===200,
      status
    }),
    {status:httpStatus,headers}
  );
}

async function readBrowserOtpBody(request){

  const declared=request.headers.get("content-length");

  if(
    declared!==null &&
    (
      !/^[0-9]+$/.test(declared) ||
      Number(declared)>1024
    )
  ){
    throw Error("BODY_LIMIT");
  }

  const reader=request.body?.getReader();

  if(!reader){
    throw Error("BODY_REQUIRED");
  }

  const chunks=[];
  let size=0;

  try{

    while(true){

      const item=await reader.read();

      if(item.done)break;

      size+=item.value.byteLength;

      if(size>1024){
        throw Error("BODY_LIMIT");
      }

      chunks.push(item.value);
    }

    const bytes=new Uint8Array(size);

    let offset=0;

    for(const chunk of chunks){
      bytes.set(chunk,offset);
      offset+=chunk.byteLength;
    }

    return JSON.parse(
      new TextDecoder(
        "utf-8",{fatal:true}
      ).decode(bytes)
    );

  }catch(error){

    await reader.cancel().catch(()=>{});
    throw error;

  }finally{

    reader.releaseLock();
  }
}

async function handleCookieBoundOtp(
  remote,request,env,ctx
){

  const url=new URL(request.url);

  const operation=BROWSER_OTP_ROUTES.get(
    url.pathname
  );

  if(!operation){
    return remote(request,env,ctx);
  }

  if(
    env?.PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED
      !=="1"
  ){
    return browserOtpReply(404,"NOT_FOUND");
  }

  if(
    url.origin!=="https://paisarule.com" ||
    url.href.includes("?") ||
    url.hash ||
    request.headers.has("authorization") ||
    request.headers.has("content-encoding") ||
    request.headers.has("transfer-encoding")
  ){
    return browserOtpReply(400,"INVALID_REQUEST");
  }

  if(request.method!=="POST"){
    return browserOtpReply(405,"METHOD_NOT_ALLOWED");
  }

  if(
    request.headers.get("origin")
      !=="https://paisarule.com" ||
    request.headers.get("sec-fetch-site")
      !=="same-origin" ||
    request.headers.get("x-paisarule-browser-session")
      !=="1"
  ){
    return browserOtpReply(
      403,"REQUEST_NOT_AUTHORIZED"
    );
  }

  if(
    request.headers.get("content-type")
      ?.split(";")[0].trim().toLowerCase()
      !=="application/json"
  ){
    return browserOtpReply(
      415,"INVALID_CONTENT_TYPE"
    );
  }

  let body;

  try{
    body=await readBrowserOtpBody(request);
  }catch{
    return browserOtpReply(400,"INVALID_REQUEST");
  }

  try{

    const prepared=await prepareBrowserOtpRequest(
      request,operation,body
    );

    if(!prepared.ok){
      return browserOtpReply(
        prepared.httpStatus,
        prepared.status
      );
    }

    if(operation==="CANCEL"){

      return browserOtpReply(
        200,
        "RECOVERY_CANCELLED",
        clearRecoveryCookie()
      );
    }

    const headers=new Headers(request.headers);

    headers.delete("content-length");

    const internal=new Request(request.url,{
      method:"POST",
      headers,
      body:JSON.stringify(prepared.upstreamBody),
      signal:request.signal
    });

    const response=await remote(internal,env,ctx);

    if(operation==="VERIFY" && response.status===200){

      const nextHeaders=new Headers(response.headers);

      nextHeaders.append(
        "Set-Cookie",
        clearRecoveryCookie()
      );

      return new Response(response.body,{
        status:response.status,
        headers:nextHeaders
      });
    }

    return response;

  }catch{

    return browserOtpReply(
      503,"REMOTE_LOGOUT_UNAVAILABLE"
    );
  }
}

export function createBrowserRecoveryIntegration({

    enabled=false,

    existingFetch,

    verifiedClientIp,

    fetchImpl=(input,init)=>globalThis.fetch(input,init)

}={}){

    if(typeof existingFetch!=="function"){

        throw Error(
            "EXISTING_BROWSER_UPSTREAM_REQUIRED"
        );
    }

    if(

        enabled===true &&

        typeof verifiedClientIp!=="function"

    ){

        throw Error(
            "TRUSTED_EDGE_AUTHORITY_REQUIRED"
        );
    }

    const browser=createBrowserSessionGateway({

        existingFetch
    });

    async function validateSession({

        token,

        env,

        ctx

    }){

        if(

            typeof token!=="string" ||

            !TOKEN.test(token)

        ){

            return {

                active:false,

                definitivelyInvalid:true
            };
        }

        const checked=await existingFetch(

            new Request(ORIGIN+SESSION,{

                method:"GET",

                headers:{

                    Accept:"application/json",

                    Authorization:
                        "Bearer "+token
                }
            }),

            env,

            ctx
        );

        if(!(checked instanceof Response)){

            return {

                active:false,

                definitivelyInvalid:false
            };
        }

        const reader=checked.body?.getReader();

        if(!reader){

            return {

                active:false,

                definitivelyInvalid:false
            };
        }

        let total=0;

        const chunks=[];

        let result;

        try{

            while(true){

                const part=await reader.read();

                if(part.done){

                    break;
                }

                total+=part.value.byteLength;

                if(total>8192){

                    throw Error(
                        "SESSION_RESPONSE_LIMIT"
                    );
                }

                chunks.push(part.value);
            }

            const bytes=new Uint8Array(total);

            let offset=0;

            for(const chunk of chunks){

                bytes.set(chunk,offset);

                offset+=chunk.byteLength;
            }

            result=JSON.parse(

                new TextDecoder(
                    "utf-8",
                    {fatal:true}
                ).decode(bytes)
            );

        }catch{

            await reader.cancel()
                .catch(()=>{});

            return {

                active:false,

                definitivelyInvalid:false
            };

        }finally{

            reader.releaseLock();
        }

        if(

            checked.status===200 &&

            result?.success===true &&

            result.status==="OWNER_SESSION_VALID" &&

            result.role==="OWNER"

        ){

            return {

                active:true,

                definitivelyInvalid:false
            };
        }

        const failureCode =
            result?.error ?? result?.status;

        const consistentFailureCode =
            result?.error === undefined ||
            result?.status === undefined ||
            result.error === result.status;

        const invalid =
            checked.status === 401 &&
            result?.success === false &&
            consistentFailureCode &&
            [
                "OWNER_SESSION_INVALID",
                "SESSION_INVALID"
            ].includes(failureCode);

        return {

            active:false,

            definitivelyInvalid:invalid
        };
    }

    const remote=createRemoteLogoutBrowserGateway({

        enabled,

        existingFetch:browser,

        verifiedClientIp,

        fetchImpl,

        validateSession
    });

    return async function handle(request,env,ctx){

        // Keep compile-time and release gates aligned.
        // No mutation of the supplied environment.

        if(enabled!==true){

            if(BROWSER_OTP_ROUTES.has(
                new URL(request.url).pathname
            )){
                return browserOtpReply(404,"NOT_FOUND");
            }

            const disabledEnv=Object.create(

                env || null
            );

            Object.defineProperty(

                disabledEnv,

                "PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED",

                {

                    value:"0",

                    enumerable:true
                }
            );

            return remote(

                request,

                disabledEnv,

                ctx
            );
        }

        return handleCookieBoundOtp(remote,request,env,ctx);
    };
}