"use strict";

// PAISARULE D450
// Internal server-side scheduler.
// No automatic startup, HTTP endpoint, or email delivery.

function createRegistrationAutoApprovalScheduler({
  worker,
  intervalMs = 60000,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
  onError = () => {}
} = {}) {
  if (!worker || typeof worker.runOnce !== "function") {
    throw new Error("AUTO_APPROVAL_WORKER_REQUIRED");
  }

  if (
    !Number.isInteger(intervalMs) ||
    intervalMs < 10000 ||
    intervalMs > 3600000
  ) {
    throw new Error("INVALID_SCHEDULER_INTERVAL");
  }

  if (
    typeof setIntervalFn !== "function" ||
    typeof clearIntervalFn !== "function" ||
    typeof onError !== "function"
  ) {
    throw new Error("INVALID_SCHEDULER_DEPENDENCIES");
  }

  let timer = null;
  let running = false;

  async function runNow() {
    if (running) {
      return { status: "ALREADY_RUNNING" };
    }

    running = true;

    try {
      return await worker.runOnce();
    } catch (error) {
      try {
        onError(error);
      } catch {
        // Logging failure must not break the scheduler.
      }

      return { status: "FAILED" };
    } finally {
      running = false;
    }
  }

  function start() {
    if (timer !== null) {
      return false;
    }

    timer = setIntervalFn(() => {
      void runNow();
    }, intervalMs);

    return true;
  }

  function stop() {
    if (timer === null) {
      return false;
    }

    clearIntervalFn(timer);
    timer = null;
    return true;
  }

  function isStarted() {
    return timer !== null;
  }

  return Object.freeze({
    start,
    stop,
    runNow,
    isStarted
  });
}

module.exports = Object.freeze({
  createRegistrationAutoApprovalScheduler
});