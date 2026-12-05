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

  if (
    viewModel.cloudRecoveryEnabled &&
    !viewModel.cloudRecoveryReady
  ) {

    const recoveryState =
      viewModel.cloudRecoveryState;

    return (
      <section
        aria-label="Cloud Loan Draft Recovery"
        aria-live="polite"
      >
        <h2>Loan Application</h2>

        {recoveryState === "AVAILABLE" ? (
          <>
            <p>
              An unfinished Loan Application is available.
              Resume it to continue your saved work.
            </p>

            <button
              type="button"
              disabled={!viewModel.cloudRecoveryCanResume}
              onClick={() => {
                void viewModel.resumeCloudLoanDraft();
              }}
            >
              Resume Loan Application
            </button>
          </>
        ) : recoveryState === "RECONCILIATION_REQUIRED" ? (
          <>
            <p role="alert">
              The previous Cloud Save could not be
              confirmed. A new Loan Application
              will not be created.
            </p>

            <p>
              Reconcile the previous Save to restore
              the confirmed server version. Unsaved
              changes may not be included.
            </p>

            <button
              type="button"
              onClick={() => {
                void viewModel.reconcileCloudLoanDraft();
              }}
            >
              Reconcile Previous Save
            </button>
          </>
        ) : recoveryState === "ERROR" ? (
          <>
            <p role="alert">
              The Cloud Loan Application could not be
              recovered. Your existing draft has not
              been replaced.
            </p>

            <button
              type="button"
              onClick={() => {
                void viewModel.discoverCloudLoanDraft();
              }}
            >
              Check Again
            </button>
          </>
        ) : (
          <p role="status">
            {recoveryState === "RESUMING"
              ? "Restoring Loan Application..."
              : recoveryState === "RECONCILING"
                ? "Confirming Previous Cloud Save..."
                : "Checking Cloud Loan Application..."}
          </p>
        )}
      </section>
    );
  }

  if (viewModel.cloudRecoveryEnabled) {

    const status =
      viewModel.cloudAutosaveStatus;

    const message =
      viewModel.cloudAutosaveDocumentsPending
        ? "Document synchronization is not available yet."
        : status === "SAVING"
          ? "Saving to Cloud..."
          : status === "PENDING"
            ? "Changes awaiting Cloud Save..."
            : status === "SAVED"
              ? "Last Cloud synchronization confirmed"
              : status === "BLOCKED"
                ? "Automatic Save paused. Check or recover your draft before leaving."
                : "Cloud Draft ready";

    return (
      <>
        <div role="status" aria-live="polite">
          {message}
        </div>

        <LoanStudioView {...viewModel} />
      </>
    );
  }

  return <LoanStudioView {...viewModel} />;
}
