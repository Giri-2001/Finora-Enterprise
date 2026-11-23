"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRegistrationAutoApprovalScheduler
} = require("./registrationAutoApprovalScheduler");

test("D450-01 requires a trusted worker", () => {
  assert.throws(
    () => createRegistrationAutoApprovalScheduler(),
    /AUTO_APPROVAL_WORKER_REQUIRED/
  );
});

test("D450-02 rejects unsafe polling intervals", () => {
  assert.throws(
    () => createRegistrationAutoApprovalScheduler({
      worker: { runOnce: async () => ({}) },
      intervalMs: 100
    }),
    /INVALID_SCHEDULER_INTERVAL/
  );
});

test("D450-03 starts once and stops cleanly", () => {
  let scheduled = 0;
  let cancelled = 0;

  const scheduler = createRegistrationAutoApprovalScheduler({
    worker: { runOnce: async () => ({ status: "COMPLETED" }) },
    setIntervalFn: () => {
      scheduled += 1;
      return scheduled;
    },
    clearIntervalFn: () => {
      cancelled += 1;
    }
  });

  assert.equal(scheduler.isStarted(), false);
  assert.equal(scheduler.start(), true);
  assert.equal(scheduler.start(), false);
  assert.equal(scheduler.isStarted(), true);
  assert.equal(scheduled, 1);
  assert.equal(scheduler.stop(), true);
  assert.equal(scheduler.stop(), false);
  assert.equal(cancelled, 1);
});

test("D450-04 invokes worker without database writes in test", async () => {
  let calls = 0;

  const scheduler = createRegistrationAutoApprovalScheduler({
    worker: {
      runOnce: async () => {
        calls += 1;
        return { status: "COMPLETED" };
      }
    }
  });

  const result = await scheduler.runNow();

  assert.equal(result.status, "COMPLETED");
  assert.equal(calls, 1);
  assert.equal(scheduler.isStarted(), false);
});

test("D450-05 prevents overlapping executions", async () => {
  let release;

  const pending = new Promise((resolve) => {
    release = resolve;
  });

  const scheduler = createRegistrationAutoApprovalScheduler({
    worker: {
      runOnce: async () => {
        await pending;
        return { status: "COMPLETED" };
      }
    }
  });

  const first = scheduler.runNow();
  const second = await scheduler.runNow();

  assert.equal(second.status, "ALREADY_RUNNING");

  release();

  const completed = await first;

  assert.equal(completed.status, "COMPLETED");
});

test("D450-06 handles failure and permits retry", async () => {
  let calls = 0;
  let errors = 0;

  const scheduler = createRegistrationAutoApprovalScheduler({
    worker: {
      runOnce: async () => {
        calls += 1;

        if (calls === 1) {
          throw new Error("TEMPORARY_DB_FAILURE");
        }

        return { status: "COMPLETED" };
      }
    },
    onError: () => {
      errors += 1;
    }
  });

  assert.equal((await scheduler.runNow()).status, "FAILED");
  assert.equal((await scheduler.runNow()).status, "COMPLETED");
  assert.equal(errors, 1);
});

test("D450-07 timer callback runs worker", async () => {
  let callback;
  let calls = 0;

  const scheduler = createRegistrationAutoApprovalScheduler({
    worker: {
      runOnce: async () => {
        calls += 1;
        return { status: "COMPLETED" };
      }
    },
    setIntervalFn: (fn) => {
      callback = fn;
      return 1;
    },
    clearIntervalFn: () => {}
  });

  assert.equal(scheduler.start(), true);

  callback();

  // Flush promise continuation without real timers.
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(calls, 1);
  assert.equal(scheduler.stop(), true);
});