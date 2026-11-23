"use strict";

const {
  validateRegistrationIntentInput,
  validateRegistrationIntentTransport
} = require("./registrationIntentHttpContract");

const {
  createRegistrationIntentAtomic
} = require("./registrationIntentCreationAtomic");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const TOKEN = /^[a-f0-9]{64}$/;

function response(statusCode, data) {
  return Object.freeze({
    statusCode,
    body: Object.freeze(data)
  });
}

/*
 * Internal HTTP adapter, NOT an exposed route.
 *
 * trustedIp MUST come from a separately verified
 * server ingress, never client JSON or an unverified
 * X-Forwarded-For header.
 *
 * reserveRateLimit MUST enforce durable, atomic,
 * server-authoritative limits for BOTH Gmail and IP.
 *
 * A missing or failed limiter fails closed.
 *
 * The bearer token is returned only on successful
 * creation, for delivery over a future secure HTTPS
 * endpoint. Never log or cache this response.
 */

function createRegistrationIntentAdapter(options) {
  if (!options ||
      !options.pool ||
      typeof options.pool.connect !== "function") {
    throw new TypeError("PG_POOL_REQUIRED");
  }

  if (typeof options.tokenSecret !== "string" ||
      Buffer.byteLength(options.tokenSecret, "utf8") < 32) {
    throw new TypeError("STRONG_TOKEN_SECRET_REQUIRED");
  }

  if (typeof options.reserveRateLimit !== "function") {
    throw new TypeError("RATE_LIMIT_PROVIDER_REQUIRED");
  }

  const createAtomic =
    options.createAtomic === undefined
      ? createRegistrationIntentAtomic
      : options.createAtomic;

  if (typeof createAtomic !== "function") {
    throw new TypeError("ATOMIC_INTENT_CREATOR_REQUIRED");
  }

  const pool = options.pool;
  const tokenSecret = options.tokenSecret;
  const reserveRateLimit = options.reserveRateLimit;

  async function submit(request) {
    const transport =
      validateRegistrationIntentTransport(request);

    if (!transport.ok) {
      return response(400, {
        success: false,
        error: transport.error
      });
    }

    const checked =
      validateRegistrationIntentInput(request.body);

    if (!checked.ok) {
      return response(400, {
        success: false,
        error: checked.error
      });
    }

    // This property can only be trusted if the HTTP
    // ingress obtains it from verified peer metadata.
    const trustedIp = request.trustedIp;

    if (typeof trustedIp !== "string" ||
        trustedIp.length < 3 ||
        trustedIp.length > 45 ||
        /[\s,]/.test(trustedIp)) {
      return response(400, {
        success: false,
        error: "INVALID_TRUSTED_IP"
      });
    }

    // No PostgreSQL intent INSERT is allowed until
    // both Gmail and IP rate-limit reservation succeeds.
    try {
      const permission = await reserveRateLimit({
        email: checked.value.email,
        trustedIp
      });

      if (!permission ||
          permission.status !== "ALLOWED") {
        return response(429, {
          success: false,
          error: "REGISTRATION_RATE_LIMITED"
        });
      }
    } catch (_) {
      return response(503, {
        success: false,
        error: "RATE_LIMIT_SERVICE_UNAVAILABLE"
      });
    }

    let client;

    try {
      client = await pool.connect();

      if (!client ||
          typeof client.query !== "function" ||
          typeof client.release !== "function") {
        throw new Error("INVALID_PG_CLIENT");
      }

      const result = await createAtomic({
        client,
        email: checked.value.email,
        tokenSecret
      });

      if (result &&
          result.status === "CREATED" &&
          UUID.test(result.registrationIntentId || "") &&
          result.email === checked.value.email &&
          TOKEN.test(result.bearerToken || "") &&
          result.expiresInSeconds === 900) {
        return response(201, {
          success: true,
          status: "CREATED",
          registrationIntentId: result.registrationIntentId,
          email: result.email,
          bearerToken: result.bearerToken,
          expiresInSeconds: 900
        });
      }

      if (result && result.status === "INVALID_GMAIL") {
        return response(400, {
          success: false,
          error: "INVALID_GMAIL"
        });
      }

      return response(503, {
        success: false,
        error: "REGISTRATION_INTENT_UNAVAILABLE"
      });
    } catch (_) {
      return response(503, {
        success: false,
        error: "REGISTRATION_INTENT_UNAVAILABLE"
      });
    } finally {
      if (client && typeof client.release === "function") {
        try {
          client.release();
        } catch (_) {
          // Never expose client or credential details.
        }
      }
    }
  }

  return Object.freeze({ submit });
}

module.exports = Object.freeze({
  createRegistrationIntentAdapter
});