import test from "node:test";
import assert from "node:assert/strict";

import {
  createNativeHttpRouter
} from "./nativeHttpRouter.mjs";

// These are isolated test dependencies.
// No network and no production credentials.

function fixture() {

  const calls = [];

  const auth = Object.freeze({

    async login() {

      calls.push("login");

      throw Error("AUTH_MUST_NOT_BE_INVOKED");
    },

    async verifySession() {

      calls.push("verify");

      throw Error("AUTH_MUST_NOT_BE_INVOKED");
    },

    async touch() {

      calls.push("touch");

      throw Error("AUTH_MUST_NOT_BE_INVOKED");
    },

    async logout() {

      calls.push("logout");

      throw Error("AUTH_MUST_NOT_BE_INVOKED");
    }
  });

  return { auth, calls };
}

test("Explicit production router configuration accepted", () => {

  const { auth, calls } = fixture();

  assert.doesNotThrow(() =>
    createNativeHttpRouter({
      enabled: true,
      production: true,
      auth
    })
  );

  assert.equal(calls.length, 0);
});

test("Production router requires authentication authority", () => {

  assert.throws(() =>
    createNativeHttpRouter({
      enabled: true,
      production: true
    })
  );
});

test("Incomplete authentication authority denied", () => {

  assert.throws(() =>
    createNativeHttpRouter({
      enabled: true,
      production: true,

      auth: {
        login: async () => {}
      }
    })
  );
});

test("Production and test router modes cannot coexist", () => {

  const { auth, calls } = fixture();

  assert.throws(() =>
    createNativeHttpRouter({
      enabled: true,
      production: true,
      testOnly: true,
      auth
    }),

    /CONFLICTING_ROUTER_MODES/
  );

  assert.equal(calls.length, 0);
});

test("Implicit enabled router mode remains forbidden", () => {

  const { auth } = fixture();

  assert.throws(() =>
    createNativeHttpRouter({
      enabled: true,
      auth
    }),

    /LOCAL_TEST_MODE_REQUIRED/
  );
});

test("Non-boolean production mode denied", () => {

  const { auth } = fixture();

  assert.throws(() =>
    createNativeHttpRouter({
      enabled: true,
      production: "true",
      auth
    }),

    /INVALID_ROUTER_MODE/
  );
});

test("Non-boolean enabled mode denied", () => {

  assert.throws(() =>
    createNativeHttpRouter({
      enabled: "true"
    }),

    /INVALID_ROUTER_MODE/
  );
});

test("Disabled production router needs no authority", () => {

  assert.doesNotThrow(() =>
    createNativeHttpRouter({
      enabled: false,
      production: true
    })
  );
});