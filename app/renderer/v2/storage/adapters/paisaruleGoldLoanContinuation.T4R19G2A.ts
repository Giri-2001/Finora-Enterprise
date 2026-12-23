/**
 * PAISARULE TASK4 T4R19-G2A
 *
 * Verified Gold Cloud draft continuation.
 *
 * Existing authenticated draft session remains authoritative.
 * No new draft creation.
 * No local persistence.
 * No automatic retry.
 * No final Loan or custody commit.
 */

import {
  getPaisaruleVerifiedNumberingScope,
} from "../../services/business/businessContextService";

import {
  projectGoldCloudStepOneDraft,
} from "../../services/gold-loan/goldCloudStepOneDraft.T4R19C";

import {
  createAuthenticatedLoanDraftController,
} from "./paisaruleAuthenticatedLoanDraftController.D521";

import {
  bindGoldLoanDraftSession,
} from "./paisaruleGoldLoanDraftSession.T4R19B";

export type GoldContinuationIdentity = Readonly<{
  draftId: string;
  revision: number;
  customerId: string;
  sanctionedAmount: number;
}>;

export async function openVerifiedGoldContinuation(
  expected: GoldContinuationIdentity,
  recoveryMode: "STEP_ONE" | "LATER_STEP" = "STEP_ONE"
) {
  if (
    recoveryMode !== "STEP_ONE" &&
    recoveryMode !== "LATER_STEP"
  ) {
    throw Error("INVALID_GOLD_RECOVERY_MODE");
  }

  const identity = Object.freeze({
    draftId: expected.draftId,
    revision: expected.revision,
    customerId: expected.customerId,
    sanctionedAmount: expected.sanctionedAmount,
  });

  if (
    typeof identity.draftId !== "string" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(
      identity.draftId
    ) ||
    !Number.isSafeInteger(identity.revision) ||
    identity.revision < 1 ||
    !/^PAISA-CUS-(?!000000$)[0-9]{6}$/.test(
      identity.customerId
    ) ||
    !Number.isFinite(identity.sanctionedAmount) ||
    identity.sanctionedAmount <= 0
  ) {
    throw Error("INVALID_GOLD_CONTINUATION_IDENTITY");
  }

  const scope = getPaisaruleVerifiedNumberingScope();

  if (
    !scope ||
    !/^[a-f0-9]{64}$/.test(scope.binding)
  ) {
    throw Error("GOLD_CONTINUATION_SCOPE_REQUIRED");
  }

  const scopeKey = JSON.stringify([
    scope.ownerId,
    scope.businessId,
    scope.branchId,
    scope.binding,
    scope.revision,
  ]);

  function assertScope(): void {
    const current = getPaisaruleVerifiedNumberingScope();

    if (
      !current ||
      JSON.stringify([
        current.ownerId,
        current.businessId,
        current.branchId,
        current.binding,
        current.revision,
      ]) !== scopeKey
    ) {
      throw Error("GOLD_CONTINUATION_SCOPE_CHANGED");
    }
  }

  assertScope();

  const session = bindGoldLoanDraftSession(
    createAuthenticatedLoanDraftController()
  );

  try {
    const opened = await session.open(identity.draftId);

    assertScope();

    const draft = opened.draft;

    if (
      !opened.synchronized ||
      !draft ||
      draft.mode !== "GOLD" ||
      draft.status !== "UNFINISHED" ||
      !Number.isInteger(draft.currentStep) ||
      (
        recoveryMode === "STEP_ONE"
          ? draft.currentStep !== 1
          : (
              draft.currentStep < 2 ||
              draft.currentStep > 6
            )
      ) ||
      draft.draftId !== identity.draftId ||
      draft.revision !== identity.revision
    ) {
      throw Error("GOLD_CONTINUATION_DRAFT_CHANGED");
    }

    const stepOne = projectGoldCloudStepOneDraft(
      draft.payload.goldStepOneDraft
    );

    if (
      draft.payload.customerId !== identity.customerId ||
      stepOne.selectedCustomerId !== identity.customerId ||
      Number(stepOne.sanctionedAmount) !==
        identity.sanctionedAmount
    ) {
      throw Error("GOLD_CONTINUATION_CONTENT_MISMATCH");
    }

    assertScope();

    if (
      recoveryMode === "LATER_STEP" &&
      draft.payload.documents !== undefined &&
      (
        !Array.isArray(draft.payload.documents) ||
        draft.payload.documents.length !== 0
      )
    ) {
      throw Error("GOLD_RECOVERY_DOCUMENT_AUTHORITY_REQUIRED");
    }

    const initialStep =
      (draft.currentStep === 1
        ? 2
        : draft.currentStep) as 2 | 3 | 4 | 5 | 6;

    assertScope();

    return Object.freeze({
      identity,
      stepOne,
      currentStep: draft.currentStep,
      initialStep,
    });

  } finally {
    session.close();
  }
}

/**
 * PAISARULE TASK4 T4R19-G2Z
 * Recover an existing server-confirmed later-step Gold draft.
 * No create, save, retry or final commit.
 */
export async function openVerifiedGoldLaterContinuation(
  expected: GoldContinuationIdentity
) {
  return openVerifiedGoldContinuation(
    expected,
    "LATER_STEP"
  );
}