"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const {randomUUID}=require("node:crypto");

const {EventEmitter}=require("node:events");

const {

    CHANNEL,

    createSessionEventHub,

    createPostgresSessionListener

}=require("./remoteLogoutEvents.R97.js");

function message(sessionId){

    return {

        channel:CHANNEL,

        payload:JSON.stringify({

            sessionId,

            reason:"VERIFIED_REMOTE_LOGOUT"
        })
    };
}

function hubFixture(options){

    const hub=createSessionEventHub(options);

    hub.setReady(true);

    return hub;
}

test("Only exact revoked session receives event",()=>{

    const hub=hubFixture();

    const old=randomUUID();

    const other=randomUUID();

    const received=[];

    const unrelated=[];

    hub.subscribe(old,e=>received.push(e));

    hub.subscribe(other,e=>unrelated.push(e));

    assert.equal(
        hub.acceptNotification(message(old)),
        1
    );

    assert.deepEqual(received,[{

        type:"SESSION_REVOKED",

        reason:"VERIFIED_REMOTE_LOGOUT"
    }]);

    assert.equal(unrelated.length,0);

    assert.equal(hub.status().subscribers,1);
});

test("All streams for exact session receive event",()=>{

    const hub=hubFixture();

    const id=randomUUID();

    let count=0;

    hub.subscribe(id,()=>count++);

    hub.subscribe(id,()=>count++);

    assert.equal(
        hub.acceptNotification(message(id)),
        2
    );

    assert.equal(count,2);

    assert.equal(hub.status().subscribers,0);
});

test("Duplicate notification cannot repeat logout",()=>{

    const hub=hubFixture();

    const id=randomUUID();

    let count=0;

    hub.subscribe(id,()=>count++);

    hub.acceptNotification(message(id));

    hub.acceptNotification(message(id));

    assert.equal(count,1);
});

test("Wrong PostgreSQL channel ignored",()=>{

    const hub=hubFixture();

    const id=randomUUID();

    hub.subscribe(id,()=>{

        assert.fail("Unexpected notification");
    });

    const m=message(id);

    m.channel="other_channel";

    assert.equal(hub.acceptNotification(m),0);

    assert.equal(hub.status().subscribers,1);
});

test("Malformed notification ignored",()=>{

    const hub=hubFixture();

    const id=randomUUID();

    hub.subscribe(id,()=>{});

    for(const payload of [

        "{broken",

        "null",

        "[]",

        "{}",

        "x".repeat(513)

    ]){

        assert.equal(

            hub.acceptNotification({

                channel:CHANNEL,

                payload
            }),

            0
        );
    }

    assert.equal(hub.status().subscribers,1);
});

test("Additional sensitive fields rejected",()=>{

    const hub=hubFixture();

    const id=randomUUID();

    hub.subscribe(id,()=>{});

    const m=message(id);

    const data=JSON.parse(m.payload);

    data.sessionToken="must-not-be-forwarded";

    m.payload=JSON.stringify(data);

    assert.equal(hub.acceptNotification(m),0);
});

test("Invalid session subscription rejected",()=>{

    const hub=hubFixture();

    assert.throws(

        ()=>hub.subscribe("invalid",()=>{}),

        /EVENT_SUBSCRIPTION_UNAVAILABLE/
    );
});

test("Subscription blocked until listener ready",()=>{

    const hub=createSessionEventHub();

    assert.throws(

        ()=>hub.subscribe(randomUUID(),()=>{}),

        /EVENT_SUBSCRIPTION_UNAVAILABLE/
    );
});

test("Unsubscribe releases stream reference",()=>{

    const hub=hubFixture();

    const unsubscribe=hub.subscribe(

        randomUUID(),

        ()=>{}
    );

    assert.equal(hub.status().subscribers,1);

    assert.equal(unsubscribe(),true);

    assert.equal(unsubscribe(),false);

    assert.equal(hub.status().subscribers,0);

    assert.equal(hub.status().sessions,0);
});

test("Per-session subscriber limit enforced",()=>{

    const hub=hubFixture({

        maxPerSession:1
    });

    const id=randomUUID();

    hub.subscribe(id,()=>{});

    assert.throws(

        ()=>hub.subscribe(id,()=>{}),

        /EVENT_SUBSCRIPTION_LIMIT/
    );
});

