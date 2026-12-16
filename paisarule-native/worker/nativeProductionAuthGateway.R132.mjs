import {
  createNativeRemoteLogoutTransport
} from "./nativeRemoteLogout.R129.mjs";

const REMOTE_PUBLIC = new Map([
  ["/native/v1/owner/auth/remote-logout/send", "SEND"],
  ["/native/v1/owner/auth/remote-logout/verify", "VERIFY"],
  ["/native/v1/owner/auth/session/events", "EVENTS"]
]);

function remoteJson(httpStatus, data) {
  return new Response(JSON.stringify(data), {
    status: httpStatus,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Pragma": "no-cache",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

async function readRecoveryBody(request) {

  if (
    !/^application\/json(?:;|$)/i.test(
      request.headers.get("content-type") || ""
    ) ||
    !request.body
  ) {
    throw Error("INVALID_REQUEST");
  }

  const declared = request.headers.get("content-length");

  if (
    declared !== null &&
    (
      !/^[0-9]+$/.test(declared) ||
      Number(declared) > 1024
    )
  ) {
    throw Error("BODY_LIMIT");
  }

  const reader = request.body.getReader();
  const bytes = new Uint8Array(1024);

  let length = 0;
  let timer;

  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(Error("BODY_TIMEOUT")),
      5000
    );
  });

  try {

    while (true) {

      const part = await Promise.race([
        reader.read(),
        timeout
      ]);

      if (part.done) break;

      if (length + part.value.byteLength > 1024) {
        throw Error("BODY_LIMIT");
      }

      bytes.set(part.value, length);
      length += part.value.byteLength;
    }

    return JSON.parse(
      new TextDecoder(
        "utf-8",
        { fatal: true }
      ).decode(bytes.subarray(0, length))
    );

  } finally {

    clearTimeout(timer);
    bytes.fill(0);

    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

import {
  createNativeWorkerAuth
} from "./nativeWorkerAuth.R130.mjs";

import {
  createNativeHttpRouter
} from "./nativeHttpRouter.mjs";

const HOST = "https://native-api.paisarule.com";
const API = "https://api.paisarule.com";

const PUBLIC_ROUTES = new Map([
  ["/native/v1/owner/auth/login", "POST"],
  ["/native/v1/owner/auth/session", "GET"],
  ["/native/v1/owner/auth/session/touch", "POST"],
  ["/native/v1/owner/auth/session/logout", "POST"],
  ["/native/v1/owner/auth/remote-logout/send", "POST"],
  ["/native/v1/owner/auth/remote-logout/verify", "POST"],
  ["/native/v1/owner/auth/session/events", "GET"]
]);

const UPSTREAM_ROUTES = new Map([
  ["/owner/auth/login", "POST"],
  ["/owner/auth/session", "GET"],
  ["/owner/auth/session/touch", "POST"],
  ["/owner/auth/session/logout", "POST"],
  ["/owner/auth/remote-logout/send", "POST"],
  ["/owner/auth/remote-logout/verify", "POST"],
  ["/owner/auth/session/events", "GET"]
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
  secretHex,
  remoteLogoutEnabled = false,
  remoteSecretHex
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

  const conflicts = new WeakMap();

  const remoteEnabled =
    enabled === true &&
    remoteLogoutEnabled === true &&
    /^[a-f0-9]{64}$/.test(remoteSecretHex || "") &&
    remoteSecretHex.toLowerCase() !==
      String(secretHex).toLowerCase();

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
        remoteLogoutEnabled: remoteEnabled,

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

  const remote = createNativeRemoteLogoutTransport({

    enabled: remoteEnabled,

    fetchImpl: upstreamFetch,

    authenticateIngress: async request => {

      const ingress = trustedRequests.get(request);

      return ingress
        ? {
            trustedIngress: true,
            verifiedClientIp: ingress.clientIp
          }
        : {
            trustedIngress: false
          };
    }
  });

  const routedAuth = auth
    ? Object.freeze({

        ...auth,

        async login(credentials, request) {

          const result = await auth.login(
            credentials,
            request
          );

          if (
            remoteEnabled &&
            trustedRequests.has(request) &&
            result?.status === "ALREADY_LOGGED_IN" &&
            result.recoveryAvailable === true
          ) {

            conflicts.set(request, result);
          }

          return result;
        }
      })
    : null;

  async function handleRemote(request, operation) {

    const remoteEnv = {
      PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED: "1",
      PAISARULE_REMOTE_LOGOUT_GATEWAY_SECRET_HEX:
        remoteSecretHex
    };

    let payload;
    let sessionToken;

    if (operation === "EVENTS") {

      const authorization =
        request.headers.get("authorization") || "";

      const match =
        /^Bearer ([a-f0-9]{64})$/.exec(authorization);

      if (
        !match ||
        request.body !== null ||
        request.headers.get("accept") !==
          "text/event-stream" ||
        (
          request.headers.has("content-length") &&
          request.headers.get("content-length") !== "0"
        )
      ) {
        return reply(401, "SESSION_INVALID");
      }

      sessionToken = match[1];

    } else {

      if (request.headers.has("authorization")) {
        return reply(400, "INVALID_REQUEST");
      }

      try {
        payload = await readRecoveryBody(request);
      } catch {
        return reply(400, "INVALID_REQUEST");
      }
    }

    const result = await remote.execute({

      operation,
      request,
      env: remoteEnv,
      payload,
      sessionToken
    });

    if (
      operation === "EVENTS" &&
      result.httpStatus === 200 &&
      result.stream
    ) {

      return new Response(result.stream, {

        status: 200,

        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-store, no-cache, no-transform",
          "X-Accel-Buffering": "no",
          "X-Content-Type-Options": "nosniff"
        }
      });
    }

    if (
      operation === "VERIFY" &&
      result.httpStatus === 200 &&
      result.privateReplacement
    ) {

      const issued = result.privateReplacement;

      // This is the privileged HTTPS response.
      // Native client must verify the new session,
      // establish its private vault and strip tokens
      // before sending anything to its renderer.

      return remoteJson(200, {

        success: true,
        status: "OWNER_LOGGED_IN",
        role: "OWNER",
        previousSessionRevoked: true,

        ownerId: issued.ownerId,
        businessId: issued.businessId,
        branchId: issued.branchId,
        username: issued.username,
        sessionId: issued.sessionId,
        sessionToken: issued.sessionToken,
        expiresAt: issued.expiresAt
      });
    }

    if (result.httpStatus === 200 && !result.body) {
      return reply(503, "REMOTE_LOGOUT_UNCONFIRMED");
    }

    return remoteJson(
      result.httpStatus,
      result.body
    );
  }

  const router = enabled
    ? createNativeHttpRouter({
        enabled: true,
        production: true,
        auth: routedAuth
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

      const path = new URL(request.url).pathname;

      const operation = REMOTE_PUBLIC.get(path);

      if (operation) {

        if (!remoteEnabled) {
          return reply(404, "ROUTE_NOT_FOUND");
        }

        return await handleRemote(
          request,
          operation
        );
      }

      const response = await router.handle(request);

      const conflict = conflicts.get(request);

      if (
        remoteEnabled &&
        response.status === 409 &&
        conflict
      ) {

        return remoteJson(409, conflict);
      }

      return response;

    } catch {

      return reply(
        503,
        "AUTH_SERVICE_UNAVAILABLE"
      );

    } finally {

      conflicts.delete(request);
      trustedRequests.delete(request);
    }
  }

  return Object.freeze({ handle });
}