import type {
  LoanDraftPayload,
  LoanDraftStep,
} from "./paisaruleCloudLoanDraftTransport.D521";

import type {
  createCloudLoanDraftController,
} from "./paisaruleCloudLoanDraftController.D521";

type Controller =
  ReturnType<typeof createCloudLoanDraftController>;

function canonical(value: unknown): string {

  if (Array.isArray(value)) {
    return "[" + value.map(canonical).join(",") + "]";
  }

  if (value !== null && typeof value === "object") {

    const record =
      value as Record<string, unknown>;

    return "{" +
      Object.keys(record)
        .sort()
        .map(key =>
          JSON.stringify(key) + ":" +
          canonical(record[key])
        )
        .join(",") +
      "}";
  }

  return JSON.stringify(value);
}

export function sameLoanDraftPayload(
  left: LoanDraftPayload,
  right: LoanDraftPayload
): boolean {

  return canonical(left) === canonical(right);
}

export function createCloudLoanExplicitSave(
  controller: Controller,
  options?: Readonly<{
    allowExplicitNewStandardDraft?: boolean;
  }>
) {

  let busy = false;
  let closed = false;

  // Captured once for this coordinator.
  // Existing callers retain mandatory recovery.
  let freshStandardIntent =
    options?.allowExplicitNewStandardDraft === true;

  async function save(
    currentStep: LoanDraftStep,
    payload: LoanDraftPayload
  ): Promise<boolean> {

    if (busy || closed) {
      return false;
    }

    busy = true;

    try {

      const submitted: LoanDraftPayload =
        JSON.parse(JSON.stringify(payload));

      let state = controller.snapshot();

      if (
        state.busy ||
        state.recoveryRequired
      ) {
        return false;
      }

      if (state.state === "EMPTY") {

        // Server discovery is mandatory before Create.
        // Existing drafts must be explicitly recovered.
        const existing =
          await controller.list();

        if (
          closed ||
          (!freshStandardIntent &&
            existing.some(
              draft => draft.mode === "STANDARD"
            ))
        ) {
          return false;
        }

        const beforeCreate = controller.snapshot();

        if (
          closed ||
          beforeCreate.busy ||
          beforeCreate.recoveryRequired ||
          beforeCreate.state !== "EMPTY"
        ) {
          return false;
        }

        // Consume before dispatch. Never grant a
        // second fresh intent after an uncertain write.
        freshStandardIntent = false;

        state = await controller.create(
          "STANDARD",
          currentStep,
          submitted
        );

      } else if (
        state.state === "SYNCED" &&
        state.draft?.mode === "STANDARD"
      ) {

        // Standard unfinished drafts may change customer.
        // Existing private documents must retain identical references.
        // The server validates and reassigns them atomically.
        if (
          state.draft.payload.customerId !==
            submitted.customerId
        ) {
          const previousDocuments =
            state.draft.payload.documents;

          const nextDocuments = submitted.documents;

          if (
            typeof submitted.customerId !== "string" ||
            !/^PAISA-CUS-(?!000000$)\d{6}$/.test(
              submitted.customerId
            ) ||
            !Array.isArray(previousDocuments) ||
            !Array.isArray(nextDocuments) ||
            canonical(previousDocuments) !==
              canonical(nextDocuments)
          ) {
            return false;
          }
        }

        state = await controller.save(
          currentStep,
          submitted
        );

      } else {

        return false;
      }

      return !closed &&
        state.synchronized &&
        state.draft !== null &&
        state.draft.mode === "STANDARD" &&
        state.draft.currentStep === currentStep &&
        sameLoanDraftPayload(
          state.draft.payload,
          submitted
        );

    } catch {

      // Preserve controller recovery state.
      // Never create another controller or retry
      // an uncertain write automatically.

      return false;

    } finally {

      busy = false;
    }
  }

  function close(): void {

    closed = true;

    controller.close();
  }

  /**
   * Discover unfinished Standard drafts.
   * Discovery performs no business writes.
   */
  async function discover() {

    if (busy || closed) {
      throw Error("LOAN_RECOVERY_BUSY_OR_CLOSED");
    }

    busy = true;

    try {

      const drafts = await controller.list();

      if (closed) {
        throw Error("LOAN_RECOVERY_CLOSED");
      }

      controller.snapshot();

      return drafts.filter(
        draft => draft.mode === "STANDARD"
      );

    } finally {

      busy = false;
    }
  }

  /**
   * Recover the selected server draft.
   * Never create a new draft as a fallback.
   */
  async function resume(draftId: string) {

    if (busy || closed) {
      throw Error("LOAN_RECOVERY_BUSY_OR_CLOSED");
    }

    busy = true;

    try {

      const initial = controller.snapshot();

      if (
        initial.state !== "EMPTY" ||
        initial.draft ||
        initial.recoveryRequired
      ) {
        throw Error("LOAN_RECOVERY_NOT_ALLOWED");
      }

      const drafts = await controller.list();

      if (closed) {
        throw Error("LOAN_RECOVERY_CLOSED");
      }

      if (
        !drafts.some(
          draft =>
            draft.draftId === draftId &&
            draft.mode === "STANDARD"
        )
      ) {
        throw Error("STANDARD_DRAFT_NOT_AVAILABLE");
      }

      const result = await controller.open(draftId);

      if (closed) {
        throw Error("LOAN_RECOVERY_CLOSED");
      }

      if (
        !result.synchronized ||
        !result.draft ||
        result.draft.draftId !== draftId ||
        result.draft.mode !== "STANDARD"
      ) {

        close();

        throw Error("LOAN_RECOVERY_NOT_CONFIRMED");
      }

      return controller.snapshot();

    } finally {

      busy = false;
    }
  }

  /**
   * Explicit reconciliation only.
   * Does not retry an uncertain SAVE request.
   */
  async function reconcile() {

    if (busy || closed) {
      throw Error("LOAN_RECOVERY_BUSY_OR_CLOSED");
    }

    busy = true;

    try {

      const initial = controller.snapshot();

      if (
        !initial.recoveryRequired ||
        (
          initial.state !== "RECOVERY_REQUIRED" &&
          initial.state !== "CONFLICT"
        )
      ) {
        throw Error("NO_PENDING_LOAN_RECOVERY");
      }

      if (initial.pendingCreateRequestId) {

        if (initial.state !== "RECOVERY_REQUIRED") {
          throw Error("CREATE_CONFLICT_REQUIRES_DISCOVERY");
        }

        await controller.reconcileCreate();

      } else if (initial.draft) {

        await controller.reconcileSave();

      } else {

        throw Error("RECOVERY_REQUIRES_SERVER_DISCOVERY");
      }

      if (closed) {
        throw Error("LOAN_RECOVERY_CLOSED");
      }

      return controller.snapshot();

    } finally {

      busy = false;
    }
  }

  async function removeDocument(mediaId: string) {

    if (busy || closed) {
      throw Error("LOAN_RECOVERY_BUSY_OR_CLOSED");
    }

    busy = true;

    try {

      const result =
        await controller.removeDocument(mediaId);

      if (
        closed ||
        !result.synchronized ||
        !result.draft ||
        result.recoveryRequired
      ) {
        throw Error("DOCUMENT_REMOVE_NOT_CONFIRMED");
      }

      return result;

    } finally {

      busy = false;
    }
  }

  function snapshot() {

    if (closed) {
      throw Error("LOAN_RECOVERY_CLOSED");
    }

    return controller.snapshot();
  }

  return Object.freeze({

    save,

    discover,

    resume,

    reconcile,

    removeDocument,

    snapshot,

    close
  });
}