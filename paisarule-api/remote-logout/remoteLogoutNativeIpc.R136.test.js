"use strict";

const test = require("node:test");

const assert = require("node:assert/strict");

const {
  randomUUID,
  randomBytes
} = require("node:crypto");

const {

  CHANNELS,

  createNativeRecoveryIpc

} = require(

  "../../paisarule-native/client/nativeRecoveryIpc.R136.cjs"
);

function fixture(options = {}) {

  const trusted = {};

  const untrusted = {};

  let senderAllowed = true;

  let callbacks;

  let previousCallbacks;

  const calls = [];

  const events = [];

  const binding =
    randomBytes(32).toString("hex");

  const sessionToken =
    randomBytes(32).toString("hex");

  const recoveryToken =
    randomBytes(32).toString("hex");

  const future = ms =>
    new Date(Date.now() + ms).toISOString();

  const client = {

    async sendRemoteLogoutOtp() {

      calls.push("SEND");

      return {

        success: true,

        status: "OTP_SENT",

        expiresAt: future(300000),

        resendAfter: future(60000),

        email: "private@gmail.com",

        code: "012345",

        sessionToken,

        recoveryToken
      };
    },

    async verifyRemoteLogoutOtp(code) {

      calls.push("VERIFY");

      if (options.delay) {

        await new Promise(resolve =>

          setTimeout(resolve, 30)
        );
      }

      if (code !== "012345") {

        return {

          success: false,

          status: "OTP_INVALID",

          sessionToken,

          recoveryToken
        };
      }

      return {

        success: true,

        status: "OWNER_LOGGED_IN",

        role: "OWNER",

        previousSessionRevoked: true,

        ownerId: randomUUID(),

        businessId: randomUUID(),

        branchId: randomUUID(),

        binding,

        username: "testowner",

        ownerName: "Test Owner",

        businessName: "Test Business",

        branchName: "Test Branch",

        expiresAt: future(3600000),

        sessionToken,

        recoveryToken,

        ...options.replacement
      };
    },

    cancelRemoteLogout() {

      calls.push("CANCEL");

      return {

        success: true,

        status: "RECOVERY_CANCELLED",

        recoveryToken
      };
    },

    startSessionEvents(value) {

      calls.push("START");

      previousCallbacks = callbacks;

      callbacks = value;

      return {

        success: !options.streamFailure,

        status: options.streamFailure

          ? "SESSION_REQUIRED"

          : "SESSION_EVENTS_STARTED"
      };
    },

    stopSessionEvents() {

      calls.push("STOP");

      return {

        success: true
      };
    }
  };

  const ipc = createNativeRecoveryIpc({

    client,

    authorizeSender(sender) {

      return senderAllowed &&

        sender === trusted;
    },

    publishEvent(sender, channel, event) {

      assert.equal(sender, trusted);

      assert.equal(channel, CHANNELS.EVENT);

      events.push(event);
    }
  });

  function assertPrivate(result) {

    const json = JSON.stringify(result);

    assert.equal(

      json.includes(sessionToken),

      false
    );

    assert.equal(

      json.includes(recoveryToken),

      false
    );

    assert.equal(

      json.includes("private@gmail.com"),

      false
    );
  }

  return {

    ipc,

    trusted,

    untrusted,

    binding,

    calls,

    events,

    assertPrivate,

    denySender() {

      senderAllowed = false;
    },

    emitRevocation(value = binding) {

      callbacks.onRevoked({

        binding: value,

        sessionToken,

        recoveryToken
      });
    },

    emitUnavailable() {

      callbacks.onUnavailable({

        binding,

        sessionToken
      });
    },

    emitOldRevocation() {

      previousCallbacks.onRevoked({

        binding
      });
    }
  };
}

test("Unauthorized sender cannot send OTP", async () => {

  const f = fixture();

  const result = await f.ipc.handle(

    f.untrusted,

    CHANNELS.SEND
  );

  assert.equal(result.status, "IPC_SENDER_DENIED");

  assert.equal(f.calls.length, 0);
});

test("Unknown IPC channel is rejected", async () => {

  const f = fixture();

  const result = await f.ipc.handle(

    f.trusted,

    "arbitrary:request"
  );

  assert.equal(result.status, "IPC_OPERATION_DENIED");

  assert.equal(f.calls.length, 0);
});

test("Caller supplied recipient is rejected", async () => {

  const f = fixture();

  const result = await f.ipc.handle(

    f.trusted,

    CHANNELS.SEND,

    { email: "another@gmail.com" }
  );

  assert.equal(result.status, "IPC_INVALID_ARGUMENTS");

  assert.equal(f.calls.length, 0);
});

test("IPC Send returns only approved metadata", async () => {

  const f = fixture();

  const result = await f.ipc.handle(

    f.trusted,

    CHANNELS.SEND
  );

  assert.equal(result.success, true);

  assert.deepEqual(

    Object.keys(result).sort(),

    ["expiresAt","resendAfter","status","success"]
  );

  f.assertPrivate(result);
});

