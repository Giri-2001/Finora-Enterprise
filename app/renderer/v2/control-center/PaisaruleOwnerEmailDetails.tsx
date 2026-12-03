import {
  useEffect,
  useRef,
  useState
} from "react";

import {
  Mail,
  RefreshCw,
  Send,
  History,
  ShieldCheck
} from "lucide-react";

const ORIGIN =
  "https://durgiri-admin.paisarule.com";

const BASE =
  "/registration/admin/applications/email";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const statuses = [
  "QUEUED",
  "SENDING",
  "PROVIDER_ACCEPTED",
  "DELIVERED",
  "DELIVERY_FAILED",
  "DELIVERY_UNCERTAIN",
  "BOUNCED",
  "CANCELLED",
  "VERIFICATION_REQUIRED",
  "SUPPRESSED",
  "COMPLAINT_REVIEW_REQUIRED",
  "CONFLICTING_PROVIDER_EVIDENCE",
  "PROVIDER_FAILED",
  "DELIVERY_DELAYED"
];

type Delivery = {
  deliveryId: string;
  decision: string;
  deliveryKind: string;
  templateKind: string;
  status: string;
  requestedAt: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  deliveryVerifiedAt: string | null;
  failedAt: string | null;
  attemptCount: number;
  safetyHold: boolean;
};

type EmailHistory = {
  success: true;
  status: "EMAIL_HISTORY_READY";
  registrationIntentId: string;
  registeredEmail: string;
  recipientVerified: boolean;
  approvalStatus: string;
  total: number;
  totalAttempts: number;
  retryCount: number;
  resendCount: number;
  limit: number;
  offset: number;
  latest: Delivery | null;
  deliveries: Delivery[];
  actions: {
    retryAllowed: boolean;
    resendAllowed: boolean;
    actionBlockReason: string | null;
  };
};

type Action = "RETRY" | "RESEND";

type Confirmation = {
  action: Action;
  parentDeliveryId: string;
  requestId: string;
};

const card: React.CSSProperties = {
  background: "#0f172a",
  border: "1px solid #475569",
  borderRadius: 12,
  padding: 16,
  marginTop: 18,
  color: "#e2e8f0"
};

const button: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 8,
  padding: "10px 13px",
  border: "1px solid #475569",
  borderRadius: 8,
  background: "#25344e",
  color: "#f8fafc",
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer"
};

const fields: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns:
    "repeat(auto-fit,minmax(min(100%,180px),1fr))",
  gap: 14,
  marginTop: 15
};

function asObject(
  value: unknown
): Record<string, unknown> | null {

  return value &&
    typeof value === "object" &&
    !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function count(value: unknown): boolean {

  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0;
}

function validTime(value: unknown): boolean {

  return value === null ||
    (
      typeof value === "string" &&
      Number.isFinite(Date.parse(value))
    );
}

function validDelivery(value: unknown): value is Delivery {

  const row = asObject(value);

  if (!row) return false;

  return (
    typeof row.deliveryId === "string" &&
    UUID.test(row.deliveryId) &&
    ["APPROVED","REJECTED"].includes(
      String(row.decision)
    ) &&
    ["AUTOMATIC","RETRY","RESEND"].includes(
      String(row.deliveryKind)
    ) &&
    [
      "OWNER_SETUP",
      "APPROVAL_CONFIRMATION",
      "REJECTION_NOTICE"
    ].includes(String(row.templateKind)) &&
    statuses.includes(String(row.status)) &&
    count(row.attemptCount) &&
    typeof row.safetyHold === "boolean" &&
    [
      row.requestedAt,
      row.sentAt,
      row.deliveredAt,
      row.deliveryVerifiedAt,
      row.failedAt
    ].every(validTime)
  );
}

function validHistory(
  value: unknown,
  id: string,
  offset: number
): value is EmailHistory {

  const row = asObject(value);

  if (!row) return false;

  const actions = asObject(row.actions);

  return (
    row.success === true &&
    row.status === "EMAIL_HISTORY_READY" &&
    row.registrationIntentId === id &&
    typeof row.registeredEmail === "string" &&
    row.registeredEmail.length <= 254 &&
    typeof row.recipientVerified === "boolean" &&
    ["APPROVED","REJECTED","PENDING"].includes(
      String(row.approvalStatus)
    ) &&
    [
      row.total,
      row.totalAttempts,
      row.retryCount,
      row.resendCount
    ].every(count) &&
    row.limit === 25 &&
    row.offset === offset &&
    (row.latest === null ||
      validDelivery(row.latest)) &&
    Array.isArray(row.deliveries) &&
    row.deliveries.length <= 25 &&
    row.deliveries.every(validDelivery) &&
    !!actions &&
    typeof actions.retryAllowed === "boolean" &&
    typeof actions.resendAllowed === "boolean" &&
    (actions.actionBlockReason === null ||
      typeof actions.actionBlockReason === "string")
  );
}

function formatTime(value?: string | null): string {

  if (!value) return "Not recorded";

  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) {
    return "Unavailable";
  }

  return date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true
  }) + " IST";
}

