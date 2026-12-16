"use strict";

const test = require("node:test");

const assert = require("node:assert/strict");

const {

  randomUUID,

  randomBytes

} = require("node:crypto");

const {

  AUTH,

  mountNativeCloudMain

} = require(

  "../../paisarule-native/client/nativeCloudMain.R139.cjs"
);

const {

  CHANNELS

} = require(

  "../../paisarule-native/client/nativeRecoveryIpc.R136.cjs"
);

function fixture(options = {}) {

  const handlers = new Map();

  const events = [];

  const calls = [];

  let destroyed = false;

  let callbacks;

  const binding = randomBytes(32).toString("hex");

  const sessionToken =
    randomBytes(32).toString("hex");

  const recoveryToken =
    randomBytes(32).toString("hex");

  const frame = {

    url: "paisarule-app://app/index.html"
  };

  const contents = {

    mainFrame: frame,

    isDestroyed: () => destroyed,

    send(channel,value) {

      events.push({channel,value});
    }
  };

  const identity = {

    success: true,

    status: "OWNER_LOGGED_IN",

    role: "OWNER",

    ownerId: randomUUID(),

    businessId: randomUUID(),

    branchId: randomUUID(),

    binding,

    username: "testowner",

    ownerName: "Test Owner",

    businessName: "Test Business",

    branchName: "Test Branch",

    expiresAt:
      new Date(Date.now()+3600000).toISOString(),

    sessionToken,

    recoveryToken
  };

  const client = {

    async login() {

      calls.push("LOGIN");

      if (options.conflict) {

        return {

          success: false,

          status: "ALREADY_LOGGED_IN",

          recoveryAvailable: true,

          maskedEmail: "durxxx171@gmail.com",

          recoveryExpiresAt:
            new Date(Date.now()+600000).toISOString(),

          recoveryToken,

          device: {

            deviceName: "Previous Laptop",

            platform: "WINDOWS_EXE",

            rawIp: "192.0.2.139",

            location: {

              city: "Test City",

              countryCode: "IN",

              latitude: 0,

              longitude: 0
            }
          }
        };
      }

      return {
        ...identity,
        status:options.loginStatus || identity.status
      };
    },

    async verifySession() {

      calls.push("VERIFY_SESSION");

      return {

        ...identity,

        status: "OWNER_SESSION_VALID"
      };
    },

    async touchSession() {

      calls.push("TOUCH");

      return {

        ...identity,

        status: "OWNER_SESSION_RENEWED"
      };
    },

    async logout() {

      calls.push("LOGOUT");

      return {

        success: !options.cleanupFailure,

        status: options.cleanupFailure

          ? "LOGOUT_UNCONFIRMED"

          : "OWNER_LOGGED_OUT"
      };
    },

    async sendRemoteLogoutOtp() {

      calls.push("SEND");

      return {

        success: true,

        status: "OTP_SENT",

        expiresAt:
          new Date(Date.now()+300000).toISOString(),

        resendAfter:
          new Date(Date.now()+60000).toISOString(),

        recoveryToken
      };
    },

    async verifyRemoteLogoutOtp(code) {

      calls.push("VERIFY_OTP");

      if (options.delay) {

        await new Promise(resolve =>

          setTimeout(resolve,30)
        );
      }

      if (code !== "012345") {

        return {

          success: false,

          status: "OTP_INVALID"
        };
      }

      return {

        ...identity,

        previousSessionRevoked: true
      };
    },

    cancelRemoteLogout() {

      calls.push("CANCEL");

      return {

        success: true,

        status: "RECOVERY_CANCELLED"
      };
    },

    startSessionEvents(value) {

      calls.push("START_EVENTS");

      callbacks = value;

      return {

        success: !options.streamFailure,

        status: options.streamFailure

          ? "SESSION_REQUIRED"

          : "SESSION_EVENTS_STARTED"
      };
    },

    stopSessionEvents() {

      calls.push("STOP_EVENTS");

      return {success:true};
    }
  };

  const ipcMain = {

    handle(channel,handler) {

      assert.equal(

        handlers.has(channel),

        false
      );

      handlers.set(channel,handler);
    },

    removeHandler(channel) {

      handlers.delete(channel);
    }
  };

  const mount = mountNativeCloudMain({

    ipcMain,

    webContents: contents,

    client
  });

  function invoke(channel,...args) {

    return handlers.get(channel)(

      {

        sender: contents,

        senderFrame: frame
      },

      ...args
    );
  }

  function assertPrivate(value) {

    const json = JSON.stringify(value);

    for (const secret of [

      sessionToken,

      recoveryToken,

      "192.0.2.139"

    ]) {

      assert.equal(

        json.includes(secret),

        false
      );
    }
  }

  return {

    mount,

    handlers,

    events,

    calls,

    frame,

    contents,

    binding,

    invoke,

    assertPrivate,

    login: () => invoke(

      AUTH.LOGIN,

      {

        username: "testowner",

        password: "synthetic-password"
      }
    ),

    emitRevoked() {

      callbacks.onRevoked({binding});
    },

    destroy() {

      destroyed = true;
    }
  };
}

