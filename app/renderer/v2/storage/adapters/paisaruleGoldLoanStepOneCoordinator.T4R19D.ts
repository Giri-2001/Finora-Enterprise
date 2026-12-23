/**
 * PAISARULE TASK4 T4R19-D
 *
 * Cloud-only Gold Step-1 draft coordinator.
 * Existing authenticated draft controller owns all requests.
 *
 * No local persistence.
 * No automatic retry of uncertain writes.
 * No document, custody or final Loan commit authority.
 */

import type {
  bindGoldLoanDraftSession,
} from "./paisaruleGoldLoanDraftSession.T4R19B";

import type {
  CloudLoanDraftMetadata,
} from "./paisaruleCloudLoanDraftTransport.D521";

import {
  projectGoldCloudStepOneDraft,
} from "../../services/gold-loan/goldCloudStepOneDraft.T4R19C";

import type {
  GoldCloudStepOneDraft,
} from "../../services/gold-loan/goldCloudStepOneDraft.T4R19C";

type Session =
  ReturnType<typeof bindGoldLoanDraftSession>;

export type GoldDraftCoordinatorState =
  | "EMPTY"
  | "DISCOVERING"
  | "CHOICE"
  | "LOADING"
  | "READY"
  | "PENDING"
  | "SAVING"
  | "SAVED"
  | "BLOCKED"
  | "CLOSED";

