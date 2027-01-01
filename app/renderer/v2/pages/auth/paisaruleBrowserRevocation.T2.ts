type ExpectedSession = {
  binding: string;
  ownerId: string;
  businessId: string;
  branchId: string;
};

type Evidence = "ACTIVE" | "ENDED" | "UNKNOWN";

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function classifyBrowserSession(
  status: number,
  value: any,
  expected: ExpectedSession
): Evidence {
  if (!value || typeof value !== "object") {
    return "UNKNOWN";
  }

  if (
    status === 401 &&
    value.success === false &&
    (
      value.error === undefined ||
      value.status === undefined ||
      value.error === value.status
    ) &&
    ["SESSION_INVALID", "SESSION_REQUIRED", "OWNER_SESSION_INVALID"]
      .includes(value.error ?? value.status)
  ) {
    return "ENDED";
  }

  if (
    status === 200 &&
    value.success === true &&
    value.authenticated === false &&
    value.status === "NOT_AUTHENTICATED"
  ) {
    return "ENDED";
  }

  if (
    status !== 200 ||
    value.success !== true ||
    value.status !== "OWNER_SESSION_VALID" ||
    value.role !== "OWNER" ||
    typeof value.binding !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.binding) ||
    ![value.ownerId, value.businessId, value.branchId]
      .every(item => typeof item === "string" && UUID.test(item)) ||
    !Number.isFinite(Date.parse(value.expiresAt)) ||
    !Number.isFinite(Date.parse(value.databaseNow)) ||
    Date.parse(value.expiresAt) <= Date.parse(value.databaseNow)
  ) {
    return "UNKNOWN";
  }

  if (
    value.binding !== expected.binding ||
    value.ownerId !== expected.ownerId ||
    value.businessId !== expected.businessId ||
    value.branchId !== expected.branchId
  ) {
    return "ENDED";
  }

  return "ACTIVE";
}

export function watchBrowserOwnerRevocation(
  expected: ExpectedSession,
  onConfirmedEnd: () => void
): () => void {
  let stopped = false;
  let pending: AbortController | null = null;
  let source: EventSource | null = null;
  let interval: number | undefined;

  function stop(): void {
    if (stopped) return;

    stopped = true;
    pending?.abort();
    source?.close();

    if (interval !== undefined) {
      window.clearInterval(interval);
    }

    window.removeEventListener("focus", visibleProbe);
    window.removeEventListener("online", visibleProbe);

    document.removeEventListener(
      "visibilitychange",
      visibleProbe
    );
  }

  async function probe(): Promise<void> {
    if (stopped || pending) return;

    const controller = new AbortController();

    pending = controller;

    const timer = window.setTimeout(
      () => controller.abort(),
      6000
    );

    try {
      const response = await fetch("/owner/auth/session", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "no-referrer",
        headers: {
          Accept: "application/json",
          "X-Paisarule-Browser-Session": "1",
          "X-Paisarule-Session-Status-Only": "1",
          "X-Paisarule-Session-Binding": expected.binding
        },
        signal: controller.signal
      });

      if (
        stopped ||
        controller.signal.aborted ||
        !/^application\/json(?:;|$)/i.test(
          response.headers.get("content-type") || ""
        )
      ) return;

      const data = await response.json();

      if (stopped || controller.signal.aborted) return;

      if (
        classifyBrowserSession(
          response.status,
          data,
          expected
        ) === "ENDED"
      ) {
        stop();
        onConfirmedEnd();
      }
    } catch {
      // Transport failure is not proof of revocation.
      // Existing Reception network protection remains authoritative.
    } finally {
      window.clearTimeout(timer);

      if (pending === controller) {
        pending = null;
      }
    }
  }

  function visibleProbe(): void {
    if (document.visibilityState === "visible") {
      void probe();
    }
  }

  // Event notifications are hints, never authentication evidence.
  // Confirm every event using a fresh, read-only session request.
  if (typeof window.EventSource === "function") {
    try {
      source = new EventSource("/owner/auth/session/events");

      source.addEventListener("session-revoked", () => {
        void probe();
      });

      source.addEventListener("session-revalidate", () => {
        void probe();
      });

      source.onerror = () => {
        source?.close();
        source = null;

        void probe();
      };
    } catch {
      source = null;
    }
  }

  // Bounded single-flight fallback, including lost event delivery.
  interval = window.setInterval(visibleProbe, 5000);

  window.addEventListener("focus", visibleProbe);
  window.addEventListener("online", visibleProbe);

  document.addEventListener(
    "visibilitychange",
    visibleProbe
  );

  void probe();

  return stop;
}