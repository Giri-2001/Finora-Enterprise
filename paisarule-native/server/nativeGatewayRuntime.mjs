"use strict";

// PAISARULE R50E-R7
// SERVER ONLY - LOCAL INTEGRATION HARNESS.
// Never package into EXE/APK.
// Not a deployed Cloudflare Worker.
// Session issuance remains disabled.

import {
  createNativeLoginGateway
} from "../nativeLoginGateway.mjs";

import {
  createNativeAuthSigningAdapter
} from "./nativeAuthSigningAdapter.mjs";

import {
  createNativeAuthUpstream
} from "./nativeAuthUpstream.mjs";

const TEST_ORIGIN = "https://native-test.invalid";

const LOGIN_PATH =
  "/native/v1/owner/auth/login";

function reply(httpStatus, status) {
  return new Response(
    JSON.stringify({
      success: false,
      status
    }),
    {
      status: httpStatus,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"
      }
    }
  );
}

export function createNativeGatewayRuntime({
  enabled = false,
  testOnly = false,
  secretHex,
  resolveTrustedIngress,
  upstreamFetch
} = {}) {

  if (enabled) {
    if (testOnly !== true) {
      throw Error("LOCAL_TEST_MODE_REQUIRED");
    }

    if (
      typeof resolveTrustedIngress !== "function" ||
      typeof upstreamFetch !== "function"
    ) {
      throw Error("SERVER_DEPENDENCIES_REQUIRED");
    }
  }

  const signingAdapter =
    createNativeAuthSigningAdapter({
      enabled,
      secretHex
    });

  const upstream = createNativeAuthUpstream({
    enabled,
    signingAdapter,
    upstreamFetch
  });

  async function handle(request) {

    const url = new URL(request.url);

    if (url.pathname !== LOGIN_PATH) {
      return null;
    }

    if (!enabled) {
      return reply(503, "NATIVE_AUTH_DISABLED");
    }

    if (
      url.origin !== TEST_ORIGIN ||
      url.search ||
      url.href.includes("?")
    ) {
      return reply(400, "INVALID_REQUEST");
    }

    if (request.method !== "POST") {
      return reply(405, "METHOD_NOT_ALLOWED");
    }

    try {
      // Must be supplied by server infrastructure.
      // This harness uses a synthetic resolver.
      // Never trust an IP from client JSON.

      const ingress =
        await resolveTrustedIngress(request);

      if (
        !ingress ||
        ingress.verified !== true ||
        typeof ingress.clientIp !== "string" ||
        !ingress.clientIp
      ) {
        return reply(
          403,
          "TRUSTED_INGRESS_REQUIRED"
        );
      }

      const login = createNativeLoginGateway({
        enabled: true,

        authenticate: credentials =>
          upstream.authenticate({
            credentials,

            trustedIngress: {
              verified: true,
              clientIp: ingress.clientIp
            }
          })
      });

      return await login(request);

    } catch {
      return reply(
        503,
        "OWNER_AUTH_UNAVAILABLE"
      );
    }
  }

  return Object.freeze({
    handle
  });
}