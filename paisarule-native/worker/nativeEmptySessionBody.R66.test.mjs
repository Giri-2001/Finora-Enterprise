import test from "node:test";
import assert from "node:assert/strict";

import {
  createNativeHttpRouter
} from "./nativeHttpRouter.mjs";

const base =
  "https://native-api.paisarule.com/native/v1";

const token = "a".repeat(64);

function fixture() {

  let calls = 0;

  const router = createNativeHttpRouter({
    enabled: true,
    production: true,

    auth: {

      async login() {
        throw Error("UNEXPECTED_LOGIN");
      },

      async verifySession() {
        return {
          success: false,
          status: "SESSION_INVALID"
        };
      },

      async touch() {
        throw Error("UNEXPECTED_TOUCH");
      },

      async logout(value) {

        assert.equal(value, token);
        calls++;

        return {
          success: true,
          status: "OWNER_LOGGED_OUT"
        };
      }
    }
  });

  return {
    router,
    calls: () => calls
  };
}

function request({
  body,
  authorization = true,
  headers = {},
  path = "/owner/auth/session/logout"
} = {}) {

  return new Request(base + path, {
    method: "POST",

    headers: {
      ...(authorization
        ? { Authorization: "Bearer " + token }
        : {}),

      ...headers
    },

    ...(body !== undefined
      ? { body, duplex: "half" }
      : {})
  });
}

test("Null logout body remains accepted", async () => {

  const f = fixture();

  const response =
    await f.router.handle(request());

  assert.equal(response.status, 200);
  assert.equal(f.calls(), 1);
});

test("Empty non-null logout stream accepted", async () => {

  const f = fixture();

  const response = await f.router.handle(
    request({
      body: new Uint8Array(0)
    })
  );

  assert.equal(response.status, 200);

  assert.equal(
    (await response.json()).status,
    "OWNER_LOGGED_OUT"
  );

  assert.equal(f.calls(), 1);
});

test("Empty streaming body accepted", async () => {

  const f = fixture();

  const body = new ReadableStream({
    start(controller) {
      controller.close();
    }
  });

  const response = await f.router.handle(
    request({ body })
  );

  assert.equal(response.status, 200);
  assert.equal(f.calls(), 1);
});

test("Non-empty logout body denied", async () => {

  const f = fixture();

  const response = await f.router.handle(
    request({ body: "{}" })
  );

  assert.equal(response.status, 400);
  assert.equal(f.calls(), 0);
});

test("False zero content length cannot bypass body check", async () => {

  const f = fixture();

  const response = await f.router.handle(
    request({
      body: "x",
      headers: {
        "Content-Length": "0"
      }
    })
  );

  assert.equal(response.status, 400);
  assert.equal(f.calls(), 0);
});

test("Declared nonzero content length denied", async () => {

  const f = fixture();

  const response = await f.router.handle(
    request({
      headers: {
        "Content-Length": "1"
      }
    })
  );

  assert.equal(response.status, 400);
  assert.equal(f.calls(), 0);
});

test("Empty logout stream still requires authorization", async () => {

  const f = fixture();

  const response = await f.router.handle(
    request({
      body: new Uint8Array(0),
      authorization: false
    })
  );

  assert.equal(response.status, 401);
  assert.equal(f.calls(), 0);
});

test("Empty touch stream still requires authorization", async () => {

  const f = fixture();

  const response = await f.router.handle(
    request({
      path: "/owner/auth/session/touch",
      body: new Uint8Array(0),
      authorization: false
    })
  );

  assert.equal(response.status, 401);
  assert.equal(f.calls(), 0);
});

test("Unfinished body fails closed after deadline", async () => {

  const f = fixture();

  const body = new ReadableStream({
    start() {}
  });

  const response = await f.router.handle(
    request({ body })
  );

  assert.equal(response.status, 400);
  assert.equal(f.calls(), 0);
});