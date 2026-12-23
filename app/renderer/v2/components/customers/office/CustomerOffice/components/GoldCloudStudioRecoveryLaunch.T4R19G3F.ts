import {
  prepareGoldLoanStepTwoHandoff,
} from "../../../../../services/gold-loan/goldLoanService";
/**
 * PAISARULE TASK4 T4R19-G3F
 *
 * Prepare a Gold Studio launch from authenticated
 * recovery and the existing Gold domain service.
 *
 * No create, save, local persistence or final commit.
 */

import type {
  openVerifiedGoldLaterContinuation,
} from "../../../../../storage/adapters/paisaruleGoldLoanContinuation.T4R19G2A";

import {
  projectGoldCloudStepOneDraft,
} from "../../../../../services/gold-loan/goldCloudStepOneDraft.T4R19C";

import {
  getPaisaruleVerifiedNumberingScope,
} from "../../../../../services/business/businessContextService";

import type {
  GoldCloudStudioLaunchContract,
} from "./GoldCloudLoanStudioContract.T4R19G2F";

import type {
  GoldLoanPreparedStepOne,
} from "../../../../../services/gold-loan/goldLoanService";

type RecoveredGoldDraft = Awaited<
  ReturnType<typeof openVerifiedGoldLaterContinuation>
>;

export type VerifiedGoldRecoveryLaunch = Readonly<{
  continuation: GoldCloudStudioLaunchContract;
  customerName: string;
  phoneNumber: string;
}>;

type VerifiedCustomer = Readonly<{
  customerId: string;
  customerName: string;
  phoneNumber: string;
}>;



function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "undefined";
  }

  if (Array.isArray(value)) {
    return "[" + value.map(canonical).join(",") + "]";
  }

  const record = value as Record<string, unknown>;

  return "{" + Object.keys(record)
    .sort()
    .map(key =>
      JSON.stringify(key) + ":" + canonical(record[key])
    )
    .join(",") + "}";
}

export function prepareVerifiedGoldRecoveryLaunch(
  recovered: RecoveredGoldDraft,
  customer: VerifiedCustomer
): VerifiedGoldRecoveryLaunch {
  const scope = getPaisaruleVerifiedNumberingScope();

  if (!scope || !/^[a-f0-9]{64}$/.test(scope.binding)) {
    throw Error("GOLD_RECOVERY_LAUNCH_SCOPE_REQUIRED");
  }

  const scopeKey = JSON.stringify([
    scope.ownerId,
    scope.businessId,
    scope.branchId,
    scope.binding,
    scope.revision,
  ]);

  const identity = Object.freeze({
    ...recovered.identity,
  });

  if (
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
      .test(identity.draftId) ||
    !Number.isSafeInteger(identity.revision) ||
    identity.revision < 1 ||
    !/^PAISA-CUS-(?!000000$)[0-9]{6}$/
      .test(identity.customerId) ||
    !Number.isFinite(identity.sanctionedAmount) ||
    identity.sanctionedAmount <= 0 ||
    !Number.isInteger(recovered.currentStep) ||
    recovered.currentStep < 2 ||
    recovered.currentStep > 6 ||
    recovered.initialStep !== recovered.currentStep
  ) {
    throw Error("INVALID_GOLD_RECOVERY_LAUNCH_IDENTITY");
  }

  if (
    customer.customerId !== identity.customerId ||
    typeof customer.customerName !== "string" ||
    !customer.customerName.trim() ||
    typeof customer.phoneNumber !== "string"
  ) {
    throw Error("GOLD_RECOVERY_CUSTOMER_MISMATCH");
  }

  const stepOne = projectGoldCloudStepOneDraft(
    recovered.stepOne
  );

  if (
    stepOne.selectedCustomerId !== identity.customerId ||
    Number(stepOne.sanctionedAmount) !==
      identity.sanctionedAmount
  ) {
    throw Error("GOLD_RECOVERY_STEP_ONE_MISMATCH");
  }

  const original = canonical(stepOne);

  // PAISARULE T4R19-G3G
  // Recalculate from recovered inputs through the
  // existing Gold domain service. No UI totals trusted.
  if (
    !stepOne.selectedRoomId ||
    !stepOne.selectedLockerId ||
    !stepOne.selectedRackId
  ) {
    throw Error("GOLD_RECOVERY_CUSTODY_REQUIRED");
  }

  const result = prepareGoldLoanStepTwoHandoff({
    customer: {
      customerId: customer.customerId,
      customerName: customer.customerName,
      phoneNumber: customer.phoneNumber,
    },
    items: stepOne.items,
    roomId: stepOne.selectedRoomId,
    lockerId: stepOne.selectedLockerId,
    rackId: stepOne.selectedRackId,
    bagNumber: stepOne.bagNumber,
    packetReference: stepOne.packetReference,
    sealReference: stepOne.sealReference,
    maxLtvPercentage: stepOne.maxLtvPercentage,
    requestedAmount: stepOne.requestedAmount,
    sanctionedAmount: stepOne.sanctionedAmount,
    valuerName: stepOne.valuerName,
    valuerLicenseNumber: stepOne.valuerLicenseNumber,
    valuationDate: stepOne.valuationDate,
    valuationRemarks: stepOne.valuationRemarks,
  });

  if (
    !result.success ||
    !result.handoff ||
    result.handoff.entryMode !== "GOLD" ||
    result.handoff.targetStep !== 2 ||
    result.handoff.customer.customerId !== identity.customerId ||
    result.handoff.loanAmount !== identity.sanctionedAmount
  ) {
    throw Error("GOLD_RECOVERY_DOMAIN_VALIDATION_FAILED");
  }

  const prepared: GoldLoanPreparedStepOne =
    result.handoff.goldStepOne;

  if (
    !prepared ||
    canonical(stepOne) !== original ||
    prepared.customer.customerId !== identity.customerId ||
    Number(prepared.amounts.sanctionedAmount) !==
      identity.sanctionedAmount
  ) {
    throw Error("GOLD_RECOVERY_PREPARATION_MISMATCH");
  }

  // Compare recalculated item and custody authority
  // against the recovered draft.
  if (
    canonical(prepared.items) !== canonical(stepOne.items) ||
    prepared.custody.roomId !== stepOne.selectedRoomId ||
    prepared.custody.lockerId !== stepOne.selectedLockerId ||
    prepared.custody.rackId !== stepOne.selectedRackId ||
    String(prepared.custody.bagNumber) !== stepOne.bagNumber ||
    prepared.custody.packetReference !== stepOne.packetReference ||
    prepared.custody.sealReference !== stepOne.sealReference ||
    Number(prepared.valuation.maxLtvPercentage) !==
      Number(stepOne.maxLtvPercentage) ||
    Number(prepared.amounts.requestedAmount) !==
      Number(stepOne.requestedAmount)
  ) {
    throw Error("GOLD_RECOVERY_VALUATION_OR_CUSTODY_CHANGED");
  }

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
    throw Error("GOLD_RECOVERY_LAUNCH_SCOPE_CHANGED");
  }

  const continuation: GoldCloudStudioLaunchContract =
    Object.freeze({
      identity,
      entryMode: "GOLD",
      initialStep: recovered.initialStep,
      initialLoanAmount: identity.sanctionedAmount,
      customerId: identity.customerId,
      goldStepOne: prepared,
    });

  return Object.freeze({
    continuation,
    customerName: customer.customerName,
    phoneNumber: customer.phoneNumber,
  });
}