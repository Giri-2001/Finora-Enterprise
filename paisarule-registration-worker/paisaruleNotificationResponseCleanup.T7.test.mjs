import assert from "node:assert/strict";

import {
    discardNotificationResponse,
    checkpointNotificationResponse
} from "./paisaruleNotificationResponseCleanup.T7.mjs";

let passed=0;

function fixture(cancelAction){
    let count=0;

    const stream=new ReadableStream({
        cancel(){
            count++;
            return cancelAction?.();
        }
    });

    return {
        stream,
        response:new Response(stream),
        count:()=>count
    };
}

async function test(name,fn){
    await fn();
    passed++;
    console.log("CLEANUP_PASS "+passed+": "+name);
}

await test("Unread response cancelled",()=>{
    const f=fixture();

    discardNotificationResponse(f.response);

    assert.equal(f.count(),1);
});

await test("Repeated cancellation is prevented",()=>{
    const f=fixture();

    discardNotificationResponse(f.response);
    discardNotificationResponse(f.response);

    assert.equal(f.count(),1);
});

await test("Missing body is safe",()=>{
    discardNotificationResponse(null);
    discardNotificationResponse(new Response(null));
});

await test("Locked reader ownership preserved",async()=>{
    const f=fixture();
    const reader=f.stream.getReader();

    discardNotificationResponse(f.response);

    assert.equal(f.count(),0);

    await reader.cancel();
    reader.releaseLock();

    assert.equal(f.count(),1);
});

await test("Stalled cancellation never blocks",()=>{
    const f=fixture(()=>new Promise(()=>{}));

    const result=discardNotificationResponse(f.response);

    assert.equal(result,undefined);
    assert.equal(f.count(),1);
});

await test("Rejected cancellation is contained",async()=>{
    const f=fixture(()=>Promise.reject(Error("CANCEL_FAILED")));

    discardNotificationResponse(f.response);

    await new Promise(resolve=>setImmediate(resolve));

    assert.equal(f.count(),1);
});

await test("Late response cancelled before original error",()=>{
    const f=fixture();
    const error=Error("NOTIFICATION_DEADLINE_EXCEEDED");

    assert.throws(
        ()=>checkpointNotificationResponse(
            f.response,
            {checkpoint(){throw error;}}
        ),
        actual=>actual===error
    );

    assert.equal(f.count(),1);
});

await test("Valid checkpoint preserves response body",async()=>{
    const response=new Response('{"success":true}');

    checkpointNotificationResponse(
        response,
        {checkpoint(){}}
    );

    assert.deepEqual(
        await response.json(),
        {success:true}
    );
});

assert.equal(passed,8);

console.log("TOTAL_CLEANUP_PASS="+passed);
console.log("RESPONSE_CLEANUP_PRIMITIVE_COMPLETE");