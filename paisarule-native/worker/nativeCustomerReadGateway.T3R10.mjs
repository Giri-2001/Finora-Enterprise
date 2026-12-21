// PAISARULE TASK3 R10 - privileged native, read-only Customer gateway.
// Same Railway route/signature contract; no customer domain logic or browser changes.
const ORIGIN = "https://native-api.paisarule.com";
const ROUTE = "/owner/storage/customers/read";
const NATIVE = "/native/v1" + ROUTE;
const UPSTREAM = "https://api.paisarule.com";
const DOMAIN = "PAISARULE_CUSTOMER_READ_GATEWAY_V1";
const MAX = 8 * 1024 * 1024;
const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,"0")).join("");
function reply(status, data) {
  return new Response(JSON.stringify(data), {status,headers:{
    "Content-Type":"application/json; charset=utf-8",
    "Cache-Control":"private, no-store",
    "Vary":"Authorization",
    "X-Content-Type-Options":"nosniff",
    "Referrer-Policy":"no-referrer"
  }});
}
const deny = (status,error) => reply(status,{success:false,error});
function validIp(value) {
  if (typeof value !== "string" || value.length > 45 || value.includes(",") || value.trim() !== value) return false;
  if (value.includes(":")) {
    if (!/^[0-9a-f:.]+$/i.test(value)) return false;
    try { new URL("http://[" + value + "]/"); return true; } catch { return false; }
  }
  const parts = value.split(".");
  return parts.length === 4 && parts.every(p => /^(0|[1-9][0-9]{0,2})$/.test(p) && Number(p) <= 255);
}
function validQuery(url) {
  const seen = new Set();
  for (const [key,value] of url.searchParams) {
    if (!["id","limit","offset"].includes(key) || seen.has(key)) return false;
    seen.add(key);
    if (key === "id") {
      if (!/^PAISA-CUS-(?!000000$)[0-9]{6}$/.test(value)) return false;
    } else {
      if (!/^\d{1,7}$/.test(value)) return false;
      const n = Number(value);
      if (key === "limit" ? n < 1 || n > 100 : n > 1000000) return false;
    }
  }
  return seen.has("limit") && seen.has("offset");
}
async function boundedJson(response) {
  if (!/^application\/json(?:;|$)/i.test(response.headers.get("content-type") || "")) throw Error("INVALID_CONTENT");
  const declared = response.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > MAX)) {
    if (response.body) await response.body.cancel().catch(()=>{});
    throw Error("RESPONSE_TOO_LARGE");
  }
  const reader = response.body?.getReader();
  if (!reader) throw Error("EMPTY_RESPONSE");
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX) throw Error("RESPONSE_TOO_LARGE");
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk,offset); offset += chunk.byteLength; }
    return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  } finally {
    void reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}
export function createNativeCustomerReadGateway({existingFetch,upstreamFetch=fetch,now=Date.now}={}) {
  if (typeof existingFetch !== "function") throw Error("EXISTING_GATEWAY_REQUIRED");
  return async function handle(request,env={},ctx) {
    const url = new URL(request.url);
    if (url.pathname !== NATIVE) return existingFetch(request,env,ctx);
    if (url.origin !== ORIGIN || url.username || url.password || url.hash || url.href.length > 4096) return deny(400,"INVALID_REQUEST");
    if (request.method !== "GET") return deny(405,"METHOD_NOT_ALLOWED");
    if (env.PAISARULE_NATIVE_ENABLED !== "1" || env.PAISARULE_NATIVE_CUSTOMER_READ_RELEASE_APPROVED !== "1") return deny(503,"NATIVE_CUSTOMER_READ_DISABLED");
    for (const h of ["cookie","origin","referer","sec-fetch-site","cf-worker","content-encoding","transfer-encoding","x-paisarule-customer-time","x-paisarule-customer-nonce","x-paisarule-customer-signature"]) {
      if (request.headers.has(h)) return deny(403,"REQUEST_NOT_AUTHORIZED");
    }
    if (!request.cf || typeof request.cf.colo !== "string" || !/^[A-Z]{3}$/.test(request.cf.colo) || !validIp(request.headers.get("CF-Connecting-IP"))) return deny(403,"UNVERIFIED_INGRESS");
    if (request.body !== null || (request.headers.has("content-length") && request.headers.get("content-length") !== "0")) return deny(400,"INVALID_REQUEST");
    if (!validQuery(url)) return deny(400,"INVALID_CUSTOMER_QUERY");
    const authorization = request.headers.get("authorization") || "";
    if (!/^Bearer [a-f0-9]{64}$/.test(authorization)) return deny(401,"SESSION_REQUIRED");
    const secret = env.PAISARULE_CUSTOMER_GATEWAY_SECRET;
    if (typeof secret !== "string" || !/^[a-f0-9]{64}$/i.test(secret)) return deny(503,"CUSTOMER_STORAGE_UNAVAILABLE");
    const controller = new AbortController();
    const timeout = setTimeout(()=>controller.abort(),15000);
    try {
      const target = ROUTE + url.search;
      const timestamp = String(now());
      const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
      const key = await crypto.subtle.importKey("raw",Uint8Array.from(secret.match(/../g),v=>parseInt(v,16)),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
      const signature = hex(await crypto.subtle.sign("HMAC",key,encoder.encode(JSON.stringify([DOMAIN,"GET",target,authorization,timestamp,nonce]))));
      const response = await upstreamFetch(UPSTREAM+target,{method:"GET",redirect:"manual",signal:controller.signal,cache:"no-store",headers:{
        Accept:"application/json",Authorization:authorization,"X-Paisarule-Customer-Time":timestamp,"X-Paisarule-Customer-Nonce":nonce,"X-Paisarule-Customer-Signature":signature
      }});
      if (response.status >= 300 && response.status < 400) {
        if(response.body) await response.body.cancel().catch(()=>{});
        return deny(503,"CUSTOMER_STORAGE_UNAVAILABLE");
      }
      const data = await boundedJson(response);
      if (response.status !== 200) {
        const permitted = ["INVALID_CUSTOMER_QUERY","SESSION_REQUIRED","SESSION_INVALID","INVALID_REQUEST","REQUEST_NOT_AUTHORIZED","CUSTOMER_STORAGE_UNAVAILABLE"];
        if ([400,401,403,503].includes(response.status) && data?.success === false && permitted.includes(data.error)) return deny(response.status,data.error);
        return deny(503,"CUSTOMER_STORAGE_UNAVAILABLE");
      }
      const limit = Number(url.searchParams.get("limit"));
      const id = url.searchParams.get("id");
      if (data?.success !== true || !Array.isArray(data.data) || data.data.length > limit) return deny(503,"CUSTOMER_STORAGE_UNAVAILABLE");
      const seen = new Set();
      for (const row of data.data) {
        if (!row || typeof row !== "object" || Array.isArray(row) || typeof row.id !== "string" || !row.id || row.entity !== "CUSTOMER" || seen.has(row.id) || (id !== null && row.id !== id)) return deny(503,"CUSTOMER_STORAGE_UNAVAILABLE");
        seen.add(row.id);
      }
      return reply(200,{
        success:true,
        data:data.data,
        ...(Number.isSafeInteger(data.activeCustomerCount)
            ? (data.activeCustomerCount >= 0
                ? {activeCustomerCount:data.activeCustomerCount}
                : {})
            : {})
      });
    } catch {
      return deny(503,"CUSTOMER_STORAGE_UNAVAILABLE");
    } finally { clearTimeout(timeout); }
  };
}