test("Global subscriber limit enforced",()=>{

    const hub=hubFixture({

        maxSubscribers:1
    });

    hub.subscribe(randomUUID(),()=>{});

    assert.throws(

        ()=>hub.subscribe(randomUUID(),()=>{}),

        /EVENT_SUBSCRIPTION_LIMIT/
    );
});

test("Failed callback cannot block another stream",()=>{

    const hub=hubFixture();

    const id=randomUUID();

    let received=false;

    hub.subscribe(id,()=>{

        throw Error("TEST_STREAM_CLOSED");
    });

    hub.subscribe(id,()=>{

        received=true;
    });

    hub.acceptNotification(message(id));

    assert.equal(received,true);
});

test("Listener outage invalidates existing streams",()=>{

    const hub=hubFixture();

    const received=[];

    hub.subscribe(

        randomUUID(),

        e=>received.push(e)
    );

    hub.invalidate();

    assert.deepEqual(received,[{

        type:"SESSION_REVALIDATION_REQUIRED"
    }]);

    assert.equal(hub.status().ready,false);

    assert.equal(hub.status().subscribers,0);
});

test("Restored listener accepts fresh subscriptions",()=>{

    const hub=hubFixture();

    hub.invalidate();

    hub.setReady(true);

    hub.subscribe(randomUUID(),()=>{});

    assert.equal(hub.status().ready,true);

    assert.equal(hub.status().subscribers,1);
});

class FakeClient extends EventEmitter{

    constructor(options={}){

        super();

        this.options=options;

        this.queries=[];

        this.closed=false;
    }

    async query(sql){

        this.queries.push(sql);

        if(this.options.failListen){

            throw Error("TEST_LISTEN_FAILURE");
        }

        return {rows:[]};
    }

    async end(){

        this.closed=true;

        this.emit("end");
    }
}

function listenerFixture(options={}){

    const hub=createSessionEventHub();

    const client=new FakeClient(options);

    const service=createPostgresSessionListener({

        hub,

        async connect(){

            return client;
        },

        async assertDatabaseIdentity(){

            if(options.failGuard){

                throw Error("TEST_DATABASE_GUARD");
            }
        }
    });

    return {hub,client,service};
}

test("Dedicated listener starts exact channel",async()=>{

    const f=listenerFixture();

    assert.equal(await f.service.start(),true);

    assert.deepEqual(f.client.queries,[

        "LISTEN "+CHANNEL
    ]);

    assert.equal(f.hub.status().ready,true);

    await f.service.stop();

    assert.equal(f.client.closed,true);
});

test("PostgreSQL event reaches matching subscriber",async()=>{

    const f=listenerFixture();

    await f.service.start();

    const id=randomUUID();

    let received=false;

    f.hub.subscribe(id,()=>received=true);

    f.client.emit("notification",message(id));

    assert.equal(received,true);

    await f.service.stop();
});

test("Database guard failure blocks listener",async()=>{

    const f=listenerFixture({

        failGuard:true
    });

    assert.equal(await f.service.start(),false);

    assert.equal(f.hub.status().ready,false);

    assert.equal(f.client.queries.length,0);

    assert.equal(f.client.closed,true);
});

test("LISTEN failure never reports ready",async()=>{

    const f=listenerFixture({

        failListen:true
    });

    assert.equal(await f.service.start(),false);

    assert.equal(f.hub.status().ready,false);

    assert.equal(f.client.closed,true);
});

test("Connection error requires session revalidation",async()=>{

    const f=listenerFixture();

    await f.service.start();

    const events=[];

    f.hub.subscribe(

        randomUUID(),

        event=>events.push(event)
    );

    f.client.emit(

        "error",

        Error("TEST_CONNECTION_LOST")
    );

    assert.equal(f.hub.status().ready,false);

    assert.equal(f.hub.status().subscribers,0);

    assert.equal(

        events[0].type,

        "SESSION_REVALIDATION_REQUIRED"
    );

    await f.service.stop();
});

test("Concurrent starts do not create duplicate listeners",async()=>{

    const f=listenerFixture();

    const results=await Promise.all([

        f.service.start(),

        f.service.start()

    ]);

    assert.deepEqual(results,[true,true]);

    assert.equal(f.client.queries.length,1);

    await f.service.stop();
});

test("Listener stop releases all subscribers",async()=>{

    const f=listenerFixture();

    await f.service.start();

    f.hub.subscribe(randomUUID(),()=>{});

    await f.service.stop();

    assert.equal(f.hub.status().ready,false);

    assert.equal(f.hub.status().subscribers,0);

    assert.equal(f.client.closed,true);
});