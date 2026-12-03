import { RefreshCw } from "lucide-react";
import PaisaruleOwnerEmailDetails from "./PaisaruleOwnerEmailDetails";
import PaisaruleAdminOwnerContact from "./PaisaruleAdminOwnerContact";
import { useCallback, useEffect, useRef, useState } from "react";
import { readCloudHistory } from "./paisaruleCloudRegistrationAdminClient";

// PAISARULE_C5_T2_R13_I6
// Registration Review History: READ ONLY.
// No review writes, email actions or production Admin IPC.

type HistoryStatus =
  "ALL" | "PENDING" | "APPROVED" | "REJECTED";

type HistoryRecord = {
  registrationIntentId: string;
  businessName: string;
  branchName: string;
  ownerName?: string;
  ownerEmail?: string;
  ownerMobile?: string;
  approvalStatus: "PENDING" | "APPROVED" | "REJECTED";
  submittedAt: string;
  reviewDueAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  declineReason: string | null;
};

const filters: HistoryStatus[] = [
  "ALL",
  "PENDING",
  "APPROVED",
  "REJECTED"
];

const panel: React.CSSProperties = {
  background: "#19253d",
  border: "1px solid #334155",
  borderRadius: 16,
  padding: 20
};

const actionButton: React.CSSProperties = {
  border: "1px solid #475569",
  borderRadius: 9,
  padding: "10px 15px",
  color: "#f8fafc",
  background: "#25344e",
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer"
};

function formatDate(value: string | null): string {
  if (!value) {
    return "Not reviewed";
  }

  const parsed = new Date(value);

  if (!Number.isFinite(parsed.getTime())) {
    return "Date unavailable";
  }

  return parsed.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true
  }) + " IST";
}

function validHistoryRecord(value: unknown): value is HistoryRecord {
  if (!value || typeof value !== "object") {
    return false;
  }

  const row = value as Record<string, unknown>;

  return (
    typeof row.registrationIntentId === "string" &&
    typeof row.businessName === "string" &&
    typeof row.branchName === "string" &&
    ["PENDING", "APPROVED", "REJECTED"].includes(
      String(row.approvalStatus)
    ) &&
    typeof row.submittedAt === "string" &&
    typeof row.reviewDueAt === "string" &&
    (row.reviewedAt === null ||
      typeof row.reviewedAt === "string") &&
    (row.reviewedBy === null ||
      typeof row.reviewedBy === "string") &&
    (row.declineReason === null ||
      typeof row.declineReason === "string")
  );
}

function statusColor(status: HistoryRecord["approvalStatus"]) {
  if (status === "APPROVED") {
    return "#6ee7b7";
  }

  if (status === "REJECTED") {
    return "#fda4af";
  }

  return "#fbbf24";
}

