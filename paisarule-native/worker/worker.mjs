"use strict";

// PAISARULE R50E-R27
// Native Worker bundle integration.
// Production activation remains hard-disabled.

import {
  createUnifiedNativeDispatcher,
  listNativeRoutes
} from "./nativeUnifiedDispatcher.mjs";

const ORIGIN =
  "https://native-api.paisarule.com";

const dispatcher =
  createUnifiedNativeDispatcher({
    enabled: false,
    testOnly: false
  });

function reply(httpStatus, data) {

  return new Response(
    JSON.stringify(data),
    {
      status: httpStatus,
      headers: {
        "Content-Type":
          "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer"
      }
    }
  );
}

export default {

  async fetch(request, env) {

    try {

      const url = new URL(request.url);

      if (url.origin !== ORIGIN) {
        return reply(403, {
          success: false,
          status: "HOST_DENIED"
        });
      }

      if (
        url.pathname !==
          "/native/v1/registration/username-availability" &&
        (url.search || url.href.includes("?"))
      ) {
        return reply(400, {
          success: false,
          status: "INVALID_REQUEST"
        });
      }

      if (
        url.pathname === "/native/v1/health" &&
        request.method === "GET"
      ) {

        const response =
          await dispatcher.handle(request);

        if (response.status !== 200) {
          return response;
        }

        return reply(200, {
          success: true,
          status: "NATIVE_GATEWAY_SCAFFOLD",
          authenticationEnabled: false,
          productionEnabled: false,
          configuredRoutes:
            listNativeRoutes().length,
          dispatcherConnected: true
        });
      }

      // No environment flag or client header can
      // activate production authentication.

      return await dispatcher.handle(request);

    } catch {

      return reply(503, {
        success: false,
        status: "NATIVE_SERVICE_UNAVAILABLE"
      });
    }
  }
};