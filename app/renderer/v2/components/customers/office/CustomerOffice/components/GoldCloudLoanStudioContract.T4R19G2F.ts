/**
 * PAISARULE TASK4 T4R19-G2F
 *
 * Shared Gold Cloud Loan Studio launch contract.
 * Existing draft identity and persistence authority.
 *
 * No new draft creation.
 * No local persistence.
 * No financial commit.
 */

import type {
  GoldContinuationIdentity,
} from "../../../../../storage/adapters/paisaruleGoldLoanContinuation.T4R19G2A";

import {
  openGoldLaterStepPersistence,
} from "../../../../../storage/adapters/paisaruleGoldLoanLaterStepPersistence.T4R19G2C";

import type {
  GoldLoanPreparedStepOne,
} from "../../../../../services/gold-loan/goldLoanService";

export type GoldCloudStudioPersistence =
  Awaited<ReturnType<typeof openGoldLaterStepPersistence>>;

export type GoldCloudStudioStep = 2 | 3 | 4 | 5 | 6;

export interface GoldCloudStudioLaunchContract {
  readonly identity: GoldContinuationIdentity;
  readonly entryMode: "GOLD";
  readonly initialStep: GoldCloudStudioStep;
  readonly initialLoanAmount: number;
  readonly customerId: string;
  readonly goldStepOne: GoldLoanPreparedStepOne;
}

export async function prepareGoldCloudStudioPersistence(
  launch: GoldCloudStudioLaunchContract
) {
  if (
    launch.entryMode !== "GOLD" ||
    !Number.isInteger(launch.initialStep) ||
    launch.initialStep < 2 ||
    launch.initialStep > 6 ||
    launch.customerId !== launch.identity.customerId ||
    !Number.isFinite(launch.initialLoanAmount) ||
    launch.initialLoanAmount <= 0 ||
    launch.initialLoanAmount !==
      launch.identity.sanctionedAmount ||
    !launch.goldStepOne
  ) {
    throw Error("INVALID_GOLD_STUDIO_LAUNCH");
  }

  const persistence =
    await openGoldLaterStepPersistence(
      launch.identity
    );

  try {
    const confirmed = persistence.snapshot();

    if (
      confirmed.draftId !== launch.identity.draftId ||
      confirmed.revision !== launch.identity.revision ||
      confirmed.payload.customerId !== launch.customerId ||
      confirmed.blocked ||
      confirmed.busy
    ) {
      throw Error("GOLD_STUDIO_DRAFT_NOT_CONFIRMED");
    }

    const expectedStep =
      confirmed.currentStep === 1
        ? 2
        : confirmed.currentStep;

    if (launch.initialStep !== expectedStep) {
      throw Error("GOLD_STUDIO_RECOVERY_STEP_MISMATCH");
    }

    return persistence;

  } catch (error) {
    persistence.close();
    throw error;
  }
}

/**
 * PAISARULE TASK4 T4R19-G2R
 *
 * Confirm the initial Gold repayment step using the
 * existing authenticated draft persistence instance.
 *
 * No new draft, local fallback, automatic retry,
 * document mutation or final financial commit.
 */
export async function confirmInitialGoldRepaymentStep(
  persistence: GoldCloudStudioPersistence,
  identity: GoldContinuationIdentity,
  fields: Readonly<Record<string, unknown>>
) {
  const before = persistence.snapshot();

  if (
    before.draftId !== identity.draftId ||
    before.payload.customerId !== identity.customerId ||
    !Number.isSafeInteger(before.revision) ||
    before.revision < identity.revision ||
    before.blocked ||
    before.busy ||
    (before.currentStep !== 1 &&
      before.currentStep !== 2)
  ) {
    throw Error("GOLD_INITIAL_STEP_AUTHORITY_REQUIRED");
  }

  if (
    typeof fields.loanAmount !== "string" ||
    !/^[0-9]+(?:\.[0-9]{1,2})?$/.test(fields.loanAmount) ||
    Number(fields.loanAmount) !== identity.sanctionedAmount ||
    !Number.isFinite(identity.sanctionedAmount) ||
    identity.sanctionedAmount <= 0
  ) {
    throw Error("GOLD_INITIAL_PRINCIPAL_CHANGED");
  }

  if (
    before.payload.documents !== undefined &&
    (
      !Array.isArray(before.payload.documents) ||
      before.payload.documents.length !== 0
    )
  ) {
    throw Error("GOLD_INITIAL_DOCUMENT_RECOVERY_REQUIRED");
  }

  const saved = await persistence.save(2, fields);

  const confirmed = persistence.snapshot();

  if (
    saved.draftId !== before.draftId ||
    saved.currentStep !== 2 ||
    saved.revision <= before.revision ||
    confirmed.draftId !== before.draftId ||
    confirmed.revision !== saved.revision ||
    confirmed.currentStep !== 2 ||
    confirmed.payload.customerId !== identity.customerId ||
    confirmed.blocked ||
    confirmed.busy
  ) {
    throw Error("GOLD_INITIAL_STEP_NOT_CONFIRMED");
  }

  return confirmed;
}


export const GOLD_STUDIO_RESUME_QUERY =
  "PAISARULE_GOLD_STUDIO_RESUME_QUERY_G3L";

export type GoldStudioResumeHint = Readonly<{
  scopeKey: string;
  draftId: string;
  revision: number;
  currentStep: number;
  clean: boolean;
}>;

type ResumeScope = {
  ownerId: unknown;
  businessId: unknown;
  branchId: unknown;
  binding: unknown;
};

export function goldResumeScopeKey(scope: ResumeScope): string {
  const values = [
    scope.ownerId,
    scope.businessId,
    scope.branchId,
    scope.binding,
  ];

  if (
    values.some(value =>
      typeof value !== "string" || !value.trim()
    ) ||
    typeof scope.binding !== "string" ||
    !/^[a-f0-9]{64}$/.test(scope.binding)
  ) {
    return "";
  }

  return JSON.stringify(values);
}

export function matchesGoldResumeScope(
  hint: GoldStudioResumeHint,
  scope: ResumeScope
): boolean {
  const key = goldResumeScopeKey(scope);

  return !!key &&
    hint.scopeKey === key &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(
      hint.draftId
    ) &&
    Number.isSafeInteger(hint.revision) &&
    hint.revision > 0 &&
    Number.isInteger(hint.currentStep) &&
    hint.currentStep >= 1 &&
    hint.currentStep <= 6 &&
    typeof hint.clean === "boolean";
}

export function selectGoldResumeDraft<T extends {
  draftId: string;
  revision: number;
  currentStep: number;
  mode: string;
  status: string;
}>(
  hint: GoldStudioResumeHint,
  drafts: readonly T[]
): T | undefined {
  if (
    !hint.clean ||
    hint.currentStep < 2 ||
    hint.currentStep > 6
  ) {
    return undefined;
  }

  const matches = drafts.filter(draft =>
    draft.draftId === hint.draftId &&
    draft.revision === hint.revision &&
    draft.currentStep === hint.currentStep &&
    draft.mode === "GOLD" &&
    draft.status === "UNFINISHED"
  );

  return matches.length === 1 ? matches[0] : undefined;
}
