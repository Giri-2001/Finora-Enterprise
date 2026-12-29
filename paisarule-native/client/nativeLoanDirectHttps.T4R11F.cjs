"use strict";

const https = require("node:https");

// PAISARULE EXPRESS-3C
// Reuse authenticated HTTPS transport connections.
// Authentication headers remain independent per request.

const paisaruleExpressHttpsAgent = new https.Agent({
    keepAlive: true,
    keepAliveMsecs: 1000,
    maxSockets: 4,
    maxFreeSockets: 2,
    scheduling: "lifo",
    rejectUnauthorized: true
});
const { Readable } = require("node:stream");

const BASE =
  "https://native-api.paisarule.com/native/v1/owner/storage/loans/draft/";

const COLLECTION_BASE =
  "https://native-api.paisarule.com/native/v1/owner/storage/collections/";

const collectionOperations = new Set([
  "list",
  "quote",
  "save",
  "recover"
]);

const operations = new Set([
  "commit",
  "confirmations",
  "create",
  "details",
  "document-download",
  "document-preview",
  "document-recovery",
  "document-remove",
  "document-upload",
  "get",
  "history",
  "list",
  "portfolio",
  "recover",
  "reject",
  "rejected",
  "save"
]);

async function nativeDirectLoanFetch(input, init) {
  const target = new URL(input);

  const operation = target.href.startsWith(BASE)
    ? target.href.slice(BASE.length)
    : "";

    const collectionName = target.href.startsWith(COLLECTION_BASE)
    ? target.href.slice(COLLECTION_BASE.length)
    : "";

  const allowedLoan =
    operations.has(operation) &&
    target.href === BASE + operation;

  const allowedCollection =
    collectionOperations.has(collectionName) &&
    target.href === COLLECTION_BASE + collectionName;

  const allowedNotification =
    target.href === "https://native-api.paisarule.com/native/v1/owner/notifications/customer";

  if ((!allowedLoan && !allowedCollection && !allowedNotification) ||

      init?.method !== "POST" ||
      init.redirect !== "manual" ||
      init.credentials !== "omit" ||
      !init.signal) {
    throw Error("INVALID_NATIVE_LOAN_REQUEST");
  }

  if (init.signal.aborted) {
    throw Error("NATIVE_LOAN_ABORTED");
  }

  const headers = new Headers(init.headers);

  const allowed = new Set([
    "content-type",
    "authorization",
    "x-paisarule-session-binding"
  ]);

  for (const name of headers.keys()) {
    if (!allowed.has(name)) {
      throw Error("INVALID_NATIVE_LOAN_HEADER");
    }
  }

  if (headers.get("content-type") !== "application/json" ||
      !/^Bearer [a-f0-9]{64}$/.test(
        headers.get("authorization") || ""
      ) ||
      !/^[a-f0-9]{64}$/.test(
        headers.get("x-paisarule-session-binding") || ""
      )) {
    throw Error("INVALID_NATIVE_LOAN_AUTHORITY");
  }

  let body;

  if (typeof init.body === "string") {
    body = Buffer.from(init.body, "utf8");
  } else if (init.body instanceof Uint8Array) {
    body = Buffer.from(init.body);
  } else {
    throw Error("INVALID_NATIVE_LOAN_BODY");
  }

    if (allowedNotification && (body.length < 1 || body.length > 8192)) {
    throw Error("NOTIFICATION_REQUEST_LIMIT");
  }

    if (allowedCollection && body.length > 32768) {
    throw Error("COLLECTION_REQUEST_TOO_LARGE");
  }

  return new Promise((resolve, reject) => {
    const request = https.request(
      target,
      {
        method: "POST",
        agent: paisaruleExpressHttpsAgent,
        signal: init.signal,
        rejectUnauthorized: true,
        maxHeaderSize: 16384,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": body.length,
          "Authorization": headers.get("authorization"),
          "X-Paisarule-Session-Binding":
            headers.get("x-paisarule-session-binding"),
          "Accept": "application/json",
          "Accept-Encoding": "identity",
          "Cache-Control": "no-store"
        }
      },
      response => {
        try {
          const encoding =
            response.headers["content-encoding"];

          if (encoding &&
              String(encoding).toLowerCase() !== "identity") {
            throw Error("UNEXPECTED_RESPONSE_ENCODING");
          }

          const outHeaders = new Headers();

          for (const [name, value] of
               Object.entries(response.headers)) {
            if (Array.isArray(value)) {
              for (const item of value) {
                outHeaders.append(name, item);
              }
            } else if (value !== undefined) {
              outHeaders.set(name, String(value));
            }
          }

          resolve({
            status: response.statusCode,
            statusText: response.statusMessage || "",
            url: target.href,
            redirected: false,
            ok: response.statusCode >= 200 &&
                response.statusCode < 300,
            headers: outHeaders,
            body: Readable.toWeb(response)
          });

        } catch (error) {
          response.destroy();
          reject(error);
        }
      }
    );

    request.once("error", reject);

    request.end(body);
  });
}

module.exports = Object.freeze({
  nativeDirectLoanFetch
});