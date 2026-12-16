// PAISARULE T154-R179
// Business read refresh only.
// Never use for authentication, session expiry,
// authorization, payment recovery commits or security timers.

const MINIMUM_AWAY_MS = 30000;

export function subscribePaisaruleBusinessFocusRefresh(
  refresh: () => void,
): () => void {

  let disposed = false;

  let awaySince: number | null =
    document.visibilityState !== "visible" ||
    !document.hasFocus()
      ? performance.now()
      : null;

  function markAway(): void {
    if (disposed) return;

    if (awaySince === null) {
      awaySince = performance.now();
    }
  }

  function handleReturn(): void {
    if (
      disposed ||
      document.visibilityState !== "visible" ||
      !document.hasFocus()
    ) {
      return;
    }

    const started = awaySince;

    awaySince = null;

    if (started === null) {
      return;
    }

    const elapsed = performance.now() - started;

    if (elapsed < MINIMUM_AWAY_MS) {
      return;
    }

    refresh();
  }

  function handleVisibility(): void {
    if (document.visibilityState !== "visible") {
      markAway();
      return;
    }

    handleReturn();
  }

  window.addEventListener("blur", markAway);

  window.addEventListener("focus", handleReturn);

  document.addEventListener(
    "visibilitychange",
    handleVisibility,
  );

  return () => {
    disposed = true;

    window.removeEventListener("blur", markAway);

    window.removeEventListener("focus", handleReturn);

    document.removeEventListener(
      "visibilitychange",
      handleVisibility,
    );
  };
}