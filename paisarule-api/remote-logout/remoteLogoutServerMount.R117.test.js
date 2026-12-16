"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const {EventEmitter}=require("node:events");

const fs=require("node:fs");

const path=require("node:path");

const {

    createDedicatedRemoteListener

}=require("./remoteLogoutDedicatedListener.R117.js");

function fixture(options={}){

    const clients=[];

    class FakeClient extends EventEmitter{

        constructor(config){

            super();

            this.config=config;

            this.connected=false;

            this.ended=false;

            clients.push(this);
        }

        async connect(){

            if(options.fail){

                throw Error(
                    "PRIVATE_CONNECTION_FAILURE"
                );
            }

            this.connected=true;
        }

        async end(){

            this.ended=true;
        }
    }

    const connect=createDedicatedRemoteListener({

        connectionString:
            "postgres://test_fixture:NOT_A_REAL_PASSWORD@127.0.0.1:55442/test",

        ssl:options.ssl,

        ClientClass:FakeClient
    });

    return {connect,clients};
}

test("Listener factory has no startup connections",()=>{

    const f=fixture();

    assert.equal(f.clients.length,0);
});

test("Dedicated listener connects a new client",async()=>{

    const f=fixture();

    const client=await f.connect();

    assert.equal(client.connected,true);

    assert.equal(f.clients.length,1);

    assert.equal(
        client.config.keepAlive,
        true
    );

    await client.end();
});

test("Separate listener connections never reuse pool client",async()=>{

    const f=fixture();

    const first=await f.connect();

    const second=await f.connect();

    assert.notEqual(first,second);

    assert.equal(f.clients.length,2);

    await first.end();

    await second.end();
});

test("Existing TLS configuration is preserved",async()=>{

    const ssl={rejectUnauthorized:true};

    const f=fixture({ssl});

    const client=await f.connect();

    assert.deepEqual(
        client.config.ssl,
        ssl
    );

    await client.end();
});

test("Failed connection closes dedicated client",async()=>{

    const f=fixture({fail:true});

    await assert.rejects(

        f.connect(),

        /REMOTE_LISTENER_CONNECTION_UNAVAILABLE/
    );

    assert.equal(
        f.clients[0].ended,
        true
    );
});

test("Missing database configuration rejected",()=>{

    assert.throws(

        ()=>createDedicatedRemoteListener(),

        /REMOTE_LISTENER_CONFIGURATION_REQUIRED/
    );
});

test("Invalid database URL rejected",()=>{

    assert.throws(

        ()=>createDedicatedRemoteListener({

            connectionString:
                "https://example.com/not-a-database"
        }),

        /INVALID_REMOTE_LISTENER_CONFIGURATION/
    );
});

test("Server candidate contains versioned authentication mount",()=>{

    const source=fs.readFileSync(

        path.join(
            __dirname,
            "../server.R117.candidate.js"
        ),

        "utf8"
    );

    assert.ok(

        source.includes(

            'require("./ownerAuthServerBinding.R116.js")'
        )
    );

    assert.ok(

        source.includes(

            "connectRemoteListener: prConnectRemoteListener"
        )
    );
});

test("Server listener startup is feature gated",()=>{

    const source=fs.readFileSync(

        path.join(
            __dirname,
            "../server.R117.candidate.js"
        ),

        "utf8"
    );

    assert.ok(

        source.includes(

            'process.env.PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED === "1"'
        )
    );

    assert.ok(

        source.includes(

            "prOwnerAuthServerBinding.startRemoteLogout()"
        )
    );
});

test("Server close includes listener cleanup",()=>{

    const source=fs.readFileSync(

        path.join(
            __dirname,
            "../server.R117.candidate.js"
        ),

        "utf8"
    );

    assert.ok(

        source.includes(

            'server.once("close",()=>{'
        )
    );

    assert.ok(

        source.includes(

            "prOwnerAuthServerBinding.stopRemoteLogout()"
        )
    );
});