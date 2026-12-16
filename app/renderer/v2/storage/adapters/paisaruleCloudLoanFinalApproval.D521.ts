export type ApprovalScope = Readonly<{
  ownerId: string;
  businessId: string;
  branchId: string;
  binding: string;
  revision: number;
}>;

export type FinalCommitInput = Readonly<{
  draftId: string;
  requestId: string;
  revision: number;
}>;

type Payload = Record<string, unknown>;

type Draft = {
  draftId: string;
  revision: number;
  mode: string;
  status: string;
  currentStep: number;
  payload: Payload;
};

type DraftSnapshot = {
  synchronized: boolean;
  recoveryRequired: boolean;
  draft: Draft | null;
};

type FinalResponse = {
  httpStatus: number;
  data: Record<string, unknown>;
};

type Dependencies = {
  getScope(): ApprovalScope | null;
  saveDraft(payload: Payload): Promise<boolean>;
  snapshot(): DraftSnapshot;
  commit(input: FinalCommitInput): Promise<FinalResponse>;
  createRequestId(): string;
  isCurrent(): boolean;
};

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const UUID_V4 =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;


function validFinalDocumentManifest(
  value: unknown
): value is Payload[] {

  if (!Array.isArray(value)) return false;

  const ids = new Set<string>();

  for (const item of value) {

    if (
      !item ||
      typeof item !== "object" ||
      typeof item.mediaId !== "string" ||
      !UUID.test(item.mediaId) ||
      ids.has(item.mediaId)
    ) {
      return false;
    }

    ids.add(item.mediaId);
  }

  return true;
}

function matchesFinalDocuments(
  expected: unknown,
  loan: Payload
): boolean {

  if (
    !validFinalDocumentManifest(expected) ||
    !validFinalDocumentManifest(loan.documents) ||
    loan.documentCount !== expected.length ||
    loan.documents.length !== expected.length
  ) {
    return false;
  }

  const wanted = new Set(
    expected.map(item => item.mediaId)
  );

  return loan.documents.every(item =>
    wanted.has(item.mediaId) &&
    item.loanId === loan.id &&
    item.customerId === loan.customerId &&
    item.persistenceMode === "cloud" &&
    item.persisted === true
  );
}

function canonical(value: unknown): string {

  if (Array.isArray(value)) {
    return "[" + value.map(canonical).join(",") + "]";
  }

  if (value !== null && typeof value === "object") {

    const record = value as Payload;

    return "{" +
      Object.keys(record).sort().map(key =>
        JSON.stringify(key) + ":" + canonical(record[key])
      ).join(",") + "}";
  }

  return JSON.stringify(value);
}

function validScope(
  scope: ApprovalScope | null
): scope is ApprovalScope {

  return !!scope &&
    UUID.test(scope.ownerId) &&
    UUID.test(scope.businessId) &&
    UUID.test(scope.branchId) &&
    /^[a-f0-9]{64}$/.test(scope.binding) &&
    Number.isSafeInteger(scope.revision) &&
    scope.revision >= 0;
}

