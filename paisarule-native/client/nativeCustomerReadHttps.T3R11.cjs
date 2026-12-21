"use strict";
// PAISARULE TASK3 R11: read-only privileged transport; no token getter.
const {prepareCustomerRead,validateCustomerReadResponse} = require("../business/nativeBusinessContract.cjs");
const BASE = "https://native-api.paisarule.com/native/v1";
const MAX = 8 * 1024 * 1024;
const denied = (error,httpStatus=503) => ({httpStatus,body:{success:false,error}});
function privateField(value) {
  const pending=[value];
  while(pending.length) {
    const item=pending.pop();
    if(!item || typeof item!=="object")continue;
    for(const [key,child] of Object.entries(item)) {
      if(/^(authorization|bearer|sessionToken|sessionId|accessToken|refreshToken|privateKey|apiKey|password|secret|cookie)$/i.test(key))return true;
      if(child && typeof child==="object")pending.push(child);
    }
  }
  return false;
}
async function readBody(response) {
  if(!/^application\/json(?:;|$)/i.test(response.headers.get("content-type") || ""))throw Error("INVALID_CONTENT");
  const length=response.headers.get("content-length");
  if(length!==null && (!/^\d+$/.test(length) || Number(length)>MAX))throw Error("RESPONSE_TOO_LARGE");
  const reader=response.body?.getReader();
  if(!reader)throw Error("EMPTY_RESPONSE");
  const chunks=[]; let total=0;
  try {
    while(true) {
      const {done,value}=await reader.read(); if(done)break;
      total+=value.byteLength;
      if(total>MAX)throw Error("RESPONSE_TOO_LARGE");
      chunks.push(Buffer.from(value));
    }
    return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));
  } finally {void reader.cancel().catch(()=>{});reader.releaseLock();}
}
function createNativeCustomerReadHttps({enabled=false,fetchImpl=globalThis.fetch}={}) {
  if(typeof enabled!=="boolean" || typeof fetchImpl!=="function")throw Error("INVALID_CONFIGURATION");
  async function execute(query,scope,bearer,currentScope) {
    if(!enabled)return denied("NATIVE_CUSTOMER_READ_DISABLED");
    if(typeof bearer!=="string" || !/^[a-f0-9]{64}$/.test(bearer))return denied("SESSION_REQUIRED",401);
    let operation;
    try {operation=prepareCustomerRead(query,scope);} catch {return denied("INVALID_CUSTOMER_QUERY",400);}
    if(typeof currentScope!=="function")return denied("SESSION_REQUIRED",401);
    try {
      const response=await fetchImpl(BASE+operation.path,{method:"GET",headers:{Accept:"application/json",Authorization:"Bearer "+bearer},credentials:"omit",cache:"no-store",redirect:"manual",signal:AbortSignal.timeout(15000)});
      if(response.redirected || ![200,400,401,403,405,409,503].includes(response.status)) {
        if(response.body)await response.body.cancel().catch(()=>{});
        return denied("CUSTOMER_STORAGE_UNAVAILABLE");
      }
      const body=await readBody(response);
      if(privateField(body))return denied("INVALID_CUSTOMER_RESPONSE");
      if(response.status!==200) {
        const error=typeof body?.error==="string" && /^[A-Z0-9_]{1,100}$/.test(body.error)?body.error:"CUSTOMER_STORAGE_UNAVAILABLE";
        return denied(error,response.status);
      }
      const after=currentScope();
      const customerBody =
        body !== null
        && typeof body === "object"
        && !Array.isArray(body)
          ? {...body}
          : body;

      if (customerBody !== body) {
        delete customerBody.activeCustomerCount;
      }

      const result=validateCustomerReadResponse(customerBody,query,scope,after);

      const output={success:true,data:result.data};
      const count=body?.activeCustomerCount;

      if (Number.isSafeInteger(count)) {
        if (count >= 0) {
          output.activeCustomerCount=count;
        }
      }

      return {httpStatus:200,body:output};
    } catch {return denied("CUSTOMER_STORAGE_UNAVAILABLE");}
  }
  return Object.freeze({execute});
}
module.exports=Object.freeze({createNativeCustomerReadHttps});
