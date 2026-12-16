import {
  createProductionAuthGateway
} from "./nativeProductionAuthGateway.R132.mjs";

const HOST =
  "https://native-api.paisarule.com";

const ROUTES = new Map([
  ["/native/v1/owner/auth/login", "POST"],
  ["/native/v1/owner/auth/session", "GET"],
  ["/native/v1/owner/auth/session/touch", "POST"],
  ["/native/v1/owner/auth/session/logout", "POST"],
  ["/native/v1/owner/auth/remote-logout/send", "POST"],
  ["/native/v1/owner/auth/remote-logout/verify", "POST"],
  ["/native/v1/owner/auth/session/events", "GET"]
]);

function reply(httpStatus, data) {

  return new Response(
    JSON.stringify(data),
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

function failure(httpStatus, status) {

  return reply(httpStatus, {
    success: false,
    status
  });
}

export default Object.freeze({

  async fetch(request, env = {}) {

    try {

      const url = new URL(request.url);

      if (
        url.origin !== HOST ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      ) {
        return failure(404, "ROUTE_NOT_FOUND");
      }

      const health =
        url.pathname === "/native/v1/health";

      if (
        !health &&
        !ROUTES.has(url.pathname)
      ) {
        return failure(404, "ROUTE_NOT_FOUND");
      }

      const expectedMethod =
        health
          ? "GET"
          : ROUTES.get(url.pathname);

      if (request.method !== expectedMethod) {
        return failure(405, "METHOD_NOT_ALLOWED");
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
          return failure(403, "INGRESS_DENIED");
        }
      }

      const enabled =
        env.PAISARULE_NATIVE_ENABLED === "1";

      const signingSecret =
        env.PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX;

      const configured =
        enabled &&
        typeof signingSecret === "string" &&
        /^[a-f0-9]{64}$/i.test(signingSecret);

      // Health reports configuration only.
      // It never claims that Railway authentication
      // or the PostgreSQL database was verified.

      if (health) {

        return reply(
          configured ? 200 : 503,
          {
            success: configured,

            status: configured
              ? "NATIVE_AUTH_CONFIGURED"
              : "NATIVE_AUTH_DISABLED",

            brand: "PAISARULE",
            service: "paisarule-native-gateway",

            authenticationConfigured: configured,

            upstreamVerified: false
          }
        );
      }

      if (!configured) {
        return failure(
          503,
          "NATIVE_AUTH_DISABLED"
        );
      }

      const gateway =
        createProductionAuthGateway({
          enabled: true,
          secretHex: signingSecret,

          remoteLogoutEnabled:
            env.PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED === "1",

          remoteSecretHex:
            env.PAISARULE_REMOTE_LOGOUT_GATEWAY_SECRET_HEX
        });

      // Preserve the original Cloudflare Request.
      // Do not replace or fabricate edge metadata.

      return await gateway.handle(request);

    } catch {

      return failure(
        503,
        "NATIVE_AUTH_UNAVAILABLE"
      );
    }
  }
});