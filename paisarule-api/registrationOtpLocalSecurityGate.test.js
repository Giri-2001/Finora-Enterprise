"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRegistrationOtpLocalSecurityGate
} = require("./registrationOtpLocalSecurityGate");

function fixture(options = {}) {
  const state = {
    sendCalls: 0,
    verifyCalls: 0,
    code: null,
    body: null,
    headers: null
  };

  function route(kind) {
    return {
      async handle(req, res) {
        if (kind === "send") {
          state.sendCalls++;
        } else {
          state.verifyCalls++;
        }

        if (options.throwRoute) {
          throw new Error("PRIVATE_ROUTE_SECRET");
        }

        if (options.falseRoute) {
          return false;
        }

        res.writeHead(200, {});
        res.end(JSON.stringify({
          status: kind.toUpperCase()
        }));

        return true;
      }
    };
  }

  const gate = createRegistrationOtpLocalSecurityGate({
    sendRoute: route("send"),
    verifyRoute: route("verify"),
    host: "127.0.0.1",
    railwayProjectId: ""
  });

  const req = {
    url: options.url === undefined
      ? "/registration/otp/send"
      : options.url,
    method: "POST",
    headers: options.headers || {},
    socket: options.socket === undefined
      ? {
          remoteAddress: "127.0.0.1",
          localAddress: "127.0.0.1"
        }
      : options.socket
  };

  const res = {
    writableEnded: false,
    writeHead(code, headers) {
      state.code = code;
      state.headers = headers;
    },
    end(body) {
      state.body = JSON.parse(body);
      this.writableEnded = true;
    }
  };

  return { gate, req, res, state };
}

test("01 SEND loopback accepted", async () => {
  const { gate, req, res, state } = fixture();

  assert.equal(await gate.handle(req, res), true);
  assert.equal(state.sendCalls, 1);
  assert.equal(state.verifyCalls, 0);
  assert.equal(state.code, 200);
});

test("02 VERIFY loopback accepted", async () => {
  const { gate, req, res, state } = fixture({
    url: "/registration/otp/verify"
  });

  assert.equal(await gate.handle(req, res), true);
  assert.equal(state.verifyCalls, 1);
  assert.equal(state.sendCalls, 0);
});

test("03 SEND external remote rejected", async () => {
  const { gate, req, res, state } = fixture({
    socket: {
      remoteAddress: "203.0.113.11",
      localAddress: "127.0.0.1"
    }
  });

  await gate.handle(req, res);

  assert.equal(state.code, 403);
  assert.equal(state.sendCalls, 0);
});

test("04 VERIFY external remote rejected", async () => {
  const { gate, req, res, state } = fixture({
    url: "/registration/otp/verify",
    socket: {
      remoteAddress: "203.0.113.12",
      localAddress: "127.0.0.1"
    }
  });

  await gate.handle(req, res);

  assert.equal(state.code, 403);
  assert.equal(state.verifyCalls, 0);
});

test("05 external local binding rejected", async () => {
  const { gate, req, res, state } = fixture({
    socket: {
      remoteAddress: "127.0.0.1",
      localAddress: "192.0.2.5"
    }
  });

  await gate.handle(req, res);

  assert.equal(state.code, 403);
  assert.equal(state.sendCalls, 0);
});

test("06 IPv6 loopback accepted", async () => {
  const { gate, req, res, state } = fixture({
    url: "/registration/otp/verify",
    socket: {
      remoteAddress: "::1",
      localAddress: "::1"
    }
  });

  await gate.handle(req, res);

  assert.equal(state.code, 200);
  assert.equal(state.verifyCalls, 1);
});

test("07 forwarded headers cannot override socket", async () => {
  const { gate, req, res, state } = fixture({
    headers: {
      "x-forwarded-for": "127.0.0.1",
      "x-real-ip": "127.0.0.1"
    },
    socket: {
      remoteAddress: "203.0.113.14",
      localAddress: "127.0.0.1"
    }
  });

  await gate.handle(req, res);

  assert.equal(state.code, 403);
  assert.equal(state.sendCalls, 0);
});

test("08 unrelated route not intercepted", async () => {
  const { gate, req, res, state } = fixture({
    url: "/registration/intent"
  });

  assert.equal(await gate.handle(req, res), false);
  assert.equal(state.sendCalls, 0);
  assert.equal(state.verifyCalls, 0);
});

test("09 query request still reaches own validator", async () => {
  const { gate, req, res, state } = fixture({
    url: "/registration/otp/send?otp=123456"
  });

  await gate.handle(req, res);

  assert.equal(state.sendCalls, 1);
  assert.equal(state.code, 200);
});

test("10 missing socket rejected", async () => {
  const { gate, req, res, state } = fixture({
    socket: null
  });

  await gate.handle(req, res);

  assert.equal(state.code, 403);
  assert.equal(state.sendCalls, 0);
});

test("11 non-local or Railway config blocked", () => {
  const fakeRoute = {
    async handle() { return true; }
  };

  for (const cfg of [
    { host: "0.0.0.0", railwayProjectId: "" },
    { host: "::1", railwayProjectId: "" },
    {
      host: "127.0.0.1",
      railwayProjectId: "production-project"
    }
  ]) {
    assert.throws(() =>
      createRegistrationOtpLocalSecurityGate({
        sendRoute: fakeRoute,
        verifyRoute: fakeRoute,
        ...cfg
      }),
      /LOCALHOST_ONLY_CONFIGURATION/
    );
  }
});

test("12 route exception returns sanitized 503", async () => {
  const { gate, req, res, state } = fixture({
    url: "/registration/otp/verify",
    throwRoute: true
  });

  await gate.handle(req, res);

  assert.equal(state.code, 503);
  assert.equal(
    state.body.status,
    "OTP_ROUTE_UNAVAILABLE"
  );
  assert.equal(
    JSON.stringify(state.body)
      .includes("PRIVATE_ROUTE_SECRET"),
    false
  );
});