export default function PaisaruleRegistrationHistory({
  cloudOnUnauthorized
}: {
  cloudOnUnauthorized?: () => void;
} = {}) {
  const cloudRequest = useRef<AbortController | null>(null);
  const [status, setStatus] =
    useState<HistoryStatus>("ALL");

  const [records, setRecords] =
    useState<HistoryRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");

    cloudRequest.current?.abort();
    const controller = new AbortController();
    cloudRequest.current = controller;

    try {
      const result = await (async () => {
        if (cloudOnUnauthorized) {
          return readCloudHistory(
            status,
            cloudOnUnauthorized,
            controller.signal
          );
        }

        const bridge = window.finoraControlCenter;

        if (
          !bridge ||
          typeof bridge.getRegistrationReviewHistory !== "function"
        ) {
          throw new Error("HISTORY_BRIDGE_MISSING");
        }

        return bridge.getRegistrationReviewHistory({
          status,
          limit: 100
        });
      })();

      if (controller.signal.aborted) return;

      if (!result.success || !result.data) {
        const code =
          "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "HISTORY_READ_FAILED";

        throw new Error(code);
      }

      const payload = result.data;
      const applications = payload.applications;

      if (
        payload.status !== status ||
        !Array.isArray(applications) ||
        applications.length > 100 ||
        payload.count !== applications.length ||
        !applications.every(validHistoryRecord)
      ) {
        throw new Error("INVALID_HISTORY_RESPONSE");
      }

      setRecords(applications);
      setLastUpdated(
        new Date().toLocaleTimeString("en-IN", {
          timeZone: "Asia/Kolkata"
        })
      );
    } catch (failure) {
      if (controller.signal.aborted) return;
      setRecords([]);

      const code =
        failure instanceof Error &&
        /^[A-Z][A-Z0-9_]{2,80}$/.test(failure.message)
          ? failure.message
          : "HISTORY_READ_FAILED";

      setError(code);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [status, cloudOnUnauthorized]);

  useEffect(() => {
    void refresh();
    return () => cloudRequest.current?.abort();
  }, [refresh]);

  return (
    <section
      aria-label="Registration Review History"
      style={{ marginTop: 28 }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 16,
          marginBottom: 15
        }}
      >
        <div>
          <div
            style={{
              color: "#93c5fd",
              fontSize: 11,
              fontWeight: 800,
              letterSpacing: 2,
              marginBottom: 7
            }}
          >
            PAISARULE CLOUD ADMINISTRATION
          </div>

          <h2
            style={{
              fontSize: 23,
              color: "#f8fafc",
              margin: "0 0 7px"
            }}
          >
            Registration Review History
          </h2>

          <p
            style={{
              margin: 0,
              color: "#94a3b8",
              fontSize: 13
            }}
          >
            Server-authoritative application history
          </p>
        </div>

        <button
          type="button"
          onClick={() => { void refresh(); }}
          disabled={loading}
          className="pr-admin-action"
          style={{
            ...actionButton,
            opacity: loading ? 0.55 : 1
          }}
        >
          <RefreshCw size={17} aria-hidden="true" />
          {loading ? "Loading..." : "Refresh History"}
        </button>
      </div>

      <div
        role="group"
        aria-label="History status filters"
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 9,
          marginBottom: 17
        }}
      >
        {filters.map((filter) => (
          <button
            key={filter}
            type="button"
            onClick={() => setStatus(filter)}
            aria-pressed={status === filter}
            style={{
              ...actionButton,
              background:
                status === filter ? "#1d4ed8" : "#1e293b",
              borderColor:
                status === filter ? "#60a5fa" : "#475569"
            }}
          >
            {filter === "ALL"
              ? "All"
              : filter.charAt(0) +
                filter.slice(1).toLowerCase()}
          </button>
        ))}
      </div>

      <div
        style={{
          ...panel,
          marginBottom: 15,
          display: "flex",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          alignItems: "center"
        }}
      >
        <div>
          <div style={{ color: "#94a3b8", fontSize: 12 }}>
            {status === "ALL" ? "Recent applications" : status}
          </div>

          <div
            style={{
              color: "#f8fafc",
              fontSize: 28,
              fontWeight: 800,
              marginTop: 5
            }}
          >
            {loading ? "..." : records.length}
          </div>
        </div>

        <div style={{ color: "#94a3b8", fontSize: 12 }}>
          {lastUpdated
            ? "Last refreshed: " + lastUpdated + " IST"
            : "Waiting for first refresh"}
          <div style={{ marginTop: 5 }}>
            Latest 100 applications maximum
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            padding: 15,
            borderRadius: 10,
            border: "1px solid #b45309",
            background: "#38251b",
            color: "#fde68a",
            fontSize: 13,
            marginBottom: 15
          }}
        >
          Could not load Registration History.
          {" Error: " + error}
        </div>
      )}

      {!loading && !error && records.length === 0 && (
        <div style={panel}>
          <div style={{ color: "#e2e8f0", fontWeight: 700 }}>
            No registrations found
          </div>

          <p
            style={{
              color: "#94a3b8",
              fontSize: 13,
              marginBottom: 0
            }}
          >
            No applications match the selected status.
          </p>
        </div>
      )}

      {!loading && !error && records.map((item) => (
        <article
          key={item.registrationIntentId}
          style={{
            ...panel,
            marginBottom: 12
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
              alignItems: "center"
            }}
          >
            <h3
              style={{
                margin: 0,
                fontSize: 18,
                color: "#f8fafc"
              }}
            >
              {item.businessName}
            </h3>

            <span
              style={{
                color: statusColor(item.approvalStatus),
                background: "#0f172a",
                border: "1px solid #475569",
                borderRadius: 20,
                padding: "5px 11px",
                fontSize: 11,
                fontWeight: 800
              }}
            >
              {item.approvalStatus}
            </span>
          </div>

          <p
            style={{
              color: "#cbd5e1",
              fontSize: 13,
              marginTop: 10
            }}
          >
            Branch: {item.branchName}
          </p>
          {cloudOnUnauthorized && (
            <PaisaruleAdminOwnerContact owner={item} />
          )}

          <div
            style={{
              display: "grid",
              gridTemplateColumns:
                "repeat(auto-fit, minmax(min(100%, 185px), 1fr))",
              gap: 13,
              marginTop: 17
            }}
          >
            <div>
              <div style={{ color: "#94a3b8", fontSize: 11 }}>
                Submitted
              </div>
              <div style={{ fontSize: 13, marginTop: 5 }}>
                {formatDate(item.submittedAt)}
              </div>
            </div>

            <div>
              <div style={{ color: "#94a3b8", fontSize: 11 }}>
                Review Deadline
              </div>
              <div style={{ fontSize: 13, marginTop: 5 }}>
                {formatDate(item.reviewDueAt)}
              </div>
            </div>

            <div>
              <div style={{ color: "#94a3b8", fontSize: 11 }}>
                Reviewed At
              </div>
              <div style={{ fontSize: 13, marginTop: 5 }}>
                {formatDate(item.reviewedAt)}
              </div>
            </div>

            <div>
              <div style={{ color: "#94a3b8", fontSize: 11 }}>
                Reviewed By
              </div>
              <div style={{ fontSize: 13, marginTop: 5 }}>
                {item.reviewedBy || "Not reviewed"}
              </div>
            </div>
          </div>

          {item.approvalStatus === "REJECTED" &&
            item.declineReason && (
              <div
                style={{
                  marginTop: 18,
                  padding: 12,
                  borderRadius: 9,
                  border: "1px solid #9f1239",
                  background: "#3d1c2b"
                }}
              >
                <div
                  style={{
                    color: "#fda4af",
                    fontWeight: 800,
                    fontSize: 12
                  }}
                >
                  Rejection Reason
                </div>

                <p
                  style={{
                    color: "#fecdd3",
                    fontSize: 13,
                    marginBottom: 0,
                    whiteSpace: "pre-wrap",
                    overflowWrap: "anywhere"
                  }}
                >
                  {item.declineReason}
                </p>
              </div>
            )}
          {cloudOnUnauthorized &&
            item.approvalStatus !== "PENDING" && (
              <PaisaruleOwnerEmailDetails
                key={item.registrationIntentId}
                registrationIntentId={item.registrationIntentId}
                onUnauthorized={cloudOnUnauthorized}
              />
            )}
        </article>
      ))}

      <p
        style={{
          color: "#64748b",
          fontSize: 12,
          marginTop: 15
        }}
      >
        Review records remain read-only. Email actions require separate server authorization.
      </p>
    </section>
  );
}