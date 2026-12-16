/**
 * PAISARULE D521 TASK H
 * Cloud Loan Draft Controller.
 *
 * Server revision is authoritative.
 * One in-flight operation per controller.
 * No automatic retry or LOCAL / USB persistence.
 * No final Loan disbursement.
 */

import type {
  LoanDraftScope,
  LoanDraftMode,
  LoanDraftStep,
  LoanDraftPayload,
  LoanDraftCreateInput,
  LoanDraftSaveInput,
  CloudLoanDraftRecord,
  CloudLoanDraftMetadata,
  createCloudLoanDraftTransport,
} from "./paisaruleCloudLoanDraftTransport.D521";

type Transport =
  ReturnType<typeof createCloudLoanDraftTransport>;

export type LoanDraftControllerState =
  | "EMPTY"
  | "CREATING"
  | "LOADING"
  | "SAVING"
  | "SYNCED"
  | "CONFLICT"
  | "RECOVERY_REQUIRED"
  | "ERROR"
  | "CLOSED";

type Dependencies = {
  transport: Transport;
  getScope(): LoanDraftScope | null;
  createRequestId(): string;
};

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const UUID_V4 =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

function clone<T>(value: T): T {

  return JSON.parse(
    JSON.stringify(value)
  ) as T;
}

function sameScope(
  a: LoanDraftScope,
  b: LoanDraftScope | null
): boolean {

  return !!b &&
    a.ownerId === b.ownerId &&
    a.businessId === b.businessId &&
    a.branchId === b.branchId &&
    a.binding === b.binding &&
    a.revision === b.revision;
}

