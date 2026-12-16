"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createNativeSessionEvents
} = require(
  "../../paisarule-native/client/nativeSessionEvents.R134.cjs"
);

const delay = ms =>
  new Promise(resolve => setTimeout(resolve, ms));

async function until(predicate) {

  const deadline = Date.now() + 2000;

  while (!predicate()) {

    if (Date.now() >= deadline) {

      throw Error("TEST_EVENT_TIMEOUT");
    }

    await delay(5);
  }
}

function fixture(options = {}) {

  let session = {

    token: "a".repeat(64),

    binding: "b".repeat(64)
  };

  let authority = "ACTIVE";

  let stream;

  let calls = 0;

  let verifications = 0;

  const revoked = [];

  const unavailable = [];

  const events = createNativeSessionEvents({

    reconnectMs: 10,

    heartbeatTimeoutMs: 1000,

    verifyTimeoutMs: 200,

    currentSession: () => session,

    async verifyAuthority() {

      verifications++;

      return authority;
    },

    onRevoked(event) {

      revoked.push(event);

      session = null;
    },

    onUnavailable(event) {

      unavailable.push(event);
    },

    async fetchImpl(url, init) {

      calls++;

      assert.equal(

        url,

        "https://native-api.paisarule.com/native/v1/owner/auth/session/events"
      );

      assert.equal(init.method, "GET");

      assert.equal(

        init.headers.Authorization,

        "Bearer " + session.token
      );

      assert.equal(init.redirect, "error");

      if (options.unauthorized) {

        return Response.json(

          {

            success: false,

            status: "SESSION_INVALID"
          },

          { status: 401 }
        );
      }

      return new Response(

        new ReadableStream({

          start(controller) {

            stream = controller;

            init.signal.addEventListener(

              "abort",

              () => {

                try {

                  controller.close();

                } catch {}
              },

              { once: true }
            );

            controller.enqueue(

              new TextEncoder().encode(

                "event: session-ready\n" +

                'data: {"type":"SESSION_STREAM_READY"}\n\n'
              )
            );
          }
        }),

        {

          headers: {

            "Content-Type":
              "text/event-stream"
          }
        }
      );
    }
  });

  return {

    events,

    revoked,

    unavailable,

    calls: () => calls,

    verifications: () => verifications,

    setAuthority(value) {

      authority = value;
    },

    replaceSession() {

      session = {

        token: "c".repeat(64),

        binding: "d".repeat(64)
      };
    },

    emit(value) {

      stream.enqueue(

        new TextEncoder().encode(value)
      );
    },

    disconnect() {

      stream.close();
    }
  };
}

const revocation =

  "event: session-revoked\n" +

  'data: {"type":"SESSION_REVOKED","reason":"VERIFIED_REMOTE_LOGOUT"}\n\n';

test("Confirmed remote revocation clears exact session", async () => {

  const f = fixture();

  try {

    assert.equal(f.events.start(), true);

    await until(() => f.calls() === 1);

    f.setAuthority("INVALID");

    f.emit(revocation);

    await until(() => f.revoked.length === 1);

    assert.equal(f.events.isRunning(), false);

    assert.equal(f.revoked[0].status, "SESSION_REVOKED");

    assert.equal(

      Object.hasOwn(f.revoked[0], "token"),

      false
    );

  } finally {

    f.events.stop();
  }
});

test("Unconfirmed notification cannot force logout", async () => {

  const f = fixture();

  try {

    f.events.start();

    await until(() => f.calls() === 1);

    f.emit(revocation);

    await until(() => f.verifications() >= 1);

    assert.equal(f.revoked.length, 0);

    assert.equal(f.events.isRunning(), true);

  } finally {

    f.events.stop();
  }
});

test("Network uncertainty never reports successful logout", async () => {

  const f = fixture();

  try {

    f.events.start();

    await until(() => f.calls() === 1);

    f.setAuthority("UNAVAILABLE");

    f.emit(revocation);

    await until(() => f.unavailable.length >= 1);

    assert.equal(f.revoked.length, 0);

  } finally {

    f.events.stop();
  }
});

test("Disconnected stream revalidates before reconnect", async () => {

  const f = fixture();

  try {

    f.events.start();

    await until(() => f.calls() === 1);

    f.disconnect();

    await until(() => f.calls() >= 2);

    assert.ok(f.verifications() >= 1);

    assert.equal(f.revoked.length, 0);

  } finally {

    f.events.stop();
  }
});

test("Revocation missed during disconnect is recovered", async () => {

  const f = fixture();

  try {

    f.events.start();

    await until(() => f.calls() === 1);

    f.setAuthority("INVALID");

    f.disconnect();

    await until(() => f.revoked.length === 1);

    assert.equal(f.calls(), 1);

  } finally {

    f.events.stop();
  }
});

test("Old notification cannot revoke replacement session", async () => {

  const f = fixture();

  try {

    f.events.start();

    await until(() => f.calls() === 1);

    f.replaceSession();

    f.setAuthority("INVALID");

    f.emit(revocation);

    await delay(50);

    assert.equal(f.revoked.length, 0);

  } finally {

    f.events.stop();
  }
});

test("Heartbeat does not invoke session verification", async () => {

  const f = fixture();

  try {

    f.events.start();

    await until(() => f.calls() === 1);

    for (let index = 0; index < 5; index++) {

      f.emit(": heartbeat\n\n");
    }

    await delay(30);

    assert.equal(f.verifications(), 0);

    assert.equal(f.revoked.length, 0);

  } finally {

    f.events.stop();
  }
});

test("Unauthorized SSE requires authoritative confirmation", async () => {

  const f = fixture({ unauthorized: true });

  try {

    f.setAuthority("INVALID");

    f.events.start();

    await until(() => f.revoked.length === 1);

    assert.equal(f.events.isRunning(), false);

  } finally {

    f.events.stop();
  }
});

test("Explicit stream stop prevents automatic reconnect", async () => {

  const f = fixture();

  f.events.start();

  await until(() => f.calls() === 1);

  f.events.stop();

  await delay(50);

  assert.equal(f.calls(), 1);

  assert.equal(f.events.isRunning(), false);
});

test("Split SSE frame remains valid", async () => {

  const f = fixture();

  try {

    f.events.start();

    await until(() => f.calls() === 1);

    f.setAuthority("INVALID");

    f.emit("event: session-rev");

    f.emit("oked\n");

    f.emit('data: {"type":"SESSION_REVOKED"}\n');

    f.emit("\n");

    await until(() => f.revoked.length === 1);

  } finally {

    f.events.stop();
  }
});