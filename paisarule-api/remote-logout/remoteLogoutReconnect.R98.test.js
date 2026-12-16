"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const {randomUUID}=require("node:crypto");

const {

    createSessionEventHub

}=require("./remoteLogoutEvents.R97.js");

const {

    createEventReconnectSupervisor

}=require("./remoteLogoutReconnect.R98.js");

async function waitFor(predicate,timeout=3000){

    const deadline=Date.now()+timeout;

    while(Date.now()<deadline){

        if(predicate()){

            return;
        }

        await new Promise(
            resolve=>setTimeout(resolve,20)
        );
    }

    assert.fail("WAIT_TIMEOUT");
}

function fixture(initialFailures=0){

    const hub=createSessionEventHub();

    let attempts=0;

    let stops=0;

    const listener={

        async start(){

            attempts++;

            if(attempts<=initialFailures){

                return false;
            }

            hub.setReady(true);

            return true;
        },

        async stop(){

            stops++;

            hub.invalidate();
        }
    };

    const service=createEventReconnectSupervisor({

        listener,

        hub,

        checkIntervalMs:50,

        minimumRetryMs:50,

        maximumRetryMs:200
    });

    return {

        hub,

        service,

        attempts:()=>attempts,

        stops:()=>stops
    };
}

test("Supervisor starts listener",async()=>{

    const f=fixture();

    try{

        assert.equal(
            await f.service.start(),
            true
        );

        assert.equal(
            f.service.status().ready,
            true
        );

    }finally{

        await f.service.stop();
    }
});

test("Initial failure automatically retries",async()=>{

    const f=fixture(2);

    try{

        assert.equal(
            await f.service.start(),
            false
        );

        await waitFor(
            ()=>f.service.status().ready
        );

        assert.equal(f.attempts(),3);

        assert.equal(
            f.service.status().failures,
            0
        );

    }finally{

        await f.service.stop();
    }
});

test("Listener outage automatically reconnects",async()=>{

    const f=fixture();

    try{

        await f.service.start();

        f.hub.invalidate();

        await waitFor(

            ()=>f.service.status().ready
        );

        assert.equal(f.attempts(),2);

    }finally{

        await f.service.stop();
    }
});

test("Healthy listener is not repeatedly restarted",async()=>{

    const f=fixture();

    try{

        await f.service.start();

        await new Promise(
            resolve=>setTimeout(resolve,180)
        );

        assert.equal(f.attempts(),1);

    }finally{

        await f.service.stop();
    }
});

test("Concurrent starts share one listener attempt",async()=>{

    const f=fixture();

    try{

        await Promise.all([

            f.service.start(),

            f.service.start(),

            f.service.start()
        ]);

        assert.equal(f.attempts(),1);

    }finally{

        await f.service.stop();
    }
});

test("Stopping cancels automatic retry",async()=>{

    const f=fixture(100);

    await f.service.start();

    await f.service.stop();

    const previous=f.attempts();

    await new Promise(
        resolve=>setTimeout(resolve,180)
    );

    assert.equal(f.attempts(),previous);

    assert.equal(
        f.service.status().running,
        false
    );
});

test("Stop invalidates existing subscriptions",async()=>{

    const f=fixture();

    await f.service.start();

    const events=[];

    f.hub.subscribe(

        randomUUID(),

        event=>events.push(event)
    );

    await f.service.stop();

    assert.deepEqual(events,[{

        type:"SESSION_REVALIDATION_REQUIRED"
    }]);

    assert.equal(
        f.hub.status().subscribers,
        0
    );
});

test("Invalid retry configuration rejected",()=>{

    assert.throws(

        ()=>createEventReconnectSupervisor(),

        /INVALID_RECONNECT_CONFIGURATION/
    );
});