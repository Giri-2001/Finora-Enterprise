"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const {EventEmitter} = require("node:events");

const source = fs.readFileSync(
    require("node:path").resolve(__dirname,"../../paisarule-native/windows-cloud/preload.cjs"),
    "utf8"
);

function fixture() {

    const bridges = new Map();
    const calls = [];

    const ipcRenderer = new EventEmitter();

    ipcRenderer.invoke = async (...args) => {
        calls.push(args);
        return {success:true,status:"TEST_RESPONSE"};
    };

    vm.runInNewContext(source,{

        require(name) {

            assert.equal(name,"electron");

            return {
                ipcRenderer,
                contextBridge:{
                    exposeInMainWorld(name,value) {
                        assert.equal(bridges.has(name),false);
                        bridges.set(name,value);
                    }
                }
            };
        }
    });

    return {
        bridges,
        calls,
        saved:bridges.get(
            "paisaruleNativeSavedAccounts"
        )
    };
}

test("Actual Windows preload exposes exact four saved methods",()=>{

    const f = fixture();

    assert.ok(f.saved);

    assert.deepEqual(
        Object.keys(f.saved).sort(),
        [
            "list",
            "loginSaved",
            "rememberAndLogin",
            "remove"
        ]
    );

    assert.equal(
        Object.isFrozen(f.saved),
        true
    );
});

test("Saved credentials cannot be retrieved from preload",()=>{

    const f = fixture();

    for(const name of [
        "getPassword",
        "getSavedOwnerLogin",
        "credentialsForMain",
        "decryptString",
        "invoke",
        "sessionToken"
    ]) {
        assert.equal(
            Object.hasOwn(f.saved,name),
            false
        );
    }
});

test("Saved list invokes zero argument fixed channel",async()=>{

    const f = fixture();

    await f.saved.list();

    assert.deepEqual(
        f.calls[0],
        ["paisarule:cloud:saved-list"]
    );
});

test("Explicit consent required before remember IPC",async()=>{

    const f = fixture();

    const result = await f.saved.rememberAndLogin({
        username:"testowner",
        password:"Synthetic-Test-Password",
        consent:false
    });

    assert.equal(result.success,false);
    assert.equal(f.calls.length,0);
});

test("Caller supplied Owner scope is rejected",async()=>{

    const f = fixture();

    const result = await f.saved.rememberAndLogin({
        username:"testowner",
        password:"Synthetic-Test-Password",
        consent:true,
        ownerId:"invalid"
    });

    assert.equal(result.success,false);
    assert.equal(f.calls.length,0);
});

test("Remember login uses restricted credential request",async()=>{

    const f = fixture();

    await f.saved.rememberAndLogin({
        username:"testowner",
        password:"Synthetic-Test-Password",
        consent:true
    });

    assert.equal(
        f.calls[0][0],
        "paisarule:cloud:saved-remember-login"
    );

    assert.deepEqual(
        Object.keys(f.calls[0][1]).sort(),
        ["consent","password","username"]
    );
});

test("Malformed saved account IDs never reach IPC",async()=>{

    const f = fixture();

    for(const id of [
        null,
        {},
        "invalid",
        "a".repeat(63)
    ]) {

        assert.equal(
            (await f.saved.loginSaved(id)).success,
            false
        );

        assert.equal(
            (await f.saved.remove(id)).success,
            false
        );
    }

    assert.equal(f.calls.length,0);
});

test("Saved login invokes exact account ID only",async()=>{

    const f = fixture();

    const id = "a".repeat(64);

    await f.saved.loginSaved(id);

    assert.deepEqual(
        f.calls[0],
        ["paisarule:cloud:saved-select-login",id]
    );
});

test("Remove account invokes exact account ID only",async()=>{

    const f = fixture();

    const id = "b".repeat(64);

    await f.saved.remove(id);

    assert.deepEqual(
        f.calls[0],
        ["paisarule:cloud:saved-remove",id]
    );
});