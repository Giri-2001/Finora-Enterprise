"use strict";

// PAISARULE D521-R32
// Server-side Worker signing module only.
// Never import into EXE, APK or browser bundles.
// This module does not independently establish
// Cloudflare ingress trust or deploy routes.

const DOMAIN =
  "PAISARULE_OWNER_AUTH_GATEWAY_V1";

const HOST = "api.paisarule.com";

const ORIGIN = "https://paisarule.com";

const ROUTES = Object.freeze([

  "/owner/auth/login",
  "/owner/auth/recovery/request",
  "/owner/auth/recovery/verify",
  "/owner/auth/recovery/reset",

  "/registration/owner/setup-password"

]);

const encoder = new TextEncoder();

function hex(value) {

  return Array.from(
    new Uint8Array(value),
    byte=>byte.toString(16).padStart(2,"0")
  ).join("");
}

function fromHex(value) {

  if (
    typeof value!=="string" ||
    !/^[a-fA-F0-9]{64}$/.test(value)
  ) {
    throw Error("OWNER_GATEWAY_SECRET_REQUIRED");
  }

  return Uint8Array.from(
    value.match(/.{2}/g),
    part=>parseInt(part,16)
  );
}

function validIpShape(ip) {

  if (
    typeof ip!=="string" ||
    ip.length>45 ||
    ip!==ip.trim() ||
    ip.length===0
  ) {
    return false;
  }

  if (ip.includes(":")) {

    if (!/^[a-fA-F0-9:.]+$/.test(ip)) {
      return false;
    }

    try {

      new URL("https://["+ip+"]/");

      return true;

    } catch {

      return false;
    }
  }

  const parts=ip.split(".");

  return parts.length===4 &&
    parts.every(
      part=>
        /^(0|[1-9][0-9]{0,2})$/.test(part) &&
        Number(part)<=255
    );
}

async function sha256(value) {

  return hex(
    await crypto.subtle.digest(
      "SHA-256",
      value
    )
  );
}

export async function createOwnerAuthCloudflareSigner({
  secretHex
}={}) {

  const rawKey=fromHex(secretHex);

  let key;

  try {

    key=await crypto.subtle.importKey(

      "raw",

      rawKey,

      {
        name:"HMAC",
        hash:"SHA-256"
      },

      false,

      ["sign"]
    );

  } finally {

    rawKey.fill(0);
  }

  async function sign({

    path,

    verifiedClientIp,

    body

  }={}) {

    // verifiedClientIp must be supplied by
    // the trusted Cloudflare ingress adapter.
    // Never obtain it from JSON or an arbitrary
    // client-controlled forwarding header.

    if (

      !ROUTES.includes(path) ||

      !validIpShape(verifiedClientIp) ||

      !(body instanceof Uint8Array) ||

      body.byteLength===0 ||

      body.byteLength>1024

    ) {
      throw Error("INVALID_OWNER_SIGNING_INPUT");
    }

    const bytes=new Uint8Array(body);

    // This is the Worker server clock.
    // PostgreSQL independently verifies freshness.
    // Caller/device timestamps are not accepted.

    const timestamp=String(
      Math.floor(Date.now()/1000)
    );

    if (!/^[0-9]{10}$/.test(timestamp)) {
      throw Error("INVALID_WORKER_CLOCK");
    }

    const nonce=hex(
      crypto.getRandomValues(
        new Uint8Array(16)
      )
    );

    const payload=JSON.stringify([

      DOMAIN,

      "POST",

      path,

      HOST,

      ORIGIN,

      "application/json",

      verifiedClientIp,

      timestamp,

      nonce,

      await sha256(bytes),

      await sha256(encoder.encode(""))

    ]);

    const signature=hex(

      await crypto.subtle.sign(

        "HMAC",

        key,

        encoder.encode(payload)

      )
    );

    // Construct new headers, not a copy of
    // arbitrary client-supplied headers.

    const headers=Object.freeze({

      "content-type":"application/json",

      origin:ORIGIN,

      "x-paisarule-owner-auth-ip":
        verifiedClientIp,

      "x-paisarule-owner-auth-time":
        timestamp,

      "x-paisarule-owner-auth-nonce":
        nonce,

      "x-paisarule-owner-auth-signature":
        signature

    });

    return Object.freeze({

      method:"POST",

      path,

      headers,

      body:bytes

    });
  }

  return Object.freeze({sign});
}