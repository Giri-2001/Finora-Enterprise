import { useEffect, useState } from "react";
import "./PaisarulePendingRegistrations.css";

// PAISARULE C5-T2-R8
// Read-only renderer. Admin authorization MUST occur in Electron Main.
// This component never calls PostgreSQL or a public API directly.

type PendingApplication = {
  registrationIntentId: string;
  businessId: string;
  branchId: string;
  businessName: string;
  branchName: string;
  ownerName: string;
  ownerEmail: string;
  ownerMobile: string;
  username: string;
  approvalStatus: "PENDING";
  submittedAt: string;
  reviewDueAt: string;
  remainingSeconds: number;
  autoApprovalDue: boolean;
  loginReadiness: "AWAITING_APPROVAL";
};

type PendingResponse = {
  success: boolean;
  data?: {
    applications: PendingApplication[];
  };
  error?: string;
};

type PendingBridge = {
  getPendingRegistrationApplications?: () => Promise<PendingResponse>;
};

function getBridge(): PendingBridge | undefined {
  const host = window as unknown as {
    finoraControlCenter?: PendingBridge;
  };
  return host.finoraControlCenter;
}

function readableDate(value: string): string {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "Unavailable";

  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata"
  }).format(timestamp);
}

function countdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const remaining = safe % 60;

  return days > 0
    ? `${days}d ${hours}h ${minutes}m`
    : `${hours}h ${minutes}m ${remaining}s`;
}

