import assert from "node:assert/strict";

import {
    NOTIFICATION_DEADLINE_MS,
    withNotificationDeadline,
    readNotificationBounded
} from "./paisaruleNotificationDeadline.T7.mjs";

let passed=0;

const sleep=ms=>
    new Promise(resolve=>setTimeout(resolve,ms));

const options={timeoutMs:30};

async function test(name,fn){
    await fn();
    passed++;
    console.log("PASS "+passed+": "+name);
}

function streamOf(...chunks){
    return new ReadableStream({
        start(controller){
            for(const chunk of chunks){
                controller.enqueue(chunk);
            }

            controller.close();
        }
    });
}

await test("Production deadline exactly 15000ms",async()=>{
    assert.equal(NOTIFICATION_DEADLINE_MS,15000);
});

await test("Successful operation preserved",async()=>{
    const result=await withNotificationDeadline(
        async context=>{
            context.checkpoint();
            return "SUCCESS";
        },
        options
    );

    assert.equal(result,"SUCCESS");
});

await test("Operation failure preserved",async()=>{
    await assert.rejects(
        withNotificationDeadline(
            async()=>{
                throw Error("ORIGINAL_FAILURE");
            },
            options
        ),
        /ORIGINAL_FAILURE/
    );
});

await test("Invalid operation denied",async()=>{
    await assert.rejects(
        withNotificationDeadline(null),
        /INVALID_DEADLINE_OPERATION/
    );
});

await test("Invalid deadline denied",async()=>{
    for(const timeoutMs of [0,-1,1.5,15001,Infinity]){
        await assert.rejects(
            withNotificationDeadline(
                async()=>true,
                {timeoutMs}
            ),
            /INVALID_DEADLINE_DURATION/
        );
    }
});

await test("Stalled operation terminates",async()=>{
    let capturedSignal;

    await assert.rejects(
        withNotificationDeadline(
            async context=>{
                capturedSignal=context.signal;
                return new Promise(()=>{});
            },
            options
        ),
        /NOTIFICATION_DEADLINE_EXCEEDED/
    );

    assert.equal(capturedSignal.aborted,true);
});

await test("Late session continuation cannot dispatch",async()=>{
    let dispatches=0;
    let release;

    const session=new Promise(resolve=>{
        release=resolve;
    });

    await assert.rejects(
        withNotificationDeadline(
            async context=>{
                await session;

                context.checkpoint();

                dispatches++;
            },
            options
        ),
        /NOTIFICATION_DEADLINE_EXCEEDED/
    );

    release();

    await sleep(10);

    assert.equal(dispatches,0);
});

await test("Late signing continuation cannot dispatch",async()=>{
    let dispatches=0;
    let release;

    const signing=new Promise(resolve=>{
        release=resolve;
    });

    await assert.rejects(
        withNotificationDeadline(
            async context=>{
                await signing;

                context.checkpoint();

                dispatches++;
            },
            options
        ),
        /NOTIFICATION_DEADLINE_EXCEEDED/
    );

    release();

    await sleep(10);

    assert.equal(dispatches,0);
});

await test("Late response cannot become successful",async()=>{
    let release;
    let accepted=0;

    const response=new Promise(resolve=>{
        release=resolve;
    });

    await assert.rejects(
        withNotificationDeadline(
            async context=>{
                await response;

                context.checkpoint();

                accepted++;

                return {success:true};
            },
            options
        ),
        /NOTIFICATION_DEADLINE_EXCEEDED/
    );

    release();

    await sleep(10);

    assert.equal(accepted,0);
});

await test("Expired synchronous work denied",async()=>{
    await assert.rejects(
        withNotificationDeadline(
            async()=>{
                const end=performance.now()+25;

                while(performance.now()<end){}

                return true;
            },
            {timeoutMs:10}
        ),
        /NOTIFICATION_DEADLINE_EXCEEDED/
    );
});

await test("Completed deadline context cannot be reused",async()=>{
    let captured;

    await withNotificationDeadline(
        async context=>{
            captured=context;
            return true;
        },
        options
    );

    assert.throws(
        ()=>captured.checkpoint(),
        /NOTIFICATION_DEADLINE_EXCEEDED/
    );
});

