/**
 * PAISARULE TASK4 T4R19-G2C
 *
 * Gold later-step draft persistence foundation.
 *
 * Existing Gold draft identity only.
 * No new draft creation.
 * No automatic retry.
 * No local persistence.
 * No final financial or custody commit.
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
  GoldContinuationIdentity,
} from "./paisaruleGoldLoanContinuation.T4R19G2A";

import type {
  LoanDraftPayload,
} from "./paisaruleCloudLoanDraftTransport.D521";

type LaterStep = 2 | 3 | 4 | 5 | 6;

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const TEXT_FIELDS = [
  "loanBusinessDate",
  "loanAmount",
  "interest",
  "processingFee",
  "advanceDeduction",
  "penaltyType",
  "penaltyValue",
  "lateFee",
  "emiCalculation",
  "firstInstallmentDate",
  "repaymentType",
  "duration",
  "durationType",
  "guarantorName",
  "guarantorPhone",
  "guarantorOccupation",
  "guarantorAddress",
  "guarantorRelationship",
  "guarantorVerificationStatus",
  "guarantorIdentityVerification",
  "purpose",
  "remarks",
  "paymentMode",
] as const;

function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return "[" + value.map(canonical).join(",") + "]";
  }

  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;

    return "{" + Object.keys(record)
      .sort()
      .map(key =>
        JSON.stringify(key) + ":" + canonical(record[key])
      )
      .join(",") + "}";
  }

  return JSON.stringify(value);
}

export async function openGoldLaterStepPersistence(
  expected: GoldContinuationIdentity
) {
  const identity = Object.freeze({ ...expected });

  if (
    !UUID.test(identity.draftId) ||
    !Number.isSafeInteger(identity.revision) ||
    identity.revision < 1 ||
    typeof identity.customerId !== "string" ||
    !identity.customerId ||
    !Number.isFinite(identity.sanctionedAmount) ||
    identity.sanctionedAmount <= 0
  ) {
    throw Error("INVALID_GOLD_LATER_STEP_IDENTITY");
  }

  const scope = getPaisaruleVerifiedNumberingScope();

  if (!scope || !/^[a-f0-9]{64}$/.test(scope.binding)) {
    throw Error("GOLD_LATER_STEP_SCOPE_REQUIRED");
  }

  const scopeKey = JSON.stringify([
    scope.ownerId,
    scope.businessId,
    scope.branchId,
    scope.binding,
    scope.revision,
  ]);

  const session = bindGoldLoanDraftSession(
    createAuthenticatedLoanDraftController()
  );

  let closed = false;
  let blocked = false;
  let busy = false;

  function assertScope(): void {
    const current = getPaisaruleVerifiedNumberingScope();

    if (
      closed ||
      !current ||
      JSON.stringify([
        current.ownerId,
        current.businessId,
        current.branchId,
        current.binding,
        current.revision,
      ]) !== scopeKey
    ) {
      throw Error("GOLD_LATER_STEP_SCOPE_CHANGED");
    }
  }

  function close(): void {
    if (!closed) {
      closed = true;
      session.close();
    }
  }

  try {
    assertScope();

    const opened = await session.open(identity.draftId);

    assertScope();

    if (
      !opened.synchronized ||
      !opened.draft ||
      opened.draft.draftId !== identity.draftId ||
      opened.draft.revision !== identity.revision
    ) {
      throw Error("GOLD_LATER_STEP_OPEN_UNCONFIRMED");
    }

    const originalGold = projectGoldCloudStepOneDraft(
      opened.draft.payload.goldStepOneDraft
    );

    if (
      opened.draft.payload.customerId !== identity.customerId ||
      originalGold.selectedCustomerId !== identity.customerId ||
      Number(originalGold.sanctionedAmount) !==
        identity.sanctionedAmount
    ) {
      throw Error("GOLD_LATER_STEP_IDENTITY_MISMATCH");
    }

    const goldKey = canonical(originalGold);

    function verifiedDraft() {
      assertScope();

      const current = session.snapshot();

      if (
        !current.synchronized ||
        !current.draft ||
        current.draft.draftId !== identity.draftId ||
        current.draft.mode !== "GOLD" ||
        current.draft.status !== "UNFINISHED" ||
        current.draft.payload.customerId !== identity.customerId ||
        canonical(projectGoldCloudStepOneDraft(
          current.draft.payload.goldStepOneDraft
        )) !== goldKey
      ) {
        throw Error("GOLD_LATER_STEP_DRAFT_CHANGED");
      }

      return current.draft;
    }

    function snapshot() {
      const draft = verifiedDraft();

      return Object.freeze({
        draftId: draft.draftId,
        revision: draft.revision,
        currentStep: draft.currentStep,
        busy,
        blocked,
        payload: JSON.parse(
          JSON.stringify(draft.payload)
        ) as LoanDraftPayload,
      });
    }

    async function save(
      step: LaterStep,
      changes: Readonly<Record<string, unknown>>
    ) {
      if (closed || blocked || busy) {
        throw Error("GOLD_LATER_STEP_SAVE_NOT_ALLOWED");
      }

      if (
        !Number.isInteger(step) ||
        step < 2 ||
        step > 6
      ) {
        throw Error("INVALID_GOLD_LATER_STEP");
      }

      const before = verifiedDraft();

      // PAISARULE T4R19-G3K-B1
      // Fresh Studio Step 2 may still own a stored Step 1.
      // Never send a skipped step to the server.
      const freshStepBridge =
        before.currentStep === 1 && step === 3;

      if (
        step > before.currentStep + 1 &&
        !freshStepBridge
      ) {
        throw Error("GOLD_STEP_SEQUENCE_INVALID");
      }

      const patch: LoanDraftPayload = {};

      for (const key of Object.keys(changes)) {
        if (
          !(TEXT_FIELDS as readonly string[]).includes(key)
        ) {
          throw Error("GOLD_LATER_STEP_FIELD_DENIED");
        }

        const descriptor =
          Object.getOwnPropertyDescriptor(changes, key);

        if (
          !descriptor ||
          !("value" in descriptor) ||
          typeof descriptor.value !== "string" ||
          descriptor.value.length > 4096
        ) {
          throw Error("INVALID_GOLD_LATER_STEP_FIELD");
        }

        patch[key] = descriptor.value;
      }

      if (
        patch.loanAmount !== undefined &&
        Number(patch.loanAmount) !== identity.sanctionedAmount
      ) {
        throw Error("GOLD_SANCTIONED_AMOUNT_CHANGED");
      }

      const payload: LoanDraftPayload = {
        ...before.payload,
        ...patch,
        customerId: identity.customerId,
        goldStepOneDraft: originalGold,
      };

      busy = true;

      try {
        const sequence: LaterStep[] =
          freshStepBridge ? [2, 3] : [step];

        let previous = before;

        for (const targetStep of sequence) {
          assertScope();

          const saved = await session.save(
            targetStep,
            payload
          );

          assertScope();

          if (
            !saved.synchronized ||
            !saved.draft ||
            saved.draft.draftId !== identity.draftId ||
            saved.draft.revision <= previous.revision ||
            saved.draft.currentStep !== targetStep ||
            canonical(saved.draft.payload) !== canonical(payload)
          ) {
            throw Error(
              "GOLD_LATER_STEP_SAVE_UNCONFIRMED"
            );
          }

          const confirmed = verifiedDraft();

          if (
            confirmed.draftId !== saved.draft.draftId ||
            confirmed.revision !== saved.draft.revision ||
            confirmed.currentStep !== targetStep ||
            canonical(confirmed.payload) !== canonical(payload)
          ) {
            throw Error(
              "GOLD_LATER_STEP_SAVE_UNCONFIRMED"
            );
          }

          previous = confirmed;
        }

        return Object.freeze({
          draftId: previous.draftId,
          revision: previous.revision,
          currentStep: previous.currentStep,
        });

      } catch (error) {
        // Never replay an uncertain write automatically.
        blocked = true;
        throw error;

      } finally {
        busy = false;
      }
    }

    return Object.freeze({
      snapshot,
      save,
      close,
    });

  } catch (error) {
    close();
    throw error;
  }
}