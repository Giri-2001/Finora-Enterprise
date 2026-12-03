const ADMIN_ORIGIN =
  "https://durgiri-admin.paisarule.com";

type HistoryStatus =
  "ALL" | "PENDING" | "APPROVED" | "REJECTED";

type AdminReadResult =
  | { success: true; data: Record<string, unknown> }
  | { success: false; error: string };

async function readAdmin(
  path: string,
  onUnauthorized: () => void,
  signal?: AbortSignal
): Promise<AdminReadResult> {
  if (
    typeof window === "undefined" ||
    window.location.origin !== ADMIN_ORIGIN
  ) {
    return {
      success: false,
      error: "ADMIN_ORIGIN_NOT_ALLOWED"
    };
  }

  try {
    const response = await fetch(path, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      signal,
      headers: {
        Accept: "application/json"
      }
    });

    if (response.status === 401 ||
        response.status === 403) {
      if (!signal?.aborted) onUnauthorized();

      return {
        success: false,
        error: "ADMIN_SESSION_REQUIRED"
      };
    }

    const contentType =
      response.headers.get("content-type") || "";

    if (
      !response.ok ||
      !contentType.toLowerCase().includes("application/json")
    ) {
      return {
        success: false,
        error: "ADMIN_READ_UNAVAILABLE"
      };
    }

    const data: unknown = await response.json();

    if (
      signal?.aborted ||
      !data ||
      typeof data !== "object" ||
      Array.isArray(data) ||
      !("success" in data) ||
      data.success !== true ||
      !("applications" in data) ||
      !Array.isArray(data.applications)
    ) {
      return {
        success: false,
        error: "ADMIN_RESPONSE_INVALID"
      };
    }

    return {
      success: true,
      data: data as Record<string, unknown>
    };
  } catch {
    return {
      success: false,
      error: "ADMIN_READ_FAILED"
    };
  }
}

export function readCloudPending(
  onUnauthorized: () => void,
  signal?: AbortSignal
) {
  return readAdmin(
    "/registration/admin/applications/pending",
    onUnauthorized,
    signal
  );
}

export function readCloudHistory(
  status: HistoryStatus,
  onUnauthorized: () => void,
  signal?: AbortSignal
) {
  if (!["ALL","PENDING","APPROVED","REJECTED"].includes(status)) {
    return Promise.resolve({
      success: false as const,
      error: "INVALID_HISTORY_STATUS"
    });
  }

  return readAdmin(
    "/registration/admin/applications/history?status=" +
      encodeURIComponent(status) + "&limit=100",
    onUnauthorized,
    signal
  );
}

export type CloudReviewDecision =
  "APPROVED" | "REJECTED";

export type CloudReviewResult =
  | { success: true }
  | {
      success: false;
      error: string;
      uncertain: boolean;
    };

export async function submitCloudReview(
  registrationIntentId: string,
  decision: CloudReviewDecision,
  reason: string,
  onUnauthorized: () => void,
  signal?: AbortSignal
): Promise<CloudReviewResult> {
  const fail = (
    error: string,
    uncertain = false
  ): CloudReviewResult => ({
    success: false,
    error,
    uncertain
  });

  if (
    typeof window === "undefined" ||
    window.location.origin !== ADMIN_ORIGIN
  ) {
    return fail("ADMIN_ORIGIN_NOT_ALLOWED");
  }

  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      .test(registrationIntentId) ||
    !["APPROVED","REJECTED"].includes(decision)
  ) {
    return fail("INVALID_REVIEW_REQUEST");
  }

  const declineReason = reason.trim();

  if (
    decision === "REJECTED" &&
    (declineReason.length < 10 ||
     declineReason.length > 500)
  ) {
    return fail("INVALID_REJECTION_REASON");
  }

  if (
    decision === "APPROVED" &&
    declineReason.length !== 0
  ) {
    return fail("APPROVAL_REASON_NOT_ALLOWED");
  }

  let dispatched = false;

  try {
    const csrfResponse = await fetch(
      "/admin/cloud/v1/csrf",
      {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        signal,
        headers: {
          Accept: "application/json"
        }
      }
    );

    if (
      csrfResponse.status === 401 ||
      csrfResponse.status === 403
    ) {
      if (!signal?.aborted) onUnauthorized();

      return fail("ADMIN_SESSION_REQUIRED");
    }

    if (
      !csrfResponse.ok ||
      !(csrfResponse.headers.get("content-type") || "")
        .toLowerCase().includes("application/json")
    ) {
      return fail("ADMIN_CSRF_UNAVAILABLE");
    }

    const csrf = await csrfResponse.json();

    if (
      !csrf ||
      csrf.success !== true ||
      typeof csrf.csrfToken !== "string" ||
      csrf.csrfToken.length < 10 ||
      csrf.csrfToken.length > 4096
    ) {
      return fail("ADMIN_CSRF_INVALID");
    }

    if (signal?.aborted) {
      return fail("REVIEW_CANCELLED");
    }

    dispatched = true;

    const response = await fetch(
      "/registration/admin/applications/review",
      {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        signal,
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "x-pr-admin-csrf": csrf.csrfToken
        },
        body: JSON.stringify({
          registrationIntentId,
          decision,
          ...(decision === "REJECTED"
            ? { reason: declineReason }
            : {})
        })
      }
    );

    if (
      response.status === 401 ||
      response.status === 403
    ) {
      if (!signal?.aborted) onUnauthorized();

      return fail("ADMIN_SESSION_REQUIRED",true);
    }

    if (
      !response.ok ||
      !(response.headers.get("content-type") || "")
        .toLowerCase().includes("application/json")
    ) {
      return fail(
        "REVIEW_STATUS_RECHECK_REQUIRED",
        true
      );
    }

    const data = await response.json();

    if (
      signal?.aborted ||
      response.status !== 200 ||
      !data ||
      data.success !== true ||
      data.registrationIntentId !== registrationIntentId ||
      data.status !== decision
    ) {
      return fail("REVIEW_OUTCOME_UNCONFIRMED",true);
    }

    return { success: true };

  } catch {
    return fail(
      dispatched
        ? "REVIEW_OUTCOME_UNCONFIRMED"
        : "REVIEW_SERVICE_UNAVAILABLE",
      dispatched
    );
  }
}