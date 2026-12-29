import assert from "node:assert/strict";
import {
    validateNotificationResponse as validate
} from "./paisaruleNotificationResponseContract.T7.mjs";

let passed=0;

function test(name,fn) {
    fn();
    passed++;
    console.log("PASS: "+name);
}

const ok = data => ({success:true,data});

const reject = (request,status,response) =>
    assert.throws(
        ()=>validate(request,status,response),
        /NOTIFICATION_RESPONSE_DENIED/
    );

const day="2026-12-26";
const time=day+"T10:00:00.000Z";
const cid="PAISA-CUS-000001";

const row={
    notificationId:"1",
    customerId:cid,
    notificationType:"LOAN_DISBURSED",
    sourceReference:"TEST-1",
    loanNumber:"LOAN-1",
    disbursedAmountPaise:"100000",
    businessDate:day,
    amountPaise:"100000",
    recipientEmail:"customer@example.invalid",
    status:"SENT",
    sentAt:time,
    deliveredAt:null,
    failedAt:null,
    scheduledAt:null,
    createdAt:time,
    failureCode:null,
    failureReason:null,
    historyTime:time,
    historyDate:day,
    unread:true
};

const list={
    today:day,
    keepFrom:"2026-11-26",
    selectedDate:day,
    unreadCount:"1",
    totalCount:"1",
    sentCount:"1",
    failedCount:"0",
    deliveredCount:"0",
    rows:[row]
};

const preference={
    customerId:cid,
    registeredEmail:"customer@example.invalid",
    enabled:true,
    eligibleToEnable:true,
    verificationRequired:false,
    verificationReason:null,
    emailVerifiedAt:time,
    consentAt:time,
    firstEnabledAt:time,
    lastEnabledAt:time,
    lastDisabledAt:null,
    revision:"1"
};

const toggle={
    changed:true,
    enabled:true,
    revision:"2",
    firstEnabledAt:time,
    lastEnabledAt:time,
    lastDisabledAt:null
};

const L={action:"list"};
const M={action:"markRead"};
const A={action:"markAllRead"};
const P={action:"preference",customerId:cid};
const T={action:"toggle",customerId:cid,enabled:true};

test("Valid inbox",()=>validate(L,200,ok(list)));
test("Valid mark read",()=>validate(M,200,ok({status:"READ"})));
test("Valid not found",()=>validate(M,200,ok({status:"NOT_FOUND"})));
test("Valid mark all",()=>validate(A,200,ok({status:"READ",markedCount:3})));
test("Valid preference",()=>validate(P,200,ok(preference)));
test("Valid toggle",()=>validate(T,200,ok(toggle)));

test("Valid empty inbox",()=>validate(L,200,ok({
    ...list,totalCount:"0",rows:[]
})));

test("Valid error envelope",()=>validate(T,409,{
    success:false,error:"CONSENT_REQUIRED"
}));

test("Envelope private field denied",()=>reject(L,200,{
    ...ok(list),token:"private"
}));

test("Inbox private field denied",()=>reject(L,200,ok({
    ...list,ownerId:"private"
})));

test("Nested private field denied",()=>reject(L,200,ok({
    ...list,rows:[{...row,providerSecret:"private"}]
})));

test("Preference private field denied",()=>reject(P,200,ok({
    ...preference,sessionToken:"private"
})));

test("Toggle private field denied",()=>reject(T,200,ok({
    ...toggle,secret:"private"
})));

test("Foreign customer denied",()=>reject(P,200,ok({
    ...preference,customerId:"PAISA-CUS-000002"
})));

test("Toggle state mismatch denied",()=>reject(T,200,ok({
    ...toggle,enabled:false
})));

test("Invalid count denied",()=>reject(L,200,ok({
    ...list,totalCount:"-1"
})));

test("Unsafe bigint denied",()=>reject(L,200,ok({
    ...list,totalCount:"9223372036854775808"
})));

test("Duplicate notification denied",()=>reject(L,200,ok({
    ...list,totalCount:"2",rows:[row,row]
})));

test("Selected date mismatch denied",()=>reject({
    ...L,date:"2026-12-25"
},200,ok(list)));

test("Invalid calendar date denied",()=>reject(L,200,ok({
    ...list,today:"2026-02-30"
})));

test("Invalid row date denied",()=>reject(L,200,ok({
    ...list,rows:[{...row,historyDate:"2026-12-25"}]
})));

test("Invalid unread type denied",()=>reject(L,200,ok({
    ...list,rows:[{...row,unread:"true"}]
})));

test("Oversized failure reason denied",()=>reject(L,200,ok({
    ...list,rows:[{...row,failureReason:"x".repeat(501)}]
})));

test("Missing required field denied",()=>{
    const bad={...preference};
    delete bad.revision;
    reject(P,200,ok(bad));
});

test("Unknown action denied",()=>reject({
    action:"unknown"
},200,ok(list)));

test("Invalid success status denied",()=>reject(M,201,ok({
    status:"READ"
})));

test("Error secret denied",()=>reject(T,503,{
    success:false,error:"postgres://private"
}));

test("Error extra field denied",()=>reject(T,503,{
    success:false,error:"NOTIFICATION_UNAVAILABLE",
    stack:"private"
}));

test("Error status mismatch denied",()=>reject(T,401,{
    success:false,error:"CONSENT_REQUIRED"
}));

test("Array envelope denied",()=>reject(L,200,[list]));

test("Null envelope denied",()=>reject(L,200,null));

test("Accessor denied without invocation",()=>{
    let called=false;
    const bad={...ok(list)};

    Object.defineProperty(bad,"data",{
        enumerable:true,
        get(){called=true;return list;}
    });

    reject(L,200,bad);
    assert.equal(called,false);
});

test("Prototype injection denied",()=>{
    const bad=JSON.parse(JSON.stringify(ok(list)));
    Object.defineProperty(bad.data,"__proto__",{
        value:{private:true},
        enumerable:true
    });
    reject(L,200,bad);
});

test("Wrong action response denied",()=>reject(T,200,ok(preference)));

test("Negative marked count denied",()=>reject(A,200,ok({
    status:"READ",markedCount:-1
})));

test("Nonboolean success denied",()=>reject(M,200,{
    success:1,data:{status:"READ"}
}));

assert.equal(passed,36);
console.log("TOTAL_PASS="+passed);
console.log("NOTIFICATION_RESPONSE_CONTRACT_COMPLETE");