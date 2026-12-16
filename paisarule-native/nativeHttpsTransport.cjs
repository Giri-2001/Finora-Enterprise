"use strict";

// PAISARULE R50E-R2
// Native-only HTTPS health transport.
// No browser origin spoofing.
// No production authentication requests.

const HEALTH_URL =
  "https://api.paisarule.com/db-health";

const MAX_RESPONSE_BYTES = 65536;

async function readBounded(response) {
  if (!response.body) {
    throw Error("EMPTY_RESPONSE");
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;

  try {
    while (true) {
      const item = await reader.read();

      if (item.done) break;

      total += item.value.byteLength;

      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw Error("RESPONSE_TOO_LARGE");
      }

      chunks.push(Buffer.from(item.value));
    }
  } finally {
    reader.releaseLock();
  }

  return JSON.parse(
    Buffer.concat(chunks).toString("utf8")
  );
}

function createNativeHttpsTransport({
  fetchImpl = globalThis.fetch,
  timeoutMs = 8000
} = {}) {

  if (
    typeof fetchImpl !== "function" ||
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 100 ||
    timeoutMs > 30000
  ) {
    throw Error("INVALID_TRANSPORT_CONFIGURATION");
  }

  async function checkDatabaseHealth() {
    const started = Date.now();
    const controller = new AbortController();

    const timer = setTimeout(
      () => controller.abort(),
      timeoutMs
    );

    try {
      const response = await fetchImpl(
        HEALTH_URL,
        {
          method: "GET",
          headers: {
            Accept: "application/json"
          },
          cache: "no-store",
          redirect: "error",
          credentials: "omit",
          signal: controller.signal
        }
      );

      if (
        response.redirected ||
        response.status !== 200
      ) {
        return Object.freeze({
          success: false,
          status: "SERVER_UNAVAILABLE",
          httpStatus: response.status,
          elapsedMs: Date.now() - started
        });
      }

      const type =
        response.headers.get("content-type") || "";

      if (!/^application\/json\b/i.test(type)) {
        throw Error("INVALID_CONTENT_TYPE");
      }

      const data = await readBounded(response);

      if (
        !data ||
        typeof data !== "object" ||
        Array.isArray(data)
      ) {
        throw Error("INVALID_HEALTH_RESPONSE");
      }

      // HTTP reachability is not proof of DB health.
      // Preserve this distinction until the existing
      // health payload contract is verified.

      return Object.freeze({
        success: true,
        status: "HEALTH_ENDPOINT_REACHABLE",
        httpStatus: 200,
        elapsedMs: Date.now() - started,
        payloadKeys: Object.keys(data).sort()
      });

    } catch {
      return Object.freeze({
        success: false,
        status: controller.signal.aborted
          ? "CONNECTION_TIMEOUT"
          : "CONNECTION_UNAVAILABLE",
        elapsedMs: Date.now() - started
      });

    } finally {
      clearTimeout(timer);
    }
  }

  return Object.freeze({
    checkDatabaseHealth
  });
}

module.exports = Object.freeze({
  createNativeHttpsTransport
});