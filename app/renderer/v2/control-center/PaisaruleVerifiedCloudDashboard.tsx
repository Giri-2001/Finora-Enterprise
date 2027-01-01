import "./PaisaruleReviewPopupPremium.css";
import { RefreshCw, LogOut, History, ArrowLeft, Users } from "lucide-react";
import PaisaruleSubscribers from "./PaisaruleSubscribers.T2";
import PaisaruleAdminOwnerContact from "./PaisaruleAdminOwnerContact";
import { useCallback, useEffect, useRef, useState } from "react";
import PaisaruleRegistrationHistory from "./PaisaruleRegistrationHistory";
import {
  readCloudPending,
  submitCloudReview,
  type CloudReviewDecision
} from "./paisaruleCloudRegistrationAdminClient";

type Props = {
  onUnauthorized: () => void;
  onLogout: () => void;
};

type PendingRecord = {
  registrationIntentId: string;
  businessName: string;
  branchName: string;
  ownerName?: string;
  ownerEmail?: string;
  ownerMobile?: string;
  approvalStatus: "PENDING";
  remainingSeconds: number;
  reviewDueAt?: string;
};

function isPending(value: unknown): value is PendingRecord {
  if (!value || typeof value !== "object") return false;

  const row = value as Record<string, unknown>;

  return (
    typeof row.registrationIntentId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      .test(row.registrationIntentId) &&
    typeof row.businessName === "string" &&
    typeof row.branchName === "string" &&
    row.approvalStatus === "PENDING" &&
    typeof row.remainingSeconds === "number" &&
    Number.isFinite(row.remainingSeconds)
  );
}

