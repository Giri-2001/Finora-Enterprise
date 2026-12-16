import {
  createNativeWorkerAuth
} from "./nativeWorkerAuth.mjs";

import {
  createNativeHttpRouter
} from "./nativeHttpRouter.mjs";

const HOST = "https://native-api.paisarule.com";
const API = "https://api.paisarule.com";

const PUBLIC_ROUTES = new Map([
  ["/native/v1/owner/auth/login", "POST"],
  ["/native/v1/owner/auth/session", "GET"],
  ["/native/v1/owner/auth/session/touch", "POST"],
  ["/native/v1/owner/auth/session/logout", "POST"]
]);

const UPSTREAM_ROUTES = new Map([
  ["/owner/auth/login", "POST"],
  ["/owner/auth/session", "GET"],
  ["/owner/auth/session/touch", "POST"],
  ["/owner/auth/session/logout", "POST"]
]);

function reply(httpStatus, status) {

  return new Response(
    JSON.stringify({
      success: false,
      status
    }),
    {
      status: httpStatus,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"
      }
    }
  );
}

function validIp(value) {

  if (
    typeof value !== "string" ||
    value.length > 45 ||
    value.includes(",") ||
    value.trim() !== value
  ) {
    return false;
  }

  if (value.includes(":")) {

    if (!/^[0-9a-f:.]+$/i.test(value)) {
      return false;
    }

    try {
      new URL("http://[" + value + "]/");
      return true;
    } catch {
      return false;
    }
  }

  const parts = value.split(".");

  return (
    parts.length === 4 &&
    parts.every(part =>
      /^(0|[1-9][0-9]{0,2})$/.test(part) &&
      Number(part) <= 255
    )
  );
}

export function inspectProductionAuthRequest(request) {

  try {

    if (!(request instanceof Request)) {
      return Object.freeze({
        allowed: false,
        httpStatus: 400,
        status: "INVALID_REQUEST"
      });
    }

    const url = new URL(request.url);

    if (
      url.origin !== HOST ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !PUBLIC_ROUTES.has(url.pathname)
    ) {
      return Object.freeze({
        allowed: false,
        httpStatus: 404,
        status: "ROUTE_NOT_FOUND"
      });
    }

    if (
      request.method !==
        PUBLIC_ROUTES.get(url.pathname)
    ) {
      return Object.freeze({
        allowed: false,
        httpStatus: 405,
        status: "METHOD_NOT_ALLOWED"
      });
    }

    for (const name of [
      "cookie",
      "origin",
      "referer",
      "sec-fetch-site",
      "cf-worker",
      "content-encoding",
      "transfer-encoding"
    ]) {

      if (request.headers.has(name)) {
        return Object.freeze({
          allowed: false,
          httpStatus: 403,
          status: "INGRESS_DENIED"
        });
      }
    }

    // Worker runtime metadata is required in addition
    // to the Cloudflare-provided client IP.
    //
    // Actual edge behavior must be verified before
    // this module is connected to a public route.

    if (
      !request.cf ||
      typeof request.cf.colo !== "string" ||
      !/^[A-Z]{3}$/.test(request.cf.colo)
    ) {
      return Object.freeze({
        allowed: false,
        httpStatus: 403,
        status: "UNVERIFIED_INGRESS"
      });
    }

    const clientIp =
      request.headers.get("CF-Connecting-IP");

    if (!validIp(clientIp)) {
      return Object.freeze({
        allowed: false,
        httpStatus: 403,
        status: "UNVERIFIED_INGRESS"
      });
    }

    return Object.freeze({
      allowed: true,
      clientIp
    });

  } catch {

    return Object.freeze({
      allowed: false,
      httpStatus: 400,
      status: "INVALID_REQUEST"
    });
  }
}

export function createProductionAuthGateway({
  enabled = false,
  secretHex
} = {}) {

  if (typeof enabled !== "boolean") {
    throw Error("INVALID_PRODUCTION_MODE");
  }

  if (
    enabled &&
    !/^[a-f0-9]{64}$/i.test(secretHex || "")
  ) {
    throw Error("SERVER_SIGNING_SECRET_REQUIRED");
  }

  const trustedRequests = new WeakMap();

  const upstreamFetch = async (
    input,
    options = {}
  ) => {

    const url = new URL(input);

    if (
      url.origin !== API ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !UPSTREAM_ROUTES.has(url.pathname) ||
      UPSTREAM_ROUTES.get(url.pathname) !==
        options.method
    ) {
      throw Error("UPSTREAM_ROUTE_DENIED");
    }

    return globalThis.fetch(url.href, {
      ...options,
      redirect: "manual"
    });
  };

  const auth = enabled
    ? createNativeWorkerAuth({
        enabled: true,
        secretHex,
        upstreamFetch,

        resolveTrustedIngress: async request => {

          const ingress =
            trustedRequests.get(request);

          if (!ingress) {
            return { verified: false };
          }

          return {
            verified: true,
            clientIp: ingress.clientIp
          };
        }
      })
    : null;

  const router = enabled
    ? createNativeHttpRouter({
        enabled: true,
        production: true,
        auth
      })
    : null;

  async function handle(request) {

    if (!enabled || !router) {
      return reply(
        503,
        "NATIVE_AUTH_DISABLED"
      );
    }

    const ingress =
      inspectProductionAuthRequest(request);

    if (!ingress.allowed) {
      return reply(
        ingress.httpStatus,
        ingress.status
      );
    }

    trustedRequests.set(request, ingress);

    try {

      return await router.handle(request);

    } catch {

      return reply(
        503,
        "AUTH_SERVICE_UNAVAILABLE"
      );

    } finally {

      trustedRequests.delete(request);
    }
  }

  return Object.freeze({ handle });
}