test("Main mounts exactly eleven approved IPC handlers", () => {

  const f = fixture();

  // PAISARULE_R198T2_EXACT_IPC_ALLOWLIST

  const approvedChannels = [
    "paisarule:cloud:login",
    "paisarule:cloud:logout",
    "paisarule:cloud:remote-logout-cancel",
    "paisarule:cloud:remote-logout-send",
    "paisarule:cloud:remote-logout-verify",
    "paisarule:cloud:saved-list",
    "paisarule:cloud:saved-remember-login",
    "paisarule:cloud:saved-remove",
    "paisarule:cloud:saved-select-login",
    "paisarule:cloud:touch-session",
    "paisarule:cloud:verify-session"
  ].sort();

  assert.equal(f.handlers.size,11);

  assert.deepEqual(
    Array.from(f.handlers.keys()).sort(),
    approvedChannels
  );

  assert.equal(

    f.handlers.has("arbitrary:request"),

    false
  );

  f.mount.dispose();

  assert.equal(f.handlers.size,0);
});

test("Normal login starts session monitoring and strips tokens", async () => {

  const f = fixture();

  const result = await f.login();

  assert.equal(result.success,true);

  assert.equal(result.binding,f.binding);

  assert.ok(f.calls.includes("START_EVENTS"));

  f.assertPrivate(result);

  f.mount.dispose();
});

test("Different WebContents cannot invoke owner login", async () => {

  const f = fixture();

  const result = await f.handlers.get(AUTH.LOGIN)(

    {

      sender: {},

      senderFrame: f.frame
    },

    {

      username: "testowner",

      password: "synthetic-password"
    }
  );

  assert.equal(result.status,"IPC_SENDER_DENIED");

  assert.equal(f.calls.length,0);

  f.mount.dispose();
});

test("Subframe cannot use trusted Main IPC", async () => {

  const f = fixture();

  const result = await f.handlers.get(AUTH.VERIFY)({

    sender: f.contents,

    senderFrame: {

      url: f.frame.url
    }
  });

  assert.equal(result.status,"IPC_SENDER_DENIED");

  assert.equal(f.calls.length,0);

  f.mount.dispose();
});

test("External website is denied native owner IPC", async () => {

  const f = fixture();

  f.frame.url = "https://paisarule.com/";

  const result = await f.login();

  assert.equal(result.status,"IPC_SENDER_DENIED");

  assert.equal(f.calls.length,0);

  f.mount.dispose();
});

test("Different local application path is denied", async () => {

  const f = fixture();

  f.frame.url = "paisarule-app://app/other.html";

  const result = await f.login();

  assert.equal(result.status,"IPC_SENDER_DENIED");

  f.mount.dispose();
});

test("Destroyed WebContents cannot use IPC", async () => {

  const f = fixture();

  f.destroy();

  const result = await f.login();

  assert.equal(result.status,"IPC_SENDER_DENIED");

  f.mount.dispose();
});

test("Login cannot accept caller supplied owner scope", async () => {

  const f = fixture();

  const result = await f.invoke(

    AUTH.LOGIN,

    {

      username: "testowner",

      password: "synthetic-password",

      ownerId: "caller-controlled"
    }
  );

  assert.equal(result.status,"INVALID_CREDENTIALS");

  assert.equal(f.calls.length,0);

  f.mount.dispose();
});