export function PaisaruleVerifiedCloudDashboard({
  onUnauthorized,
  onLogout
}: Props) {
  const [records, setRecords] = useState<PendingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const [historyRevision, setHistoryRevision] = useState(0);
  function resolvePage(): "PENDING" | "HISTORY" | "SUBSCRIBERS" {

    if (window.location.hash === "#subscribers") {
      return "SUBSCRIBERS";
    }

    return window.location.hash === "#review-history"
      ? "HISTORY" : "PENDING";
  }

  const [activePage, setActivePage] =
    useState<"PENDING" | "HISTORY" | "SUBSCRIBERS">(
      resolvePage
    );

  useEffect(() => {
    function syncPage() {
      setActivePage(resolvePage());
      window.scrollTo(0, 0);
    }

    window.addEventListener("hashchange", syncPage);
    return () =>
      window.removeEventListener("hashchange", syncPage);
  }, []);

  function navigatePage(
    next: "PENDING" | "HISTORY" | "SUBSCRIBERS"
  ) {
    window.location.hash =
      next === "SUBSCRIBERS"
        ? "subscribers"
        : next === "HISTORY"
          ? "review-history"
          : "pending";
    setActivePage(next);
    window.scrollTo(0, 0);
  }

  const [reviewTarget, setReviewTarget] =
    useState<PendingRecord | null>(null);

  const [decision, setDecision] =
    useState<CloudReviewDecision>("APPROVED");

  const [reason, setReason] = useState("");
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewMessage, setReviewMessage] = useState("");
  const [reviewUncertain, setReviewUncertain] = useState(false);

  const reviewLock = useRef(false);
  const reviewRequest = useRef<AbortController | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
      reviewRequest.current?.abort();
    };
  }, []);

  const refresh = useCallback(async () => {
    request.current?.abort();

    const controller = new AbortController();
    request.current = controller;

    setLoading(true);
    setRecords([]);
    setError("");

    const result = await readCloudPending(
      onUnauthorized,
      controller.signal
    );

    if (controller.signal.aborted) return;

    if (!result.success) {
      setError("Could not load pending registrations.");
    } else {
      const applications = result.data.applications;

      if (
        !Array.isArray(applications) ||
        !applications.every(isPending)
      ) {
        setError("Invalid registration response.");
      } else {
        setRecords(applications);
      }
    }

    setLoading(false);
  }, [onUnauthorized]);

  useEffect(() => {
    void refresh();

    return () => request.current?.abort();
  }, [refresh]);

  function openReview(
    item: PendingRecord,
    nextDecision: CloudReviewDecision
  ) {
    if (
      reviewLock.current ||
      loading ||
      reviewUncertain
    ) return;

    setReviewTarget(item);
    setDecision(nextDecision);
    setReason("");
    setReviewMessage("");
  }

  async function confirmReview() {
    if (
      !reviewTarget ||
      reviewLock.current ||
      reviewUncertain ||
      loading
    ) return;

    if (
      !records.some(item =>
        item.registrationIntentId ===
          reviewTarget.registrationIntentId &&
        item.approvalStatus === "PENDING"
      )
    ) {
      setReviewMessage(
        "Refresh the application status before reviewing."
      );
      return;
    }

    if (
      decision === "REJECTED" &&
      (reason.trim().length < 10 ||
       reason.trim().length > 500)
    ) {
      setReviewMessage(
        "Enter a rejection reason of 10 to 500 characters."
      );
      return;
    }

    reviewLock.current = true;
    setReviewBusy(true);
    setReviewMessage("");

    const controller = new AbortController();
    reviewRequest.current = controller;

    const timer = window.setTimeout(
      () => controller.abort(),
      25000
    );

    try {
      const result = await submitCloudReview(
        reviewTarget.registrationIntentId,
        decision,
        reason,
        onUnauthorized,
        controller.signal
      );

      if (!mounted.current) return;

      if (result.success) {
        setReviewMessage(
          decision === "APPROVED"
            ? "Business registration approved."
            : "Business registration rejected."
        );
      } else if (result.uncertain) {
        setReviewUncertain(true);

        setReviewMessage(
          "Review outcome not confirmed. " +
          "Check Registration History before any further review."
        );
      } else {
        setReviewMessage(
          "Review not completed. " + result.error
        );
      }

      setReviewTarget(null);
      setReason("");

      // Refresh both server-authoritative views.
      // Never automatically retry a review write.
      void refresh();
      setHistoryRevision(value => value + 1);

    } finally {
      window.clearTimeout(timer);
      reviewLock.current = false;

      if (mounted.current) {
        setReviewBusy(false);
      }
    }
  }

  if (activePage === "SUBSCRIBERS") {

    return (
      <PaisaruleSubscribers
        onUnauthorized={onUnauthorized}
        onLogout={onLogout}
        onBack={() => {
          navigatePage("PENDING");
          void refresh();
        }}
      />
    );
  }

  if (activePage === "HISTORY") {
    return (
      <main
        data-paisarule-cloud-dashboard="verified"
        data-paisarule-admin-page="review-history"
        style={{
          minHeight:"100vh",
          background:"#0f172a",
          color:"#f8fafc",
          padding:"clamp(12px, 3vw, 28px)",
          boxSizing:"border-box",
          fontFamily:"Inter, system-ui, sans-serif"
        }}
      >
        <header style={{
          display:"flex",
          flexWrap:"wrap",
          alignItems:"center",
          justifyContent:"space-between",
          gap:12
        }}>
          <strong style={{color:"#34d399"}}>
            PAISARULE CLOUD
          </strong>

          <div style={{
            display:"flex",
            flexWrap:"wrap",
            gap:10
          }}>
            <button
              type="button"
              className="pr-admin-action"
              onClick={() => {
                navigatePage("PENDING");
                void refresh();
              }}
            >
              <ArrowLeft size={17} aria-hidden="true" />
              Back to Control Center
            </button>

            <button
              type="button"
              className="pr-admin-action pr-admin-signout"
              disabled={reviewBusy}
              onClick={onLogout}
            >
              <LogOut size={17} aria-hidden="true" />
              Sign Out
            </button>
          </div>
        </header>

        <PaisaruleRegistrationHistory
          key={historyRevision}
          cloudOnUnauthorized={onUnauthorized}
        />
      </main>
    );
  }

  return (
    <main
      data-paisarule-cloud-dashboard="verified"
      data-paisarule-admin-page="pending"
      style={{
        minHeight: "100vh",
        background: "#0f172a",
        color: "#f8fafc",
        padding: "clamp(12px, 3vw, 28px)",
        boxSizing: "border-box",
        fontFamily: "Inter, system-ui, sans-serif"
      }}
    >
      <header style={{
        display: "flex",
        justifyContent: "space-between",
        gap: 12,
        flexWrap: "wrap",
        alignItems: "center"
      }}>
        <div>
          <strong style={{color:"#34d399"}}>
            PAISARULE CLOUD
          </strong>
          <h1>Control Center</h1>
          <p>New Business Registration Administration</p>
        </div>
        <div style={{display:"flex", gap:10, flexWrap:"wrap"}}>
          <button
            type="button"
            className="pr-admin-action"
            disabled={reviewBusy}
            onClick={() => navigatePage("SUBSCRIBERS")}
          >
            <Users size={17} aria-hidden="true" />
            Subscribers
          </button>

          <button
            type="button"
            className="pr-admin-action"
            disabled={reviewBusy}
            onClick={() => navigatePage("HISTORY")}
          >
            <History size={17} aria-hidden="true" />
            Review History
          </button>
          <button
            type="button"
            className="pr-admin-action"
            disabled={loading || reviewBusy}
            onClick={() => {
              void refresh();
              setHistoryRevision(value => value + 1);
            }}
          >
            <RefreshCw size={17} aria-hidden="true" />
            Refresh Applications
          </button>
          <button type="button" className="pr-admin-action pr-admin-signout" disabled={reviewBusy} onClick={onLogout}>
            <LogOut size={17} aria-hidden="true" />
            Sign Out
          </button>
        </div>
      </header>

      <section style={{
        background:"#19253d",
        border:"1px solid #334155",
        padding:20,
        borderRadius:14
      }}>
        <h2>Pending Registrations</h2>
        <strong style={{fontSize:30}}>
          {loading ? "Loading..." : error ? "Unavailable" : records.length}
        </strong>
        <p>Approval Window: 24 Hours</p>
        <p>Data Source: Secure Cloud API</p>

        {error && <p role="alert">{error}</p>}

        {!loading && !error && records.length === 0 && (
          <p>No pending registrations.</p>
        )}

        {!loading && !error && records.map(item => (
          <article
            key={item.registrationIntentId}
            style={{
              background:"#101b30",
              border:"1px solid #334155",
              padding:18,
              marginTop:12,
              borderRadius:12,
              overflowWrap:"anywhere"
            }}
          >
            <h3>{item.businessName}</h3>
            <p>Branch: {item.branchName}</p>
            <PaisaruleAdminOwnerContact owner={item} />
            <p>Status: PENDING</p>
            <p>Reference: {item.registrationIntentId}</p>
            <p>
              Review remaining: {
                Math.floor(Math.max(0,item.remainingSeconds) / 3600)
              }h {
                Math.floor((Math.max(0,item.remainingSeconds) % 3600) / 60)
              }m
            </p>
            <button
              type="button"
              disabled={reviewBusy || loading || reviewUncertain}
              onClick={() => openReview(item,"APPROVED")}
              style={{
                background:"#065f46",
                color:"#ffffff",
                border:"1px solid #34d399",
                borderRadius:8,
                padding:"10px 18px"
              }}
            >
              Approve
            </button>
            {" "}
            <button
              type="button"
              disabled={reviewBusy || loading || reviewUncertain}
              onClick={() => openReview(item,"REJECTED")}
              style={{
                background:"#7f1d1d",
                color:"#ffffff",
                border:"1px solid #fb7185",
                borderRadius:8,
                padding:"10px 18px"
              }}
            >
              Reject
            </button>
          </article>
        ))}
      </section>

      {reviewMessage && (
        <p role="status" aria-live="polite">
          {reviewMessage}
        </p>
      )}

      {reviewUncertain && (
        <section style={{
          padding:16,
          border:"1px solid #fbbf24",
          borderRadius:10,
          marginTop:16
        }}>
          <p>
            Review actions are locked because the previous
            outcome could not be confirmed.
            Check History before signing out and reconnecting.
          </p>
        </section>
      )}

      {reviewTarget && (
        <section
          role="dialog"
          aria-modal="true"
          aria-labelledby="cloud-review-title"
          style={{
            position:"fixed",
            inset:0,
            zIndex:1000,
            background:"rgba(2,6,23,0.88)",
            display:"grid",
            placeItems:"center",
            padding:16
          }}
        >
          <div style={{
            width:"100%",
            maxWidth:480,
            maxHeight:"90vh",
            overflowY:"auto",
            boxSizing:"border-box",
            padding:24,
            borderRadius:14,
            background:"#19253d",
            border:"1px solid #475569"
          }}>
            <h2 id="cloud-review-title">
              {decision === "APPROVED"
                ? "Confirm Business Approval"
                : "Confirm Business Rejection"}
            </h2>

            <h3>{reviewTarget.businessName}</h3>
            <p>Branch: {reviewTarget.branchName}</p>
            <p>Current Status: PENDING</p>

            {decision === "REJECTED" ? (
              <label>
                Rejection Reason (Required)
                <textarea data-pr-review-input="reason" placeholder="Enter the reason for rejecting this business application..."
                  value={reason}
                  disabled={reviewBusy}
                  onChange={event =>
                    setReason(event.target.value.slice(0,500))
                  }
                  rows={4}
                  maxLength={500}
                  style={{
                    display:"block",
                    width:"100%",
                    boxSizing:"border-box",
                    marginTop:8,
                    padding:12
                  }}
                />
                <span>{reason.trim().length}/500</span>
              </label>
            ) : (
              <p>
                Approval records the administrative decision.
                It does not automatically activate Owner Login.
              </p>
            )}

            <div style={{
              display:"flex",
              flexWrap:"wrap",
              gap:12,
              marginTop:20
            }}>
              <button data-pr-review-button="cancel"
                type="button"
                disabled={reviewBusy}
                onClick={() => {
                  if (!reviewLock.current) {
                    setReviewTarget(null);
                    setReason("");
                  }
                }}
              >
                Cancel
              </button>

              <button data-pr-review-button="confirm" data-pr-review-decision={(decision === "APPROVED") ? "approve" : "reject"}
                type="button"
                disabled={
                  reviewBusy ||
                  reviewUncertain ||
                  loading ||
                  (decision === "REJECTED" &&
                    reason.trim().length < 10)
                }
                onClick={() => {
                  void confirmReview();
                }}
              >
                {reviewBusy
                  ? "Processing..."
                  : decision === "APPROVED"
                    ? "Confirm Approval"
                    : "Confirm Rejection"}
              </button>
            </div>
          </div>
        </section>
      )}


    </main>
  );
}