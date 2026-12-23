/**
 * PAISARULE TASK4 T4R19-B
 *
 * Gold-only session facade over the existing verified
 * Cloud Loan Draft Controller.
 *
 * No local storage.
 * No alternate session authority.
 * No automatic write retry.
 * No financial commit.
 */

import type {
  createCloudLoanDraftController,
} from "./paisaruleCloudLoanDraftController.D521";

import type {
  LoanDraftPayload,
  LoanDraftStep,
} from "./paisaruleCloudLoanDraftTransport.D521";

type Controller =
  ReturnType<typeof createCloudLoanDraftController>;

type Snapshot =
  ReturnType<Controller["snapshot"]>;

export function bindGoldLoanDraftSession(
  controller: Controller
) {
  let closed = false;

  function close(): void {
    if (!closed) {
      closed = true;
      controller.close();
    }
  }

  function assertOpen(): void {
    if (closed) {
      throw Error("GOLD_DRAFT_SESSION_CLOSED");
    }
  }

  function checked(
    snapshot: Snapshot,
    expectedId?: string
  ): Snapshot {
    assertOpen();

    if (
      snapshot.draft &&
      (
        snapshot.draft.mode !== "GOLD" ||
        snapshot.draft.status !== "UNFINISHED" ||
        (
          expectedId !== undefined &&
          snapshot.draft.draftId !== expectedId
        )
      )
    ) {
      close();
      throw Error("GOLD_DRAFT_IDENTITY_MISMATCH");
    }

    return snapshot;
  }

  function snapshot(): Snapshot {
    assertOpen();
    return checked(controller.snapshot());
  }

  if (snapshot().draft !== null) {
    close();
    throw Error("GOLD_DRAFT_FRESH_CONTROLLER_REQUIRED");
  }

  async function list() {
    assertOpen();

    const drafts = await controller.list();

    assertOpen();

    return drafts.filter(
      draft =>
        draft.mode === "GOLD" &&
        draft.status === "UNFINISHED"
    );
  }

  async function open(draftId: string) {
    assertOpen();

    const result = await controller.open(draftId);

    return checked(result, draftId);
  }

  async function create(
    payload: LoanDraftPayload
  ) {
    assertOpen();

    return checked(
      await controller.create(
        "GOLD",
        1,
        payload
      )
    );
  }

  async function save(
    step: LoanDraftStep,
    payload: LoanDraftPayload
  ) {
    const before = snapshot();

    if (!before.draft) {
      throw Error("GOLD_DRAFT_REQUIRED");
    }

    return checked(
      await controller.save(step, payload),
      before.draft.draftId
    );
  }

  async function reconcileCreate() {
    assertOpen();

    return checked(
      await controller.reconcileCreate()
    );
  }

  async function reconcileSave() {
    const before = snapshot();

    if (!before.draft) {
      throw Error("GOLD_DRAFT_REQUIRED");
    }

    return checked(
      await controller.reconcileSave(),
      before.draft.draftId
    );
  }

  return Object.freeze({
    snapshot,
    list,
    open,
    create,
    save,
    reconcileCreate,
    reconcileSave,
    close,
  });
}