await test("Original binary stream bytes preserved",async()=>{
    const output=await withNotificationDeadline(
        context=>readNotificationBounded(
            streamOf(
                Uint8Array.of(0,1,255),
                Uint8Array.of(128,42)
            ),
            5,
            context
        ),
        options
    );

    assert.deepEqual(
        [...output],
        [0,1,255,128,42]
    );
});

await test("Exact byte limit accepted",async()=>{
    const output=await withNotificationDeadline(
        context=>readNotificationBounded(
            streamOf(new Uint8Array(8192)),
            8192,
            context
        ),
        options
    );

    assert.equal(output.byteLength,8192);
});

await test("Oversized stream denied",async()=>{
    await assert.rejects(
        withNotificationDeadline(
            context=>readNotificationBounded(
                streamOf(new Uint8Array(8193)),
                8192,
                context
            ),
            options
        ),
        /BODY_LIMIT_EXCEEDED/
    );
});

await test("Aggregate stream overflow denied",async()=>{
    await assert.rejects(
        withNotificationDeadline(
            context=>readNotificationBounded(
                streamOf(
                    new Uint8Array(4096),
                    new Uint8Array(4097)
                ),
                8192,
                context
            ),
            options
        ),
        /BODY_LIMIT_EXCEEDED/
    );
});

await test("Stalled request stream cancelled",async()=>{
    let cancelled=0;

    const stream=new ReadableStream({
        cancel(){
            cancelled++;
        }
    });

    await assert.rejects(
        withNotificationDeadline(
            context=>readNotificationBounded(
                stream,
                8192,
                context
            ),
            options
        ),
        /NOTIFICATION_DEADLINE_EXCEEDED/
    );

    assert.equal(cancelled,1);
});

await test("Stalled response stream cancelled",async()=>{
    let cancelled=0;

    const stream=new ReadableStream({
        start(controller){
            controller.enqueue(
                Uint8Array.of(1,2,3)
            );
        },

        cancel(){
            cancelled++;
        }
    });

    await assert.rejects(
        withNotificationDeadline(
            context=>readNotificationBounded(
                stream,
                131072,
                context
            ),
            options
        ),
        /NOTIFICATION_DEADLINE_EXCEEDED/
    );

    assert.equal(cancelled,1);
});

await test("Nonresolving stream cancellation cannot block",async()=>{
    const stream=new ReadableStream({
        cancel(){
            return new Promise(()=>{});
        }
    });

    await assert.rejects(
        withNotificationDeadline(
            context=>readNotificationBounded(
                stream,
                8192,
                context
            ),
            options
        ),
        /NOTIFICATION_DEADLINE_EXCEEDED/
    );
});

await test("Empty stream supported",async()=>{
    const output=await withNotificationDeadline(
        context=>readNotificationBounded(
            null,
            8192,
            context
        ),
        options
    );

    assert.equal(output.byteLength,0);
});

await test("Invalid stream chunk denied",async()=>{
    const stream=new ReadableStream({
        start(controller){
            controller.enqueue("INVALID_CHUNK");
            controller.close();
        }
    });

    await assert.rejects(
        withNotificationDeadline(
            context=>readNotificationBounded(
                stream,
                8192,
                context
            ),
            options
        ),
        /INVALID_STREAM_CHUNK/
    );
});

await test("Deadline never retries operation",async()=>{
    let calls=0;

    await assert.rejects(
        withNotificationDeadline(
            async()=>{
                calls++;
                return new Promise(()=>{});
            },
            options
        ),
        /NOTIFICATION_DEADLINE_EXCEEDED/
    );

    assert.equal(calls,1);
});

await test("Independent concurrent deadline contexts",async()=>{
    const result=await Promise.allSettled([
        withNotificationDeadline(
            async()=>new Promise(()=>{}),
            options
        ),

        withNotificationDeadline(
            async()=>42,
            options
        )
    ]);

    assert.equal(result[0].status,"rejected");
    assert.equal(result[1].status,"fulfilled");
    assert.equal(result[1].value,42);
});

assert.equal(passed,22);

console.log("TOTAL_PASS="+passed);
console.log("NOTIFICATION_DEADLINE_COMPLETE");