test("Login conflict retains masked Gmail and strips raw metadata", async () => {

  const f = fixture({conflict:true});

  const result = await f.login();

  assert.equal(result.status,"ALREADY_LOGGED_IN");

  assert.equal(result.recoveryAvailable,true);

  assert.equal(

    result.maskedEmail,

    "durxxx171@gmail.com"
  );

  assert.equal(

    result.device.deviceName,

    "Previous Laptop"
  );

  assert.equal(

    Object.hasOwn(result.device,"rawIp"),

    false
  );

  assert.equal(

    Object.hasOwn(result.device.location,"latitude"),

    false
  );

  assert.equal(f.calls.includes("START_EVENTS"),false);

  f.assertPrivate(result);

  f.mount.dispose();
});

test("OTP operations reach fixed recovery IPC", async () => {

  const f = fixture();

  const sent = await f.invoke(CHANNELS.SEND);

  assert.equal(sent.status,"OTP_SENT");

  const verified = await f.invoke(

    CHANNELS.VERIFY,

    "012345"
  );

  assert.equal(verified.success,true);

  assert.equal(verified.previousSessionRevoked,true);

  f.assertPrivate(sent);

  f.assertPrivate(verified);

  f.mount.dispose();
});

test("Wrong OTP cannot start session monitoring", async () => {

  const f = fixture();

  const result = await f.invoke(

    CHANNELS.VERIFY,

    "999999"
  );

  assert.equal(result.status,"OTP_INVALID");

  assert.equal(f.calls.includes("START_EVENTS"),false);

  f.mount.dispose();
});

test("Session verification does not duplicate existing stream", async () => {

  const f = fixture();

  await f.login();

  const result = await f.invoke(AUTH.VERIFY);

  assert.equal(result.success,true);

  assert.equal(

    f.calls.filter(

      value => value === "START_EVENTS"

    ).length,

    1
  );

  f.mount.dispose();
});

test("Main publishes approved revocation event", async () => {

  const f = fixture();

  await f.login();

  f.emitRevoked();

  assert.equal(f.events.length,1);

  assert.equal(f.events[0].channel,CHANNELS.EVENT);

  assert.deepEqual(f.events[0].value,{

    status: "SESSION_REVOKED",

    binding: f.binding
  });

  f.assertPrivate(f.events[0]);

  f.mount.dispose();
});

test("Renderer generation changes block old notifications", async () => {

  const f = fixture();

  await f.login();

  f.mount.invalidateRenderer();

  f.emitRevoked();

  assert.equal(f.events.length,0);

  f.mount.dispose();
});

test("OTP completion after renderer invalidation cleans new session", async () => {

  const f = fixture({delay:true});

  const pending = f.invoke(

    CHANNELS.VERIFY,

    "012345"
  );

  f.mount.invalidateRenderer();

  const result = await pending;

  assert.equal(result.success,false);

  assert.ok(f.calls.includes("LOGOUT"));

  f.assertPrivate(result);

  f.mount.dispose();
});

test("Failed event startup cleans newly established session", async () => {

  const f = fixture({streamFailure:true});

  const result = await f.login();

  assert.equal(

    result.status,

    "SESSION_REVALIDATION_REQUIRED"
  );

  assert.ok(f.calls.includes("LOGOUT"));

  f.mount.dispose();
});

test("Unconfirmed cleanup never reports login success", async () => {

  const f = fixture({

    streamFailure:true,

    cleanupFailure:true
  });

  const result = await f.login();

  assert.equal(result.success,false);

  assert.equal(

    result.status,

    "SESSION_CLEANUP_REQUIRED"
  );

  f.mount.dispose();
});

test("Explicit logout stops session monitoring", async () => {

  const f = fixture();

  await f.login();

  const result = await f.invoke(AUTH.LOGOUT);

  assert.equal(result.status,"OWNER_LOGGED_OUT");

  f.emitRevoked();

  assert.equal(f.events.length,0);

  f.mount.dispose();
});

test("Main session touch uses fixed zero argument operation", async () => {

  const f = fixture();

  const denied = await f.invoke(

    AUTH.TOUCH,

    {ownerId:"invalid"}
  );

  assert.equal(denied.status,"IPC_INVALID_ARGUMENTS");

  assert.equal(f.calls.length,0);

  const result = await f.invoke(AUTH.TOUCH);

  assert.equal(result.success,true);

  f.assertPrivate(result);

  f.mount.dispose();
});

// PAISARULE_R198T3_NEW_SAVED_IPC_TESTS

