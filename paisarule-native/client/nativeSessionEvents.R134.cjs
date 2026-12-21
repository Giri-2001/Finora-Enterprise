"use strict";

const EVENTS_URL =
  "https://native-api.paisarule.com/native/v1/owner/auth/session/events";

const TOKEN = /^[a-f0-9]{64}$/;

function createNativeSessionEvents({

  fetchImpl,

  currentSession,

  verifyAuthority,

  onRevoked,

  onUnavailable = () => {},

  reconnectMs = 1000,

  heartbeatTimeoutMs = 35000,

  verifyTimeoutMs = 10000

} = {}) {

  for (const dependency of [

    fetchImpl,

    currentSession,

    verifyAuthority,

    onRevoked,

    onUnavailable

  ]) {

    if (typeof dependency !== "function") {

      throw Error("SESSION_EVENT_DEPENDENCY_REQUIRED");
    }
  }

  for (const value of [
    reconnectMs,
    heartbeatTimeoutMs,
    verifyTimeoutMs
  ]) {

    if (
      !Number.isFinite(value) ||
      value <= 0
    ) {

      throw Error("INVALID_EVENT_TIMEOUT");
    }
  }

  let generation = 0;

  let active = false;

  let controller = null;

  let retry = null;

  let failures = 0;

  function notify(callback, value) {

    try {

      callback(value);

    } catch {

      // UI notification failure cannot restore
      // revoked session authority.
    }
  }

  function stop() {

    generation++;

    active = false;

    clearTimeout(retry);

    retry = null;

    controller?.abort();

    controller = null;

    failures = 0;
  }

  function matches(session, expected) {

    return Boolean(

      session &&

      expected &&

      session.token === expected.token &&

      session.binding === expected.binding
    );
  }

  function current(gen, expected) {

    return active &&

      gen === generation &&

      matches(
        currentSession(),
        expected
      );
  }

  async function confirm(gen, expected) {

    if (!current(gen, expected)) {

      return "STALE";
    }

    let result;

    let timeout;

    try {

      result = await Promise.race([

        verifyAuthority(expected),

        new Promise(resolve => {

          timeout = setTimeout(

            () => resolve("UNAVAILABLE"),

            verifyTimeoutMs
          );
        })
      ]);

    } catch {

      result = "UNAVAILABLE";

    } finally {

      clearTimeout(timeout);
    }

    if (!current(gen, expected)) {

      return "STALE";
    }

    if (result === "INVALID") {

      stop();

      notify(onRevoked, Object.freeze({

        status: "SESSION_REVOKED",

        reason: "SERVER_SESSION_INVALID",

        binding: expected.binding
      }));

      return "INVALID";
    }

    if (result !== "ACTIVE") {

      notify(onUnavailable, Object.freeze({

        status: "SESSION_REVALIDATION_REQUIRED",

        binding: expected.binding
      }));

      return "UNAVAILABLE";
    }

    return "ACTIVE";
  }

  function schedule(gen, expected, cleanEof = false) {

    if (!current(gen, expected)) {

      return;
    }

    clearTimeout(retry);

    const delay = Math.min(

      reconnectMs *
        Math.pow(2, Math.min(failures, 5)),

      30000
    );

    failures++;

    retry = setTimeout(async () => {

      retry = null;

      if (!current(gen, expected)) {
        return;
      }

      // A healthy stream ending normally can reconnect
      // directly to the authenticated SSE endpoint.
      // Invalid or failed streams still require confirmation.
      if (cleanEof) {
        void connect(gen, expected);
        return;
      }

      const result =
        await confirm(gen, expected);

      if (result === "ACTIVE") {

        void connect(gen, expected);

      } else if (result === "UNAVAILABLE") {

        schedule(gen, expected);
      }

    }, delay);
  }

  async function connect(gen, expected) {

    if (!current(gen, expected)) {

      return;
    }

    const abort = new AbortController();

    controller = abort;

    let reader;

    let watchdog;

    let buffer = "";

    let ready = false;

    let reconnect = true; let cleanEof = false;

    function heartbeat() {

      clearTimeout(watchdog);

      watchdog = setTimeout(

        () => abort.abort(),

        heartbeatTimeoutMs
      );
    }

    async function processFrame(frame) {

      if (!current(gen, expected)) {

        return false;
      }

      if (frame.startsWith(":")) {

        return true;
      }

      let event = "";

      const dataLines = [];

      for (const line of frame.split("\n")) {

        if (line.startsWith("event:")) {

          event = line.slice(6).trim();

        } else if (line.startsWith("data:")) {

          dataLines.push(
            line.slice(5).trimStart()
          );
        }
      }

      if (!event || !dataLines.length) {

        return true;
      }

      let data;

      try {

        data = JSON.parse(
          dataLines.join("\n")
        );

      } catch {

        throw Error("INVALID_EVENT_JSON");
      }

      if (

        event === "session-ready" &&

        data?.type === "SESSION_STREAM_READY"

      ) {

        ready = true;

        failures = 0;

        return true;
      }

      if (

        event === "session-revoked" ||

        event === "session-revalidation-required"

      ) {

        // SSE is a notification hint only.
        // Authoritative session verification
        // determines whether logout is required.

        const result =
          await confirm(gen, expected);

        if (

          result === "INVALID" ||

          result === "STALE"

        ) {

          reconnect = false;

          return false;
        }

        // A new authenticated stream is required.

        return false;
      }

      return true;
    }

    try {

      heartbeat();

      const response = await fetchImpl(

        EVENTS_URL,

        {

          method: "GET",

          headers: {

            Accept: "text/event-stream",

            Authorization:
              "Bearer " + expected.token
          },

          cache: "no-store",

          redirect: "error",

          signal: abort.signal
        }
      );

      if (

        response.status === 401 ||

        response.status === 403

      ) {

        const result =
          await confirm(gen, expected);

        if (

          result === "INVALID" ||

          result === "STALE"

        ) {

          reconnect = false;
        }

        return;
      }

      if (

        response.status !== 200 ||

        response.redirected ||

        !response.body ||

        !/^text\/event-stream(?:;|$)/i.test(

          response.headers.get(
            "content-type"
          ) || ""
        )

      ) {

        throw Error("STREAM_UNAVAILABLE");
      }

      const decoder = new TextDecoder(

        "utf-8",

        { fatal: true }
      );

      reader = response.body.getReader();

      while (current(gen, expected)) {

        const item = await reader.read();

        if (item.done) { cleanEof = ready && buffer.trim() === ""; break; }

        heartbeat();

        buffer += decoder.decode(

          item.value,

          { stream: true }
        );

        if (buffer.length > 16384) {

          throw Error("EVENT_BUFFER_LIMIT");
        }

        buffer = buffer.replace(/\r\n/g, "\n");

        let boundary;

        while (

          (boundary = buffer.indexOf("\n\n")) >= 0

        ) {

          const frame = buffer.slice(
            0, boundary
          );

          buffer = buffer.slice(
            boundary + 2
          );

          if (!await processFrame(frame)) {

            return;
          }
        }
      }

    } catch {

      // Stream failures do not prove revocation.

    } finally {

      clearTimeout(watchdog);

      abort.abort();

      if (reader) {

        void reader.cancel().catch(() => {});

        try {

          reader.releaseLock();

        } catch {}
      }

      if (controller === abort) {

        controller = null;
      }

      if (
        reconnect &&
        current(gen, expected)
      ) {

        // Healthy EOF reconnects to the authenticated stream.
        // All abnormal reconnects retain authoritative verification.
        schedule(gen, expected, cleanEof);
      }
    }
  }

  function start() {

    stop();

    const session = currentSession();

    if (

      !session ||

      !TOKEN.test(session.token || "") ||

      !TOKEN.test(session.binding || "")

    ) {

      return false;
    }

    active = true;

    const gen = generation;

    const expected = Object.freeze({

      token: session.token,

      binding: session.binding
    });

    void connect(gen, expected);

    return true;
  }

  return Object.freeze({

    start,

    stop,

    isRunning: () => active
  });
}

module.exports = Object.freeze({

  createNativeSessionEvents
});