const ROUTE="/internal/loan-document-storage/v1";
const UUID="[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}";
const KEY=new RegExp("^loans/"+UUID+"/"+UUID+"/"+UUID+"/"+UUID+"/original$");
const HASH=/^[a-f0-9]{64}$/;
const encoder=new TextEncoder();
const unhex=s=>Uint8Array.from(s.match(/../g),x=>parseInt(x,16));
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("");
const reply=(status,body=null)=>new Response(body,{status,headers:{"cache-control":"no-store","content-type":"application/octet-stream","x-content-type-options":"nosniff"}});

async function exactBody(request,size){
    if(!request.body){if(size===0)return new Uint8Array(0);throw Error("MISSING_BODY");}
    const reader=request.body.getReader();
    const bytes=new Uint8Array(size);
    let offset=0;
    try{
        while(true){
            const r=await reader.read();
            if(r.done)break;
            if(!(r.value instanceof Uint8Array)||offset+r.value.length>size)throw Error("BODY_LIMIT");
            bytes.set(r.value,offset);offset+=r.value.length;
        }
        if(offset!==size)throw Error("BODY_LENGTH");
        return bytes;
    }catch(e){try{await reader.cancel();}catch{}throw e;}
    finally{reader.releaseLock();}
}

export function createLoanDocumentStorageHandler({origin,secret,storage,policy,isReleased,admitNonce}={}){
    if(typeof secret!=="string"||!HASH.test(secret))throw Error("STORAGE_SECRET_REQUIRED");
    const url=new URL(origin);
    if(url.protocol!=="https:"||url.origin!==origin)throw Error("INVALID_STORAGE_ORIGIN");
    const limit=policy?.maxFileBytes;
    if(!Number.isSafeInteger(limit)||limit<1||limit>8388608)throw Error("INVALID_STORAGE_POLICY");
    if(typeof storage?.putIfAbsent!=="function"||typeof storage?.readOriginal!=="function"||typeof isReleased!=="function"||typeof admitNonce!=="function")throw Error("STORAGE_HANDLER_DEPENDENCIES_REQUIRED");
    const signingKey=crypto.subtle.importKey("raw",unhex(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);

    async function handle(request){
        try{
            if(request.url!==origin+ROUTE||request.method!=="POST")return reply(404);
            if(await isReleased()!==true)return reply(503);
            if(request.headers.get("content-type")!=="application/octet-stream")return reply(400);
            const h=n=>request.headers.get("x-pr-doc-"+n);
            const op=h("op"),key=h("key"),sizeText=h("size"),mime=h("mime"),hash=h("hash"),time=h("time"),nonce=h("nonce"),signature=h("signature");
            if(!["PUT","READ"].includes(op)||!key||!KEY.test(key))return reply(400);
            if(!sizeText||!/^[1-9][0-9]*$/.test(sizeText))return reply(400);
            const size=Number(sizeText);
            if(!Number.isSafeInteger(size)||size>limit)return reply(413);
            if(!time||!/^[0-9]{10}$/.test(time)||!nonce||!/^[a-f0-9]{32}$/.test(nonce)||!signature||!HASH.test(signature))return reply(401);
            const now=Math.floor(Date.now()/1000);
            if(Math.abs(now-Number(time))>60)return reply(401);
            if(op==="PUT"&&(!["application/pdf","image/jpeg","image/png","image/webp"].includes(mime)||!hash||!HASH.test(hash)))return reply(400);
            if(op==="READ"&&(mime!==""||hash!==""))return reply(400);
            const canonical=JSON.stringify(["PR_DOC_STORAGE_V1",origin,"POST",ROUTE,op,key,sizeText,mime,hash,time,nonce]);
            const valid=await crypto.subtle.verify("HMAC",await signingKey,unhex(signature),encoder.encode(canonical));
            if(!valid)return reply(401);
            let bytes;
            try{bytes=await exactBody(request,op==="PUT"?size:0);}catch{return reply(400);}
            if(op==="PUT"&&hex(await crypto.subtle.digest("SHA-256",bytes))!==hash)return reply(400);
            if(await isReleased()!==true)return reply(503);
            // Recheck freshness after body streaming and hashing.
            if(Math.abs(Math.floor(Date.now()/1000)-Number(time))>60)return reply(401);

            if(await admitNonce({nonce,expiresAt:Date.now()+121000})!==true)return reply(409);

            // Nonce admission may itself take time.
            if(Math.abs(Math.floor(Date.now()/1000)-Number(time))>60)return reply(401);
            if(await isReleased()!==true)return reply(503);
            if(op==="PUT"){
                await storage.putIfAbsent({key,bytes,mimeType:mime,sha256:hash});
                return reply(204);
            }
            const result=await storage.readOriginal({key,maxBytes:size});
            if(await isReleased()!==true)return reply(503);
            if(result===null)return reply(404);
            if(result.key!==key||!(result.bytes instanceof Uint8Array)||result.bytes.length!==size)return reply(502);
            return reply(200,result.bytes);
        }catch{return reply(503);}
    }
    return Object.freeze({handle});
}