const ModuleR198T3 = require("node:module");

const savedChannels = Object.freeze({
  LIST:"paisarule:cloud:saved-list",
  REMEMBER:"paisarule:cloud:saved-remember-login",
  SELECT:"paisarule:cloud:saved-select-login",
  REMOVE:"paisarule:cloud:saved-remove"
});

const syntheticInput = Object.freeze({
  username:"testowner",
  password:"Synthetic-R198T3-Password",
  consent:true
});

async function withFakeSavedVault(action) {

  const records = new Map();
  let writes = 0;

  const vault = {

    async listSavedOwnerLogins() {
      return Array.from(records.values());
    },

    async saveOwnerLogin(input) {

      writes++;

      const id = require("node:crypto")
        .createHash("sha256")
        .update(JSON.stringify([
          input.branchId,
          input.ownerId,
          input.username
        ]))
        .digest("hex");

      const record = {
        ...input,
        id,
        savedAt:new Date().toISOString()
      };

      records.set(id,record);

      return record;
    },

    async getSavedOwnerLogin(id) {
      return records.get(id) || null;
    },

    async removeSavedOwnerLogin(id) {
      return records.delete(id);
    }
  };

  const originalLoad = ModuleR198T3._load;

  try {

    ModuleR198T3._load = function(name,...args) {

      if (
        name ===
        "../windows-cloud/nativeSavedOwnerLoginVault.R198Q.cjs"
      ) {
        return vault;
      }

      return originalLoad.call(this,name,...args);
    };

    await action({
      records,
      writes:()=>writes
    });

  } finally {

    ModuleR198T3._load = originalLoad;
  }
}

test("Saved IPC rejects untrusted renderer",async()=>{

  await withFakeSavedVault(async state=>{

    const f = fixture();

    try {

      f.frame.url = "https://example.invalid/";

      const response = await f.invoke(
        savedChannels.LIST
      );

      assert.equal(
        response.status,
        "IPC_SENDER_DENIED"
      );

      assert.equal(state.writes(),0);
      assert.equal(f.calls.length,0);

    } finally {
      f.mount.dispose();
    }
  });
});

test("Remember IPC rejects missing consent and forged scope",async()=>{

  await withFakeSavedVault(async state=>{

    const f = fixture();

    try {

      for (const input of [
        {...syntheticInput,consent:false},
        {...syntheticInput,ownerId:"caller-controlled"}
      ]) {

        const response = await f.invoke(
          savedChannels.REMEMBER,input
        );

        assert.equal(response.success,false);
      }

      assert.equal(state.writes(),0);
      assert.equal(f.calls.length,0);

    } finally {
      f.mount.dispose();
    }
  });
});

test("Verified remembered login saves metadata without exposing password",async()=>{

  await withFakeSavedVault(async state=>{

    const f = fixture();

    try {

      const result = await f.invoke(
        savedChannels.REMEMBER,
        syntheticInput
      );

      assert.equal(result.success,true);

      assert.equal(
        result.savedAccountStatus,
        "SAVED_ACCOUNT_UPDATED"
      );

      assert.equal(state.writes(),1);
      assert.ok(f.calls.includes("LOGIN"));
      assert.ok(f.calls.includes("START_EVENTS"));

      f.assertPrivate(result);

      const list = await f.invoke(savedChannels.LIST);

      assert.equal(list.success,true);
      assert.equal(list.accounts.length,1);

      assert.equal(
        Object.hasOwn(list.accounts[0],"password"),
        false
      );

      assert.equal(
        JSON.stringify(list).includes(
          syntheticInput.password
        ),
        false
      );

    } finally {
      f.mount.dispose();
    }
  });
});

test("Conflicted remembered login does not save",async()=>{

  await withFakeSavedVault(async state=>{

    const f = fixture({conflict:true});

    try {

      const result = await f.invoke(
        savedChannels.REMEMBER,
        syntheticInput
      );

      assert.equal(
        result.status,
        "ALREADY_LOGGED_IN"
      );

      assert.equal(state.writes(),0);

    } finally {
      f.mount.dispose();
    }
  });
});