function canonical(
  value: unknown
): string {

  if (Array.isArray(value)) {
    return "[" +
      value.map(canonical).join(",") +
      "]";
  }

  if (
    value !== null &&
    typeof value === "object"
  ) {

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

function snapshotPayload(
  input: LoanDraftPayload
): LoanDraftPayload {

  function inspect(
    value: unknown,
    depth = 0
  ): void {

    if (depth > 64) {
      throw Error("LOAN_PAYLOAD_TOO_DEEP");
    }

    if (
      typeof value === "string" &&
      /^\s*(data:|blob:)/i.test(value)
    ) {
      throw Error("INLINE_LOAN_MEDIA_NOT_ALLOWED");
    }

    if (
      typeof value === "number" &&
      !Number.isFinite(value)
    ) {
      throw Error("INVALID_LOAN_PAYLOAD_NUMBER");
    }

    if (Array.isArray(value)) {

      for (const item of value) {
        inspect(item, depth + 1);
      }

    } else if (
      value !== null &&
      typeof value === "object"
    ) {

      const prototype =
        Object.getPrototypeOf(value);

      if (
        prototype !== Object.prototype &&
        prototype !== null
      ) {
        throw Error("INVALID_LOAN_PAYLOAD_OBJECT");
      }

      for (const item of Object.values(value)) {
        inspect(item, depth + 1);
      }

    } else if (
      value !== null &&
      ![
        "string",
        "number",
        "boolean"
      ].includes(typeof value)
    ) {

      throw Error("INVALID_LOAN_PAYLOAD_VALUE");
    }
  }

  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    throw Error("INVALID_LOAN_PAYLOAD_OBJECT");
  }

  inspect(input);

  const serialized = JSON.stringify(input);

  if (
    new TextEncoder().encode(serialized)
      .byteLength > 2097152
  ) {
    throw Error("LOAN_PAYLOAD_TOO_LARGE");
  }

  return JSON.parse(serialized);
}

function validateStep(step: number): void {

  if (
    !Number.isInteger(step) ||
    step < 1 ||
    step > 6
  ) {
    throw Error("INVALID_LOAN_DRAFT_STEP");
  }
}

export function createCloudLoanDraftController(
  dependencies: Dependencies
) {

  const initialScope =
    dependencies.getScope();

  if (
    !initialScope ||
    !UUID.test(initialScope.ownerId) ||
    !UUID.test(initialScope.businessId) ||
    !UUID.test(initialScope.branchId) ||
    !/^[a-f0-9]{64}$/.test(initialScope.binding) ||
    !Number.isSafeInteger(initialScope.revision) ||
    initialScope.revision < 0
  ) {
    throw Error("LOAN_CONTROLLER_SCOPE_REQUIRED");
  }

  const scope = Object.freeze({
    ...initialScope
  });

  let state: LoanDraftControllerState = "EMPTY";

  let record: CloudLoanDraftRecord | null = null;

  let pendingCreate: LoanDraftCreateInput | null = null;

  let pendingSave: LoanDraftSaveInput | null = null;

  let busy = false;

  let closed = false;

  let generation = 0;

  let activeAbort: AbortController | null = null;

  function close(): void {

    closed = true;

    generation++;

    activeAbort?.abort();

    activeAbort = null;

    record = null;

    pendingCreate = null;

    pendingSave = null;

    state = "CLOSED";
  }

  function assertScope(): void {

    if (
      closed ||
      !sameScope(
        scope,
        dependencies.getScope()
      )
    ) {

      close();

      throw Error(
        "LOAN_CONTROLLER_CONTEXT_CHANGED"
      );
    }
  }

  function snapshot() {

    assertScope();

    return Object.freeze({

      state,

      busy,

      draft: record
        ? clone(record)
        : null,

      pendingCreateRequestId:
        pendingCreate?.requestId ?? null,

      recoveryRequired:
        pendingCreate !== null ||
        pendingSave !== null ||
        state === "CONFLICT" ||
        state === "RECOVERY_REQUIRED",

      synchronized:
        state === "SYNCED" &&
        !busy &&
        !pendingCreate &&
        !pendingSave &&
        record !== null
    });
  }

  async function execute<T>(
    nextState: LoanDraftControllerState,
    operation: (
      signal: AbortSignal
    ) => Promise<T>
  ): Promise<T> {

    assertScope();

    if (busy) {
      throw Error("LOAN_CONTROLLER_BUSY");
    }

    const version = ++generation;

    const controller =
      new AbortController();

    activeAbort = controller;

    busy = true;

    state = nextState;

    try {

      const result =
        await operation(controller.signal);

      assertScope();

      if (version !== generation) {

        throw Error(
          "STALE_LOAN_CONTROLLER_OPERATION"
        );
      }

      return result;

    } catch (error) {

      if (
        closed ||
        !sameScope(
          scope,
          dependencies.getScope()
        )
      ) {

        close();

      } else if (
        pendingCreate ||
        pendingSave
      ) {

        state = "RECOVERY_REQUIRED";

      } else {

        state = "ERROR";
      }

      throw error;

    } finally {

      busy = false;

      if (activeAbort === controller) {
        activeAbort = null;
      }
    }
  }

  async function dispatchCreate(
    signal: AbortSignal
  ): Promise<void> {

    const input = pendingCreate;

    if (!input) {
      throw Error("PENDING_CREATE_REQUIRED");
    }

    const result =
      await dependencies.transport.create(
        clone(input),
        signal
      );

    assertScope();

    if (
      result.httpStatus === 200 ||
      result.httpStatus === 201
    ) {

      record = clone(
        result.data.draft as CloudLoanDraftRecord
      );

      pendingCreate = null;

      state = "SYNCED";

      return;
    }

    if (result.httpStatus === 409) {

      state = "CONFLICT";

      return;
    }

    state = "RECOVERY_REQUIRED";
  }

  async function create(
    mode: LoanDraftMode,
    currentStep: LoanDraftStep,
    payload: LoanDraftPayload
  ) {

    assertScope();

    if (
      busy ||
      record ||
      pendingCreate ||
      pendingSave ||
      state !== "EMPTY"
    ) {
      throw Error("LOAN_CREATE_NOT_ALLOWED");
    }

    if (
      mode !== "STANDARD" &&
      mode !== "GOLD"
    ) {
      throw Error("INVALID_LOAN_DRAFT_MODE");
    }

    validateStep(currentStep);

    const safePayload =
      snapshotPayload(payload);

    const requestId =
      dependencies.createRequestId();

    if (!UUID_V4.test(requestId)) {
      throw Error("INVALID_LOAN_CREATE_REQUEST_ID");
    }

    pendingCreate = {
      requestId,
      mode,
      currentStep,
      payload: safePayload
    };

    await execute(
      "CREATING",
      dispatchCreate
    );

    return snapshot();
  }

  /**
   * Explicit reconciliation only.
   * Preserve the original requestId and payload.
   */

  async function reconcileCreate() {

    assertScope();

    if (
      busy ||
      !pendingCreate ||
      state !== "RECOVERY_REQUIRED"
    ) {
      throw Error("CREATE_RECOVERY_NOT_ALLOWED");
    }

    await execute(
      "CREATING",
      dispatchCreate
    );

    return snapshot();
  }

  async function save(
    currentStep: LoanDraftStep,
    payload: LoanDraftPayload
  ) {

    assertScope();

    if (
      busy ||
      !record ||
      pendingCreate ||
      pendingSave ||
      state !== "SYNCED"
    ) {
      throw Error("LOAN_SAVE_NOT_ALLOWED");
    }

    validateStep(currentStep);

    const safePayload =
      snapshotPayload(payload);

    if (
      record.currentStep === currentStep &&
      canonical(record.payload) ===
        canonical(safePayload)
    ) {

      return snapshot();
    }

    const input: LoanDraftSaveInput = {

      draftId: record.draftId,

      revision: record.revision,

      currentStep,

      payload: safePayload
    };

    const expectedMode = record.mode;

    pendingSave = clone(input);

    await execute(
      "SAVING",
      async signal => {

        const result =
          await dependencies.transport.save(
            clone(input),
            signal
          );

        assertScope();

        if (result.httpStatus === 200) {

          const next =
            result.data.draft as CloudLoanDraftRecord;

          if (
            next.mode !== expectedMode ||
            next.draftId !== input.draftId ||
            next.revision !== input.revision + 1
          ) {

            throw Error(
              "LOAN_CONTROLLER_SAVE_CONFIRMATION_INVALID"
            );
          }

          record = clone(next);

          pendingSave = null;

          state = "SYNCED";

        } else if (
          result.httpStatus === 409
        ) {

          state = "CONFLICT";

        } else {

          state = "RECOVERY_REQUIRED";
        }
      }
    );

    return snapshot();
  }

  async function removeDocument(mediaId: string) {

    assertScope();

    if (
      busy ||
      !record ||
      pendingCreate ||
      pendingSave ||
      state !== "SYNCED" ||
      record.mode !== "STANDARD" ||
      record.status !== "UNFINISHED" ||
      !UUID.test(mediaId)
    ) {
      throw Error("DOCUMENT_REMOVE_NOT_ALLOWED");
    }

    const before = clone(record);

    const customerId = before.payload.customerId;

    const manifest = before.payload.documents;

    if (
      typeof customerId !== "string" ||
      !Array.isArray(manifest) ||
      manifest.filter(
        item => item?.mediaId === mediaId
      ).length !== 1
    ) {
      throw Error("DOCUMENT_REMOVE_MANIFEST_MISMATCH");
    }

    const expectedPayload = snapshotPayload({
      ...before.payload,
      documents: manifest.filter(
        item => item?.mediaId !== mediaId
      )
    });

    // Reuse the existing reconciliation contract.
    // Never automatically repeat the removal request.

    pendingSave = {
      draftId: before.draftId,
      revision: before.revision,
      currentStep: before.currentStep,
      payload: expectedPayload
    };

    await execute("SAVING", async signal => {

      const result =
        await dependencies.transport.removeDocument({
          draftId: before.draftId,
          customerId,
          mediaId,
          expectedRevision: before.revision
        }, signal);

      assertScope();

      if (result.httpStatus !== 200) {

        state = result.httpStatus === 409
          ? "CONFLICT"
          : "RECOVERY_REQUIRED";

        return;
      }

      const next =
        result.data.draft as CloudLoanDraftRecord;

      if (
        result.data.removedMediaId !== mediaId ||
        next.draftId !== before.draftId ||
        next.mode !== "STANDARD" ||
        next.status !== "UNFINISHED" ||
        next.revision !== before.revision + 1 ||
        next.currentStep !== before.currentStep ||
        canonical(next.payload) !==
          canonical(expectedPayload)
      ) {
        throw Error("DOCUMENT_REMOVE_CONFIRMATION_INVALID");
      }

      record = clone(next);
      pendingSave = null;
      state = "SYNCED";
    });

    return snapshot();
  }

  async function reconcileSave() {

    assertScope();

    if (
      busy ||
      !pendingSave ||
      !record ||
      ![
        "CONFLICT",
        "RECOVERY_REQUIRED"
      ].includes(state)
    ) {

      throw Error(
        "SAVE_RECOVERY_NOT_ALLOWED"
      );
    }

    const input = clone(pendingSave);

    const expectedMode = record.mode;

    await execute(
      "LOADING",
      async signal => {

        const result =
          await dependencies.transport.get(
            input.draftId,
            signal
          );

        assertScope();

        if (result.httpStatus !== 200) {

          state = "RECOVERY_REQUIRED";

          return;
        }

        const remote =
          result.data.draft as CloudLoanDraftRecord;

        if (
          remote.draftId !== input.draftId ||
          remote.mode !== expectedMode
        ) {

          throw Error(
            "LOAN_RECOVERY_IDENTITY_MISMATCH"
          );
        }

        if (
          remote.revision === input.revision + 1 &&
          remote.currentStep === input.currentStep &&
          canonical(remote.payload) ===
            canonical(input.payload)
        ) {

          record = clone(remote);

          pendingSave = null;

          state = "SYNCED";

          return;
        }

        // Do not overwrite either version.
        // Explicit conflict resolution will be
        // implemented separately in the UI.

        state = "CONFLICT";
      }
    );

    return snapshot();
  }

  async function open(draftId: string) {

    assertScope();

    if (
      busy ||
      record ||
      pendingCreate ||
      pendingSave ||
      state !== "EMPTY" ||
      !UUID.test(draftId)
    ) {

      throw Error(
        "LOAN_DRAFT_OPEN_NOT_ALLOWED"
      );
    }

    await execute(
      "LOADING",
      async signal => {

        const result =
          await dependencies.transport.get(
            draftId,
            signal
          );

        assertScope();

        if (result.httpStatus !== 200) {

          state = "ERROR";

          return;
        }

        record = clone(
          result.data.draft as CloudLoanDraftRecord
        );

        state = "SYNCED";
      }
    );

    return snapshot();
  }

  async function list():
    Promise<CloudLoanDraftMetadata[]> {

    assertScope();

    if (busy) {
      throw Error("LOAN_CONTROLLER_BUSY");
    }

    const previousState = state;

    return execute(
      "LOADING",
      async signal => {

        const result =
          await dependencies.transport.list(signal);

        assertScope();

        if (result.httpStatus !== 200) {

          throw Error(
            "LOAN_DRAFT_LIST_FAILED"
          );
        }

        state = previousState;

        return clone(
          result.data.drafts as CloudLoanDraftMetadata[]
        );
      }
    );
  }

  return Object.freeze({

    snapshot,

    create,

    save,

    open,

    list,

    reconcileCreate,

    reconcileSave,

    removeDocument,

    close
  });
}