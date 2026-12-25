import {
  DocumentUploadStatusContext
} from "../../../../loans/documents/DocumentsStudio.parts";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";
import {
  actionRowStyle,
  backdropStyle,
  brandTitleStyle,
  cancelButtonStyle,
  cardStyle,
  createConfirmButtonStyle,
  createIconStyle,
  dialogAnimationCss,
  headingStyle,
  messageStyle,
  titleDividerStyle,
} from "../../../../common/dialog/FinoraDialog.styles";

import { useLayoutEffect as useLoanLoadingEffect, useState as useLoanLoadingState } from "react";
import GlobalLoadingOverlay from "../../../../common/feedback/GlobalLoadingOverlay";
// ============================================================
// FINORA ENTERPRISE OS
// LOAN STUDIO
//
// RESPONSIBILITY:
// - Compose the Loan Studio state engine and presentation view.
//
// ARCHITECTURE:
// - State / business logic  → useLoanStudio.ts
// - Presentation / JSX      → LoanStudio.view.tsx
// - Types                   → LoanStudio.types.ts
// - Helpers                 → LoanStudio.helpers.ts
// - Layout                  → LoanStudio.layout.ts
// - Existing presentation  → LoanStudio.styles.ts
//
// IMPORTANT:
// - No inline styles.
// - No business calculations.
// - No storage access.
// - No service access.
// - No responsive logic.
// ============================================================

import type { LoanStudioProps } from "./LoanStudio.types";

import { useLoanStudio } from "./useLoanStudio";

import LoanStudioView from "./LoanStudio.view";

// ============================================================
// COMPONENT
// ============================================================