test("Saved account selection and removal remain scoped",async()=>{

  await withFakeSavedVault(async state=>{

    const f = fixture();

    try {

      const remembered = await f.invoke(
        savedChannels.REMEMBER,
        syntheticInput
      );

      assert.equal(remembered.success,true);

      const list = await f.invoke(savedChannels.LIST);

      const id = list.accounts[0].id;

      await f.invoke(AUTH.LOGOUT);

      const selected = await f.invoke(
        savedChannels.SELECT,id
      );

      assert.equal(selected.success,true);

      f.assertPrivate(selected);

      assert.equal(
        JSON.stringify(selected).includes(
          syntheticInput.password
        ),
        false
      );

      assert.equal(state.writes(),1);

      await f.invoke(AUTH.LOGOUT);

      const removed = await f.invoke(
        savedChannels.REMOVE,id
      );

      assert.equal(removed.success,true);

      const missing = await f.invoke(
        savedChannels.SELECT,id
      );

      assert.equal(
        missing.status,
        "SAVED_ACCOUNT_NOT_FOUND"
      );

      assert.equal(state.records.size,0);

    } finally {
      f.mount.dispose();
    }
  });
});

test("Saved account identity mismatch cleans new session",async()=>{

  await withFakeSavedVault(async state=>{

    const first = fixture();
    const different = fixture();

    try {

      const remembered = await first.invoke(
        savedChannels.REMEMBER,
        syntheticInput
      );

      assert.equal(remembered.success,true);

      const list = await first.invoke(
        savedChannels.LIST
      );

      const id = list.accounts[0].id;

      await first.invoke(AUTH.LOGOUT);

      const result = await different.invoke(
        savedChannels.SELECT,id
      );

      assert.equal(result.success,false);

      assert.equal(
        result.status,
        "SAVED_ACCOUNT_SCOPE_MISMATCH"
      );

      assert.ok(
        different.calls.includes("LOGOUT")
      );

      assert.equal(
        different.calls.includes("START_EVENTS"),
        false
      );

      assert.equal(state.writes(),1);

    } finally {

      first.mount.dispose();
      different.mount.dispose();
    }
  });
});

test("Saved login conflict cannot expose recovery before identity verification",async()=>{

  await withFakeSavedVault(async state=>{

    const first = fixture();
    const conflicted = fixture({conflict:true});

    try {

      const remembered = await first.invoke(
        savedChannels.REMEMBER,
        syntheticInput
      );

      assert.equal(remembered.success,true);

      const list = await first.invoke(
        savedChannels.LIST
      );

      await first.invoke(AUTH.LOGOUT);

      const result = await conflicted.invoke(
        savedChannels.SELECT,
        list.accounts[0].id
      );

      assert.equal(result.success,false);

      assert.equal(
        result.status,
        "ALREADY_LOGGED_IN"
      );

      assert.notEqual(result.recoveryAvailable,true);

      assert.ok(
        conflicted.calls.includes("CANCEL")
      );

      assert.equal(state.writes(),1);

    } finally {

      first.mount.dispose();
      conflicted.mount.dispose();
    }
  });
});


// PAISARULE_R198U3_ACTUAL_VERIFIED_LOGIN_STATUS

test("Actual OWNER_SESSION_VALID login saves remembered account",async()=>{

  await withFakeSavedVault(async state=>{

    const f = fixture({
      loginStatus:"OWNER_SESSION_VALID"
    });

    try {

      const result = await f.invoke(
        savedChannels.REMEMBER,
        syntheticInput
      );

      assert.equal(result.success,true);

      assert.equal(
        result.status,
        "OWNER_SESSION_VALID"
      );

      assert.equal(
        result.savedAccountStatus,
        "SAVED_ACCOUNT_UPDATED"
      );

      assert.equal(state.writes(),1);

      f.assertPrivate(result);

      await f.invoke(AUTH.LOGOUT);

      const list = await f.invoke(
        savedChannels.LIST
      );

      assert.equal(list.success,true);
      assert.equal(list.accounts.length,1);

      assert.equal(
        JSON.stringify(list).includes(
          syntheticInput.password
        ),
        false
      );

    } finally {

      f.mount.dispose();
    }
  });
});

test("Actual verified login without Remember Me never saves",async()=>{

  await withFakeSavedVault(async state=>{

    const f = fixture({
      loginStatus:"OWNER_SESSION_VALID"
    });

    try {

      const result = await f.login();

      assert.equal(result.success,true);
      assert.equal(state.writes(),0);

    } finally {

      f.mount.dispose();
    }
  });
});