export default function PaisarulePendingRegistrations() {
  const [applications, setApplications] = useState<PendingApplication[]>([]);
  const [status, setStatus] = useState<
    "loading" | "ready" | "unavailable" | "error"
  >("loading");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [receivedAt, setReceivedAt] = useState(Date.now());
  const [now, setNow] = useState(Date.now());
  const [refreshIndex, setRefreshIndex] = useState(0);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const bridge = getBridge();

    if (!bridge?.getPendingRegistrationApplications) {
      setStatus("unavailable");
      return;
    }

    setStatus("loading");

    void bridge.getPendingRegistrationApplications()
      .then((result) => {
        if (cancelled) return;

        if (!result?.success ||
            !result.data ||
            !Array.isArray(result.data.applications)) {
          setApplications([]);
          setStatus("error");
          return;
        }

        const valid = result.data.applications.every((item) =>
          item &&
          typeof item.registrationIntentId === "string" &&
          typeof item.businessName === "string" &&
          typeof item.reviewDueAt === "string" &&
          typeof item.remainingSeconds === "number" &&
          Number.isFinite(item.remainingSeconds) &&
          item.remainingSeconds >= 0 &&
          item.approvalStatus === "PENDING"
        );

        if (!valid) {
          setApplications([]);
          setStatus("error");
          return;
        }

        setApplications(result.data.applications);
        setReceivedAt(Date.now());
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) {
          setApplications([]);
          setStatus("error");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [refreshIndex]);

  const elapsed = Math.max(0, Math.floor((now - receivedAt) / 1000));

  const remaining = (application: PendingApplication) =>
    Math.max(0, Math.ceil(application.remainingSeconds - elapsed));

  const query = search.trim().toLowerCase();

  const visible = applications.filter((application) =>
    !query ||
    [
      application.businessName,
      application.branchName,
      application.username,
      application.ownerName,
      application.ownerEmail,
      application.branchId
    ].some((value) => String(value ?? "").toLowerCase().includes(query))
  );

  const selected = applications.find(
    (application) => application.registrationIntentId === selectedId
  );

  return (
    <section
      className="pr-admin-registration"
      aria-label="PAISARULE Business Registration Applications"
    >
      <header className="pr-admin-registration-header">
        <div>
          <span className="pr-admin-registration-eyebrow">
            PAISARULE CONTROL CENTER
          </span>
          <h2>Business Registration Approvals</h2>
          <p>
            Review verified registrations and monitor approval deadlines.
          </p>
        </div>
        <button
          type="button"
          className="pr-admin-registration-refresh"
          onClick={() => setRefreshIndex((value) => value + 1)}
          disabled={status === "loading"}
        >
          Refresh Applications
        </button>
      </header>

      <div className="pr-admin-registration-summary">
        <div>
          <span>Pending Applications</span>
          <strong>{status === "ready" ? applications.length : "—"}</strong>
          <small>Current loaded records</small>
        </div>
        <div>
          <span>Approval Window</span>
          <strong>24 hours</strong>
          <small>From server submission time</small>
        </div>
        <div>
          <span>Login Readiness</span>
          <strong>After Approval</strong>
          <small>Password setup and access checks required</small>
        </div>
      </div>

      {status === "unavailable" && (
        <div className="pr-admin-registration-notice" role="status">
          Secure Admin Bridge is not connected yet.
          Applications are hidden until Main Process authorization is ready.
        </div>
      )}

      {status === "error" && (
        <div className="pr-admin-registration-notice" role="alert">
          Could not securely load applications.
          Check the authorized Admin connection and try Refresh.
        </div>
      )}

      {status === "loading" && (
        <p className="pr-admin-registration-notice" role="status">
          Loading authorized applications...
        </p>
      )}

      {status === "ready" && (
        <>
          <label className="pr-admin-registration-search">
            <span>Search applications</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Business, branch, owner, username or ID"
            />
          </label>

          {visible.length === 0 && (
            <p className="pr-admin-registration-notice">
              No matching pending applications in the loaded records.
            </p>
          )}

          <div className="pr-admin-registration-list">
            {visible.map((application) => {
              const seconds = remaining(application);
              const isDue = seconds === 0;

              return (
                <article
                  key={application.registrationIntentId}
                  className="pr-admin-registration-card"
                >
                  <div className="pr-admin-registration-card-top">
                    <div>
                      <h3>{application.businessName}</h3>
                      <p>{application.branchName} · {application.username}</p>
                    </div>
                    <span className="pr-admin-registration-pending">
                      PENDING
                    </span>
                  </div>

                  <div className="pr-admin-registration-metrics">
                    <div>
                      <span>Auto Review Countdown</span>
                      <strong>
                        {isDue ? "Review Due" : countdown(seconds)}
                      </strong>
                    </div>
                    <div>
                      <span>Scheduled Review</span>
                      <strong>{readableDate(application.reviewDueAt)}</strong>
                    </div>
                    <div>
                      <span>Owner Login</span>
                      <strong>Awaiting Approval</strong>
                    </div>
                  </div>

                  <div className="pr-admin-registration-card-bottom">
                    <span>
                      {isDue
                        ? "Review deadline reached; approval is not confirmed."
                        : "Eligible applications await review."}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedId(
                        selectedId === application.registrationIntentId
                          ? null
                          : application.registrationIntentId
                      )}
                    >
                      {selectedId === application.registrationIntentId
                        ? "Hide Details"
                        : "Review Details"}
                    </button>
                  </div>

                  {selected?.registrationIntentId ===
                    application.registrationIntentId && (
                    <dl className="pr-admin-registration-details">
                      <div>
                        <dt>Business Name</dt>
                        <dd>{application.businessName}</dd>
                      </div>
                      <div>
                        <dt>Branch Name / Office Area</dt>
                        <dd>{application.branchName}</dd>
                      </div>
                      <div>
                        <dt>Unique Username</dt>
                        <dd>{application.username}</dd>
                      </div>
                      <div>
                        <dt>Owner Full Name</dt>
                        <dd>{application.ownerName}</dd>
                      </div>
                      <div>
                        <dt>Verified Gmail Address</dt>
                        <dd>{application.ownerEmail}</dd>
                      </div>
                      <div>
                        <dt>WhatsApp Number</dt>
                        <dd>{application.ownerMobile}</dd>
                      </div>
                      <div>
                        <dt>Business ID</dt>
                        <dd>{application.businessId}</dd>
                      </div>
                      <div>
                        <dt>Branch ID</dt>
                        <dd>{application.branchId}</dd>
                      </div>
                      <div>
                        <dt>Submitted At</dt>
                        <dd>{readableDate(application.submittedAt)}</dd>
                      </div>
                    </dl>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
      <p className="pr-admin-registration-footnote">
        Approval is server-authoritative. Reaching the deadline does not
        activate an account. Manual and automatic approval actions remain
        disabled until their secure backend is connected.
      </p>
    </section>
  );
}