function statusText(status?: string): string {

  const labels: Record<string,string> = {

    QUEUED: "Queued",

    SENDING: "Sending",

    PROVIDER_ACCEPTED: "Sent - Provider accepted",

    DELIVERED: "Delivered - Provider verified",

    DELIVERY_FAILED: "Delivery failed",

    DELIVERY_UNCERTAIN: "Verification required",

    VERIFICATION_REQUIRED: "Verification required",

    BOUNCED: "Bounced",

    SUPPRESSED: "Suppressed",

    COMPLAINT_REVIEW_REQUIRED:
      "Complaint - Review required",

    CONFLICTING_PROVIDER_EVIDENCE:
      "Conflicting provider evidence",

    PROVIDER_FAILED: "Provider reported failure",

    DELIVERY_DELAYED: "Delivery delayed",

    CANCELLED: "Cancelled"
  };

  return status
    ? labels[status] || "Status unavailable"
    : "No delivery record";
}

async function request(
  path: string,
  onUnauthorized: () => void,
  signal: AbortSignal,
  body?: Record<string, string>
): Promise<unknown> {

  if (
    typeof window === "undefined" ||
    window.location.origin !== ORIGIN
  ) {

    throw Error("ADMIN_ORIGIN_NOT_ALLOWED");
  }

  const headers: Record<string,string> = {
    Accept: "application/json"
  };

  if (body) {

    const csrfResponse = await fetch(
      "/admin/cloud/v1/csrf",
      {
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        signal,
        headers
      }
    );

    if (
      csrfResponse.status === 401 ||
      csrfResponse.status === 403
    ) {

      if (!signal.aborted) onUnauthorized();

      throw Error("ADMIN_SESSION_REQUIRED");
    }

    if (
      !csrfResponse.ok ||
      !(csrfResponse.headers.get("content-type") || "")
        .toLowerCase().includes("application/json")
    ) {

      throw Error("ADMIN_CSRF_UNAVAILABLE");
    }

    const csrf = await csrfResponse.json();

    if (
      !csrf ||
      csrf.success !== true ||
      typeof csrf.csrfToken !== "string" ||
      csrf.csrfToken.length < 10 ||
      csrf.csrfToken.length > 4096
    ) {

      throw Error("ADMIN_CSRF_INVALID");
    }

    headers["Content-Type"] = "application/json";

    headers["x-pr-admin-csrf"] = csrf.csrfToken;
  }

  if (signal.aborted) {
    throw Error("REQUEST_CANCELLED");
  }

  const response = await fetch(BASE + path, {

    method: body ? "POST" : "GET",

    credentials: "same-origin",

    cache: "no-store",

    redirect: "error",

    signal,

    headers,

    ...(body ? {
      body: JSON.stringify(body)
    } : {})
  });

  if (
    response.status === 401 ||
    response.status === 403
  ) {

    if (!signal.aborted) onUnauthorized();

    throw Error("ADMIN_SESSION_REQUIRED");
  }

  if (
    !response.ok ||
    !(response.headers.get("content-type") || "")
      .toLowerCase().includes("application/json")
  ) {

    throw Error("EMAIL_SERVICE_UNAVAILABLE");
  }

  return response.json();
}

