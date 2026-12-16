import test from "node:test";
import assert from "node:assert/strict";

import {
  createNativeAuthSigningAdapter
} from "./nativeAuthSigningAdapter.mjs";

import {
  createNativeAuthUpstream
} from "./nativeAuthUpstream.mjs";

const signingAdapter =
  createNativeAuthSigningAdapter({
    enabled: true,
    secretHex: "ab".repeat(32)
  });

const input = {
  credentials: {
    username: "testowner",
    password: "MockPassword123!"
  },
  trustedIngress: {
    verified: true,
    clientIp: "192.0.2.10"
  }
};

function json(data, status = 200) {
  return new Response(
    JSON.stringify(data),
    {
      status,
      headers: {
        "Content-Type": "application/json"
      }
    }
  );
}

function create(fetcher, timeoutMs = 25000) {
  return createNativeAuthUpstream({
    enabled: true,
    signingAdapter,
    upstreamFetch: fetcher,
    timeoutMs
  });
}

test("Upstream disabled by default", async () => {
  const auth = createNativeAuthUpstream();

  assert.equal(
    (await auth.authenticate(input)).status,
    "NATIVE_AUTH_DISABLED"
  );
});

test("Explicit upstream dependency required", () => {
  assert.throws(() =>
    createNativeAuthUpstream({
      enabled: true,
      signingAdapter
    })
  );
});

test("Exact Railway login endpoint", async () => {
  let called = false;

  const auth = create(async (url, options) => {
    called = true;

    assert.equal(
      url,
      "https://api.paisarule.com/owner/auth/login"
    );

    assert.equal(options.method, "POST");
    assert.equal(options.redirect, "error");

    assert.match(
      options.headers[
        "x-paisarule-owner-auth-signature"
      ],
      /^[a-f0-9]{64}$/
    );

    assert.deepEqual(
      JSON.parse(
        new TextDecoder().decode(options.body)
      ),
      input.credentials
    );

    return json({
      success: false,
      status: "INVALID_CREDENTIALS"
    }, 401);
  });

  const result = await auth.authenticate(input);

  assert.equal(called, true);

  assert.equal(
    result.status,
    "INVALID_CREDENTIALS"
  );
});

test("Invalid ingress stops upstream request", async () => {
  let called = false;

  const auth = create(async () => {
    called = true;
    return json({});
  });

  const result = await auth.authenticate({
    ...input,
    trustedIngress: {
      verified: false
    }
  });

  assert.equal(called, false);
  assert.equal(result.success, false);
});

test("Existing active session conflict preserved", async () => {
  const auth = create(async () => json({
    success: false,
    status: "ALREADY_LOGGED_IN"
  }, 409));

  assert.equal(
    (await auth.authenticate(input)).status,
    "ALREADY_LOGGED_IN"
  );
});

test("Invalid credentials preserved", async () => {
  const auth = create(async () => json({
    success: false,
    status: "INVALID_CREDENTIALS"
  }, 401));

  assert.equal(
    (await auth.authenticate(input)).status,
    "INVALID_CREDENTIALS"
  );
});

test("Rate limit preserved", async () => {
  const auth = create(async () => json({
    success: false,
    status: "RATE_LIMITED"
  }, 429));

  assert.equal(
    (await auth.authenticate(input)).status,
    "RATE_LIMITED"
  );
});

test("Successful response cannot leak token", async () => {
  const auth = create(async () => json({
    success: true,
    status: "OWNER_LOGGED_IN",
    sessionToken: "a".repeat(64)
  }));

  const result = await auth.authenticate(input);

  assert.equal(
    result.status,
    "NATIVE_SESSION_ISSUANCE_DISABLED"
  );

  assert.equal("sessionToken" in result, false);
});

test("HTML response rejected", async () => {
  const auth = create(async () =>
    new Response("<html>Error</html>", {
      headers: {
        "Content-Type": "text/html"
      }
    })
  );

  assert.equal(
    (await auth.authenticate(input)).success,
    false
  );
});

test("Redirect rejected", async () => {
  const auth = create(async () =>
    new Response(null, {
      status: 302,
      headers: {
        Location: "https://example.invalid"
      }
    })
  );

  assert.equal(
    (await auth.authenticate(input)).success,
    false
  );
});

test("Oversized response rejected", async () => {
  const auth = create(async () => json({
    data: "a".repeat(9000)
  }));

  assert.equal(
    (await auth.authenticate(input)).success,
    false
  );
});

test("Network failure sanitized", async () => {
  const auth = create(async () => {
    throw Error("private-upstream-detail");
  });

  const result = await auth.authenticate(input);

  assert.equal(
    result.status,
    "OWNER_AUTH_UNAVAILABLE"
  );

  assert.equal(
    JSON.stringify(result)
      .includes("private-upstream-detail"),
    false
  );
});

test("Abort-aware upstream timeout", async () => {
  const auth = create(
    async (_url, options) =>
      new Promise((resolve, reject) => {
        if (options.signal.aborted) {
          reject(Error("ABORTED"));
          return;
        }

        options.signal.addEventListener(
          "abort",
          () => reject(Error("ABORTED")),
          { once: true }
        );
      }),
    100
  );

  assert.equal(
    (await auth.authenticate(input)).status,
    "OWNER_AUTH_UNAVAILABLE"
  );
});

test("Signed credential body cleared after request", async () => {
  let captured;

  const auth = create(async (_url, options) => {
    captured = options.body;

    return json({
      success: false,
      status: "INVALID_CREDENTIALS"
    }, 401);
  });

  await auth.authenticate(input);

  assert.ok(captured instanceof Uint8Array);
  assert.ok(captured.every(value => value === 0));
});