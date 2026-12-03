"use strict";

const {Readable} = require("node:stream");
const {isIP} = require("node:net");

const {
  HOST,
  ORIGIN,
  ROUTES,
  MAX_BODY_BYTES,
  createOwnerAuthSignedGatewayCore
} = require("./ownerAuthSignedGatewayCore.D521.js");

const HEADERS = Object.freeze({
  ip:"x-paisarule-owner-auth-ip",
  timestamp:"x-paisarule-owner-auth-time",
  nonce:"x-paisarule-owner-auth-nonce",
  signature:"x-paisarule-owner-auth-signature"
});

function headerMap(req) {

  const raw = req.rawHeaders;

  if (
    !Array.isArray(raw) ||
    raw.length%2!==0 ||
    raw.length>200
  ) {
    throw Error("INVALID_RAW_HEADERS");
  }

  const map = Object.create(null);

  for (let i=0;i<raw.length;i+=2) {

    const name = raw[i];
    const value = raw[i+1];

    if (
      typeof name!=="string" ||
      typeof value!=="string" ||
      /[\r\n\u0000]/.test(value)
    ) {
      throw Error("INVALID_HEADER");
    }

    const lower = name.toLowerCase();

    if (
      Object.prototype.hasOwnProperty.call(
        map,lower
      )
    ) {
      throw Error("DUPLICATE_HEADER");
    }

    map[lower] = value;
  }

  return map;
}

async function readBody(req,length) {

  if (
    req.destroyed ||
    req.readableEnded ||
    req.aborted
  ) {
    throw Error("REQUEST_UNAVAILABLE");
  }

  const chunks = [];

  let bytes = 0;

  // Outer HTTP server must enforce a bounded
  // absolute request/body receive deadline.
  // Never deploy without that server control.

  for await (const chunk of req) {

    if (!Buffer.isBuffer(chunk)) {
      throw Error("RAW_BUFFER_REQUIRED");
    }

    bytes += chunk.length;

    if (bytes>MAX_BODY_BYTES) {
      throw Error("BODY_TOO_LARGE");
    }

    chunks.push(chunk);
  }

  if (
    req.aborted ||
    bytes===0 ||
    (
      length!==undefined &&
      bytes!==length
    )
  ) {
    throw Error("INVALID_BODY_LENGTH");
  }

  return Buffer.concat(chunks,bytes);
}

function createOwnerAuthSignedGatewayHttp({
  secret,
  nonceAdmission
} = {}) {

  const core =
    createOwnerAuthSignedGatewayCore({
      secret,
      nonceAdmission
    });

  // Only requests constructed after successful
  // signature and nonce verification are trusted.

  const verifiedRequests = new WeakMap();

  function verifiedIp(req) {

    const ip = verifiedRequests.get(req);

    if (typeof ip!=="string") {
      throw Error("VERIFIED_OWNER_GATEWAY_REQUIRED");
    }

    return ip;
  }

  async function authenticate(req) {

    try {

      if (
        !req ||
        req.method!=="POST" ||
        !ROUTES.includes(req.url)
      ) {
        return null;
      }

      const headers = headerMap(req);

      if (
        headers.host!==HOST ||
        headers.origin!==ORIGIN ||
        headers["content-type"]!=="application/json" ||
        headers.authorization!==undefined ||
        headers["content-encoding"]!==undefined
      ) {
        return null;
      }

      const ip = headers[HEADERS.ip];

      const timestamp =
        headers[HEADERS.timestamp];

      const nonce =
        headers[HEADERS.nonce];

      const signature =
        headers[HEADERS.signature];

      if (
        typeof ip!=="string" ||
        ip.length>45 ||
        ip!==ip.trim() ||
        isIP(ip)===0 ||
        typeof timestamp!=="string" ||
        !/^[0-9]{10}$/.test(timestamp) ||
        typeof nonce!=="string" ||
        !/^[a-f0-9]{32}$/.test(nonce) ||
        typeof signature!=="string" ||
        !/^[a-f0-9]{64}$/.test(signature)
      ) {
        return null;
      }

      const rawLength =
        headers["content-length"];

      const transfer =
        headers["transfer-encoding"];

      let length;

      if (rawLength!==undefined) {

        if (
          !/^[1-9][0-9]{0,3}$/.test(rawLength) ||
          transfer!==undefined
        ) {
          return null;
        }

        length = Number(rawLength);

        if (length>MAX_BODY_BYTES) {
          return null;
        }
      }

      if (
        transfer!==undefined &&
        transfer!=="chunked"
      ) {
        return null;
      }

      const method = req.method;
      const requestPath = req.url;

      const body =
        await readBody(req,length);

      const verified =
        await core.verify({

          method,

          path:requestPath,

          host:HOST,

          origin:ORIGIN,

          contentType:"application/json",

          ip,
          timestamp,
          nonce,
          body,

          authorization:""

        },signature);

      if (!verified) {
        return null;
      }

      const replay = Readable.from(
        [Buffer.from(verified.body)],
        {objectMode:false}
      );

      // Rebuild trusted headers instead of
      // forwarding arbitrary incoming headers.

      replay.headers = Object.freeze({

        host:HOST,

        origin:ORIGIN,

        "content-type":"application/json",

        "content-length":
          String(verified.body.length)
      });

      replay.rawHeaders =
        Object.entries(replay.headers)
          .flatMap(([name,value])=>[
            name,value
          ]);

      Object.defineProperties(replay,{

        method:{
          value:verified.method,
          writable:false
        },

        url:{
          value:verified.path,
          writable:false
        }
      });

      verifiedRequests.set(
        replay,
        verified.verifiedIp
      );

      return replay;

    } catch {

      return null;
    }
  }

  return Object.freeze({
    authenticate,
    verifiedIp
  });
}

module.exports = Object.freeze({
  HEADERS,
  createOwnerAuthSignedGatewayHttp
});