import assert from "node:assert/strict";
import {isNativeCustomerPlatform, readNativeCustomerOwnerSession, subscribeNativeCustomerSession, readCloudCustomers} from "./paisaruleCloudCustomerTransport.D521.ts";
const scope={ownerId:"11111111-1111-1111-1111-111111111111",businessId:"22222222-2222-2222-2222-222222222222",branchId:"33333333-3333-3333-3333-333333333333",binding:"a".repeat(64)};
const good={...scope,success:true,httpStatus:200,role:"OWNER",status:"OWNER_SESSION_VALID",databaseNow:"2026-12-19T00:00:00Z",expiresAt:"2026-12-19T01:00:00Z",businessName:"Mock Business",branchName:"Mock Branch"};
const rows=[{id:"PAISA-CUS-100001",entity:"CUSTOMER"},{id:"PAISA-CUS-100002",entity:"CUSTOMER"}];
const pass=name=>console.log("PASS: "+name);
let session=good, calls=[], callback, readResult;
function native(origin){
 const win={location:{origin,protocol:origin.startsWith("paisarule-app:")?"paisarule-app:":"https:",hostname:origin.startsWith("paisarule-app:")?"app":"localhost",port:""},isSecureContext:true,
 paisaruleNativeReception:{validate:async()=>session},
 paisaruleNativeCustomers:{read:async(q,b)=>{assert.equal(b,scope.binding);calls.push(q);return readResult ? readResult(q) : {httpStatus:200,body:{success:true,data:q.id?rows.filter(r=>r.id===q.id):rows}};}},
 paisaruleNativeAuth:{onSessionEvent:fn=>{callback=fn;return ()=>{callback=undefined;}}}};
 win.top=win;globalThis.window=win;
 globalThis.fetch=()=>{throw Error("Unexpected renderer network access");};
 return win;
}
for(const origin of ["paisarule-app://app","https://localhost"]){
 native(origin);calls=[];assert.equal(isNativeCustomerPlatform(),true);
 assert.deepEqual(await readCloudCustomers(scope),rows);assert.deepEqual(calls,[{limit:100,offset:0}]);
 assert.deepEqual(await readCloudCustomers(scope,{id:rows[0].id}),[rows[0]]);
 pass(origin+" fixed read and two mock rows");
}
session={...good,binding:"b".repeat(64)};calls=[];
await assert.rejects(readCloudCustomers(scope),/CLOUD_SESSION_SCOPE_CHANGED/);assert.equal(calls.length,0);pass("scope mismatch denied");
session={...good,sessionToken:"private"};await assert.rejects(readNativeCustomerOwnerSession(),/CLOUD_SESSION_INVALID/);pass("private token denied");
session={...good,httpStatus:401};await assert.rejects(readNativeCustomerOwnerSession(),/CLOUD_SESSION_INVALID/);pass("invalid session denied");
session=good;calls=[];await assert.rejects(readCloudCustomers(scope,{id:"bad"}),/INVALID_CUSTOMER_QUERY/);assert.equal(calls.length,0);pass("invalid query denied");
readResult=()=>({httpStatus:200,body:{success:true,data:[rows[0],rows[0]]}});await assert.rejects(readCloudCustomers(scope),/INVALID_CUSTOMER_RECORD/);pass("duplicate records denied");
readResult=()=>{session={...good,binding:"b".repeat(64)};return {httpStatus:200,body:{success:true,data:rows}};};await assert.rejects(readCloudCustomers(scope),/CLOUD_SESSION_SCOPE_CHANGED/);pass("changed session after read denied");
session=good;let retry=0;readResult=()=>++retry===1?{httpStatus:409,body:{error:"REQUEST_IN_PROGRESS"}}:{httpStatus:200,body:{success:true,data:rows}};
assert.deepEqual(await readCloudCustomers(scope),rows);assert.equal(retry,2);pass("bounded busy retry");
readResult=undefined;let event;
const unsubscribe=subscribeNativeCustomerSession(e=>event=e);callback({status:"SESSION_REVOKED",binding:scope.binding});assert.equal(event.status,"SESSION_REVOKED");unsubscribe();assert.equal(callback,undefined);pass("native session event and unsubscribe");
window.location.origin="https://example.invalid";window.location.protocol="https:";window.location.hostname="example.invalid";
await assert.rejects(readCloudCustomers(scope),/CLOUD_ORIGIN_NOT_AUTHORIZED/);pass("foreign origin denied");
window={location:{origin:"https://paisarule.com"}};let webCalls=[];
globalThis.fetch=async(path,options)=>{assert.equal(options.credentials,"same-origin");assert.equal(options.method,"GET");webCalls.push(path);return new Response(JSON.stringify(path==="/owner/auth/session"?good:{success:true,data:rows}),{headers:{"Content-Type":"application/json"}});};
assert.deepEqual(await readCloudCustomers(scope),rows);assert.deepEqual(webCalls,["/owner/auth/session","/owner/storage/customers/read?limit=100&offset=0","/owner/auth/session"]);pass("existing Website fetch unchanged");
console.log("PASS: Shared Customer transport offline tests; no production requests");

if (process.argv.includes("--syntax")) {
 const {createRequire}=await import("node:module");
 const fs=await import("node:fs");
 const ts=createRequire(import.meta.url)("typescript");
 for (const path of [
  "app/renderer/v2/storage/adapters/paisaruleCloudCustomerTransport.D521.ts",
  "app/renderer/v2/storage/storageManager.ts",
  "app/renderer/v2/components/customers/hub/CustomerDepartment.tsx"
 ]) {
  const result=ts.transpileModule(fs.readFileSync(path,"utf8"),{fileName:path,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true});
  const errors=(result.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error);
  assert.deepEqual(errors.map(d=>ts.flattenDiagnosticMessageText(d.messageText," ")),[]);
  pass("TypeScript syntax "+path);
 }
}
