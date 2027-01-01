"use strict";

const {
  listSubscribers,
  updateSubscriber,
  validateUpdate
} = require("./paisaruleSubscriberAccessRepository.T2.cjs");

const PATH = "/registration/admin/subscribers";

const HOST = "durgiri-admin.paisarule.com";

const ORIGIN = "https://" + HOST;

function reply(res, status, data) {

  res.writeHead(status, {
    "Content-Type":
      "application/json; charset=utf-8",

    "Cache-Control": "no-store",

    "X-Content-Type-Options": "nosniff"
  });

  res.end(JSON.stringify(data));

  return true;
}

function failure(res, status, error) {

  return reply(res, status, {
    success: false,
    error
  });
}

function authorized(principal) {

  return (
    principal?.authenticated === true &&
    principal.role === "PAISARULE_ADMIN" &&
    principal.canReviewRegistrations === true &&
    principal.reviewerId === "paisarule-master-admin"
  );
}

async function readBody(req) {

  const chunks = [];

  let bytes = 0;

  for await (const chunk of req) {

    const buffer = Buffer.isBuffer(chunk)
      ? chunk
      : Buffer.from(chunk);

    bytes += buffer.length;

    if (bytes > 2048) {
      throw Error("BODY_TOO_LARGE");
    }

    chunks.push(buffer);
  }

  return JSON.parse(
    Buffer.concat(chunks).toString("utf8")
  );
}

function createSubscriberAdminRoute({
  enabled,
  pool,
  registrationAuth
} = {}) {

  if (
    enabled === true &&
    (
      typeof pool?.connect !== "function" ||
      typeof registrationAuth?.authenticateRead !== "function" ||
      typeof registrationAuth?.authenticateWrite !== "function"
    )
  ) {
    throw Error("SUBSCRIBER_ADMIN_AUTH_REQUIRED");
  }

  return async function handle(req, res) {

    if (req?.url !== PATH) {
      return false;
    }

    if (enabled !== true) {
      return failure(res,503,"SUBSCRIBERS_DISABLED");
    }

    const method = req.method;

    if (method !== "GET" && method !== "POST") {
      return failure(res,405,"METHOD_NOT_ALLOWED");
    }

    const h = req.headers || {};

    if (
      h.host !== HOST ||

      (
        method === "POST"
          ? h.origin !== ORIGIN
          : h.origin !== undefined &&
            h.origin !== ORIGIN
      ) ||

      (
        h["sec-fetch-site"] !== undefined &&
        h["sec-fetch-site"] !== "same-origin" &&
        !(
          method === "GET" &&
          h["sec-fetch-site"] === "none"
        )
      )
    ) {
      return failure(res,403,"ADMIN_ORIGIN_NOT_ALLOWED");
    }

    let principal;

    try {

      principal = method === "POST"

        ? await registrationAuth.authenticateWrite(req)

        : await registrationAuth.authenticateRead(req);

    } catch {

      principal = null;
    }

    if (!authorized(principal)) {
      return failure(res,403,"ADMIN_ACCESS_DENIED");
    }

    if (method === "GET") {

      try {

        const subscribers = await listSubscribers(pool);

        return reply(res,200,{
          success: true,
          subscribers
        });

      } catch {

        return failure(
          res,503,"SUBSCRIBER_READ_UNAVAILABLE"
        );
      }
    }

    if (
      !/^application\/json(?:\s*;\s*charset=utf-8)?$/i
        .test(h["content-type"] || "")
    ) {
      return failure(res,415,"JSON_CONTENT_TYPE_REQUIRED");
    }

    let input;

    try {

      input = validateUpdate(await readBody(req));

    } catch {

      return failure(res,400,"INVALID_SUBSCRIBER_UPDATE");
    }

    try {

      const subscriber = await updateSubscriber(pool,input);

      return reply(res,200,{
        success: true,
        subscriber
      });

    } catch (error) {

      if (error?.message === "SUBSCRIBER_REVISION_CONFLICT") {
        return failure(res,409,error.message);
      }

      if (error?.message === "SUBSCRIBER_NOT_FOUND") {
        return failure(res,404,error.message);
      }

      return failure(
        res,503,"SUBSCRIBER_SAVE_UNCONFIRMED"
      );
    }
  };
}

module.exports = Object.freeze({
  createSubscriberAdminRoute
});