export function createGoldLoanStepOneCoordinator(
  session: Session,
  onStateChange?: (
    state: GoldDraftCoordinatorState
  ) => void,
  delayMs = 800,
) {
  let state: GoldDraftCoordinatorState = "EMPTY";

  let discovered:
    CloudLoanDraftMetadata[] = [];

  let initial:
    GoldCloudStepOneDraft | null = null;

  let queued:
    GoldCloudStepOneDraft | null = null;

  let confirmedKey = "";

  let timer:
    ReturnType<typeof setTimeout> | null = null;

  let active:
    Promise<boolean> | null = null;

  let closed = false;
  let blocked = false;
  let selected = false;

  function publish(
    next: GoldDraftCoordinatorState
  ): void {
    state = next;

    try {
      onStateChange?.(next);
    } catch {
      // UI observers cannot change write confirmation.
    }
  }

  function assertOpen(): void {
    if (closed) {
      throw Error("GOLD_COORDINATOR_CLOSED");
    }
  }

  function clearTimer(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function block(): void {
    blocked = true;
    clearTimer();

    if (!closed) {
      publish("BLOCKED");
    }
  }

  function key(
    value: GoldCloudStepOneDraft
  ): string {
    return JSON.stringify(value);
  }

  function snapshot() {
    return Object.freeze({
      state,
      blocked,
      active: active !== null,
      pending: queued !== null,
      canLeave:
        !blocked &&
        active === null &&
        queued === null &&
        !closed,
    });
  }

  async function discover() {
    assertOpen();

    if (state !== "EMPTY") {
      throw Error("GOLD_DISCOVERY_NOT_ALLOWED");
    }

    publish("DISCOVERING");

    try {
      discovered = await session.list();
      assertOpen();

      publish("CHOICE");

      return discovered.map(
        draft => ({ ...draft })
      );
    } catch (error) {
      block();
      throw error;
    }
  }

  function startNew(): void {
    assertOpen();

    if (
      blocked ||
      selected ||
      state !== "CHOICE"
    ) {
      throw Error("GOLD_NEW_DRAFT_NOT_ALLOWED");
    }

    // No Cloud write until meaningful form changes.
    selected = true;
    publish("READY");
  }

  async function open(
    draftId: string
  ): Promise<GoldCloudStepOneDraft> {
    assertOpen();

    if (
      blocked ||
      selected ||
      state !== "CHOICE"
    ) {
      throw Error("GOLD_DRAFT_OPEN_NOT_ALLOWED");
    }

    const metadata = discovered.find(
      draft => draft.draftId === draftId
    );

    if (!metadata) {
      throw Error("GOLD_DRAFT_NOT_DISCOVERED");
    }

    if (metadata.currentStep !== 1) {
      throw Error("GOLD_LATER_STEP_RECOVERY_REQUIRED");
    }

    publish("LOADING");

    try {
      const opened = await session.open(draftId);
      assertOpen();

      if (
        !opened.synchronized ||
        !opened.draft ||
        opened.draft.currentStep !== 1
      ) {
        throw Error("GOLD_DRAFT_RECOVERY_UNCONFIRMED");
      }

      const payload = opened.draft.payload;

      // Do not accidentally overwrite or rewind
      // documents or a later-stage Gold application.
      const documents = payload.documents;

      if (
        payload.goldLoanHandoff != null ||
        (
          documents !== undefined &&
          (
            !Array.isArray(documents) ||
            documents.length !== 0
          )
        )
      ) {
        throw Error("GOLD_LATER_STEP_RECOVERY_REQUIRED");
      }

      initial = projectGoldCloudStepOneDraft(
        payload.goldStepOneDraft
      );

      if (
        payload.customerId !== undefined &&
        payload.customerId !== initial.selectedCustomerId
      ) {
        throw Error("GOLD_DRAFT_CUSTOMER_MISMATCH");
      }

      selected = true;
      confirmedKey = key(initial);

      publish("SAVED");

      return projectGoldCloudStepOneDraft(
        initial
      );
    } catch (error) {
      block();
      throw error;
    }
  }

  function arm(): void {
    clearTimer();

    if (
      closed ||
      blocked ||
      active ||
      !queued
    ) {
      return;
    }

    publish("PENDING");

    timer = setTimeout(() => {
      timer = null;

      void flush();
    }, delayMs);
  }

  function schedule(
    input: GoldCloudStepOneDraft
  ): boolean {
    assertOpen();

    if (!selected || blocked) {
      return false;
    }

    try {
      // Recheck verified scope immediately.
      session.snapshot();

      const next =
        projectGoldCloudStepOneDraft(input);

      if (
        !active &&
        key(next) === confirmedKey
      ) {
        queued = null;
        clearTimer();
        publish("SAVED");

        return true;
      }

      // A newer snapshot replaces only the unsent
      // queued snapshot, never an in-flight write.
      queued = next;

      arm();

      return true;
    } catch {
      block();
      return false;
    }
  }

  async function drain(): Promise<boolean> {
    while (
      !closed &&
      !blocked &&
      queued
    ) {
      const next = queued;
      queued = null;

      const nextKey = key(next);

      if (confirmedKey === nextKey) {
        continue;
      }

      publish("SAVING");

      try {
        const before = session.snapshot();

        const payload = {
          ...(before.draft?.payload ?? {}),
          customerId: next.selectedCustomerId,
          goldStepOneDraft: next,
        };

        const updated = before.draft
          ? await session.save(1, payload)
          : await session.create(payload);

        if (closed) {
          return false;
        }

        if (
          !updated.synchronized ||
          !updated.draft ||
          updated.draft.mode !== "GOLD" ||
          updated.draft.currentStep !== 1
        ) {
          throw Error("GOLD_AUTOSAVE_UNCONFIRMED");
        }

        const persisted =
          projectGoldCloudStepOneDraft(
            updated.draft.payload.goldStepOneDraft
          );

        if (
          updated.draft.payload.customerId !==
            next.selectedCustomerId ||
          key(persisted) !== nextKey
        ) {
          throw Error("GOLD_AUTOSAVE_CONTENT_MISMATCH");
        }

        confirmedKey = nextKey;
      } catch {
        // No blind write replay.
        // Retain the newest unsaved snapshot in memory.
        if (!queued) {
          queued = next;
        }

        block();

        return false;
      }
    }

    if (closed || blocked) {
      return false;
    }

    publish(confirmedKey ? "SAVED" : "READY");

    return true;
  }

  async function flush(): Promise<boolean> {
    clearTimer();

    if (closed || blocked || !selected) {
      return false;
    }

    while (!closed && !blocked) {
      if (active) {
        const result = await active;

        if (!result) {
          return false;
        }

        continue;
      }

      if (!queued) {
        return true;
      }

      const operation = drain();

      active = operation;

      try {
        const result = await operation;

        if (!result) {
          return false;
        }
      } finally {
        if (active === operation) {
          active = null;
        }
      }
    }

    return false;
  }

  function close(): boolean {
    if (
      closed ||
      blocked ||
      active ||
      queued
    ) {
      return false;
    }

    dispose();

    return true;
  }

  function dispose(): void {
    if (closed) {
      return;
    }

    closed = true;
    clearTimer();

    queued = null;

    session.close();
    publish("CLOSED");
  }

  return Object.freeze({
    snapshot,
    discover,
    startNew,
    open,
    schedule,
    flush,
    close,
    dispose,
  });
}