export default function LoanStudio(props: LoanStudioProps) {
  const viewModel = useLoanStudio(props);

  const [loanAutosaveNoticeDismissed, setLoanAutosaveNoticeDismissed] =
    useLoanLoadingState(false);

  useLoanLoadingEffect(() => {
    if (
      viewModel.cloudAutosaveStatus !== "BLOCKED" ||
      viewModel.cloudAutosaveDocumentsPending
    ) {
      setLoanAutosaveNoticeDismissed(false);
    }
  }, [
    viewModel.cloudAutosaveStatus,
    viewModel.cloudAutosaveDocumentsPending
  ]);

  // PAISARULE T132-R2 - Reuse existing processing popup.
  const loanRecoveryLoading =
    viewModel.cloudRecoveryEnabled &&
    !viewModel.cloudRecoveryReady &&
    !["AVAILABLE", "RECONCILIATION_REQUIRED", "ERROR"].includes(
      viewModel.cloudRecoveryState
    );

  const [loanLoadingTimedOut, setLoanLoadingTimedOut] =
    useLoanLoadingState(false);

  useLoanLoadingEffect(() => {
    setLoanLoadingTimedOut(false);

    if (!loanRecoveryLoading) return;


    const timer = window.setTimeout(() => {
      setLoanLoadingTimedOut(true);
    }, 10000);

    return () => {
      window.clearTimeout(timer);
    };
  }, [loanRecoveryLoading]);

  if (loanRecoveryLoading && !loanLoadingTimedOut) {
    return (
      <GlobalLoadingOverlay
        message="Loading Standard Loan Application..."
      />
    );
  }

  if (
    viewModel.cloudRecoveryEnabled &&
    !viewModel.cloudRecoveryReady
  ) {

    const recoveryState =
      viewModel.cloudRecoveryState;

    const available = recoveryState === "AVAILABLE";

    const reconcile =
      recoveryState === "RECONCILIATION_REQUIRED";

    const failed = recoveryState === "ERROR";

    const recovering =
      recoveryState === "RESUMING" ||
      recoveryState === "RECONCILING";

    return createPortal(
      <>
        <style>{dialogAnimationCss}</style>

        <div
          className="finora-dialog-backdrop"
          style={backdropStyle}
        >
          <section
            className="finora-dialog-card"
            style={cardStyle}
            role="dialog"
            aria-modal="true"
            aria-labelledby="paisarule-loan-draft-heading"
            aria-describedby="paisarule-loan-draft-message"
            aria-busy={recovering}
          >
            <div style={brandTitleStyle}>
              PAISARULE
            </div>

            <div style={titleDividerStyle} />

            <div
              className="finora-dialog-icon"
              style={createIconStyle(
                available ? "confirm" : "warning"
              )}
              aria-hidden="true"
            >
              <Info size={28} strokeWidth={2.2} />
            </div>

            <h2
              id="paisarule-loan-draft-heading"
              style={headingStyle}
            >
              Loan Application
            </h2>

            <p
              id="paisarule-loan-draft-message"
              style={messageStyle}
            >
              {available
                ? "An existing Loan Application draft was found. Continue your saved application."
                : reconcile
                  ? "The previous Save could not be confirmed. Reconcile the previous Save before starting another Loan Application. Unsaved changes may not be included."
                  : failed
                    ? "The Loan Application could not be recovered. Your existing draft has not been replaced."
                    : recovering
                      ? "Recovering Loan Application..."
                      : "Unable to complete loading. Please check again."}
            </p>

            <div style={{
              ...actionRowStyle,
              flexDirection: "column",
              alignItems: "stretch"
            }}>

              {available && (
                <>
                  {viewModel.cloudRecoveryDraftIdsF8.length > 1 && (
                    <select
                      aria-label="Select saved Loan Application"
                      value={viewModel.cloudRecoveryDraftId}
                      onChange={(event) => {
                        viewModel.selectCloudRecoveryDraftF8(
                          event.target.value
                        );
                      }}
                    >
                      <option value="" disabled>
                        Select saved application
                      </option>
                      {viewModel.cloudRecoveryDraftIdsF8.map(
                        (draftId, index) => (
                          <option key={draftId} value={draftId}>
                            Draft {index + 1} - {draftId.slice(0, 8)}
                          </option>
                        )
                      )}
                    </select>
                  )}
                  <button
                    type="button"
                    className="finora-dialog-button"
                    style={createConfirmButtonStyle("confirm")}
                    disabled={!viewModel.cloudRecoveryCanResume}
                    onClick={() => {
                      void viewModel.resumeCloudLoanDraft();
                    }}
                  >
                    Continue Draft {Math.max(
                      1,
                      viewModel.cloudRecoveryDraftIdsF8.indexOf(
                        viewModel.cloudRecoveryDraftId
                      ) + 1
                    )}
                  </button>

                  <button
                    type="button"
                    className="finora-dialog-button"
                    style={cancelButtonStyle}

                    title="Start a new application without deleting saved drafts"

                    onClick={() => viewModel.startNewCloudLoanApplicationF8()}
                  >
                    New Loan Application
                  </button>
                </>
              )}

              {reconcile && (
                <button
                  type="button"
                  className="finora-dialog-button"
                  style={createConfirmButtonStyle("confirm")}
                  onClick={() => {
                    void viewModel.reconcileCloudLoanDraft();
                  }}
                >
                  Reconcile Previous Save
                </button>
              )}

              {!available && !reconcile && !recovering && (
                <button
                  type="button"
                  className="finora-dialog-button"
                  style={createConfirmButtonStyle("confirm")}
                  onClick={() => {
                    void viewModel.discoverCloudLoanDraft();
                  }}
                >
                  Retry
                </button>
              )}

            </div>

            <div style={actionRowStyle}>
              <button
                type="button"
                className="finora-dialog-button"
                disabled={recovering}
                style={cancelButtonStyle}
                onClick={() => {
                  if (recovering) return;

                  window.dispatchEvent(
                    new Event(
                      "FINORA_V2_LOANS_GLOBAL_BACK"
                    )
                  );
                }}
              >
                <span style={{ color: "#DC2626" }}>
                  Close
                </span>
              </button>
            </div>
          </section>
        </div>
      </>,
      document.body
    );
  }

  if (viewModel.cloudRecoveryEnabled) {

    const status =
      viewModel.cloudAutosaveStatus;

    const message =
      status === "SAVING"
          ? "Saving..."
          : status === "PENDING"
            ? "Changes awaiting Save..."
            : status === "SAVED"
              ? "Last synchronization confirmed"
              : status === "BLOCKED"
                ? "Automatic Save paused. Check or recover your draft before leaving."
                : null;

    return (
      <>
        {message &&
          status === "BLOCKED" &&
          !viewModel.cloudAutosaveDocumentsPending &&
          !loanAutosaveNoticeDismissed &&
          typeof document !== "undefined" &&
          createPortal(
            <div
              role="status"
              aria-live="polite"
              style={{
                position: "fixed",
                left: "50%",
                bottom: "max(20px, env(safe-area-inset-bottom))",
                transform: "translateX(-50%)",
                zIndex: 9999,
                width: "min(420px, calc(100% - 32px))",
                boxSizing: "border-box",
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "14px 16px",
                border: "1px solid #D1D5DB",
                borderRadius: 14,
                background: "Canvas",
                color: "CanvasText",
                boxShadow: "0 8px 30px rgba(0,0,0,.15)",
                fontSize: 13,
                lineHeight: 1.5
              }}
            >
              <Info size={20} aria-hidden="true" />
              <span style={{ flex: 1 }}>{message}</span>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setLoanAutosaveNoticeDismissed(true)}
                style={{
                  background: "transparent",
                  color: "inherit",
                  border: 0,
                  cursor: "pointer",
                  padding: 8
                }}
              >
                Close
              </button>
            </div>,
            document.body
          )}

        <DocumentUploadStatusContext.Provider
          value={{
            itemId: viewModel.cloudDocumentUploadItemId,
            progress: viewModel.cloudDocumentUploadProgress,
            failed: viewModel.cloudDocumentUploadFailed,
            retry: viewModel.retryCloudDocumentUpload
          }}
        >
          <LoanStudioView {...viewModel} />
        </DocumentUploadStatusContext.Provider>
      </>
    );
  }

  return <LoanStudioView {...viewModel} />;
}