export function createCloudLoanFinalApproval(
  dependencies: Dependencies
) {

  let busy = false;
  let closed = false;
  let completed = false;

  let retryConfirmationRequest:
    FinalCommitInput | null = null;

  let retryConfirmationScope:
    ApprovalScope | null = null;

  let pending: FinalCommitInput | null = null;

  let pendingPayload: Payload | null = null;

  let pendingScope: ApprovalScope | null = null;

  function current(scope: ApprovalScope): boolean {

    const actual = dependencies.getScope();

    return !closed &&
      dependencies.isCurrent() &&
      validScope(actual) &&
      canonical(actual) === canonical(scope);
  }

  async function dispatch(
    input: FinalCommitInput,
    payload: Payload,
    scope: ApprovalScope
  ) {

    if (!current(scope)) {
      throw Error("FINAL_LOAN_CONTEXT_CHANGED");
    }

    // Preserve the exact request before HTTP dispatch.
    // Unknown outcomes must never generate a new request.

    pending = input;
    pendingPayload = payload;
    pendingScope = scope;

    let response: FinalResponse;

    try {

      response = await dependencies.commit(input);

    } catch {

      throw Error("FINAL_LOAN_RECONCILIATION_REQUIRED");
    }

    if (!current(scope)) {
      throw Error("FINAL_LOAN_RECONCILIATION_REQUIRED");
    }

    const data = response.data;

    const loan = data.loan as Payload | undefined;

    if (
      data.success !== true ||
      data.status !== "COMMITTED" ||
      data.draftId !== input.draftId ||
      data.requestId !== input.requestId ||
      typeof data.replayed !== "boolean" ||
      response.httpStatus !== (data.replayed ? 200 : 201) ||
      !loan ||
      typeof loan.id !== "string" ||
      !UUID.test(loan.id) ||
      typeof loan.loanNumber !== "string" ||
      !/^PAISA-LOAN-[0-9]{6}-[0-9]{3}$/.test(
        loan.loanNumber
      ) ||
      loan.loanNumber.endsWith("-000") ||
      loan.customerId !== payload.customerId ||
      loan.loanNumber.slice(11,17) !==
        String(payload.customerId).slice(-6) ||
      loan.status !== "ACTIVE" ||
      !matchesFinalDocuments(payload.documents, loan) ||
      loan.amount !== Number(
        String(payload.loanAmount).replace(/,/g,"").trim()
      ) ||
      !Array.isArray(loan.schedule) ||
      loan.schedule.length === 0
    ) {

      // Conservatively preserve request identity.
      // Even an unexpected response cannot authorize
      // starting a replacement Loan.

      throw Error("FINAL_LOAN_RECONCILIATION_REQUIRED");
    }

    pending = null;
    pendingPayload = null;
    pendingScope = null;
    completed = true;

    return Object.freeze({
      loanId: loan.id,
      loanNumber: loan.loanNumber,
      replayed: data.replayed,
      loan: Object.freeze({...loan})
    });
  }

  async function approve(rawPayload: Payload) {

    if (closed || busy || completed || pending) {
      throw Error("FINAL_LOAN_APPROVAL_BLOCKED");
    }

    const actualScope = dependencies.getScope();

    if (!validScope(actualScope)) {
      throw Error("FINAL_LOAN_SCOPE_REQUIRED");
    }

    const scope = Object.freeze({...actualScope});

    if (!current(scope)) {
      throw Error("FINAL_LOAN_CONTEXT_CHANGED");
    }

    busy = true;

    try {

      const payload: Payload =
        JSON.parse(JSON.stringify(rawPayload));

      if (
        payload.schemaVersion !== 1 ||
        typeof payload.customerId !== "string" ||
        !/^PAISA-CUS-(?!000000$)[0-9]{6}$/.test(
          payload.customerId
        ) ||
        typeof payload.transactionStatus !== "string" ||
        payload.transactionStatus.trim().toLowerCase() !==
          "completed" ||
        typeof payload.guarantorVerificationStatus !== "string" ||
        payload.guarantorVerificationStatus.trim().toLowerCase()
          !== "verified" ||
        payload.disbursementDraftStatus !== "Draft" ||
        !validFinalDocumentManifest(payload.documents)
      ) {
        throw Error("FINAL_LOAN_PAYLOAD_NOT_READY");
      }

      const amount = Number(
        String(payload.loanAmount).replace(/,/g,"").trim()
      );

      if (!Number.isSafeInteger(amount) || amount <= 0) {
        throw Error("FINAL_LOAN_AMOUNT_INVALID");
      }

      const saved = await dependencies.saveDraft(payload);

      if (!saved || !current(scope)) {
        throw Error("FINAL_LOAN_DRAFT_NOT_CONFIRMED");
      }

      const snapshot = dependencies.snapshot();

      const draft = snapshot.draft;

      if (
        !snapshot.synchronized ||
        snapshot.recoveryRequired ||
        !draft ||
        draft.mode !== "STANDARD" ||
        draft.status !== "UNFINISHED" ||
        draft.currentStep !== 6 ||
        !UUID.test(draft.draftId) ||
        !Number.isSafeInteger(draft.revision) ||
        draft.revision < 1 ||
        draft.revision >= Number.MAX_SAFE_INTEGER ||
        canonical(draft.payload) !== canonical(payload)
      ) {
        throw Error("FINAL_LOAN_DRAFT_MISMATCH");
      }

      const requestId =
        dependencies.createRequestId();

      if (!UUID_V4.test(requestId)) {
        throw Error("FINAL_LOAN_REQUEST_ID_INVALID");
      }

      const input = Object.freeze({
        draftId: draft.draftId,
        requestId,
        revision: draft.revision
      });

      return await dispatch(input,payload,scope);

    } finally {

      busy = false;
    }
  }

  // Explicit reconciliation of the same request only.
  // Never called automatically by network handling.

  async function reconcile() {

    if (
      closed || busy || completed ||
      !pending || !pendingPayload || !pendingScope
    ) {
      throw Error("FINAL_LOAN_RECOVERY_NOT_AVAILABLE");
    }

    if (!current(pendingScope)) {
      throw Error("FINAL_LOAN_CONTEXT_CHANGED");
    }

    busy = true;

    try {

      const retryRequest = pending;

      const retryScope = pendingScope;

      const result = await dispatch(
        pending,
        pendingPayload,
        pendingScope
      );

      if (!current(retryScope)) {

        throw Error(
          "FINAL_LOAN_CONTEXT_CHANGED"
        );
      }

      retryConfirmationRequest =
        retryRequest;

      retryConfirmationScope =
        retryScope;

      return result;

    } finally {

      busy = false;
    }
  }

  function snapshot() {

    return Object.freeze({
      busy,
      completed,
      recoveryRequired:
        pending !== null ||
        (
          retryConfirmationRequest !== null &&
          retryConfirmationScope !== null &&
          current(retryConfirmationScope)
        ),

      request: pending ??
        (
          retryConfirmationScope &&
          current(retryConfirmationScope)
            ? retryConfirmationRequest
            : null
        ),

      confirmationOnly:
        completed &&
        retryConfirmationRequest !== null &&
        retryConfirmationScope !== null &&
        current(retryConfirmationScope)
    });
  }

  function close() {

    closed = true;

    pending = null;

    pendingPayload = null;

    pendingScope = null;

    retryConfirmationRequest = null;

    retryConfirmationScope = null;
  }

  return Object.freeze({
    approve,
    reconcile,
    snapshot,
    close
  });
}