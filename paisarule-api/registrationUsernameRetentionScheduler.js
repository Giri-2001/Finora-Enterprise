"use strict";

// PAISARULE R481 E4
// Adaptive scheduling for username security housekeeping.
// No SQL, database credentials or business-data access.

const NORMAL_MS = 300000;
const BACKLOG_MS = 5000;
const BUSY_MS = 30000;
const FAILURE_MS = 60000;
const INITIAL_MS = 30000;
const BATCH_SIZE = 1000;

function nextDelay(outcome) {

  if (!outcome || typeof outcome !== "object") {
    return FAILURE_MS;
  }

  if (outcome.status === "BUSY") {
    return BUSY_MS;
  }

  if (outcome.status !== "COMPLETE") {
    return FAILURE_MS;
  }

  for (const value of [
    outcome.deletedNonces,
    outcome.deletedRateWindows
  ]) {

    if (
      !Number.isInteger(value) ||
      value < 0 ||
      value > BATCH_SIZE
    ) {
      return FAILURE_MS;
    }
  }

  if (
    outcome.deletedNonces === BATCH_SIZE ||
    outcome.deletedRateWindows === BATCH_SIZE
  ) {
    return BACKLOG_MS;
  }

  return NORMAL_MS;
}

function createUsernameRetentionScheduler(options) {

  if (
    !options ||
    !options.retention ||
    typeof options.retention.runOnce !== "function"
  ) {
    throw new TypeError("RETENTION_SERVICE_REQUIRED");
  }

  const retention = options.retention;

  const schedule =
    options.schedule ?? setTimeout;

  const cancel =
    options.cancel ?? clearTimeout;

  const onOutcome =
    options.onOutcome ?? (() => {});

  if (
    typeof schedule !== "function" ||
    typeof cancel !== "function" ||
    typeof onOutcome !== "function"
  ) {
    throw new TypeError("INVALID_SCHEDULER_OPTIONS");
  }

  let active = false;
  let permanentlyStopped = false;
  let timer = null;
  let pending = null;

  function arm(delay) {

    if (
      !active ||
      permanentlyStopped ||
      timer !== null ||
      pending !== null
    ) {
      return;
    }

    timer = schedule(() => {

      timer = null;

      if (!active || permanentlyStopped) {
        return;
      }

      // Defer the execution so pending is assigned
      // before any cleanup code can run.
      pending = Promise.resolve().then(async () => {

        if (!active || permanentlyStopped) {
          return FAILURE_MS;
        }

        let outcome;

        try {

          outcome = await retention.runOnce();

        } catch (_) {

          outcome = {
            status: "UNAVAILABLE",
            deletedNonces: 0,
            deletedRateWindows: 0
          };
        }

        const delay = nextDelay(outcome);

        // Report sanitized values only.
        const safe = {
          status:
            outcome?.status === "COMPLETE" &&
            delay !== FAILURE_MS
              ? "COMPLETE"
              : outcome?.status === "BUSY"
                ? "BUSY"
                : "UNAVAILABLE",

          deletedNonces:
            delay !== FAILURE_MS &&
            outcome?.status === "COMPLETE"
              ? outcome.deletedNonces : 0,

          deletedRateWindows:
            delay !== FAILURE_MS &&
            outcome?.status === "COMPLETE"
              ? outcome.deletedRateWindows : 0,

          nextDelayMs: delay
        };

        try {
          onOutcome(Object.freeze(safe));
        } catch (_) {
          // Logging must not interrupt housekeeping.
        }

        return delay;

      }).then(delay => {

        pending = null;

        arm(delay);

      }, () => {

        pending = null;

        arm(FAILURE_MS);
      });

    }, delay);

    // Housekeeping alone must not keep Node alive.
    if (typeof timer?.unref === "function") {
      timer.unref();
    }
  }

  function start() {

    if (active || permanentlyStopped) {
      return false;
    }

    active = true;

    arm(INITIAL_MS);

    return true;
  }

  async function stop() {

    active = false;
    permanentlyStopped = true;

    if (timer !== null) {

      cancel(timer);

      timer = null;
    }

    const work = pending;

    if (work !== null) {

      await work;
    }
  }

  function status() {

    return Object.freeze({
      active,
      running: pending !== null,
      timerArmed: timer !== null,
      permanentlyStopped
    });
  }

  return Object.freeze({
    start,
    stop,
    status
  });
}

module.exports = Object.freeze({
  createUsernameRetentionScheduler,
  nextDelay,
  NORMAL_MS,
  BACKLOG_MS,
  BUSY_MS,
  FAILURE_MS,
  INITIAL_MS
});