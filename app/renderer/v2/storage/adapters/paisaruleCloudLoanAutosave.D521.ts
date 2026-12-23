export type CloudLoanAutosaveState =
  "IDLE" |
  "PENDING" |
  "SAVING" |
  "SAVED" |
  "BLOCKED" |
  "CLOSED";

export function createCloudLoanAutosave(
  delayMs = 800,
  onStateChange?: (state: CloudLoanAutosaveState) => void,
) {

  let state: CloudLoanAutosaveState = "IDLE";

  function publishState(
    next: CloudLoanAutosaveState,
  ): void {

    if (state === next) {
      return;
    }

    state = next;

    try {
      onStateChange?.(next);
    } catch {
      // UI observers must not affect write confirmation.
    }
  }

  let timer: ReturnType<typeof setTimeout> | null =
    null;

  let active = false;

  let closed = false;

  let blocked = false;

  let confirmedKey = "";

  let queued: {
    key: string;
    save: () => Promise<boolean | "SUPERSEDED">;
  } | null = null;

  function clearTimer(): void {

    if (timer !== null) {

      clearTimeout(timer);

      timer = null;
    }
  }

  function arm(): void {

    clearTimer();

    if (
      closed ||
      blocked ||
      active ||
      !queued
    ) {
      return;
    }

    if (queued.key === confirmedKey) {

      queued = null;

      publishState("SAVED");

      return;
    }

    publishState("PENDING");

    timer = setTimeout(() => {

      timer = null;

      void run();

    }, delayMs);
  }

  async function run(): Promise<void> {

    if (
      closed ||
      blocked ||
      active ||
      !queued
    ) {
      return;
    }

    const operation = queued;

    queued = null;

    if (operation.key === confirmedKey) {

      publishState("SAVED");

      return;
    }

    active = true;

    publishState("SAVING");

    try {

      const confirmed =
        await operation.save();

      if (closed) {
        return;
      }

      if (confirmed === "SUPERSEDED") {

        // No write was attempted for this obsolete snapshot.
        // Never claim server confirmation for it.

        if (!queued) {
          publishState("IDLE");
        }

        return;
      }

      if (!confirmed) {

        blocked = true;

        queued = null;

        publishState("BLOCKED");

        return;
      }

      confirmedKey = operation.key;

      publishState("SAVED");

    } catch {

      if (!closed) {

        blocked = true;

        queued = null;

        publishState("BLOCKED");
      }

    } finally {

      active = false;

      if (!closed && !blocked) {
        arm();
      }
    }
  }

  function schedule(
    key: string,
    save: () => Promise<boolean | "SUPERSEDED">,
  ): boolean {

    if (
      closed ||
      blocked ||
      !key
    ) {
      return false;
    }

    if (
      queued?.key === key &&
      (timer !== null || active)
    ) {

      queued = { key, save };

      return true;
    }

    queued = { key, save };

    arm();

    return true;
  }

  function cancelPending(): void {

    clearTimer();

    queued = null;

    if (!active && !blocked && !closed) {

      publishState(confirmedKey
        ? "SAVED"
        : "IDLE");
    }
  }

  function acceptConfirmed(
    key: string,
  ): boolean {

    if (closed || active || !key) {
      return false;
    }

    clearTimer();

    queued = null;

    blocked = false;

    confirmedKey = key;

    publishState("SAVED");

    return true;
  }

  function snapshot() {

    return Object.freeze({
      state,
      active,
      blocked,
      closed,
    });
  }

  function close(): void {

    closed = true;

    clearTimer();

    queued = null;

    confirmedKey = "";

    publishState("CLOSED");
  }

  return Object.freeze({

    schedule,

    cancelPending,

    acceptConfirmed,

    snapshot,

    close
  });
}