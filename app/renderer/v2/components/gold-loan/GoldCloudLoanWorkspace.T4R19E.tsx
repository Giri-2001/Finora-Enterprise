import GoldLoanRecoveryDialog from "./GoldLoanRecoveryDialog.T4R19F2";
import GlobalLoadingOverlay from "../common/feedback/GlobalLoadingOverlay";
import {
  cancelButtonStyle,
  createConfirmButtonStyle,
} from "../common/dialog/FinoraDialog.styles";


import {
  selectGoldResumeDraft,
  type GoldStudioResumeHint,
} from "../customers/office/CustomerOffice/components/GoldCloudLoanStudioContract.T4R19G2F";

import {
  recoverDiscoveredGoldDraft,
} from "../../storage/adapters/paisaruleGoldDiscoveryRecovery.T4R19G3B";
/**
 * PAISARULE TASK4 T4R19-E
 *
 * Gold Step-1 Cloud workspace.
 * Requires a verified customer and storage loader.
 * The parent supplies the existing authenticated route binding.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import GoldLoanForm from "./GoldLoanForm";

import type {
  GoldLoanFormProps,
  GoldLoanStepOneFormValue,
} from "./GoldLoanForm";

import {
  finoraError,
} from "../common/dialog/finoraDialog.service";

import {
  createAuthenticatedLoanDraftController,
} from "../../storage/adapters/paisaruleAuthenticatedLoanDraftController.D521";

import {
  bindGoldLoanDraftSession,
} from "../../storage/adapters/paisaruleGoldLoanDraftSession.T4R19B";

import {
  createGoldLoanStepOneCoordinator,
} from "../../storage/adapters/paisaruleGoldLoanStepOneCoordinator.T4R19D";

import type {
  CloudLoanDraftMetadata,
} from "../../storage/adapters/paisaruleCloudLoanDraftTransport.D521";

import {
  projectGoldCloudStepOneDraft,
  resolveGoldCloudDraftCustomer,
} from "../../services/gold-loan/goldCloudStepOneDraft.T4R19C";

import type {
  GoldCloudStepOneDraft,
} from "../../services/gold-loan/goldCloudStepOneDraft.T4R19C";

type Data = Pick<
  GoldLoanFormProps,
  "customerOptions" | "rooms"
>;

type Props = {
  resumeHint?: GoldStudioResumeHint | null;
  onResumeHintConsumed?(): void;
  loadData(): Promise<Data>;
  onBack(): void;

  onRecover(
    recovered: Awaited<
      ReturnType<typeof recoverDiscoveredGoldDraft>
    >
  ): Promise<void>;

  onContinue(
    value: GoldLoanStepOneFormValue,
    draft: {
      draftId: string;
      revision: number;
    }
  ): Promise<void>;
};

type Runtime = {
  session: ReturnType<typeof bindGoldLoanDraftSession>;

  coordinator:
    ReturnType<typeof createGoldLoanStepOneCoordinator>;
};

export default function GoldCloudLoanWorkspace(
  props: Props
) {
  const runtime = useRef<Runtime | null>(null);
  const acting = useRef(false);

  // PAISARULE T4R19-G3E
  // Preserve component lifetime during read-only recovery.
  const recoveryMounted = useRef(false);

  useEffect(() => {
    recoveryMounted.current = true;

    return () => {
      recoveryMounted.current = false;
    };
  }, []);

  const [attempt, setAttempt] = useState(0);

  const [phase, setPhase] = useState<
    "LOADING" | "CHOICE" | "FORM" | "ERROR"
  >("LOADING");

  const [drafts, setDrafts] = useState<
    CloudLoanDraftMetadata[]
  >([]);

  const [data, setData] =
    useState<Data | null>(null);

  const [initial, setInitial] =
    useState<GoldCloudStepOneDraft | null>(null);

  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState(false);

  const resumeAttempted = useRef(false);
  const [resumeNotice, setResumeNotice] = useState("");

  useEffect(() => {
    if (
      phase !== "CHOICE" ||
      !props.resumeHint ||
      resumeAttempted.current ||
      acting.current ||
      busy ||
      blocked
    ) return;

    resumeAttempted.current = true;

    const hint = props.resumeHint;

    const selected = selectGoldResumeDraft(
      hint,
      drafts
    );

    props.onResumeHintConsumed?.();

    if (!selected) {
      setResumeNotice(
        hint.clean
          ? "Select a verified saved application to continue."
          : "Previous changes were not confirmed. Select your saved application to continue."
      );

      return;
    }

    // Existing verified discovery-to-recovery authority.
    // No draft mutation or automatic financial retry.
    void recoverLaterDraft(selected);

  }, [phase, drafts, busy, blocked, props.resumeHint]);


  useEffect(() => {
    let alive = true;

    setPhase("LOADING");
    setBlocked(false);
    setData(null);
    setInitial(null);

    try {
      const session = bindGoldLoanDraftSession(
        createAuthenticatedLoanDraftController()
      );

      const coordinator =
        createGoldLoanStepOneCoordinator(
          session,
          next => {
            if (
              alive &&
              next === "BLOCKED"
            ) {
              setBlocked(true);
            }
          }
        );

      runtime.current = {
        session,
        coordinator,
      };

      void coordinator.discover()
        .then(found => {
          if (alive) {
            setDrafts(found);

            if (found.length === 0) {
              void choose(undefined, true);
            } else {
              setPhase("CHOICE");
            }
          }
        })
        .catch(() => {
          if (alive) {
            setPhase("ERROR");
          }
        });

      return () => {
        alive = false;
        runtime.current = null;

        coordinator.dispose();
      };
    } catch {
      setPhase("ERROR");
    }

    return () => {
      alive = false;
    };
  }, [attempt]);

  async function choose(draftId?: string, verifiedEmptyDiscovery = false): Promise<void> {
    const current = runtime.current;

    if (
      !current ||
      acting.current || (!verifiedEmptyDiscovery && phase !== "CHOICE") || (verifiedEmptyDiscovery && draftId !== undefined)
    ) {
      return;
    }

    acting.current = true;
    setBusy(true);

    try {
      let recovered:
        GoldCloudStepOneDraft | null = null;

      if (draftId) {
        recovered =
          await current.coordinator.open(draftId);
      } else {
        current.coordinator.startNew();
      }

      // Read verified customer and storage data
      // before mounting the form.
      const loaded = await props.loadData();

      if (runtime.current !== current) {
        return;
      }

      current.session.snapshot();

      resolveGoldCloudDraftCustomer(
        recovered?.selectedCustomerId ?? null,
        loaded.customerOptions
      );

      setInitial(recovered);
      setData(loaded);
      setPhase("FORM");

    } catch {
      if (runtime.current === current) {
        current.coordinator.dispose();
        setPhase("ERROR");
      }

    } finally {
      acting.current = false;
      setBusy(false);
    }
  }

  const onSnapshot = useCallback(
    (snapshot: GoldCloudStepOneDraft): void => {
      const current = runtime.current;

      if (!current) {
        return;
      }

      if (!current.coordinator.schedule(snapshot)) {
        setBlocked(true);
      }
    },
    []
  );

  async function goBack(): Promise<void> {
    if (acting.current) {
      return;
    }

    const current = runtime.current;

    if (
      !current ||
      phase === "CHOICE" ||
      phase === "ERROR"
    ) {
      current?.coordinator.dispose();
      props.onBack();

      return;
    }

    acting.current = true;
    setBusy(true);

    try {
      if (
        await current.coordinator.flush() &&
        current.coordinator.close()
      ) {
        props.onBack();

        return;
      }

      await finoraError(
        "Your Gold Loan draft has not been confirmed. Recover the draft before leaving."
      );

    } finally {
      acting.current = false;
      setBusy(false);
    }
  }

  async function continueLoan(
    value: GoldLoanStepOneFormValue
  ): Promise<void> {
    const current = runtime.current;

    if (
      !current ||
      acting.current ||
      blocked
    ) {
      return;
    }

    acting.current = true;
    setBusy(true);

    try {
      const snapshot =
        projectGoldCloudStepOneDraft({
          selectedCustomerId:
            value.customer.customerId,

          items: value.items,

          selectedRoomId: value.roomId,
          selectedLockerId: value.lockerId,
          selectedRackId: value.rackId,

          bagNumber: value.bagNumber,

          packetReference: value.packetReference,
          sealReference: value.sealReference,

          maxLtvPercentage: value.maxLtvPercentage,
          requestedAmount: value.requestedAmount,
          sanctionedAmount: value.sanctionedAmount,

          valuerName: value.valuerName,

          valuerLicenseNumber:
            value.valuerLicenseNumber,

          valuationDate: value.valuationDate,
          valuationRemarks: value.valuationRemarks,
        });

      if (
        !current.coordinator.schedule(snapshot) ||
        !(await current.coordinator.flush())
      ) {
        throw Error("GOLD_DRAFT_SAVE_UNCONFIRMED");
      }

      const confirmed = current.session.snapshot();

      if (
        !confirmed.synchronized ||
        !confirmed.draft ||
        confirmed.draft.mode !== "GOLD"
      ) {
        throw Error("GOLD_DRAFT_SAVE_UNCONFIRMED");
      }

      await props.onContinue(
        value,
        {
          draftId: confirmed.draft.draftId,
          revision: confirmed.draft.revision,
        }
      );

    } catch {
      await finoraError(
        "Unable to continue the Gold Loan application. Your confirmed draft has been preserved."
      );

    } finally {
      acting.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    function handleGlobalBack(): void {
      void goBack();
    }

    window.addEventListener(
      "PAISARULE_GOLD_CLOUD_BACK",
      handleGlobalBack
    );

    return () => {
      window.removeEventListener(
        "PAISARULE_GOLD_CLOUD_BACK",
        handleGlobalBack
      );
    };
  });

  useEffect(() => {
    if (blocked && phase === "FORM") {
      void finoraError(
        "Your Gold Loan draft save could not be confirmed. The previous Cloud draft has not been replaced by this application."
      );
    }
  }, [blocked, phase]);

  if (phase === "LOADING") {
    return (
      <GlobalLoadingOverlay
        message="Loading Gold Loan Application..."
      />
    );
  }


  if (phase === "ERROR") {
    return (
      <GoldLoanRecoveryDialog
        warning
        busy={busy}
        message="The Gold Loan workspace could not be recovered. Your existing draft has not been replaced."
        footer={
          <button
            type="button"
            className="finora-dialog-button"
            style={cancelButtonStyle}
            onClick={() => void goBack()}
          >
            <span className="paisarule-gold-recovery-close">
              Close
            </span>
          </button>
        }
      >
        <button
          type="button"
          className="finora-dialog-button"
          style={createConfirmButtonStyle("confirm")}
          onClick={() => setAttempt(value => value + 1)}
        >
          Retry
        </button>
      </GoldLoanRecoveryDialog>
    );
  }


  async function recoverLaterDraft(
    selected: CloudLoanDraftMetadata
  ): Promise<void> {
    const current = runtime.current;

    if (
      !current ||
      acting.current ||
      busy ||
      blocked ||
      phase !== "CHOICE" ||
      selected.mode !== "GOLD" ||
      selected.status !== "UNFINISHED" ||
      !Number.isInteger(selected.currentStep) ||
      selected.currentStep < 2 ||
      selected.currentStep > 6
    ) {
      return;
    }

    const matches = drafts.filter(
      draft =>
        draft.draftId === selected.draftId &&
        draft.revision === selected.revision &&
        draft.currentStep === selected.currentStep &&
        draft.mode === "GOLD" &&
        draft.status === "UNFINISHED"
    );

    if (matches.length !== 1) {
      return;
    }

    acting.current = true;
    setBusy(true);

    try {
      const recovered =
        await recoverDiscoveredGoldDraft(matches[0]);

      if (
        !recoveryMounted.current ||
        runtime.current !== current
      ) {
        return;
      }

      if (
        recovered.identity.draftId !== selected.draftId ||
        recovered.identity.revision !== selected.revision ||
        recovered.currentStep !== selected.currentStep ||
        recovered.initialStep !== selected.currentStep
      ) {
        throw Error("GOLD_WORKSPACE_RECOVERY_CHANGED");
      }

      // Verified existing Cloud draft recovery.
      // Reuse Gold Studio without Standard persistence.
      await props.onRecover(recovered);

    } catch {
      if (
        recoveryMounted.current &&
        runtime.current === current
      ) {
        await finoraError(
          "Unable to verify the saved Gold Loan application. " +
          "No draft has been replaced."
        );
      }

    } finally {
      acting.current = false;

      if (
        recoveryMounted.current &&
        runtime.current === current
      ) {
        setBusy(false);
      }
    }
  }

  if (phase === "CHOICE") {
    return (
      <GoldLoanRecoveryDialog
        busy={busy}
        message={
          drafts.length > 0
            ? "An existing Gold Loan Application draft was found. Continue your saved application."
            : "Start a new Gold Loan Application."
        }
        footer={
          <button
            type="button"
            className="finora-dialog-button"
            style={cancelButtonStyle}
            disabled={busy}
            onClick={() => void goBack()}
          >
            <span className="paisarule-gold-recovery-close">
              Close
            </span>
          </button>
        }
      >
        {resumeNotice && <p role="status">{resumeNotice}</p>}

        {drafts.map(
          (draft, index) => (
            <button
              key={draft.draftId}
              className="finora-dialog-button"
              style={createConfirmButtonStyle("confirm")}
              type="button"
              disabled={
                busy ||
                blocked ||
                draft.mode !== "GOLD" ||
                draft.status !== "UNFINISHED" ||
                !Number.isInteger(draft.currentStep) ||
                draft.currentStep < 1 ||
                draft.currentStep > 6
              }
              onClick={() => {
                if (draft.currentStep === 1) {
                  void choose(draft.draftId);
                  return;
                }

                void recoverLaterDraft(draft);
              }}
            >
              Continue Draft {index + 1} - Step {draft.currentStep}
            </button>
          )
        )}

        <button
          type="button"
          className="finora-dialog-button"
          style={
            drafts.length > 0
              ? cancelButtonStyle
              : createConfirmButtonStyle("confirm")
          }
          disabled={busy}
          onClick={() => void choose()}
        >
          New Gold Loan Application
        </button>
      </GoldLoanRecoveryDialog>
    );
  }


  if (!data) {
    return null;
  }

  return (
    <fieldset
      disabled={busy || blocked}
      style={{
        border: 0,
        margin: 0,
        padding: 0,
        minWidth: 0,
      }}
    >
      <GoldLoanForm
        customerOptions={data.customerOptions}
        rooms={data.rooms}
        defaultMarketRatePerGram={0}
        defaultMaxLtvPercentage={0}
        cloudDraft={{
          initial,
          onSnapshot,
        }}
        onBack={() => void goBack()}
        onContinue={value => void continueLoan(value)}
      />
    </fieldset>
  );
}