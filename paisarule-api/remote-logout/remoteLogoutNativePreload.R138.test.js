"use strict";

const test = require("node:test");

const assert = require("node:assert/strict");

const fs = require("node:fs");

const path = require("node:path");

const vm = require("node:vm");

const { EventEmitter } = require("node:events");

const source = fs.readFileSync(

  path.resolve(

    __dirname,

    "../../paisarule-native/client/nativeCloudPreload.R138.cjs"
  ),

  "utf8"
);

const EVENT = "paisarule:cloud:session-event";

function fixture() {

  let bridge;

  let exposedName;

  const calls = [];

  const ipcRenderer = new EventEmitter();

  ipcRenderer.invoke = async (...args) => {

    calls.push(args);

    return {

      success: true,

      status: "TEST_RESPONSE"
    };
  };

  const context = vm.createContext({

    require(name) {

      assert.equal(name, "electron");

      return {

        ipcRenderer,

        contextBridge: {

          exposeInMainWorld(name, value) {

            assert.equal(bridge, undefined);

            exposedName = name;

            bridge = value;
          }
        }
      };
    }
  });

  vm.runInContext(source, context);

  return {

    bridge,

    exposedName,

    calls,

    ipcRenderer
  };
}

test("Only the dedicated native auth bridge is exposed", () => {

  const f = fixture();

  assert.equal(

    f.exposedName,

    "paisaruleNativeAuth"
  );

  assert.deepEqual(

    Object.keys(f.bridge).sort(),

    [

      "cancelRemoteLogout",

      "login",

      "logout",

      "onSessionEvent",

      "sendRemoteLogoutOtp",

      "touchSession",

      "verifyRemoteLogoutOtp",

      "verifySession"
    ]
  );

  assert.equal(Object.isFrozen(f.bridge), true);
});

test("Normal login invokes fixed authentication channel", async () => {

  const f = fixture();

  await f.bridge.login({

    username: "testowner",

    password: "synthetic-password"
  });

  assert.equal(

    f.calls[0][0],

    "paisarule:cloud:login"
  );

  assert.equal(

    f.calls[0][1].username,

    "testowner"
  );

  assert.equal(f.calls[0].length, 2);
});

test("Caller supplied owner scope is rejected", async () => {

  const f = fixture();

  const result = await f.bridge.login({

    username: "testowner",

    password: "synthetic-password",

    ownerId: "invalid"
  });

  assert.equal(result.success, false);

  assert.equal(f.calls.length, 0);
});

test("Caller supplied URL is rejected", async () => {

  const f = fixture();

  const result = await f.bridge.login({

    username: "testowner",

    password: "synthetic-password",

    url: "https://example.invalid"
  });

  assert.equal(result.success, false);

  assert.equal(f.calls.length, 0);
});

test("Existing session operations use fixed channels", async () => {

  const f = fixture();

  await f.bridge.verifySession();

  await f.bridge.touchSession();

  await f.bridge.logout();

  assert.deepEqual(f.calls, [

    ["paisarule:cloud:verify-session"],

    ["paisarule:cloud:touch-session"],

    ["paisarule:cloud:logout"]
  ]);
});

test("OTP Send accepts no caller recipient", async () => {

  const f = fixture();

  await f.bridge.sendRemoteLogoutOtp({

    email: "another@gmail.com"
  });

  assert.deepEqual(f.calls, [

    ["paisarule:cloud:remote-logout-send"]
  ]);
});

test("Six-digit OTP preserves leading zero", async () => {

  const f = fixture();

  await f.bridge.verifyRemoteLogoutOtp("012345");

  assert.deepEqual(f.calls, [

    [

      "paisarule:cloud:remote-logout-verify",

      "012345"
    ]
  ]);
});

test("Invalid OTP never reaches Electron IPC", async () => {

  const f = fixture();

  for (const code of [

    123456,

    "12345",

    "1234567",

    "abc123",

    { code: "012345" }
  ]) {

    const result =

      await f.bridge.verifyRemoteLogoutOtp(code);

    assert.equal(result.success, false);

    assert.equal(

      result.status,

      "INVALID_OTP_FORMAT"
    );
  }

  assert.equal(f.calls.length, 0);
});

test("Cancel uses the fixed recovery cancellation channel", async () => {

  const f = fixture();

  await f.bridge.cancelRemoteLogout();

  assert.deepEqual(f.calls, [

    ["paisarule:cloud:remote-logout-cancel"]
  ]);
});

test("Revocation event strips Electron object and extra fields", () => {

  const f = fixture();

  const received = [];

  const stop = f.bridge.onSessionEvent(

    (...args) => received.push(args)
  );

  f.ipcRenderer.emit(

    EVENT,

    { sender: "private-electron-object" },

    {

      status: "SESSION_REVOKED",

      binding: "a".repeat(64),

      sessionToken: "private-test-token",

      email: "private@gmail.com"
    }
  );

  assert.equal(received.length, 1);

  assert.equal(received[0].length, 1);

  assert.deepEqual(

    Object.keys(received[0][0]).sort(),

    ["binding","status"]
  );

  stop();
});

test("Unknown or malformed session events are discarded", () => {

  const f = fixture();

  const received = [];

  const stop = f.bridge.onSessionEvent(

    value => received.push(value)
  );

  for (const value of [

    null,

    {

      status: "ARBITRARY_EVENT",

      binding: "a".repeat(64)
    },

    {

      status: "SESSION_REVOKED",

      binding: "invalid"
    }
  ]) {

    f.ipcRenderer.emit(EVENT, {}, value);
  }

  assert.equal(received.length, 0);

  stop();
});

test("Event cleanup removes only its own listener", () => {

  const f = fixture();

  let first = 0;

  let second = 0;

  const stopFirst = f.bridge.onSessionEvent(

    () => first++
  );

  const stopSecond = f.bridge.onSessionEvent(

    () => second++
  );

  stopFirst();

  stopFirst();

  f.ipcRenderer.emit(EVENT, {}, {

    status: "SESSION_REVALIDATION_REQUIRED",

    binding: "b".repeat(64)
  });

  assert.equal(first, 0);

  assert.equal(second, 1);

  stopSecond();

  assert.equal(

    f.ipcRenderer.listenerCount(EVENT),

    0
  );
});

test("Raw Electron failure is sanitized", async () => {

  const f = fixture();

  f.ipcRenderer.invoke = async () => {

    throw Error("private-internal-error");
  };

  const result = await f.bridge.verifySession();

  assert.equal(result.success, false);

  assert.equal(

    result.status,

    "OWNER_AUTH_UNAVAILABLE"
  );

  assert.equal(

    JSON.stringify(result).includes(
      "private-internal-error"
    ),

    false
  );
});