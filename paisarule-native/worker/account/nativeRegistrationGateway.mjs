const DOMAIN = "PAISARULE_REGISTRATION_GATEWAY_V1";

const WEBSITE = "https://paisarule.com";
const NATIVE = "https://native-api.paisarule.com";
const API = "https://api.paisarule.com";

const MAX_BYTES = 65536;
const MAX_RESPONSE_BYTES = 65536;
const BODY_TIMEOUT_MS = 10000;
const UPSTREAM_TIMEOUT_MS = 25000;

function cancelQuietly(stream) {
  try {
    const pending = stream?.cancel();

    if (pending) {
      Promise.resolve(pending).catch(() => {});
    }
  } catch (_) {}
}

async function withDeadline(
  operation,
  milliseconds,
  onTimeout
) {
  let timer;
  let expired = false;

  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      expired = true;

      reject(new Error("GATEWAY_DEADLINE_EXCEEDED"));

      try {
        onTimeout?.();
      } catch (_) {}
    }, milliseconds);
  });

  try {
    return await Promise.race([
      Promise.resolve().then(
        () => operation(() => expired)
      ),
      timeout
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export const ROUTES = Object.freeze([
  "/registration/intents",
  "/registration/otp/send",
  "/registration/otp/verify",
  "/registration/applications/submit"
]);

const encoder = new TextEncoder();

function hex(bytes) {
  return Array.from(new Uint8Array(bytes))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

function decodeKey(value) {
  if (
    typeof value !== "string" ||
    !/^[a-f0-9]{64}$/.test(value)
  ) {
    throw new Error("GATEWAY_KEY_UNAVAILABLE");
  }

  return Uint8Array.from(
    value.match(/../g),
    part => parseInt(part, 16)
  );
}

async function sha256(bytes) {
  return hex(
    await crypto.subtle.digest("SHA-256", bytes)
  );
}

function reply(status, error) {
  return new Response(
    JSON.stringify({
      success: false,
      error
    }),
    {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"
      }
    }
  );
}

function normalizeIp(value) {
  if (
    typeof value !== "string" ||
    value !== value.trim() ||
    !/^[0-9a-fA-F:.]{2,45}$/.test(value)
  ) {
    return null;
  }

  try {
    if (value.includes(":")) {
      const parsed = new URL(
        "http://[" + value + "]/"
      );

      return parsed.hostname
        .slice(1, -1)
        .toLowerCase();
    }

    const parts = value.split(".");

    if (
      parts.length !== 4 ||
      parts.some(part =>
        !/^(0|[1-9][0-9]{0,2})$/.test(part) ||
        Number(part) > 255
      )
    ) {
      return null;
    }

    return parts.join(".");
  } catch (_) {
    return null;
  }
}

async function readBody(request, timeoutMs) {
  const declared =
    request.headers.get("content-length");

  if (
    declared !== null &&
    (
      !/^[1-9][0-9]*$/.test(declared) ||
      !Number.isSafeInteger(Number(declared)) ||
      Number(declared) > MAX_BYTES
    )
  ) {
    return null;
  }

  if (!request.body) return null;

  const reader = request.body.getReader();

  const chunks = [];

  let total = 0;

  try {
    await withDeadline(async (expired) => {
      while (true) {
        const item = await reader.read();

        if (expired()) {
          return;
        }

      if (item.done) break;

      if (!(item.value instanceof Uint8Array)) {
        cancelQuietly(reader);
        return null;
      }

      total += item.value.byteLength;

      if (total > MAX_BYTES) {
        cancelQuietly(reader);
        return null;
      }

        chunks.push(item.value);
      }
      return true;
    }, timeoutMs, () => cancelQuietly(reader))
      .then(valid => {
        if (valid !== true) {
          throw new Error("INVALID_BODY");
        }
      });
  } catch (error) {
    cancelQuietly(reader);

    if (error.message === "GATEWAY_DEADLINE_EXCEEDED") {
      throw error;
    }

    return null;
  } finally {
    reader.releaseLock();
  }

  if (
    total === 0 ||
    (declared !== null && Number(declared) !== total)
  ) {
    return null;
  }

  const result = new Uint8Array(total);

  let offset = 0;

  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return result;
}

async function signatureFor(input, key) {
  const canonical = JSON.stringify([
    DOMAIN,
    input.method,
    input.path,
    input.ip,
    input.timestamp,
    input.nonce,
    await sha256(input.body),
    await sha256(
      encoder.encode(input.authorization)
    )
  ]);

  const signingKey =
    await crypto.subtle.importKey(
      "raw",
      key,
      {
        name: "HMAC",
        hash: "SHA-256"
      },
      false,
      ["sign"]
    );

  return hex(
    await crypto.subtle.sign(
      "HMAC",
      signingKey,
      encoder.encode(canonical)
    )
  );
}

// PAISARULE_R481_USERNAME_GATEWAY

const USERNAME_ROUTE =
  "/registration/username-availability";

const USERNAME_DOMAIN =
  "PAISARULE_USERNAME_INGRESS_V2";

async function handleUsernameGateway(
  request,
  env,
  upstreamFetch,
  upstreamTimeoutMs
) {
  const url = new URL(request.url);

  if (
    url.origin !== NATIVE ||
    !url.pathname.startsWith("/native/v1/")
  ) {
    return reply(404, "ROUTE_NOT_ALLOWED");
  }

  // Map only the URL used internally for routing.
  // Preserve the actual Cloudflare Request object.

  url.pathname = url.pathname.slice(
    "/native/v1".length
  );

  if (
    url.origin !== NATIVE ||
    url.pathname !== USERNAME_ROUTE
  ) {
    return reply(404, "ROUTE_NOT_ALLOWED");
  }

  if (request.method !== "GET") {
    return reply(405, "METHOD_NOT_ALLOWED");
  }

  const origin = request.headers.get("origin");

  if (origin !== null) {
    return reply(403, "ORIGIN_DENIED");
  }

  const site = request.headers.get("sec-fetch-site");

  if (site !== null) {
    return reply(403, "CROSS_SITE_DENIED");
  }

  if (
    request.headers.has("authorization") ||
    request.headers.has("content-encoding") ||
    request.body !== null
  ) {
    return reply(400, "INVALID_USERNAME_REQUEST");
  }

  if (
    request.headers.has("content-length") &&
    request.headers.get("content-length") !== "0"
  ) {
    return reply(400, "INVALID_USERNAME_REQUEST");
  }

  if (request.headers.has("cf-worker")) {
    return reply(403, "WORKER_SUBREQUEST_DENIED");
  }

  const values = url.searchParams.getAll("username");

  if (
    values.length !== 1 ||
    url.searchParams.size !== 1 ||
    !/^[a-z][a-z0-9._]{3,23}$/.test(values[0])
  ) {
    return reply(400, "INVALID_USERNAME_REQUEST");
  }

  const username = values[0];

  const target =
    USERNAME_ROUTE + "?username=" + username;

  if (url.pathname + url.search !== target) {
    return reply(400, "INVALID_USERNAME_REQUEST");
  }

  const rawIp =
    request.headers.get("cf-connecting-ip");

  const mapped =
    typeof rawIp === "string"
      ? /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(rawIp)
      : null;

  let ip = normalizeIp(mapped ? mapped[1] : rawIp);

  // Canonicalize hexadecimal IPv4-mapped IPv6 too.
  if (ip && /^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(ip)) {
    const parts = ip.split(":").slice(-2);

    const a = parseInt(parts[0], 16);
    const b = parseInt(parts[1], 16);

    ip = [
      a >>> 8,
      a & 255,
      b >>> 8,
      b & 255
    ].join(".");
  }

  if (!ip) {
    return reply(403, "CLIENT_IP_UNAVAILABLE");
  }

  if (ip === "2a06:98c0:3600::103") {
    return reply(403, "WORKER_CLIENT_IP_DENIED");
  }

  let key;

  try {
    key = decodeKey(
      env?.PAISARULE_REGISTRATION_GATEWAY_SECRET_HEX
    );
  } catch (_) {
    return reply(503, "GATEWAY_NOT_READY");
  }

  const time = String(
    Math.floor(Date.now() / 1000)
  );

  const nonce = hex(
    crypto.getRandomValues(new Uint8Array(16))
  );

  const canonical = JSON.stringify([
    USERNAME_DOMAIN,
    "GET",
    target,
    ip,
    time,
    nonce
  ]);

  const signingKey = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signature = hex(
    await crypto.subtle.sign(
      "HMAC",
      signingKey,
      encoder.encode(canonical)
    )
  );

  const headers = new Headers({
    "Origin": WEBSITE,
    "Accept": "application/json",
    "Cache-Control": "no-store",
    "X-Paisarule-Ingress-IP": ip,
    "X-Paisarule-Ingress-Time": time,
    "X-Paisarule-Ingress-Nonce": nonce,
    "X-Paisarule-Ingress-Signature": signature
  });

  const controller = new AbortController();

  let reader = null;

  return await withDeadline(async (expired) => {

    const upstream = await upstreamFetch(
      API + target,
      {
        method: "GET",
        headers,
        redirect: "manual",
        signal: controller.signal
      }
    );

    if (expired()) {
      cancelQuietly(upstream.body);
      throw new Error("GATEWAY_DEADLINE_EXCEEDED");
    }

    if (
      upstream.status >= 300 &&
      upstream.status < 400
    ) {
      cancelQuietly(upstream.body);
      return reply(502, "UPSTREAM_REDIRECT_DENIED");
    }

    const contentType =
      upstream.headers.get("content-type") || "";

    if (
      !/^application\/json(?:\s*;|$)/i.test(contentType) ||
      !upstream.body
    ) {
      cancelQuietly(upstream.body);
      return reply(502, "INVALID_UPSTREAM_RESPONSE");
    }

    reader = upstream.body.getReader();

    const chunks = [];
    let total = 0;

    try {

      while (true) {

        const item = await reader.read();

        if (expired()) {
          throw new Error("GATEWAY_DEADLINE_EXCEEDED");
        }

        if (item.done) break;

        if (!(item.value instanceof Uint8Array)) {
          cancelQuietly(reader);
          return reply(502, "INVALID_UPSTREAM_RESPONSE");
        }

        total += item.value.byteLength;

        if (total > 4096) {
          cancelQuietly(reader);
          return reply(502, "UPSTREAM_RESPONSE_TOO_LARGE");
        }

        chunks.push(item.value);
      }

    } finally {

      reader.releaseLock();
      reader = null;
    }

    const bytes = new Uint8Array(total);

    let offset = 0;

    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }

    let payload;

    try {
      payload = JSON.parse(
        new TextDecoder("utf-8", { fatal: true })
          .decode(bytes)
      );
    } catch (_) {
      return reply(502, "INVALID_UPSTREAM_RESPONSE");
    }

    const responseHeaders = {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    };

    if (upstream.status === 200) {

      if (
        payload?.success !== true ||
        payload?.verified !== true ||
        payload?.username !== username ||
        typeof payload?.available !== "boolean"
      ) {
        return reply(502, "INVALID_UPSTREAM_RESPONSE");
      }

      return new Response(
        JSON.stringify({
          success: true,
          verified: true,
          username,
          available: payload.available
        }),
        {
          status: 200,
          headers: responseHeaders
        }
      );
    }

    if (upstream.status === 429) {

      const retry =
        upstream.headers.get("retry-after");

      responseHeaders["Retry-After"] =
        retry && /^[1-9][0-9]{0,3}$/.test(retry)
          ? String(Math.min(Number(retry), 3600))
          : "60";

      return new Response(
        JSON.stringify({
          success: false,
          verified: false,
          error: "RATE_LIMITED"
        }),
        {
          status: 429,
          headers: responseHeaders
        }
      );
    }

    if (
      upstream.status === 400 &&
      payload?.success === false &&
      payload?.verified === false &&
      payload?.error === "RESERVED_USERNAME"
    ) {
      return reply(400, "RESERVED_USERNAME");
    }

    return reply(
      503,
      "AVAILABILITY_CHECK_UNAVAILABLE"
    );

  }, upstreamTimeoutMs, () => {
    controller.abort();
    cancelQuietly(reader);
  });
}

// END PAISARULE_R481_USERNAME_GATEWAY

export function createRegistrationWorker(
  upstreamFetch = globalThis.fetch,
  options = {}
) {
  const bodyTimeoutMs =
    options.bodyTimeoutMs ?? BODY_TIMEOUT_MS;

  const upstreamTimeoutMs =
    options.upstreamTimeoutMs ?? UPSTREAM_TIMEOUT_MS;

  if (
    !Number.isInteger(bodyTimeoutMs) ||
    bodyTimeoutMs < 1 ||
    bodyTimeoutMs > BODY_TIMEOUT_MS ||
    !Number.isInteger(upstreamTimeoutMs) ||
    upstreamTimeoutMs < 1 ||
    upstreamTimeoutMs > UPSTREAM_TIMEOUT_MS
  ) {
    throw new TypeError("INVALID_TIMEOUT_CONFIGURATION");
  }
  if (typeof upstreamFetch !== "function") {
    throw new TypeError("FETCH_REQUIRED");
  }

  return Object.freeze({
    async fetch(request, env) {
      try {
        const url = new URL(request.url);

  if (
    url.origin !== NATIVE ||
    !url.pathname.startsWith("/native/v1/")
  ) {
    return reply(404, "ROUTE_NOT_ALLOWED");
  }

  // Map only the URL used internally for routing.
  // Preserve the actual Cloudflare Request object.

  url.pathname = url.pathname.slice(
    "/native/v1".length
  );

        if (url.pathname === USERNAME_ROUTE) {
          return await handleUsernameGateway(
            request,
            env,
            upstreamFetch,
            upstreamTimeoutMs
          );
        }

        if (
          url.origin !== NATIVE ||
          url.search !== "" ||
          !ROUTES.includes(url.pathname)
        ) {
          return reply(404, "ROUTE_NOT_ALLOWED");
        }

        if (request.method !== "POST") {
          return reply(405, "METHOD_NOT_ALLOWED");
        }

        if (
          request.headers.has("origin")
        ) {
          return reply(403, "ORIGIN_DENIED");
        }

        const site =
          request.headers.get("sec-fetch-site");

        if (site !== null) {
          return reply(403, "CROSS_SITE_DENIED");
        }

        const type =
          request.headers.get("content-type");

        if (
          typeof type !== "string" ||
          !/^application\/json(?:\s*;\s*charset=utf-8)?$/i
            .test(type)
        ) {
          return reply(415, "JSON_REQUIRED");
        }

        if (
          request.headers.has("content-encoding")
        ) {
          return reply(400, "CONTENT_ENCODING_DENIED");
        }

        // PAISARULE_D518_R480_F2_WORKER_INGRESS
        // Defense in depth against Worker-generated traffic.
        // Live Cloudflare ingress verification remains mandatory.
        if (request.headers.has("cf-worker")) {
          return reply(403, "WORKER_SUBREQUEST_DENIED");
        }

        const ip = normalizeIp(
          request.headers.get("cf-connecting-ip")
        );

        if (!ip) {
          return reply(403, "CLIENT_IP_UNAVAILABLE");
        }

        if (ip === "2a06:98c0:3600::103") {
          return reply(403, "WORKER_CLIENT_IP_DENIED");
        }

        const authorization =
          request.headers.get("authorization") || "";

        if (
          authorization !== "" &&
          !/^Bearer [a-f0-9]{64}$/.test(authorization)
        ) {
          return reply(400, "INVALID_AUTHORIZATION");
        }

        let key;

        try {
          key = decodeKey(
            env?.PAISARULE_REGISTRATION_GATEWAY_SECRET_HEX
          );
        } catch (_) {
          return reply(503, "GATEWAY_NOT_READY");
        }

        const body = await readBody(
          request, bodyTimeoutMs
        );

        if (!body) {
          return reply(400, "INVALID_BODY_SIZE");
        }

        const input = {
          method: "POST",
          path: url.pathname,
          ip,
          timestamp: String(
            Math.floor(Date.now() / 1000)
          ),
          nonce: hex(
            crypto.getRandomValues(
              new Uint8Array(16)
            )
          ),
          body,
          authorization
        };

        const signature =
          await signatureFor(input, key);

        // Build a fresh header allowlist.
        // Never copy client-supplied signature headers,
        // cookies or forwarding headers.

        const headers = new Headers({
          "Content-Type": "application/json",
          "Origin": WEBSITE,
          "X-Paisarule-Registration-IP": input.ip,
          "X-Paisarule-Registration-Time": input.timestamp,
          "X-Paisarule-Registration-Nonce": input.nonce,
          "X-Paisarule-Registration-Signature": signature
        });

        if (authorization) {
          headers.set(
            "Authorization",
            authorization
          );
        }

        const controller = new AbortController();

        let upstreamReader = null;

        return await withDeadline(async (expired) => {
          const upstream = await upstreamFetch(
            API + input.path,
            {
              method: "POST",
              headers,
              body,
              redirect: "manual",
              signal: controller.signal
            }
          );

          if (expired()) {
            cancelQuietly(upstream.body);
            throw new Error("GATEWAY_DEADLINE_EXCEEDED");
          }

          if (
            upstream.status >= 300 &&
            upstream.status < 400
          ) {
            cancelQuietly(upstream.body);

            return reply(
              502, "UPSTREAM_REDIRECT_DENIED"
            );
          }

          const responseType =
            upstream.headers.get("content-type") || "";

          if (!/^application\/json(?:\s*;|$)/i
            .test(responseType)) {
            cancelQuietly(upstream.body);

            return reply(
              502, "INVALID_UPSTREAM_RESPONSE"
            );
          }

          if (!upstream.body) {
            return reply(
              502, "EMPTY_UPSTREAM_RESPONSE"
            );
          }

          upstreamReader = upstream.body.getReader();

          const chunks = [];
          let total = 0;

          try {
            while (true) {
              const item = await upstreamReader.read();

              if (expired()) {
                throw new Error(
                  "GATEWAY_DEADLINE_EXCEEDED"
                );
              }

              if (item.done) break;

              if (!(item.value instanceof Uint8Array)) {
                cancelQuietly(upstreamReader);

                return reply(
                  502, "INVALID_UPSTREAM_RESPONSE"
                );
              }

              total += item.value.byteLength;

              if (total > MAX_RESPONSE_BYTES) {
                cancelQuietly(upstreamReader);

                return reply(
                  502, "UPSTREAM_RESPONSE_TOO_LARGE"
                );
              }

              chunks.push(item.value);
            }
          } finally {
            upstreamReader.releaseLock();
            upstreamReader = null;
          }

          if (total === 0) {
            return reply(
              502, "EMPTY_UPSTREAM_RESPONSE"
            );
          }

          const result = new Uint8Array(total);
          let offset = 0;

          for (const chunk of chunks) {
            result.set(chunk, offset);
            offset += chunk.byteLength;
          }

          return new Response(result, {
            status: upstream.status,
            headers: {
              "Content-Type":
                "application/json; charset=utf-8",
              "Cache-Control": "no-store",
              "X-Content-Type-Options": "nosniff"
            }
          });
        }, upstreamTimeoutMs, () => {
          controller.abort();
          cancelQuietly(upstreamReader);
        });
      } catch (error) {
        if (
          error?.message ===
          "GATEWAY_DEADLINE_EXCEEDED"
        ) {
          return reply(
            504, "REGISTRATION_GATEWAY_TIMEOUT"
          );
        }

        return reply(
          503, "REGISTRATION_GATEWAY_UNAVAILABLE"
        );
      }
    }
  });
}

export default {
  fetch(request, env) {
    return createRegistrationWorker().fetch(
      request, env
    );
  }
};