import {
  createOwnerAuthCloudflareSigner
} from "../../../paisarule-registration-worker/ownerAuthCloudflareSigner.D521.mjs";

const PATH="/owner/auth/recovery/request";
const ORIGIN="https://native-api.paisarule.com";
const UPSTREAM="https://api.paisarule.com";
const MAX_BODY=1024;
const MAX_RESPONSE=8192;

function reply(status,code){
  return new Response(
    JSON.stringify({success:false,status:code}),
    {
      status,
      headers:{
        "content-type":"application/json; charset=utf-8",
        "cache-control":"no-store",
        "x-content-type-options":"nosniff",
        "referrer-policy":"no-referrer"
      }
    }
  );
}

async function readBounded(stream,limit){
  if(!stream)throw Error("EMPTY_BODY");

  const reader=stream.getReader();
  const chunks=[];
  let total=0;

  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;

      total+=value.byteLength;

      if(total>limit){
        try{
          reader.cancel().catch(()=>{});
        }catch{}
        throw Error("BODY_TOO_LARGE");
      }

      chunks.push(value);
    }

    const bytes=new Uint8Array(total);

    let offset=0;

    for(const chunk of chunks){
      bytes.set(chunk,offset);
      offset+=chunk.byteLength;
    }

    return bytes;

  }finally{
    reader.releaseLock();
  }
}

export function createOwnerLoginGateway({
  upstreamFetch=globalThis.fetch,
  signerFactory=createOwnerAuthCloudflareSigner
}={}){

  return async function handle(request,env){

    const url=new URL(request.url);

    if(url.pathname!=="/native/v1"+PATH){
      return null;
    }

    if(url.origin!==ORIGIN || url.search){
      return reply(400,"INVALID_REQUEST");
    }

    if(request.method!=="POST"){
      return reply(405,"METHOD_NOT_ALLOWED");
    }

    if(request.headers.has("origin")){
      return reply(403,"ORIGIN_DENIED");
    }

    const site=request.headers.get("sec-fetch-site");

    if(site!==null){
      return reply(403,"ORIGIN_DENIED");
    }

    const type=request.headers.get("content-type")||"";

    if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(type)){
      return reply(415,"UNSUPPORTED_CONTENT_TYPE");
    }

    const length=request.headers.get("content-length");

    if(length!==null &&
       (!/^\d+$/.test(length) ||
       Number(length)>MAX_BODY)){
      return reply(413,"REQUEST_TOO_LARGE");
    }

    // Only the Cloudflare-managed ingress IP.
    // Never use JSON or X-Forwarded-For.

    const ip=request.headers.get("cf-connecting-ip");

    if(!ip){
      return reply(403,"TRUSTED_INGRESS_REQUIRED");
    }

    const key=env.PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX;

    if(!/^[a-fA-F0-9]{64}$/.test(key||"")){
      return reply(503,"OWNER_LOGIN_UNAVAILABLE");
    }

    let body;

    try{
      body=await readBounded(request.body,MAX_BODY);
    }catch(error){
      return reply(
        error.message==="BODY_TOO_LARGE"?413:400,
        "INVALID_REQUEST_BODY"
      );
    }

    if(!body.byteLength){
      return reply(400,"INVALID_REQUEST_BODY");
    }

    const controller=new AbortController();

    const timeout=setTimeout(
      ()=>controller.abort(),
      25000
    );

    try{

      const signer=await signerFactory({
        secretHex:key
      });

      const signed=await signer.sign({
        path:PATH,
        verifiedClientIp:ip,
        body
      });

      const upstream=await upstreamFetch(
        UPSTREAM+PATH,
        {
          method:signed.method,
          headers:signed.headers,
          body:signed.body,
          redirect:"manual",
          signal:controller.signal
        }
      );

      if(upstream.status>=300 &&
         upstream.status<400){
        return reply(502,"UPSTREAM_REDIRECT_DENIED");
      }

      if(!/^application\/json\b/i.test(
        upstream.headers.get("content-type")||""
      )){
        return reply(502,"INVALID_UPSTREAM_RESPONSE");
      }

      const result=await readBounded(
        upstream.body,
        MAX_RESPONSE
      );

      JSON.parse(
        new TextDecoder("utf-8",{fatal:true})
          .decode(result)
      );

      const headers={
        "content-type":"application/json; charset=utf-8",
        "cache-control":"no-store",
        "x-content-type-options":"nosniff",
        "referrer-policy":"no-referrer"
      };

      const retry=upstream.headers.get("retry-after");

      if(retry && /^\d{1,6}$/.test(retry)){
        headers["retry-after"]=retry;
      }

      return new Response(result,{
        status:upstream.status,
        headers
      });

    }catch{

      return reply(
        controller.signal.aborted?504:503,
        "OWNER_LOGIN_UNAVAILABLE"
      );

    }finally{

      clearTimeout(timeout);
      body.fill(0);
    }
  };
}