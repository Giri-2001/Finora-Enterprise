"use strict";

const {
  randomBytes,
  timingSafeEqual
} = require("node:crypto");

const {performance} = require("node:perf_hooks");

const TOKEN = /^[a-f0-9]{64}$/;

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const GROUPS = Object.freeze([
  "RECOVERY",
  "REGISTRATION"
]);

const MAX_LIFETIME_MS = Object.freeze({
  RECOVERY:300000,
  REGISTRATION:900000
});

function validateGroup(group) {

  if (!GROUPS.includes(group)) {
    throw Error("ACCOUNT_FLOW_DENIED");
  }
}

function validateGeneration(value) {

  if (
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    throw Error("ACCOUNT_GENERATION_INVALID");
  }
}

function validateIdentity(value) {

  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 300
  ) {
    throw Error("ACCOUNT_IDENTITY_INVALID");
  }
}

function validateId(value) {

  if (
    typeof value !== "string" ||
    !UUID.test(value)
  ) {
    throw Error("ACCOUNT_ID_INVALID");
  }
}

function validateToken(value) {

  if (
    typeof value !== "string" ||
    !TOKEN.test(value)
  ) {
    throw Error("ACCOUNT_TOKEN_INVALID");
  }
}

function equalHandle(left,right) {

  if (
    typeof left !== "string" ||
    typeof right !== "string" ||
    !TOKEN.test(left) ||
    !TOKEN.test(right)
  ) {
    return false;
  }

  return timingSafeEqual(
    Buffer.from(left,"hex"),
    Buffer.from(right,"hex")
  );
}

function createNativeAccountVault({

  now = () => performance.now()

} = {}) {

  if (typeof now !== "function") {
    throw Error("ACCOUNT_CLOCK_INVALID");
  }

  let current = null;

  let disposed = false;

  function clear() {

    current = null;
  }

  function time() {

    const value = now();

    if (
      !Number.isFinite(value) ||
      value < 0
    ) {

      clear();

      throw Error("ACCOUNT_CLOCK_INVALID");
    }

    return value;
  }

  function store({

    group,

    identity,

    generation,

    flowId,

    token,

    lifetimeMs

  }) {

    if (disposed) {
      throw Error("ACCOUNT_VAULT_DISPOSED");
    }

    validateGroup(group);
    validateIdentity(identity);
    validateGeneration(generation);
    validateId(flowId);
    validateToken(token);

    if (
      !Number.isSafeInteger(lifetimeMs) ||
      lifetimeMs <= 0 ||
      lifetimeMs > MAX_LIFETIME_MS[group]
    ) {

      throw Error("ACCOUNT_LIFETIME_INVALID");
    }

    const issuedAt = time();

    const handle =
      randomBytes(32).toString("hex");

    current = {

      group,

      identity,

      generation,

      flowId,

      token,

      handle,

      issuedAt,

      expiresAt:issuedAt+lifetimeMs
    };

    // Never return the upstream bearer
    // or password-reset authorization.

    return Object.freeze({

      group,

      flowId,

      handle,

      lifetimeMs
    });
  }

  function resolve({

    group,

    identity,

    generation,

    flowId,

    handle

  }) {

    if (disposed || !current) {
      throw Error("ACCOUNT_FLOW_REQUIRED");
    }

    const observedAt = time();

    if (
      observedAt < current.issuedAt ||
      observedAt >= current.expiresAt
    ) {

      clear();

      throw Error("ACCOUNT_FLOW_EXPIRED");
    }

    if (

      current.group !== group ||

      current.identity !== identity ||

      current.generation !== generation ||

      current.flowId !== flowId ||

      !equalHandle(current.handle,handle)

    ) {

      throw Error("ACCOUNT_FLOW_MISMATCH");
    }

    // Trusted Main Process only.
    // This method must never be exposed
    // directly through Electron IPC.

    return current.token;
  }

  function consume(input) {

    const token = resolve(input);

    clear();

    return token;
  }

  function dispose() {

    clear();

    disposed = true;
  }

  function active() {

    if (disposed || !current) {
      return false;
    }

    const observedAt = time();

    if (
      observedAt < current.issuedAt ||
      observedAt >= current.expiresAt
    ) {

      clear();

      return false;
    }

    return true;
  }

  return Object.freeze({

    store,

    resolve,

    consume,

    clear,

    active,

    dispose
  });
}

module.exports = Object.freeze({

  createNativeAccountVault
});