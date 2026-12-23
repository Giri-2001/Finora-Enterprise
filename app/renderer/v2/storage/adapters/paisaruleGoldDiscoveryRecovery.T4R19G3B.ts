/**
 * PAISARULE TASK4 T4R19-G3B
 *
 * Read-only Gold discovery to verified recovery binding.
 * Metadata is not financial authority.
 * No create, save, retry or final commit.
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

import type {
  CloudLoanDraftMetadata,
} from "./paisaruleCloudLoanDraftTransport.D521";

import {
  openVerifiedGoldLaterContinuation,
} from "./paisaruleGoldLoanContinuation.T4R19G2A";

import type {
  GoldContinuationIdentity,
} from "./paisaruleGoldLoanContinuation.T4R19G2A";

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const CUSTOMER =
  /^PAISA-CUS-(?!000000$)[0-9]{6}$/;

export async function recoverDiscoveredGoldDraft(
  selected: CloudLoanDraftMetadata
) {
  const expected = Object.freeze({
    draftId: selected.draftId,
    revision: selected.revision,
    currentStep: selected.currentStep,
    mode: selected.mode,
    status: selected.status,
  });

  if (
    typeof expected.draftId !== "string" ||
    !UUID.test(expected.draftId) ||
    expected.mode !== "GOLD" ||
    expected.status !== "UNFINISHED" ||
    !Number.isSafeInteger(expected.revision) ||
    expected.revision < 1 ||
    !Number.isInteger(expected.currentStep) ||
    expected.currentStep < 2 ||
    expected.currentStep > 6
  ) {
    throw Error("INVALID_GOLD_DISCOVERY_METADATA");
  }

  const scope = getPaisaruleVerifiedNumberingScope();

  if (
    !scope ||
    !/^[a-f0-9]{64}$/.test(scope.binding)
  ) {
    throw Error("GOLD_DISCOVERY_SCOPE_REQUIRED");
  }

  const scopeKey = JSON.stringify([
    scope.ownerId,
    scope.businessId,
    scope.branchId,
    scope.binding,
    scope.revision,
  ]);

  function assertScope(): void {
    const current =
      getPaisaruleVerifiedNumberingScope();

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
      throw Error("GOLD_DISCOVERY_SCOPE_CHANGED");
    }
  }

  assertScope();

  const session = bindGoldLoanDraftSession(
    createAuthenticatedLoanDraftController()
  );

  let identity: GoldContinuationIdentity;

  try {
    const opened = await session.open(
      expected.draftId
    );

    assertScope();

    const draft = opened.draft;

    if (
      !opened.synchronized ||
      !draft ||
      draft.mode !== "GOLD" ||
      draft.status !== "UNFINISHED" ||
      draft.draftId !== expected.draftId ||
      draft.revision !== expected.revision ||
      draft.currentStep !== expected.currentStep
    ) {
      throw Error("GOLD_DISCOVERY_DRAFT_CHANGED");
    }

    const stepOne =
      projectGoldCloudStepOneDraft(
        draft.payload.goldStepOneDraft
      );

    const customerId =
      draft.payload.customerId;

    const sanctionedAmount =
      Number(stepOne.sanctionedAmount);

    if (
      typeof customerId !== "string" ||
      !CUSTOMER.test(customerId) ||
      stepOne.selectedCustomerId !== customerId ||
      !Number.isFinite(sanctionedAmount) ||
      sanctionedAmount <= 0
    ) {
      throw Error("GOLD_DISCOVERY_CONTENT_MISMATCH");
    }

    if (
      draft.payload.documents !== undefined &&
      (
        !Array.isArray(draft.payload.documents) ||
        draft.payload.documents.length !== 0
      )
    ) {
      throw Error(
        "GOLD_DISCOVERY_DOCUMENT_AUTHORITY_REQUIRED"
      );
    }

    identity = Object.freeze({
      draftId: draft.draftId,
      revision: draft.revision,
      customerId,
      sanctionedAmount,
    });

    assertScope();

  } finally {
    session.close();
  }

  assertScope();

  // Reuse the existing verified continuation contract.
  // A changed revision between the two reads is denied.

  const confirmed =
    await openVerifiedGoldLaterContinuation(
      identity
    );

  assertScope();

  if (
    confirmed.identity.draftId !==
      expected.draftId ||
    confirmed.identity.revision !==
      expected.revision ||
    confirmed.identity.customerId !==
      identity.customerId ||
    confirmed.identity.sanctionedAmount !==
      identity.sanctionedAmount ||
    confirmed.currentStep !==
      expected.currentStep ||
    confirmed.initialStep !==
      expected.currentStep
  ) {
    throw Error("GOLD_DISCOVERY_RECOVERY_CHANGED");
  }

  return confirmed;
}