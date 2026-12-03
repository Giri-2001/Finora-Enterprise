"use strict";

const {
  createHash,
  createHmac,
  timingSafeEqual
} = require("node:crypto");

const { isIP } = require("node:net");

const DOMAIN = "PAISARULE_REGISTRATION_GATEWAY_V1";

const ROUTES = Object.freeze([
  "/registration/intents",
  "/registration/otp/send",
  "/registration/otp/verify",
  "/registration/applications/submit"
]);

const MAX_BODY_BYTES = 65536;
const MAX_CLOCK_SKEW = 30;
const NONCE_TTL_SECONDS = 90;

function sha256(value) {
  return createHash("sha256")
    .update(value)
    .digest("hex");
}

function canonicalPayload(input) {
  return JSON.stringify([
    DOMAIN,
    input.method,
    input.path,
    input.ip,
    input.timestamp,
    input.nonce,
    sha256(input.body),
    sha256(input.authorization)
  ]);
}

function validInput(input) {
  return !!input &&
    input.method === "POST" &&
    ROUTES.includes(input.path) &&
    typeof input.ip === "string" &&
    input.ip === input.ip.trim() &&
    isIP(input.ip) !== 0 &&
    typeof input.timestamp === "string" &&
    /^[0-9]{10}$/.test(input.timestamp) &&
    typeof input.nonce === "string" &&
    /^[a-f0-9]{32}$/.test(input.nonce) &&
    Buffer.isBuffer(input.body) &&
    input.body.length > 0 &&
    input.body.length <= MAX_BODY_BYTES &&
    typeof input.authorization === "string" &&
    (
      input.authorization === "" ||
      /^Bearer [a-f0-9]{64}$/.test(
        input.authorization
      )
    );
}

function createRegistrationSignedGatewayCore(options = {}) {
  if (
    !Buffer.isBuffer(options.secret) ||
    options.secret.length < 32
  ) {
    throw new TypeError(
      "STRONG_GATEWAY_SECRET_REQUIRED"
    );
  }

  if (
    !options.nonceStore ||
    typeof options.nonceStore.consumeOnce !== "function"
  ) {
    throw new TypeError(
      "ATOMIC_NONCE_STORE_REQUIRED"
    );
  }

  const secret = Buffer.from(options.secret);
  const store = options.nonceStore;

  function sign(input) {
    if (!validInput(input)) {
      throw new TypeError("INVALID_GATEWAY_INPUT");
    }

    return createHmac("sha256", secret)
      .update(canonicalPayload(input), "utf8")
      .digest("hex");
  }

  async function verify(input, signature) {
    try {
      if (
        !validInput(input) ||
        typeof signature !== "string" ||
        !/^[a-f0-9]{64}$/.test(signature)
      ) {
        return false;
      }

      const now = Math.floor(Date.now() / 1000);
      const timestamp = Number(input.timestamp);

      if (
        Math.abs(now - timestamp) > MAX_CLOCK_SKEW
      ) {
        return false;
      }

      const expected = Buffer.from(
        sign(input), "hex"
      );

      const supplied = Buffer.from(
        signature, "hex"
      );

      if (!timingSafeEqual(expected, supplied)) {
        return false;
      }

      const nonceKey = createHmac("sha256", secret)
        .update(DOMAIN + "\0")
        .update(input.nonce)
        .digest("hex");

      const consumed = await store.consumeOnce(
        nonceKey,
        NONCE_TTL_SECONDS
      );

      return consumed === true;
    } catch (_) {
      return false;
    }
  }

  return Object.freeze({ sign, verify });
}

module.exports = Object.freeze({
  DOMAIN,
  ROUTES,
  MAX_BODY_BYTES,
  MAX_CLOCK_SKEW,
  NONCE_TTL_SECONDS,
  createRegistrationSignedGatewayCore
});