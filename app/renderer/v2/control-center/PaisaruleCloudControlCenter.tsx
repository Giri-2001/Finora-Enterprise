import { useCallback, useEffect, useRef, useState } from "react";
import PaisaruleRegistrationHistory from "./PaisaruleRegistrationHistory";

// PAISARULE C5-T2-R12-C
// New Cloud Administration UI.
// No legacy Production Server, Wallet or Pricing panels.

type PendingApplication = {
  registrationIntentId?: string;
  businessName: string;
  branchName?: string;
  approvalStatus: string;
  remainingSeconds: number;
  reviewDueAt?: string;
  ownerName?: string;
  username?: string;
};

export default function PaisaruleCloudControlCenter() {
  const [applications, setApplications] =
    useState<PendingApplication[]>([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // PAISARULE_C5_T2_R13_F
  // Review UI only. No write IPC is exposed in this stage.
  const [reviewTarget, setReviewTarget] =
    useState<PendingApplication | null>(null);

  const [reviewDecision, setReviewDecision] =
    useState<"APPROVED" | "REJECTED">("APPROVED");

  const [rejectionReason, setRejectionReason] =
    useState("");
  // PAISARULE_C5_T2_R13_H2
  // Read-only connection check. Confirm actions remain disabled.
  const [reviewChecking, setReviewChecking] =
    useState(false);

  const [reviewConnectionResult, setReviewConnectionResult] =
    useState("");

  // PAISARULE_C5_T2_R13_J5_D3
  // Explicitly OFF until separate authorized activation.
  const reviewConfirmEnabled = false;

  const reviewSubmitLock = useRef(false);
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [historyRevision, setHistoryRevision] = useState(0);

  // PAISARULE_R89_ADMIN_PIN
  // UI remains locked until the dedicated PAISARULE
  // Electron Main Process verification bridge is implemented.
  const [adminPin, setAdminPin] = useState("");
  // PAISARULE_R92_EYE_ICON
  const [showAdminPin, setShowAdminPin] = useState(false);
  const [adminVerified, setAdminVerified] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);
  const [pinMessage, setPinMessage] = useState("");
  const adminAccessRef = useRef(false);

  type PaisarulePinBridge = {
    verifyPaisaruleAdminPin?: (
      pin: string
    ) => Promise<{ success: boolean }>;
    disconnectPaisaruleAdmin?: (
    ) => Promise<{ success: boolean }>;
  };

  async function verifyPaisarulePin() {
    if (pinBusy || !/^[0-9]{10}$/.test(adminPin)) return;

    setPinBusy(true);
    setPinMessage("");

    try {
      const bridge = window.finoraControlCenter as
        (typeof window.finoraControlCenter &
          PaisarulePinBridge) | undefined;

      if (
        !bridge ||
        typeof bridge.verifyPaisaruleAdminPin !== "function"
      ) {
        throw new Error("PAISARULE_PIN_BACKEND_NOT_READY");
      }

      const result = await bridge.verifyPaisaruleAdminPin(adminPin);

      if (!result || result.success !== true) {
        throw new Error("ADMIN_PIN_VERIFICATION_FAILED");
      }

      adminAccessRef.current = true;
      setAdminVerified(true);
      setAdminPin("");
    setShowAdminPin(false);
      setPinMessage("PASS: ADMIN VERIFIED");
    } catch {
      adminAccessRef.current = false;
      setAdminVerified(false);
      setPinMessage("FAIL: ADMIN PIN NOT VERIFIED");
    } finally {
      setPinBusy(false);
    }
  }

  async function disconnectPaisarulePin() {
    adminAccessRef.current = false;
    setAdminVerified(false);
    setAdminPin("");
    setShowAdminPin(false);
    setApplications([]);
    setReviewTarget(null);
    setError("");
    setPinMessage("DISCONNECTED - ACCESS LOCKED");

    try {
      const bridge = window.finoraControlCenter as
        (typeof window.finoraControlCenter &
          PaisarulePinBridge) | undefined;

      if (
        !bridge ||
        typeof bridge.disconnectPaisaruleAdmin !== "function"
      ) {
        setPinMessage("LOCAL LOCKED - SERVER REVOKE UNAVAILABLE");
        return;
      }

      const result = await bridge.disconnectPaisaruleAdmin();

      if (!result || result.success !== true) {
        setPinMessage("LOCAL LOCKED - SERVER REVOKE UNCONFIRMED");
      }
    } catch {
      setPinMessage("LOCAL LOCKED - SERVER REVOKE UNCONFIRMED");
    }
  }


  function openReview(
    item: PendingApplication,
    decision: "APPROVED" | "REJECTED"
  ) {
    if (!adminAccessRef.current || reviewSubmitLock.current) return;
    setReviewConnectionResult("");
    setReviewTarget(item);
    setReviewDecision(decision);
    setRejectionReason("");
  }

  function closeReview() {
    if (reviewSubmitLock.current) return;
    setReviewTarget(null);
    setRejectionReason("");
  }


  // PAISARULE_C5_T2_R13_J5_D2_B
  // Verification must NEVER invoke reviewRegistrationApplication.
  // It uses the existing authenticated Pending READ endpoint only.
  async function verifySecureReviewConnection() {
    if (!reviewTarget || reviewChecking) {
      return;
    }

    setReviewConnectionResult("");
    setReviewChecking(true);

    try {
      const bridge = window.finoraControlCenter;

      if (
        !bridge ||
        typeof bridge.getPendingRegistrationApplications !== "function"
      ) {
        throw new Error("CLOUD_ADMIN_READ_BRIDGE_MISSING");
      }

      const result =
        await bridge.getPendingRegistrationApplications();

      if (
        !result.success ||
        !result.data ||
        !Array.isArray(result.data.applications)
      ) {
        throw new Error("LOCAL_ADMIN_READ_UNAVAILABLE");
      }

      const targetId = reviewTarget.registrationIntentId;

      const found = result.data.applications.some(
        (item) =>
          // PAISARULE_R99_TYPE_FIX
          typeof item === "object" &&
          item !== null &&
          "registrationIntentId" in item &&
          "approvalStatus" in item &&
          item.registrationIntentId === targetId &&
          item.approvalStatus === "PENDING"
      );

      if (found) {
        setReviewConnectionResult(
          "PASS: READ_ONLY_ADMIN_CONNECTED - " +
          "APPLICATION STILL PENDING"
        );
      } else {
        setReviewConnectionResult(
          "INFO: READ_ONLY_ADMIN_CONNECTED - " +
          "REFRESH APPLICATION STATUS BEFORE REVIEW"
        );
      }
    } catch {
      setReviewConnectionResult(
        "FAIL: LOCAL_ADMIN_READ_UNAVAILABLE"
      );
    } finally {
      setReviewChecking(false);
    }
  }
  // PAISARULE_C5_T2_R13_J5_D3_CONFIRM
  // Never called by the Read-only Verification button.
  async function confirmRegistrationReview() {
    if (
      !reviewConfirmEnabled ||
      !reviewTarget ||
      reviewSubmitLock.current ||
      reviewSubmitting
    ) {
      return;
    }

    const registrationIntentId =
      reviewTarget.registrationIntentId;

    const uuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

    if (
      typeof registrationIntentId !== "string" ||
      !uuid.test(registrationIntentId) ||
      reviewTarget.approvalStatus !== "PENDING"
    ) {
      setReviewConnectionResult(
        "FAIL: INVALID_PENDING_APPLICATION"
      );
      return;
    }

    const reason = rejectionReason.trim();

    if (
      reviewDecision === "REJECTED" &&
      (reason.length < 10 || reason.length > 500)
    ) {
      setReviewConnectionResult(
        "FAIL: REJECTION_REASON_REQUIRED"
      );
      return;
    }

    const bridge = window.finoraControlCenter;

    if (
      !bridge ||
      typeof bridge.reviewRegistrationApplication !== "function"
    ) {
      setReviewConnectionResult(
        "FAIL: CLOUD_REVIEW_BRIDGE_MISSING"
      );
      return;
    }

    reviewSubmitLock.current = true;
    setReviewSubmitting(true);
    setReviewConnectionResult("");

    try {
      const result = await bridge.reviewRegistrationApplication({
        registrationIntentId,
        decision: reviewDecision,
        ...(reviewDecision === "REJECTED"
          ? { reason }
          : {})
      });

      if (
        result.success &&
        result.data &&
        result.data.registrationIntentId === registrationIntentId &&
        result.data.status === reviewDecision
      ) {
        setReviewConnectionResult(
          "PASS: REVIEW_CONFIRMED"
        );
        setReviewTarget(null);
      } else {
        // A transport failure does NOT prove that DB COMMIT failed.
        // Never automatically retry the write.
        const code =
          !result.success &&
          "error" in result &&
          typeof result.error === "string" &&
          /^[A-Z][A-Z0-9_]{2,80}$/.test(result.error)
            ? result.error
            : "REVIEW_OUTCOME_UNCONFIRMED";

        setReviewConnectionResult(
          "CHECK STATUS BEFORE RETRY: " + code
        );
      }
    } catch {
      setReviewConnectionResult(
        "CHECK STATUS BEFORE RETRY: REVIEW_OUTCOME_UNCONFIRMED"
      );
    } finally {
      reviewSubmitLock.current = false;
      setReviewSubmitting(false);

      // Reconcile both views, even if transport outcome is unclear.
      void refresh();
      setHistoryRevision((value) => value + 1);
    }
  }
  const refresh = useCallback(async () => {
    if (!adminAccessRef.current) {
      setApplications([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");

    try {
      const bridge = window.finoraControlCenter;

      if (!bridge) {
        throw new Error("CLOUD_ADMIN_BRIDGE_MISSING");
      }

      const result =
        await bridge.getPendingRegistrationApplications();

      if (!result.success || !result.data) {
        const errorCode =
          "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "CLOUD_ADMIN_READ_FAILED";

        throw new Error(errorCode);
      }

      const records = result.data.applications;

      if (!Array.isArray(records)) {
        throw new Error("CLOUD_ADMIN_RESPONSE_INVALID");
      }

      if (!adminAccessRef.current) return;
      setApplications(records as PendingApplication[]);
    } catch (error) {
      setApplications([]);

      const code =
        error instanceof Error &&
        /^[A-Z][A-Z0-9_]{2,80}$/.test(error.message)
          ? error.message
          : "CLOUD_ADMIN_REQUEST_FAILED";

      setError(
        "Could not load registrations. Error: " + code
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (adminVerified) {
      void refresh();
    }
  }, [adminVerified, refresh]);

  const card: React.CSSProperties = {
    background: "#19253d",
    border: "1px solid #334155",
    borderRadius: 14,
    padding: 22
  };

  const button: React.CSSProperties = {
    background: "#123f37",
    border: "1px solid #10b981",
    borderRadius: 9,
    color: "#ffffff",
    padding: "11px 18px",
    cursor: "pointer",
    fontWeight: 700,
    fontSize: 13
  };

  return (
    <main
      data-paisarule-cloud-control-center="true"
      style={{
        height: "100vh",
        minHeight: 0,
        overflowY: "auto",
        overflowX: "hidden",
        background: "#0f172a",
        color: "#f8fafc",
        padding: "28px",
        fontFamily: "Inter, system-ui, sans-serif",
        boxSizing: "border-box"
      }}
    >
      <header
        style={{
          display: "flex",
          gap: 16,
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          marginBottom: 28
        }}
      >
        <div>
          <div
            style={{
              color: "#34d399",
              letterSpacing: 2,
              fontWeight: 800,
              fontSize: 12
            }}
          >
            PAISARULE CLOUD
          </div>
          <h1 style={{ margin: "8px 0", fontSize: 29 }}>
            Control Center
          </h1>
          <div style={{ color: "#94a3b8", fontSize: 13 }}>
            New Business Registration Administration
          </div>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 8
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              border: "1px solid #475569",
              borderRadius: 9,
              background: "#101b30",
              overflow: "hidden"
            }}
          >
            <input
              type={showAdminPin ? "text" : "password"}
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              aria-label="PAISARULE Admin PIN"
              placeholder="10-digit Admin PIN"
              maxLength={10}
              value={adminPin}
              disabled={adminVerified || pinBusy}
              onChange={(event) =>
                setAdminPin(
                  event.target.value.replace(/\D/g, "").slice(0, 10)
                )
              }
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  void verifyPaisarulePin();
                }
              }}
              style={{
                background: "transparent",
                color: "#ffffff",
                border: "none",
                outline: "none",
                padding: "11px 12px",
                width: 170,
                minWidth: 0,
                boxSizing: "border-box"
              }}
            />
            <button
              type="button"
              aria-label={showAdminPin ? "Hide Admin PIN" : "Show Admin PIN"}
              aria-pressed={showAdminPin}
              title={showAdminPin ? "Hide PIN" : "Show PIN"}
              disabled={adminVerified || pinBusy}
              onClick={() => setShowAdminPin((visible) => !visible)}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "9px 11px",
                background: "transparent",
                color: "#94a3b8",
                border: "none",
                cursor: adminVerified || pinBusy ? "not-allowed" : "pointer"
              }}
            >
              {showAdminPin ? (
                <svg
                  width="19"
                  height="19"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M3 3l18 18" />
                  <path d="M10.6 5.2A11 11 0 0 1 12 5c5.3 0 9.3 4.2 10 7-0.3 1.2-1.3 2.7-2.7 4" />
                  <path d="M6.2 6.2C4.2 7.5 2.6 9.7 2 12c.7 2.8 4.7 7 10 7 1.3 0 2.6-.3 3.8-.8" />
                  <path d="M10 10a2.8 2.8 0 0 0 4 4" />
                </svg>
              ) : (
                <svg
                  width="19"
                  height="19"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              )}
            </button>
          </div>

          <button
            type="button"
            style={button}
            disabled={
              adminVerified ||
              pinBusy ||
              adminPin.length !== 10
            }
            onClick={() => void verifyPaisarulePin()}
          >
            {pinBusy ? "Verifying..." : "Verify"}
          </button>

          <button
            type="button"
            style={button}
            disabled={!adminVerified}
            onClick={() => {
              // PAISARULE_R99_DISCONNECT_CONFIRM
              const confirmation = window.prompt(
                "Confirm Disconnect: enter at least 10 characters without spaces."
              );

              if (confirmation === null) return;

              if (!/^[^\s]{10,}$/.test(confirmation)) {
                setPinMessage(
                  "FAIL: Enter minimum 10 characters without spaces"
                );
                return;
              }

              void disconnectPaisarulePin();
            }}
          >
            Disconnect
          </button>

          <button
            type="button"
            style={button}
            disabled={!adminVerified || loading}
            onClick={() => void refresh()}
          >
            {loading ? "Loading..." : "Refresh Applications"}
          </button>

          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: adminVerified ? "#34d399" : "#fbbf24"
            }}
          >
            {adminVerified ? "Verified" : "Locked"}
          </span>

          {pinMessage && (
            <span
              style={{
                fontSize: 12,
                color: "#fbbf24"
              }}
            >
              {pinMessage}
            </span>
          )}
        </div>
      </header>

      <section
        style={{
          display: "grid",
          gridTemplateColumns:
            "repeat(auto-fit, minmax(220px, 1fr))",
          gap: 16,
          marginBottom: 24
        }}
      >
        <div style={card}>
          <div style={{ color: "#94a3b8", fontSize: 12 }}>
            Pending Registrations
          </div>
          <div style={{ fontSize: 32, fontWeight: 800, marginTop: 10 }}>
            {loading ? "—" : applications.length}
          </div>
        </div>
        <div style={card}>
          <div style={{ color: "#94a3b8", fontSize: 12 }}>
            Approval Window
          </div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 10 }}>
            24 Hours
          </div>
        </div>
        <div style={card}>
          <div style={{ color: "#94a3b8", fontSize: 12 }}>
            Data Source
          </div>
          <div style={{ fontSize: 17, fontWeight: 700, marginTop: 10 }}>
            Isolated Cloud Test DB
          </div>
          <div style={{ color: "#94a3b8", fontSize: 12, marginTop: 6 }}>
            Local Admin API · 55440
          </div>
        </div>
      </section>

      <section style={card}>
        <h2 style={{ fontSize: 20, margin: "0 0 8px" }}>
          Business Registration Approvals
        </h2>
        <p style={{ color: "#94a3b8", fontSize: 13 }}>
          Verified registrations awaiting administrative review.
        </p>

        {error && (
          <p style={{ color: "#fca5a5" }}>{error}</p>
        )}

        {!adminVerified && (
          <p style={{ color: "#fbbf24", fontSize: 14 }}>
            Admin access locked. Verify your 10-digit PIN to view registrations.
          </p>
        )}
        {adminVerified && !loading && !error && applications.length === 0 && (
          <p>No pending registrations.</p>
        )}

        {applications.map((item, index) => (
          <article
            key={item.registrationIntentId || index}
            style={{
              background: "#101b30",
              border: "1px solid #334155",
              borderRadius: 12,
              padding: 20,
              marginTop: 16
            }}
          >
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12
              }}
            >
              <h3 style={{ margin: 0, fontSize: 19 }}>
                {item.businessName}
              </h3>
              <strong
                style={{
                  color: "#fbbf24",
                  fontSize: 12
                }}
              >
                {item.approvalStatus}
              </strong>
            </div>

            <p style={{ color: "#cbd5e1", fontSize: 14 }}>
              Branch: {item.branchName || "Not provided"}
            </p>

            <p style={{ fontSize: 13, color: "#94a3b8" }}>
              Review remaining:{" "}
              {Math.max(
                0,
                Math.floor(item.remainingSeconds / 3600)
              )}h{" "}
              {Math.floor(
                (Math.max(0, item.remainingSeconds) % 3600) / 60
              )}m
            </p>

            {item.reviewDueAt && (
              <p style={{ color: "#94a3b8", fontSize: 12 }}>
                Review due:{" "}
                {new Date(item.reviewDueAt).toLocaleString("en-IN")}
              </p>
            )}

            <div
              style={{
                display: "flex",
                gap: 12,
                flexWrap: "wrap",
                marginTop: 18
              }}
            >
              <button
                type="button"
                onClick={() => openReview(item, "APPROVED")}
                style={{
                  ...button,
                  background: "#065f46",
                  borderColor: "#34d399"
                }}
              >
                Review Approval
              </button>

              <button
                type="button"
                onClick={() => openReview(item, "REJECTED")}
                style={{
                  ...button,
                  background: "#451a24",
                  borderColor: "#fb7185"
                }}
              >
                Review Rejection
              </button>
            </div>

            <p
              style={{
                color: "#94a3b8",
                fontSize: 12,
                marginBottom: 0
              }}
            >
              Review confirmations are disabled until the
              isolated Admin write service is activated.
            </p>
          </article>
        ))}
      </section>

      {reviewTarget && (
        <div
          role="presentation"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(2, 6, 23, 0.80)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 18,
            zIndex: 1000
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="paisarule-review-heading"
            style={{
              ...card,
              width: "100%",
              maxWidth: 540,
              maxHeight: "88vh",
              overflowY: "auto",
              boxShadow: "0 20px 80px rgba(0, 0, 0, 0.50)"
            }}
          >
            <div
              style={{
                fontSize: 12,
                letterSpacing: 1.5,
                fontWeight: 800,
                color:
                  reviewDecision === "APPROVED"
                    ? "#34d399"
                    : "#fda4af"
              }}
            >
              PAISARULE REGISTRATION REVIEW
            </div>

            <h2
              id="paisarule-review-heading"
              style={{ fontSize: 23, margin: "12px 0" }}
            >
              {reviewDecision === "APPROVED"
                ? "Confirm Business Approval"
                : "Confirm Business Rejection"}
            </h2>

            <div
              style={{
                background: "#101b30",
                padding: 16,
                borderRadius: 10,
                border: "1px solid #334155"
              }}
            >
              <strong style={{ fontSize: 17 }}>
                {reviewTarget.businessName}
              </strong>

              <p style={{ color: "#cbd5e1", fontSize: 13 }}>
                Branch: {reviewTarget.branchName || "Not provided"}
              </p>

              <p
                style={{
                  color: "#fbbf24",
                  fontSize: 12,
                  marginBottom: 0
                }}
              >
                Current Status: {reviewTarget.approvalStatus}
              </p>
            </div>

            {reviewDecision === "REJECTED" ? (
              <div style={{ marginTop: 20 }}>
                <label
                  htmlFor="paisarule-decline-reason"
                  style={{
                    display: "block",
                    marginBottom: 9,
                    fontWeight: 700,
                    fontSize: 13
                  }}
                >
                  Rejection Reason (Required)
                </label>

                <textarea
                  id="paisarule-decline-reason"
                  value={rejectionReason}
                  onChange={(event) =>
                    setRejectionReason(
                      event.target.value.slice(0, 500)
                    )
                  }
                  placeholder="Explain why this business registration is rejected..."
                  rows={4}
                  maxLength={500}
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    border: "1px solid #475569",
                    borderRadius: 9,
                    background: "#0f172a",
                    color: "#f8fafc",
                    padding: 12,
                    fontSize: 13,
                    resize: "vertical"
                  }}
                />

                <div
                  style={{
                    textAlign: "right",
                    color:
                      rejectionReason.trim().length >= 10
                        ? "#94a3b8"
                        : "#fda4af",
                    fontSize: 12,
                    marginTop: 7
                  }}
                >
                  {rejectionReason.trim().length}/500 characters
                  {" · "}Minimum 10 required
                </div>
              </div>
            ) : (
              <p
                style={{
                  color: "#cbd5e1",
                  fontSize: 13,
                  lineHeight: 1.7,
                  marginTop: 20
                }}
              >
                Approval will eventually enable the secure
                password-setup onboarding workflow.
                It will not automatically activate Owner Login.
              </p>
            )}

            <div
              style={{
                padding: 13,
                background: "#332717",
                border: "1px solid #854d0e",
                borderRadius: 9,
                color: "#fde68a",
                fontSize: 12,
                marginTop: 18,
                lineHeight: 1.7
              }}
            >
              Review Write Service is currently disabled.
              No database action will be performed from this dialog.
            </div>
            {reviewConnectionResult && (
              <p
                role="status"
                aria-live="polite"
                style={{
                  color: reviewConnectionResult.startsWith("PASS:")
                    ? "#6ee7b7"
                    : "#fda4af",
                  fontSize: 12,
                  fontWeight: 700,
                  lineHeight: 1.7,
                  marginTop: 12
                }}
              >
                {reviewConnectionResult}
              </p>
            )}

            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 12,
                justifyContent: "flex-end",
                marginTop: 24
              }}
            >
              <button
                type="button"
                onClick={() => {
                  void verifySecureReviewConnection();
                }}
                disabled={reviewChecking}
                style={{
                  ...button,
                  background: "#1e3a8a",
                  borderColor: "#60a5fa",
                  opacity: reviewChecking ? 0.6 : 1
                }}
              >
                {reviewChecking
                  ? "Verifying IPC..."
                  : "Verify Read-only Admin Connection"}
              </button>
              <button
                type="button"
                onClick={closeReview}
                disabled={reviewSubmitting}
                style={{
                  ...button,
                  background: "#334155",
                  borderColor: "#64748b"
                }}
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={() => {
                  void confirmRegistrationReview();
                }}
                disabled={!reviewConfirmEnabled || reviewSubmitting}
                title="Awaiting isolated Admin write activation"
                style={{
                  ...button,
                  opacity: 0.5,
                  cursor: "not-allowed",
                  background:
                    reviewDecision === "APPROVED"
                      ? "#065f46"
                      : "#7f1d1d",
                  borderColor:
                    reviewDecision === "APPROVED"
                      ? "#34d399"
                      : "#fb7185"
                }}
              >
                {reviewDecision === "APPROVED"
                  ? "Confirm Approval"
                  : "Confirm Rejection"}
              </button>
            </div>
          </section>
        </div>
      )}
      {/* PAISARULE_C5_T2_R13_I6 */}
      {adminVerified && (
        <PaisaruleRegistrationHistory key={historyRevision} />
      )}
      <p style={{ color: "#64748b", fontSize: 12, marginTop: 20 }}>
        Development-only administration. No legacy production
        operations are registered in this Control Center.
      </p>
    </main>
  );
}