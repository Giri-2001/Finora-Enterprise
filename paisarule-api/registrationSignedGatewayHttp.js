"use strict";

const { Readable } = require("node:stream");

const {
  ROUTES,
  MAX_BODY_BYTES,
  createRegistrationSignedGatewayCore
} = require("./registrationSignedGatewayCore");

const {
  createUsernameNoncePgRepository
} = require("./registrationUsernameNoncePgRepository");

const HEADERS = Object.freeze({
  ip: "x-paisarule-registration-ip",
  timestamp: "x-paisarule-registration-time",
  nonce: "x-paisarule-registration-nonce",
  signature: "x-paisarule-registration-signature"
});

function singleHeader(req, name, optional = false) {
  if (
    !Array.isArray(req.rawHeaders) ||
    req.rawHeaders.length % 2 !== 0
  ) {
    throw new Error("INVALID_RAW_HEADERS");
  }

  const values = [];

  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    if (
      typeof req.rawHeaders[i] === "string" &&
      req.rawHeaders[i].toLowerCase() === name
    ) {
      values.push(req.rawHeaders[i + 1]);
    }
  }

  if (values.length === 0 && optional) {
    return "";
  }

  if (
    values.length !== 1 ||
    typeof values[0] !== "string" ||
    values[0] !== values[0].trim()
  ) {
    throw new Error("INVALID_HEADER");
  }

  return values[0];
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    let settled = false;

    const timer = setTimeout(() => {
      fail(new Error("BODY_TIMEOUT"));
    }, 10000);

    function cleanup() {
      clearTimeout(timer);
      req.removeListener("data", onData);
      req.removeListener("end", onEnd);
      req.removeListener("error", fail);
      req.removeListener("aborted", onAborted);
    }

    function fail(error) {
      if (settled) return;
      settled = true;
      cleanup();
      req.pause();
      reject(error);
    }

    function onAborted() {
      fail(new Error("REQUEST_ABORTED"));
    }

    function onData(chunk) {
      if (!Buffer.isBuffer(chunk)) {
        fail(new Error("RAW_BUFFER_REQUIRED"));
        return;
      }

      bytes += chunk.length;

      if (bytes > MAX_BODY_BYTES) {
        fail(new Error("BODY_TOO_LARGE"));
        return;
      }

      chunks.push(chunk);
    }

    function onEnd() {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(Buffer.concat(chunks, bytes));
    }

    if (req.destroyed || req.readableEnded) {
      fail(new Error("REQUEST_ALREADY_CONSUMED"));
      return;
    }

    req.on("error", fail);
    req.on("aborted", onAborted);
    req.on("end", onEnd);
    req.on("data", onData);
  });
}

function replayRequest(req, body, verifiedIp) {
  const replay = Readable.from(
    [body],
    { objectMode: false }
  );

  const headers = { ...req.headers };

  for (const name of Object.keys(headers)) {
    if (
      name.startsWith("x-paisarule-registration-") ||
      name.startsWith("x-paisarule-ingress-") ||
      name.startsWith("x-forwarded-") ||
      name === "forwarded" ||
      name === "cf-connecting-ip" ||
      name === "transfer-encoding"
    ) {
      delete headers[name];
    }
  }

  headers["content-length"] = String(body.length);

  replay.method = req.method;
  replay.url = req.url;
  replay.headers = Object.freeze(headers);

  replay.rawHeaders = Object.entries(headers)
    .flatMap(([name, value]) => [name, String(value)]);

  replay.socket = req.socket;
  replay.httpVersion = req.httpVersion;

  // Use only this authenticated assertion for
  // registration client-IP integration.
  Object.defineProperty(replay, "verifiedRegistrationIp", {
    value: verifiedIp,
    writable: false,
    configurable: false,
    enumerable: false
  });

  return replay;
}

function createRegistrationSignedGatewayHttp(options = {}) {
  const nonceStore = options.nonceStore ||
    createUsernameNoncePgRepository({
      pool: options.pool
    });

  const core = createRegistrationSignedGatewayCore({
    secret: options.secret,
    nonceStore
  });

  async function authenticate(req) {
    try {
      if (
        !req ||
        req.method !== "POST" ||
        !ROUTES.includes(req.url)
      ) {
        return null;
      }

      const host = singleHeader(req, "host");
      const origin = singleHeader(req, "origin");

      if (
        host !== "api.paisarule.com" ||
        origin !== "https://paisarule.com"
      ) {
        return null;
      }

      const contentType =
        singleHeader(req, "content-type");

      if (
        !/^application\/json(?:\s*;\s*charset=utf-8)?$/i
          .test(contentType)
      ) {
        return null;
      }

      if (
        singleHeader(req, "content-encoding", true) !== ""
      ) {
        return null;
      }

      const authorization =
        singleHeader(req, "authorization", true);

      const ip = singleHeader(req, HEADERS.ip);
      const timestamp =
        singleHeader(req, HEADERS.timestamp);
      const nonce = singleHeader(req, HEADERS.nonce);
      const signature =
        singleHeader(req, HEADERS.signature);

      if (
        !/^[0-9]{10}$/.test(timestamp) ||
        !/^[a-f0-9]{32}$/.test(nonce) ||
        !/^[a-f0-9]{64}$/.test(signature)
      ) {
        return null;
      }

      const length =
        singleHeader(req, "content-length", true);

      const transferEncoding =
        singleHeader(req, "transfer-encoding", true);

      if (
        length !== "" &&
        (
          !/^[0-9]+$/.test(length) ||
          Number(length) > MAX_BODY_BYTES ||
          Number(length) === 0
        )
      ) {
        return null;
      }

      if (
        transferEncoding !== "" &&
        (
          length !== "" ||
          transferEncoding.toLowerCase() !== "chunked"
        )
      ) {
        return null;
      }

      const body = await readBody(req);

      if (
        length !== "" &&
        Number(length) !== body.length
      ) {
        return null;
      }

      const verified = await core.verify({
        method: req.method,
        path: req.url,
        ip,
        timestamp,
        nonce,
        body,
        authorization
      }, signature);

      if (verified !== true) {
        return null;
      }

      return replayRequest(req, body, ip);
    } catch (_) {
      return null;
    }
  }

  return Object.freeze({ authenticate });
}

module.exports = Object.freeze({
  HEADERS,
  createRegistrationSignedGatewayHttp
});