"use strict";
const crypto=require("node:crypto");
const ROUTE="/internal/loan-document-storage/v1";
const UUID="[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}";
const KEY=new RegExp("^loans/"+UUID+"/"+UUID+"/"+UUID+"/"+UUID+"/original$");
const HASH=/^[a-f0-9]{64}$/;
function fail(code){const e=new Error(code);e.code=code;throw e;}

function createLoanDocumentStorageClient({origin,secret,policy,isReleased,fetchRequest=globalThis.fetch}={}){
    if(typeof secret!=="string" || !HASH.test(secret))fail("STORAGE_SECRET_REQUIRED");
    const url=new URL(origin);
    if(url.protocol!=="https:" || url.origin!==origin)fail("INVALID_STORAGE_ORIGIN");
    const limit=policy?.maxFileBytes;
    if(!Number.isSafeInteger(limit)||limit<1||limit>8388608)fail("INVALID_STORAGE_POLICY");
    if(typeof isReleased!=="function"||typeof fetchRequest!=="function")fail("STORAGE_CLIENT_DEPENDENCIES_REQUIRED");
    const signingKey=Buffer.from(secret,"hex");

    async function send(op,key,size,mime,hash,bytes){
        if(typeof key!=="string"||!KEY.test(key))fail("INVALID_STORAGE_KEY");
        if(!Number.isSafeInteger(size)||size<1||size>limit)fail("INVALID_STORAGE_SIZE");
        if(await isReleased()!==true)fail("STORAGE_BRIDGE_NOT_RELEASED");
        const time=String(Math.floor(Date.now()/1000));
        const nonce=crypto.randomBytes(16).toString("hex");
        const canonical=JSON.stringify(["PR_DOC_STORAGE_V1",origin,"POST",ROUTE,op,key,String(size),mime,hash,time,nonce]);
        const signature=crypto.createHmac("sha256",signingKey).update(canonical).digest("hex");
        return fetchRequest(origin+ROUTE,{
            method:"POST",redirect:"error",
            signal:AbortSignal.timeout(15000),
            headers:{
                "content-type":"application/octet-stream",
                "x-pr-doc-op":op,
                "x-pr-doc-key":key,
                "x-pr-doc-size":String(size),
                "x-pr-doc-mime":mime,
                "x-pr-doc-hash":hash,
                "x-pr-doc-time":time,
                "x-pr-doc-nonce":nonce,
                "x-pr-doc-signature":signature
            },body:bytes
        });
    }

    async function putIfAbsent({key,bytes,mimeType,sha256}={}){
        if(!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>limit)fail("INVALID_STORAGE_BYTES");
        const snapshot=Buffer.from(bytes);
        if(!HASH.test(sha256)||crypto.createHash("sha256").update(snapshot).digest("hex")!==sha256)fail("STORAGE_HASH_MISMATCH");
        if(!["application/pdf","image/jpeg","image/png","image/webp"].includes(mimeType))fail("INVALID_STORAGE_MIME");
        const response=await send("PUT",key,snapshot.length,mimeType,sha256,snapshot);
        if(response.status!==204){
            try{await response.body?.cancel();}catch{}
            fail("STORAGE_PUT_NOT_CONFIRMED");
        }
        return Object.freeze({key,size:snapshot.length});
    }

    async function readOriginal({key,maxBytes}={}){
        const response=await send("READ",key,maxBytes,"","",Buffer.alloc(0));
        if(response.status===404){
            try{await response.body?.cancel();}catch{}
            return null;
        }
        if(response.status!==200||response.headers.get("content-type")!=="application/octet-stream"||!response.body){
            try{await response.body?.cancel();}catch{}
            fail("STORAGE_READ_NOT_CONFIRMED");
        }
        const reader=response.body.getReader();
        const bytes=Buffer.alloc(maxBytes);
        let offset=0;
        try{
            while(true){
                const r=await reader.read();
                if(r.done)break;
                if(!(r.value instanceof Uint8Array)||offset+r.value.length>maxBytes)fail("STORAGE_RESPONSE_LIMIT_EXCEEDED");
                bytes.set(r.value,offset);
                offset+=r.value.length;
            }
        }catch(e){try{await reader.cancel();}catch{}throw e;}
        finally{reader.releaseLock();}
        if(offset!==maxBytes)fail("STORAGE_RESPONSE_LENGTH_MISMATCH");
        if(await isReleased()!==true)fail("STORAGE_BRIDGE_NOT_RELEASED");
        return Object.freeze({key,bytes});
    }
    return Object.freeze({putIfAbsent,readOriginal});
}
module.exports=Object.freeze({createLoanDocumentStorageClient});