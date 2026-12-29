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



const welcome={
    ...row,
    notificationType:"MEMBERSHIP_WELCOME",
    sourceReference:cid,
    loanNumber:null,
    disbursedAmountPaise:null,
    businessDate:null,
    amountPaise:null
};

const unchanged={
    changed:false,
    enabled:true,
    revision:"2",
    lastEnabledAt:time,
    lastDisabledAt:null
};

const inboxResponse=rows=>ok({
    ...list,
    totalCount:String(rows.length),
    rows
});

test("Membership null business date accepted",()=>{
    const response=inboxResponse([welcome]);
    assert.equal(validate(L,200,response),response);
    assert.equal(response.data.rows[0].businessDate,null);
});

test("Membership valid business date accepted",()=>{
    validate(L,200,inboxResponse([
        {...welcome,businessDate:day}
    ]));
});

test("Financial null business dates denied",()=>{
    for(const notificationType of [
        "LOAN_DISBURSEMENT",
        "COLLECTION_RECEIPT",
        "UPCOMING_EMI",
        "OVERDUE_EMI"
    ]){
        reject(L,200,inboxResponse([
            {...row,notificationType,businessDate:null}
        ]));
    }
});

test("Missing membership date denied",()=>{
    const bad={...welcome};
    delete bad.businessDate;
    reject(L,200,inboxResponse([bad]));
});

test("Invalid membership date denied",()=>{
    reject(L,200,inboxResponse([
        {...welcome,businessDate:"2026-02-30"}
    ]));
});

test("Membership private field denied",()=>{
    reject(L,200,inboxResponse([
        {...welcome,ownerId:"PRIVATE"}
    ]));
});

test("Unchanged toggle remains exact",()=>{
    const response=ok(unchanged);
    assert.equal(validate(T,200,response),response);
    assert.equal(
        Object.hasOwn(response.data,"firstEnabledAt"),
        false
    );
});

test("Toggle envelope getter never executes",()=>{
    let called=0;
    const response={success:true};

    Object.defineProperty(response,"data",{
        enumerable:true,
        get(){called++;return unchanged;}
    });

    reject(T,200,response);
    assert.equal(called,0);
});

test("Toggle changed getter never executes",()=>{
    let called=0;
    const data={...unchanged};

    Object.defineProperty(data,"changed",{
        enumerable:true,
        get(){called++;return false;}
    });

    reject(T,200,ok(data));
    assert.equal(called,0);
});

test("Toggle request getter never executes",()=>{
    let called=0;
    const request={...T};

    Object.defineProperty(request,"action",{
        enumerable:true,
        get(){called++;return "toggle";}
    });

    reject(request,200,ok(unchanged));
    assert.equal(called,0);
});

test("Inbox array getter never executes",()=>{
    let called=0;
    const rows=[welcome];

    Object.defineProperty(rows,"0",{
        enumerable:true,
        get(){called++;return welcome;}
    });

    reject(L,200,inboxResponse(rows));
    assert.equal(called,0);
});

test("Sparse and extended inbox arrays denied",()=>{
    reject(L,200,inboxResponse(new Array(1)));

    const rows=[welcome];
    rows.private="PRIVATE";

    reject(L,200,inboxResponse(rows));
});

assert.equal(passed,12);
console.log("TOTAL_NULLABLE_SECURITY_PASS="+passed);
console.log("NULLABLE_INBOX_SECURITY_COMPLETE");