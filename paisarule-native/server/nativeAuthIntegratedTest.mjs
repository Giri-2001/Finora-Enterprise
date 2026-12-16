"use strict";

// PAISARULE R50E-R13
// LOCAL TEST HARNESS ONLY.
// No production fetch, credentials or secrets.
// Never package into EXE or APK.

import {
  createNativeAuthSigningAdapter
} from "./nativeAuthSigningAdapter.mjs";

import {
  createNativeLoginDelivery
} from "./nativeLoginDelivery.mjs";

const TEST_ORIGIN =
  "https://native-test.invalid";

const LOGIN_PATH =
  "/native/v1/owner/auth/login";

const MOCK_SECRET = "ab".repeat(32);

function failure(status) {
  return Object.freeze({
    success: false,
    status
  });
}

export function createIntegratedNativeAuthTest({
  testOnly = false,
  mockAuthority,
  mockVerify,
  mockRevoke
} = {}) {

  if (testOnly !== true) {
    throw Error("LOCAL_TEST_MODE_REQUIRED");
  }

  if (
    typeof mockAuthority !== "function" ||
    typeof mockVerify !== "function" ||
    typeof mockRevoke !== "function"
  ) {
    throw Error("MOCK_DEPENDENCIES_REQUIRED");
  }

  const signer =
    createNativeAuthSigningAdapter({
      enabled: true,
      secretHex: MOCK_SECRET
    });

  const delivery =
    createNativeLoginDelivery({
      enabled: true,
      testOnly: true,
      verifySession: mockVerify,
      revokeIssuedSession: mockRevoke
    });

  let pending = false;

  async function authenticate(input) {

    if (pending) {
      return failure("LOGIN_IN_PROGRESS");
    }

    if (
      input?.origin !== TEST_ORIGIN ||
      input?.path !== LOGIN_PATH
    ) {
      return failure("INVALID_TEST_ROUTE");
    }

    if (
      input?.credentials?.username !== "testowner" ||
      input?.credentials?.password !== "MockPassword123!"
    ) {
      return failure("SYNTHETIC_CREDENTIALS_REQUIRED");
    }

    pending = true;

    let signed;

    try {
      signed = await signer.prepareLogin({
        credentials: input.credentials,

        trustedIngress: {
          verified: true,
          clientIp: "192.0.2.10"
        }
      });

      // Explicit mock authority only.
      // No fetch or external network call.

      const issued = await mockAuthority({
        method: signed.method,
        path: signed.path,
        headers: signed.headers,
        body: signed.body
      });

      return await delivery.deliver(issued);

    } catch {
      return failure("OWNER_AUTH_UNAVAILABLE");

    } finally {

      if (signed?.body instanceof Uint8Array) {
        signed.body.fill(0);
      }

      pending = false;
    }
  }

  return Object.freeze({
    authenticate
  });
}