test("Malformed OTP cannot reach native client", async () => {

  const f = fixture();

  for (const value of [

    123456,

    "12345",

    "1234567",

    "abc123",

    { code: "012345" }

  ]) {

    const result = await f.ipc.handle(

      f.trusted,

      CHANNELS.VERIFY,

      value
    );

    assert.equal(

      result.status,

      "IPC_INVALID_ARGUMENTS"
    );
  }

  assert.equal(f.calls.length, 0);
});

test("Wrong OTP never exposes private tokens", async () => {

  const f = fixture();

  const result = await f.ipc.handle(

    f.trusted,

    CHANNELS.VERIFY,

    "999999"
  );

  assert.deepEqual(result, {

    success: false,

    status: "OTP_INVALID"
  });

  f.assertPrivate(result);
});

test("Correct OTP exposes only public owner session", async () => {

  const f = fixture();

  const result = await f.ipc.handle(

    f.trusted,

    CHANNELS.VERIFY,

    "012345"
  );

  assert.equal(result.success, true);

  assert.equal(result.previousSessionRevoked, true);

  assert.equal(result.binding, f.binding);

  assert.equal(result.ownerName, "Test Owner");

  assert.equal(

    Object.hasOwn(result, "sessionToken"),

    false
  );

  assert.ok(f.calls.includes("START"));

  f.assertPrivate(result);
});

test("Unconfirmed revocation cannot report success", async () => {

  const f = fixture({

    replacement: {

      previousSessionRevoked: false
    }
  });

  const result = await f.ipc.handle(

    f.trusted,

    CHANNELS.VERIFY,

    "012345"
  );

  assert.equal(result.success, false);

  assert.equal(f.calls.includes("START"), false);
});

test("Concurrent Verify is limited to one operation", async () => {

  const f = fixture({ delay: true });

  const results = await Promise.all([

    f.ipc.handle(

      f.trusted,

      CHANNELS.VERIFY,

      "012345"
    ),

    f.ipc.handle(

      f.trusted,

      CHANNELS.VERIFY,

      "012345"
    )
  ]);

  assert.equal(

    results.filter(
      result => result.success === true
    ).length,

    1
  );

  assert.equal(

    results.filter(

      result =>
        result.status === "REQUEST_IN_PROGRESS"

    ).length,

    1
  );
});

test("Cancelled recovery exposes no credentials", async () => {

  const f = fixture();

  const result = await f.ipc.handle(

    f.trusted,

    CHANNELS.CANCEL
  );

  assert.deepEqual(result, {

    success: true,

    status: "RECOVERY_CANCELLED"
  });

  f.assertPrivate(result);
});

test("Revocation event exposes only approved fields", async () => {

  const f = fixture();

  await f.ipc.handle(

    f.trusted,

    CHANNELS.VERIFY,

    "012345"
  );

  f.emitRevocation();

  assert.deepEqual(f.events, [{

    status: "SESSION_REVOKED",

    binding: f.binding
  }]);

  f.assertPrivate(f.events[0]);
});

test("Different session binding cannot notify renderer", async () => {

  const f = fixture();

  await f.ipc.handle(

    f.trusted,

    CHANNELS.VERIFY,

    "012345"
  );

  f.emitRevocation("f".repeat(64));

  assert.equal(f.events.length, 0);
});

test("Network uncertainty publishes revalidation only", async () => {

  const f = fixture();

  await f.ipc.handle(

    f.trusted,

    CHANNELS.VERIFY,

    "012345"
  );

  f.emitUnavailable();

  assert.equal(

    f.events[0].status,

    "SESSION_REVALIDATION_REQUIRED"
  );

  f.assertPrivate(f.events[0]);
});

test("Stopped stream cannot publish stale revocation", async () => {

  const f = fixture();

  await f.ipc.handle(

    f.trusted,

    CHANNELS.VERIFY,

    "012345"
  );

  f.ipc.stopEvents();

  f.emitRevocation();

  assert.equal(f.events.length, 0);
});

test("Old callback cannot affect new event generation", async () => {

  const f = fixture();

  await f.ipc.handle(

    f.trusted,

    CHANNELS.VERIFY,

    "012345"
  );

  f.ipc.startEvents(f.trusted, f.binding);

  f.emitOldRevocation();

  assert.equal(f.events.length, 0);
});

test("Sender permission is checked again after await", async () => {

  const f = fixture({ delay: true });

  const pending = f.ipc.handle(

    f.trusted,

    CHANNELS.VERIFY,

    "012345"
  );

  f.denySender();

  const result = await pending;

  assert.equal(result.status, "IPC_SENDER_DENIED");

  assert.equal(f.calls.includes("START"), false);

  f.assertPrivate(result);
});

test("Unauthorized renderer receives no session events", async () => {

  const f = fixture();

  await f.ipc.handle(

    f.trusted,

    CHANNELS.VERIFY,

    "012345"
  );

  f.denySender();

  f.emitRevocation();

  assert.equal(f.events.length, 0);
});

test("Failed event startup cannot report login readiness", async () => {

  const f = fixture({

    streamFailure: true
  });

  const result = await f.ipc.handle(

    f.trusted,

    CHANNELS.VERIFY,

    "012345"
  );

  assert.equal(result.success, false);

  assert.equal(

    result.status,

    "SESSION_REVALIDATION_REQUIRED"
  );

  f.assertPrivate(result);
});