export default function PaisaruleOwnerEmailDetails({
  registrationIntentId,
  onUnauthorized
}: {
  registrationIntentId: string;
  onUnauthorized: () => void;
}) {

  const [open,setOpen] = useState(false);

  const [data,setData] =
    useState<EmailHistory | null>(null);

  const [busy,setBusy] = useState(false);

  const [error,setError] = useState("");

  const [notice,setNotice] = useState("");

  const [showHistory,setShowHistory] =
    useState(false);

  const [confirmation,setConfirmation] =
    useState<Confirmation | null>(null);

  const [unconfirmed,setUnconfirmed] =
    useState<Confirmation | null>(null);

  const current = useRef<AbortController | null>(
    null
  );

  const running = useRef(false);

  useEffect(() => {

    return () => {
      current.current?.abort();
    };

  }, []);

  function begin(): AbortController | null {

    if (running.current) return null;

    running.current = true;

    const controller = new AbortController();

    current.current = controller;

    setBusy(true);
    setError("");

    return controller;
  }

  function finish(controller: AbortController) {

    if (current.current === controller) {

      current.current = null;
      running.current = false;

      if (!controller.signal.aborted) {
        setBusy(false);
      }
    }
  }

  async function load(
    offset: number,
    signal: AbortSignal
  ) {

    if (!UUID.test(registrationIntentId)) {
      throw Error("INVALID_REGISTRATION");
    }

    const query = new URLSearchParams({

      registrationIntentId:
        registrationIntentId.toLowerCase(),

      limit: "25",

      offset: String(offset)
    });

    const result = await request(

      "/history?" + query.toString(),

      onUnauthorized,

      signal
    );

    if (
      !validHistory(
        result,
        registrationIntentId.toLowerCase(),
        offset
      )
    ) {

      throw Error("INVALID_EMAIL_HISTORY");
    }

    if (!signal.aborted) {

      setData(result);
    }

    return result;
  }

  async function refresh(offset = 0) {

    const controller = begin();

    if (!controller) return;

    setOpen(true);
    setConfirmation(null);

    try {

      await load(offset,controller.signal);

    } catch {

      if (!controller.signal.aborted) {

        setData(null);

        setError(
          "Email details could not be verified. Refresh to try again."
        );
      }

    } finally {

      finish(controller);
    }
  }

  const latest = data?.latest;

  const eligible = Boolean(

    data &&
    data.recipientVerified &&
    data.approvalStatus !== "PENDING" &&
    latest &&
    !latest.safetyHold &&
    !unconfirmed &&
    !busy
  );

  const retryAllowed = Boolean(

    eligible &&
    data?.actions.retryAllowed &&
    latest?.status === "DELIVERY_FAILED"
  );

  const resendAllowed = Boolean(

    eligible &&
    data?.actions.resendAllowed &&
    latest &&
    [
      "PROVIDER_ACCEPTED",
      "DELIVERED"
    ].includes(latest.status)
  );

  function confirmAction(action: Action) {

    if (
      running.current ||
      !latest ||
      unconfirmed ||
      (
        action === "RETRY"
          ? !retryAllowed
          : !resendAllowed
      )
    ) return;

    setConfirmation({

      action,

      parentDeliveryId: latest.deliveryId,

      requestId: crypto.randomUUID()
    });
  }

  async function submitAction(
    item: Confirmation
  ) {

    const controller = begin();

    if (!controller) return;

    setConfirmation(null);

    // Persist only in component memory.
    // Rechecking uses the same request UUID.
    setUnconfirmed(item);

    setNotice("");

    try {

      const value = asObject(
        await request(

          "/request",

          onUnauthorized,

          controller.signal,

          {
            registrationIntentId,

            parentDeliveryId:
              item.parentDeliveryId,

            requestId:
              item.requestId,

            action:
              item.action
          }
        )
      );

      if (
        !value ||
        value.success !== true ||
        typeof value.deliveryId !== "string" ||
        !UUID.test(value.deliveryId) ||
        (
          value.status === "EMAIL_REQUEST_QUEUED"
            ? value.deliveryStatus !== "QUEUED"
            : value.status !== "REQUEST_ALREADY_RECORDED" ||
              !statuses.includes(
                String(value.deliveryStatus)
              )
        )
      ) {

        throw Error(
          "EMAIL_REQUEST_OUTCOME_UNCONFIRMED"
        );
      }

      if (!controller.signal.aborted) {

        setUnconfirmed(null);

        setNotice(

          value.deliveryStatus === "QUEUED"

            ? "Email request queued. Sending is not yet confirmed."

            : "Existing email request found. See updated history."
        );
      }

      try {

        await load(0,controller.signal);

      } catch {

        if (!controller.signal.aborted) {

          setData(null);

          setError(
            "Request recorded. Refresh to verify the latest status."
          );
        }
      }

    } catch {

      if (!controller.signal.aborted) {

        setError(
          "Request outcome unconfirmed. Do not submit a new request. Recheck the same request ID."
        );
      }

    } finally {

      finish(controller);
    }
  }

  async function reconcile() {

    if (!latest || !data || busy) return;

    const controller = begin();

    if (!controller) return;

    setConfirmation(null);
    setNotice("");

    try {

      const result = asObject(
        await request(

          "/reconcile",

          onUnauthorized,

          controller.signal,

          {
            deliveryId: latest.deliveryId
          }
        )
      );

      if (

        !result ||

        result.success !== true ||

        result.deliveryId !== latest.deliveryId ||

        !statuses.includes(String(result.status)) ||

        typeof result.recorded !== "boolean" ||

        !validTime(result.observedAt)

      ) {

        throw Error(
          "PROVIDER_STATUS_UNCONFIRMED"
        );
      }

      await load(0,controller.signal);

      if (!controller.signal.aborted) {

        setNotice(
          "Provider status checked. Latest recorded evidence is shown below."
        );
      }

    } catch {

      if (!controller.signal.aborted) {

        setData(null);

        setError(
          "Provider verification unavailable. Refresh history before further actions."
        );
      }

    } finally {

      finish(controller);
    }
  }

  function renderField(
    label: string,
    value: string | number
  ) {

    return (
      <div>
        <div style={{
          color: "#94a3b8",
          fontSize: 11,
          marginBottom: 5
        }}>
          {label}
        </div>

        <div style={{
          color: "#f8fafc",
          fontSize: 13,
          overflowWrap: "anywhere"
        }}>
          {value}
        </div>
      </div>
    );
  }

  function actionStyle(
    allowed: boolean
  ): React.CSSProperties {

    return {
      ...button,
      opacity: allowed ? 1 : 0.45,
      cursor:
        allowed ? "pointer" : "not-allowed"
    };
  }

  return (
    <section
      aria-label="Email Delivery Details"
      style={card}
      data-pr-email-management="true"
    >
      <div style={{
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        justifyContent: "space-between",
        gap: 12
      }}>
        <div style={{
          display: "flex",
          alignItems: "center",
          gap: 10
        }}>
          <Mail
            size={20}
            color="#edc65e"
            aria-hidden="true"
          />

          <strong style={{
            fontSize: 14,
            color: "#f8fafc"
          }}>
            Email Delivery Details
          </strong>
        </div>

        <button
          type="button"
          style={actionStyle(!busy)}
          disabled={busy}
          aria-expanded={open}
          onClick={() => {

            if (open) {

              setOpen(false);
              setConfirmation(null);

            } else {

              void refresh();
            }
          }}
        >
          {open ? "Hide Details" : "View Details"}
        </button>
      </div>

      {open && (
        <>
          {busy && (
            <p role="status">
              Processing secure email request...
            </p>
          )}

          {error && (
            <p role="alert" style={{
              color: "#fda4af",
              fontSize: 13
            }}>
              {error}
            </p>
          )}

          {notice && (
            <p role="status" style={{
              color: "#6ee7b7",
              fontSize: 13
            }}>
              {notice}
            </p>
          )}

          {unconfirmed && (
            <button
              type="button"
              disabled={busy}
              style={actionStyle(!busy)}
              onClick={() => {
                void submitAction(unconfirmed);
              }}
            >
              Recheck Same Request
            </button>
          )}

          {data && (
            <>
              <div style={fields}>

                {renderField(
                  "Registered Gmail",
                  data.registeredEmail
                )}

                {renderField(
                  "Gmail Verification",
                  data.recipientVerified
                    ? "Verified"
                    : "Not verified"
                )}

                {renderField(
                  "Email Status",
                  statusText(latest?.status)
                )}

                {renderField(
                  "Sent Time",
                  formatTime(latest?.sentAt)
                )}

                {renderField(
                  "Actual Delivery Time",
                  formatTime(latest?.deliveredAt)
                )}

                {renderField(
                  "Provider Verification Time",
                  formatTime(
                    latest?.deliveryVerifiedAt
                  )
                )}

                {renderField(
                  "Total Delivery Attempts",
                  data.totalAttempts
                )}

                {renderField(
                  "Resend Requests",
                  data.resendCount
                )}

                {renderField(
                  "Retry Requests",
                  data.retryCount
                )}

              </div>

              {latest?.safetyHold && (
                <p role="alert" style={{
                  color: "#fbbf24",
                  fontSize: 13
                }}>
                  Email safety hold. Retry and Resend are unavailable.
                </p>
              )}

              <div style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 9,
                marginTop: 18
              }}>

                <button
                  type="button"
                  disabled={!retryAllowed}
                  style={actionStyle(retryAllowed)}
                  onClick={() => confirmAction("RETRY")}
                >
                  <RefreshCw size={16} />
                  Retry
                </button>

                <button
                  type="button"
                  disabled={!resendAllowed}
                  style={actionStyle(resendAllowed)}
                  onClick={() => confirmAction("RESEND")}
                >
                  <Send size={16} />
                  Resend
                </button>

                <button
                  type="button"
                  disabled={
                    busy ||
                    !latest ||
                    ![
                      "PROVIDER_ACCEPTED",
                      "DELIVERED",
                      "BOUNCED",
                      "SUPPRESSED",
                      "DELIVERY_DELAYED",
                      "PROVIDER_FAILED",
                      "COMPLAINT_REVIEW_REQUIRED",
                      "CONFLICTING_PROVIDER_EVIDENCE"
                    ].includes(latest.status)
                  }
                  style={button}
                  onClick={() => {
                    void reconcile();
                  }}
                >
                  <ShieldCheck size={16} />
                  Refresh Provider Status
                </button>

                <button
                  type="button"
                  disabled={busy}
                  style={button}
                  aria-expanded={showHistory}
                  onClick={() => {
                    setShowHistory(value => !value);
                  }}
                >
                  <History size={16} />
                  Delivery History
                </button>

              </div>

              {confirmation && (
                <div
                  role="group"
                  aria-label="Confirm email request"
                  style={{
                    ...card,
                    borderColor: "#edc65e",
                    background: "#19253d"
                  }}
                >
                  <strong>
                    Confirm {confirmation.action === "RETRY"
                      ? "Retry"
                      : "Resend"}
                  </strong>

                  <p style={{
                    fontSize: 13,
                    overflowWrap: "anywhere"
                  }}>
                    Send an email only to the verified registered Gmail:
                    {" "}{data.registeredEmail}
                  </p>

                  {data.approvalStatus === "APPROVED" && (
                    <p style={{
                      color: "#fbbf24",
                      fontSize: 12
                    }}>
                      If password setup is incomplete, the server may issue a new setup link and invalidate the previous one. Activated accounts receive confirmation only.
                    </p>
                  )}

                  <div style={{
                    display: "flex",
                    gap: 10,
                    flexWrap: "wrap"
                  }}>
                    <button
                      type="button"
                      disabled={busy}
                      style={button}
                      onClick={() => {
                        setConfirmation(null);
                      }}
                    >
                      Cancel
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      style={{
                        ...button,
                        background: "#166534",
                        borderColor: "#22c55e"
                      }}
                      onClick={() => {

                        const item = confirmation;

                        if (item) {
                          void submitAction(item);
                        }
                      }}
                    >
                      Confirm {confirmation.action}
                    </button>
                  </div>
                </div>
              )}

              {showHistory && (
                <div style={{
                  marginTop: 18
                }}>
                  <strong>Delivery History</strong>

                  {data.deliveries.length === 0 && (
                    <p>No recorded deliveries.</p>
                  )}

                  {data.deliveries.map(item => (
                    <div
                      key={item.deliveryId}
                      style={{
                        ...card,
                        marginTop: 10,
                        padding: 12
                      }}
                    >
                      <strong>
                        {item.deliveryKind}
                        {" - "}
                        {statusText(item.status)}
                      </strong>

                      <div style={fields}>

                        {renderField(
                          "Requested",
                          formatTime(item.requestedAt)
                        )}

                        {renderField(
                          "Sent",
                          formatTime(item.sentAt)
                        )}

                        {renderField(
                          "Provider Verified",
                          formatTime(
                            item.deliveryVerifiedAt
                          )
                        )}

                        {renderField(
                          "Attempts",
                          item.attemptCount
                        )}

                      </div>
                    </div>
                  ))}

                  <div style={{
                    display: "flex",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 10,
                    marginTop: 12
                  }}>
                    <button
                      type="button"
                      style={button}
                      disabled={
                        busy || data.offset === 0
                      }
                      onClick={() => {
                        void refresh(
                          Math.max(0,data.offset - 25)
                        );
                      }}
                    >
                      Previous
                    </button>

                    <span style={{fontSize: 12}}>
                      {data.total === 0
                        ? "0 records"
                        : `${data.offset + 1}-${Math.min(
                            data.offset + 25,
                            data.total
                          )} of ${data.total}`}
                    </span>

                    <button
                      type="button"
                      style={button}
                      disabled={
                        busy ||
                        data.offset + 25 >= data.total
                      }
                      onClick={() => {
                        void refresh(data.offset + 25);
                      }}
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          <button
            type="button"
            disabled={busy}
            style={{
              ...actionStyle(!busy),
              marginTop: 15
            }}
            onClick={() => {
              void refresh();
            }}
          >
            <RefreshCw size={16} />
            Refresh Email History
          </button>

          <p style={{
            color: "#94a3b8",
            fontSize: 11,
            marginBottom: 0
          }}>
            Provider acceptance does not confirm inbox delivery.
            All email actions are verified by the server.
          </p>
        </>
      )}
    </section>
  );
}