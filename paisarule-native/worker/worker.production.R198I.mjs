import current from "./worker.production.R196E.mjs";
import remote from "./worker.production.R132.mjs";

// PAISARULE R198I - local release candidate.
// Preserve the current production path when disabled.

const HOST = "https://native-api.paisarule.com";

const REMOTE_ROUTES = new Map([
  ["/native/v1/owner/auth/remote-logout/send", "POST"],
  ["/native/v1/owner/auth/remote-logout/verify", "POST"],
  ["/native/v1/owner/auth/session/events", "GET"]
]);

function failure(httpStatus, status) {
  return new Response(
    JSON.stringify({
      success: false,
      status
    }),
    {
      status: httpStatus,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
      }
    }
  );
}

export default Object.freeze({
  async fetch(request, env = {}, ctx) {
    try {
      const url = new URL(request.url);

      if (
        url.origin !== HOST ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      ) {
        return current.fetch(request, env, ctx);
      }

      const enabled =
        env.PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED === "1";

      const method = REMOTE_ROUTES.get(url.pathname);

      if (method) {
        if (request.method !== method) {
          return failure(405, "METHOD_NOT_ALLOWED");
        }

        if (!enabled) {
          return failure(503, "REMOTE_LOGOUT_DISABLED");
        }

        return remote.fetch(request, env, ctx);
      }

      if (
        enabled &&
        url.pathname === "/native/v1/owner/auth/login"
      ) {
        return remote.fetch(request, env, ctx);
      }

      return current.fetch(request, env, ctx);
    } catch {
      return failure(503, "SERVICE_UNAVAILABLE");
    }
  }
});