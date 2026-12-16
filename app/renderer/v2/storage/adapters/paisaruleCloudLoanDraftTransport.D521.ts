/**
 * PAISARULE D521 TASK H
 * Website Cloud Loan Draft transport.
 *
 * No LOCAL / USB persistence.
 * No automatic write retry.
 * No final Loan disbursement.
 * No wallet or subscription mutation.
 */

export type LoanDraftScope = Readonly<{
  ownerId: string;
  businessId: string;
  branchId: string;
  binding: string;
  revision: number;
}>;

export type LoanDraftMode =
  "STANDARD" | "GOLD";

export type LoanDraftStep =
  1 | 2 | 3 | 4 | 5 | 6;

export type LoanDraftPayload =
  Record<string, unknown>;

export type LoanDraftCreateInput = {
  requestId: string;
  mode: LoanDraftMode;
  currentStep: LoanDraftStep;
  payload: LoanDraftPayload;
};

export type LoanDraftSaveInput = {
  draftId: string;
  revision: number;
  currentStep: LoanDraftStep;
  payload: LoanDraftPayload;
};

export type LoanFinalCommitInput = Readonly<{
  draftId: string;
  requestId: string;
  revision: number;
}>;

export type LoanDraftHttpResult = Readonly<{
  httpStatus: number;
  data: Record<string, unknown>;
}>;

type Dependencies = {
  getScope(): LoanDraftScope | null;
  getOrigin(): string;
  fetchRequest: typeof fetch;
  timeoutMs?: number;
};

const ORIGIN = "https://paisarule.com";

const PREFIX = "/owner/storage/loans/draft/";

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const UUID_V4 =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

const MAX_REQUEST_BYTES = 2101248;

const MAX_RESPONSE_BYTES = 2162688;

function object(
  input: unknown
): Record<string, unknown> {

  if (
    typeof input !== "object" ||
    input === null ||
    Array.isArray(input)
  ) {
    throw Error("INVALID_LOAN_DRAFT_OBJECT");
  }

  return input as Record<string, unknown>;
}

function sameScope(
  before: LoanDraftScope,
  after: LoanDraftScope | null
): boolean {

  return !!after &&
    before.ownerId === after.ownerId &&
    before.businessId === after.businessId &&
    before.branchId === after.branchId &&
    before.binding === after.binding &&
    before.revision === after.revision;
}

function validateStep(
  value: number
): void {

  if (
    !Number.isInteger(value) ||
    value < 1 ||
    value > 6
  ) {
    throw Error("INVALID_LOAN_DRAFT_STEP");
  }
}

function validateRevision(
  value: number
): void {

  if (
    !Number.isSafeInteger(value) ||
    value < 1
  ) {
    throw Error("INVALID_LOAN_DRAFT_REVISION");
  }
}

function validateDraftId(
  value: string
): void {

  if (
    typeof value !== "string" ||
    !UUID.test(value)
  ) {
    throw Error("INVALID_LOAN_DRAFT_ID");
  }
}

/**
 * Reject inline file bytes and transient preview URLs.
 * Actual documents will use a separate private
 * media transport with verified references.
 */

function validatePayload(
  value: unknown,
  depth = 0
): void {

  if (depth > 64) {
    throw Error("LOAN_DRAFT_PAYLOAD_TOO_DEEP");
  }

  if (
    typeof value === "string" &&
    /^\s*(data:|blob:)/i.test(value)
  ) {
    throw Error("INLINE_LOAN_MEDIA_NOT_ALLOWED");
  }

  if (Array.isArray(value)) {

    for (const item of value) {
      validatePayload(item, depth + 1);
    }

  } else if (
    value &&
    typeof value === "object"
  ) {

    for (const item of Object.values(value)) {
      validatePayload(item, depth + 1);
    }

  } else if (
    typeof value === "number" &&
    !Number.isFinite(value)
  ) {

    throw Error("INVALID_LOAN_DRAFT_NUMBER");
  }
}

async function readBoundedResponse(
  response: Response
): Promise<Record<string, unknown>> {

  const contentType =
    response.headers.get("content-type") ?? "";

  if (
    !/^application\/json(?:\s*;|$)/i.test(contentType)
  ) {
    throw Error("INVALID_LOAN_DRAFT_RESPONSE_TYPE");
  }

  const length =
    response.headers.get("content-length");

  if (
    length !== null &&
    (
      !/^\d+$/.test(length) ||
      Number(length) > MAX_RESPONSE_BYTES
    )
  ) {
    throw Error("LOAN_DRAFT_RESPONSE_TOO_LARGE");
  }

  if (!response.body) {
    throw Error("LOAN_DRAFT_RESPONSE_BODY_REQUIRED");
  }

  const reader = response.body.getReader();

  const decoder = new TextDecoder(
    "utf-8",
    { fatal: true }
  );

  let bytes = 0;

  let text = "";

  try {

    while (true) {

      const result = await reader.read();

      if (result.done) {
        break;
      }

      bytes += result.value.byteLength;

      if (bytes > MAX_RESPONSE_BYTES) {
        throw Error("LOAN_DRAFT_RESPONSE_TOO_LARGE");
      }

      text += decoder.decode(
        result.value,
        { stream: true }
      );
    }

    text += decoder.decode();

    return object(JSON.parse(text));

  } catch (error) {

    void reader.cancel().catch(() => {});

    throw error;

  } finally {

    reader.releaseLock();
  }
}

export type CloudLoanDraftMetadata = Readonly<{
  draftId: string;
  mode: LoanDraftMode;
  currentStep: LoanDraftStep;
  status: "UNFINISHED";
  revision: number;
  createdAt: string;
  updatedAt: string;
}>;

export type CloudLoanDraftRecord =
  CloudLoanDraftMetadata & Readonly<{
    payload: LoanDraftPayload;
    createReplayed?: boolean;
  }>;

function exactKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = []
): void {

  const keys = Object.keys(value);

  if (
    !required.every(
      key => Object.prototype.hasOwnProperty.call(
        value, key
      )
    ) ||
    !keys.every(
      key =>
        required.includes(key) ||
        optional.includes(key)
    )
  ) {
    throw Error("INVALID_LOAN_RESPONSE_FIELDS");
  }
}

function validDate(
  value: unknown
): value is string {

  return typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T/.test(value) &&
    Number.isFinite(Date.parse(value));
}

function validateDraftRecord(
  input: unknown,
  includePayload: boolean,
  allowCreateReplay = false
): Record<string, unknown> {

  const draft = object(input);

  const required = [
    "draftId",
    "mode",
    "currentStep",
    "status",
    "revision",
    "createdAt",
    "updatedAt"
  ];

  if (includePayload) {
    required.push("payload");
  }

  exactKeys(
    draft,
    required,
    allowCreateReplay
      ? ["createReplayed"]
      : []
  );

  if (
    typeof draft.draftId !== "string" ||
    !UUID.test(draft.draftId) ||

    (
      draft.mode !== "STANDARD" &&
      draft.mode !== "GOLD"
    ) ||

    draft.status !== "UNFINISHED" ||

    typeof draft.currentStep !== "number" ||
    typeof draft.revision !== "number" ||

    !validDate(draft.createdAt) ||
    !validDate(draft.updatedAt) ||

    Date.parse(draft.updatedAt) <
      Date.parse(draft.createdAt)
  ) {
    throw Error("INVALID_LOAN_DRAFT_RESPONSE");
  }

  validateStep(draft.currentStep);

  validateRevision(draft.revision);

  if (
    Object.prototype.hasOwnProperty.call(
      draft, "createReplayed"
    ) &&
    typeof draft.createReplayed !== "boolean"
  ) {
    throw Error("INVALID_LOAN_CREATE_REPLAY");
  }

  if (includePayload) {

    validatePayload(
      object(draft.payload)
    );
  }

  return draft;
}

function canonicalJson(
  value: unknown
): string {

  if (Array.isArray(value)) {

    return "[" +
      value.map(canonicalJson).join(",") +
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
          canonicalJson(record[key])
        )
        .join(",") +
      "}";
  }

  return JSON.stringify(value);
}

function validateCloudReadCustomerId(
  value: unknown
): void {

  if (
    typeof value !== "string" ||
    !/^PAISA-CUS-(?!000000$)[0-9]{6}$/.test(value)
  ) {
    throw Error("INVALID_LOAN_READ_CUSTOMER");
  }
}

function validateCloudReadPagination(
  page: unknown,
  pageSize: unknown
): void {

  if (
    typeof page !== "number" ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > 100000 ||
    typeof pageSize !== "number" ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 25
  ) {
    throw Error("INVALID_LOAN_READ_PAGINATION");
  }
}

function validateCloudReadLoan(
  input: unknown
): Record<string, unknown> {

  const loan = object(input);

  if (
    typeof loan.id !== "string" ||
    !UUID.test(loan.id) ||

    typeof loan.loanNumber !== "string" ||
    !/^PAISA-LOAN-[0-9]{6}-(?!000$)[0-9]{3}$/
      .test(loan.loanNumber) ||

    typeof loan.customerId !== "string" ||

    typeof loan.amount !== "number" ||
    !Number.isFinite(loan.amount) ||
    loan.amount <= 0 ||

    typeof loan.outstanding !== "number" ||
    !Number.isFinite(loan.outstanding) ||
    loan.outstanding < 0 ||

    typeof loan.status !== "string" ||
    !loan.status.trim() ||

    !Array.isArray(loan.schedule) ||
    loan.schedule.length > 999
  ) {
    throw Error("INVALID_CLOUD_LOAN_RECORD");
  }

  validateCloudReadCustomerId(loan.customerId);

  if (
    loan.loanNumber.slice(11,17) !==
    loan.customerId.slice(-6)
  ) {
    throw Error("LOAN_CUSTOMER_NUMBER_MISMATCH");
  }

  for (const item of loan.schedule) {

    const row = object(item);

    if (
      typeof row.dueDate !== "string" ||
      !Number.isFinite(Date.parse(row.dueDate)) ||

      typeof row.installmentAmount !== "number" ||
      !Number.isFinite(row.installmentAmount) ||
      row.installmentAmount < 0 ||

      typeof row.paidAmount !== "number" ||
      !Number.isFinite(row.paidAmount) ||
      row.paidAmount < 0
    ) {
      throw Error("INVALID_CLOUD_LOAN_SCHEDULE");
    }
  }

  validatePayload(loan);

  return loan;
}
function validateServerResponse(
  operation: "create" | "save" | "get" | "list" | "commit" | "recover" | "history" | "details" | "portfolio" | "confirmations" | "document-remove" | "reject" | "rejected",
  status: number,
  data: Record<string, unknown>,
  submitted: Record<string, unknown>
): void {

  if (status !== 200 && status !== 201) {

    if (
      data.success !== false ||
      typeof data.error !== "string" ||
      !/^[A-Z0-9_]{1,100}$/.test(data.error)
    ) {
      throw Error("INVALID_LOAN_ERROR_RESPONSE");
    }

    return;
  }

  if (
    data.success !== true ||
    (
      operation !== "create" && operation !== "commit" && status !== 200
    )
  ) {
    throw Error("INVALID_LOAN_SUCCESS_RESPONSE");
  }

  if (operation === "rejected") {

    exactKeys(data, ["success", "applications"]);

    if (
      status !== 200 ||
      !Array.isArray(data.applications)
    ) {
      throw Error("INVALID_REJECTED_APPLICATIONS_RESPONSE");
    }

    const seen = new Set<string>();

    for (const value of data.applications) {

      const item = object(value);

      exactKeys(item, [
        "draftId",
        "mode",
        "status",
        "currentStep",
        "revision",
        "customerId",
        "requestedAmount",
        "rejectionReason",
        "rejectedAt",
        "documentCount"
      ]);

      if (
        typeof item.draftId !== "string" ||
        item.mode !== "STANDARD" ||
        item.status !== "REJECTED" ||
        typeof item.currentStep !== "number" ||
        !Number.isInteger(item.currentStep) ||
        item.currentStep < 1 ||
        item.currentStep > 6 ||
        typeof item.revision !== "number" ||
        !Number.isSafeInteger(item.revision) ||
        item.revision < 2 ||
        typeof item.customerId !== "string" ||
        typeof item.requestedAmount !== "number" ||
        !Number.isFinite(item.requestedAmount) ||
        item.requestedAmount < 0 ||
        typeof item.rejectionReason !== "string" ||
        item.rejectionReason.trim().length === 0 ||
        item.rejectionReason.length > 1000 ||
        !validDate(item.rejectedAt) ||
        typeof item.documentCount !== "number" ||
        !Number.isSafeInteger(item.documentCount) ||
        item.documentCount < 0 ||
        seen.has(item.draftId)
      ) {
        throw Error("INVALID_REJECTED_APPLICATION_RECORD");
      }

      validateDraftId(item.draftId);
      validateCloudReadCustomerId(item.customerId);

      seen.add(item.draftId);
    }

    return;
  }

  if (operation === "confirmations") {

    exactKeys(data, ["success", "discovery"]);

    const discovery = object(data.discovery);

    exactKeys(discovery, [
      "hasMore",
      "confirmations"
    ]);

    if (
      typeof submitted.limit !== "number" ||
      !Number.isSafeInteger(submitted.limit) ||
      submitted.limit < 1 ||
      submitted.limit > 25 ||
      typeof discovery.hasMore !== "boolean" ||
      !Array.isArray(discovery.confirmations) ||
      discovery.confirmations.length > submitted.limit ||
      (
        discovery.hasMore &&
        discovery.confirmations.length !== submitted.limit
      )
    ) {

      throw Error(
        "INVALID_COMMITTED_DISCOVERY_RESPONSE"
      );
    }

    const drafts = new Set<string>();

    const loans = new Set<string>();

    const requests = new Set<string>();

    for (const raw of discovery.confirmations) {

      const item = object(raw);

      exactKeys(item, [
        "draftId",
        "requestId",
        "originalRevision",
        "completedAt",
        "loanId",
        "loanNumber",
        "customerId",
        "amount"
      ]);

      if (
        typeof item.draftId !== "string" ||
        !UUID.test(item.draftId) ||

        typeof item.requestId !== "string" ||
        !UUID.test(item.requestId) ||

        typeof item.loanId !== "string" ||
        !UUID.test(item.loanId) ||

        typeof item.originalRevision !== "number" ||
        !Number.isSafeInteger(item.originalRevision) ||
        item.originalRevision < 1 ||

        typeof item.completedAt !== "string" ||
        !Number.isFinite(Date.parse(item.completedAt)) ||

        typeof item.loanNumber !== "string" ||
        !/^PAISA-LOAN-[0-9]{6}-(?!000$)[0-9]{3}$/
          .test(item.loanNumber) ||

        typeof item.customerId !== "string" ||

        typeof item.amount !== "number" ||
        !Number.isFinite(item.amount) ||
        item.amount <= 0
      ) {

        throw Error(
          "INVALID_COMMITTED_CONFIRMATION"
        );
      }

      validateCloudReadCustomerId(
        item.customerId
      );

      if (
        item.loanNumber.slice(11,17) !==
          item.customerId.slice(-6) ||

        drafts.has(item.draftId) ||

        loans.has(item.loanId) ||

        requests.has(item.requestId)
      ) {

        throw Error(
          "COMMITTED_CONFIRMATION_IDENTITY_MISMATCH"
        );
      }

      drafts.add(item.draftId);

      loans.add(item.loanId);

      requests.add(item.requestId);
    }

    return;
  }
  if (operation === "portfolio") {

    exactKeys(data, ["success", "portfolio"]);

    const portfolio = object(data.portfolio);

    exactKeys(portfolio, [
      "page",
      "pageSize",
      "totalCount",
      "totalPages",
      "hasMore",
      "loans"
    ]);

    validateCloudReadPagination(
      portfolio.page,
      portfolio.pageSize
    );

    if (
      portfolio.page !== submitted.page ||
      portfolio.pageSize !== submitted.pageSize ||
      typeof portfolio.page !== "number" ||
      typeof portfolio.pageSize !== "number" ||
      typeof portfolio.totalCount !== "number" ||
      !Number.isSafeInteger(portfolio.totalCount) ||
      portfolio.totalCount < 0 ||
      portfolio.totalPages !== Math.ceil(
        portfolio.totalCount / portfolio.pageSize
      ) ||
      typeof portfolio.hasMore !== "boolean" ||
      !Array.isArray(portfolio.loans)
    ) {
      throw Error("INVALID_BRANCH_PORTFOLIO");
    }

    const offset =
      (portfolio.page - 1) * portfolio.pageSize;

    if (
      portfolio.loans.length !== Math.min(
        portfolio.pageSize,
        Math.max(0, portfolio.totalCount - offset)
      ) ||
      portfolio.hasMore !== (
        offset + portfolio.loans.length <
        portfolio.totalCount
      )
    ) {
      throw Error("INVALID_PORTFOLIO_PAGINATION");
    }

    const seen = new Set<string>();

    for (const raw of portfolio.loans) {

      const loan = validateCloudReadLoan(raw);

      if (seen.has(loan.id as string)) {
        throw Error("DUPLICATE_PORTFOLIO_LOAN");
      }

      seen.add(loan.id as string);
    }

    return;
  }
  if (operation === "history") {

    exactKeys(data, ["success", "history"]);

    const history = object(data.history);

    const historyKeys = [
      "customerId",
      "page",
      "pageSize",
      "hasMore",
      "loans"
    ];

    if (
      Object.prototype.hasOwnProperty.call(
        history, "nextLoanNumber"
      )
    ) {
      historyKeys.push("nextLoanNumber");

      const number = history.nextLoanNumber;

      if (
        number !== null &&
        (
          typeof number !== "string" ||
          !/^PAISA-LOAN-\d{6}-\d{3}$/.test(number) ||
          typeof submitted.customerId !== "string" ||
          !number.startsWith(
            "PAISA-LOAN-" +
            submitted.customerId.slice(-6) + "-"
          ) ||
          number.endsWith("-000")
        )
      ) {
        throw Error("INVALID_LOAN_NUMBER_PREVIEW");
      }
    }

    exactKeys(history, historyKeys);

    validateCloudReadCustomerId(history.customerId);

    validateCloudReadPagination(
      history.page,
      history.pageSize
    );

    if (
      history.customerId !== submitted.customerId ||
      history.page !== submitted.page ||
      history.pageSize !== submitted.pageSize ||
      typeof history.pageSize !== "number" ||
      typeof history.hasMore !== "boolean" ||
      !Array.isArray(history.loans) ||
      history.loans.length > history.pageSize ||
      (
        history.hasMore &&
        history.loans.length !== history.pageSize
      )
    ) {
      throw Error("INVALID_CLOUD_LOAN_HISTORY");
    }

    const seen = new Set<string>();

    for (const raw of history.loans) {

      const loan = validateCloudReadLoan(raw);

      if (
        loan.customerId !== submitted.customerId ||
        seen.has(loan.id as string)
      ) {
        throw Error("LOAN_HISTORY_IDENTITY_MISMATCH");
      }

      seen.add(loan.id as string);
    }

    return;
  }

  if (operation === "details") {

    exactKeys(data, ["success", "details"]);

    const details = object(data.details);

    if (details.loanId !== submitted.loanId) {
      throw Error("LOAN_DETAILS_IDENTITY_MISMATCH");
    }

    if (details.status === "NOT_FOUND") {

      exactKeys(details, [
        "status",
        "loanId"
      ]);

      return;
    }

    if (details.status !== "FOUND") {
      throw Error("INVALID_LOAN_DETAILS_STATUS");
    }

    exactKeys(details, [
      "status",
      "loanId",
      "loan"
    ]);

    const loan = validateCloudReadLoan(
      details.loan
    );

    if (loan.id !== submitted.loanId) {
      throw Error("LOAN_DETAILS_RECORD_MISMATCH");
    }

    return;
  }
  if (operation === "recover") {

    exactKeys(data,["success","confirmation"]);

    const confirmation=object(data.confirmation);

    if (
      status !== 200 ||
      confirmation.draftId !== submitted.draftId
    ) {
      throw Error("INVALID_LOAN_RECOVERY_IDENTITY");
    }

    if (confirmation.status === "NOT_FOUND") {

      exactKeys(
        confirmation,
        ["status","draftId"]
      );

      return;
    }

    if (confirmation.status === "UNFINISHED") {

      exactKeys(
        confirmation,
        ["status","draftId","revision"]
      );

      if (typeof confirmation.revision !== "number") {
        throw Error("INVALID_RECOVERY_REVISION");
      }

      validateRevision(confirmation.revision);

      return;
    }

    exactKeys(confirmation,[
      "status",
      "draftId",
      "requestId",
      "originalRevision",
      "completedAt",
      "loan"
    ]);

    if (
      confirmation.status !== "COMMITTED" ||
      typeof confirmation.requestId !== "string" ||
      !UUID.test(confirmation.requestId) ||
      typeof confirmation.originalRevision !== "number" ||
      !validDate(confirmation.completedAt)
    ) {
      throw Error("INVALID_LOAN_RECOVERY_CONFIRMATION");
    }

    validateRevision(confirmation.originalRevision);

    const loan=object(confirmation.loan);

    if (
      typeof loan.id !== "string" ||
      !UUID.test(loan.id) ||
      typeof loan.customerId !== "string" ||
      !/^PAISA-CUS-(?!000000$)[0-9]{6}$/.test(loan.customerId) ||
      typeof loan.loanNumber !== "string" ||
      !/^PAISA-LOAN-[0-9]{6}-[0-9]{3}$/.test(loan.loanNumber) ||
      loan.loanNumber.endsWith("-000") ||
      loan.loanNumber.slice(11,17) !==
        loan.customerId.slice(-6) ||
      typeof loan.amount !== "number" ||
      !Number.isFinite(loan.amount) ||
      loan.amount <= 0 ||
      !Array.isArray(loan.schedule) ||
      loan.schedule.length === 0
    ) {
      throw Error("INVALID_RECOVERED_LOAN");
    }

    return;
  }

  if (operation === "commit") {

    exactKeys(data, [
      "success",
      "status",
      "replayed",
      "draftId",
      "requestId",
      "loan"
    ]);

    if (
      data.status !== "COMMITTED" ||
      typeof data.replayed !== "boolean" ||
      data.draftId !== submitted.draftId ||
      data.requestId !== submitted.requestId ||
      (data.replayed ? status !== 200 : status !== 201)
    ) {
      throw Error("INVALID_FINAL_LOAN_CONFIRMATION");
    }

    const loan = object(data.loan);

    if (
      typeof loan.id !== "string" ||
      !UUID.test(loan.id) ||
      typeof loan.loanNumber !== "string" ||
      !/^PAISA-LOAN-[0-9]{6}-[0-9]{3}$/.test(loan.loanNumber) ||
      typeof loan.customerId !== "string" ||
      !/^PAISA-CUS-(?!000000$)[0-9]{6}$/.test(loan.customerId) ||
      loan.loanNumber.slice(11,17) !== loan.customerId.slice(-6) ||
      loan.loanNumber.endsWith("-000") ||
      loan.status !== "ACTIVE" ||
      typeof loan.amount !== "number" ||
      !Number.isFinite(loan.amount) ||
      loan.amount <= 0 ||
      !Array.isArray(loan.schedule) ||
      loan.schedule.length === 0
    ) {
      throw Error("INVALID_COMMITTED_LOAN_RECORD");
    }

    return;
  }

  if (operation === "list") {

    const listKeys = ["success", "drafts"];

    if (
      Object.prototype.hasOwnProperty.call(
        data, "serverBusinessDate"
      )
    ) {

      listKeys.push("serverBusinessDate");

      const date = data.serverBusinessDate;

      if (
        typeof date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        date < "2026-01-01"
      ) {
        throw Error("INVALID_SERVER_LOAN_DATE");
      }

      const parsed = new Date(
        date + "T00:00:00.000Z"
      );

      if (
        !Number.isFinite(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== date
      ) {
        throw Error("INVALID_SERVER_LOAN_DATE");
      }
    }

    exactKeys(data, listKeys);

    if (!Array.isArray(data.drafts)) {
      throw Error("INVALID_LOAN_DRAFT_LIST");
    }

    const seen = new Set<string>();

    for (const item of data.drafts) {

      const draft =
        validateDraftRecord(item, false);

      const draftId = draft.draftId as string;

      if (seen.has(draftId)) {
        throw Error("DUPLICATE_LOAN_DRAFT_ID");
      }

      seen.add(draftId);
    }

    return;
  }

  if (operation === "reject") {

    exactKeys(data, [
      "success",
      "status",
      "draftId",
      "requestId",
      "revision",
      "originalRevision",
      "customerId"
    ]);

    if (
      status !== 200 ||
      data.status !== "REJECTED" ||
      data.draftId !== submitted.draftId ||
      data.requestId !== submitted.requestId ||
      data.customerId !== submitted.customerId ||
      data.originalRevision !== submitted.expectedRevision ||
      typeof submitted.expectedRevision !== "number" ||
      data.revision !== submitted.expectedRevision + 1
    ) {
      throw Error("LOAN_REJECT_CONFIRMATION_MISMATCH");
    }

    return;
  }

  if (operation === "document-remove") {

    exactKeys(data, [
      "success", "removedMediaId", "draft"
    ]);

    const draft = validateDraftRecord(
      data.draft, true
    );

    const payload = object(draft.payload);

    if (
      data.removedMediaId !== submitted.mediaId ||
      draft.draftId !== submitted.draftId ||
      draft.mode !== "STANDARD" ||
      typeof submitted.expectedRevision !== "number" ||
      draft.revision !== submitted.expectedRevision + 1 ||
      payload.customerId !== submitted.customerId ||
      !Array.isArray(payload.documents) ||
      payload.documents.some(
        item => object(item).mediaId === submitted.mediaId
      )
    ) {
      throw Error("DOCUMENT_REMOVE_CONFIRMATION_INVALID");
    }

    return;
  }

  exactKeys(data, ["success", "draft"]);

  const draft = validateDraftRecord(
    data.draft,
    true,
    operation === "create"
  );

  if (
    operation !== "create" &&
    draft.draftId !== submitted.draftId
  ) {
    throw Error("LOAN_RESPONSE_IDENTITY_MISMATCH");
  }

  if (operation === "create") {

    if (draft.mode !== submitted.mode) {
      throw Error("LOAN_RESPONSE_MODE_MISMATCH");
    }

    if (status === 201) {

      if (
        draft.revision !== 1 ||
        draft.createReplayed === true ||
        draft.currentStep !==
          submitted.currentStep ||

        canonicalJson(draft.payload) !==
          canonicalJson(submitted.payload)
      ) {
        throw Error("INVALID_NEW_LOAN_DRAFT");
      }

    } else if (
      draft.createReplayed !== true
    ) {

      throw Error("INVALID_LOAN_CREATE_REPLAY");
    }

    // A replay may return the latest unfinished
    // revision, not the initial create payload.

    return;
  }

  if (operation === "save") {

    if (
      typeof submitted.expectedRevision !== "number" ||

      draft.revision !==
        submitted.expectedRevision + 1 ||

      draft.currentStep !==
        submitted.currentStep ||

      canonicalJson(draft.payload) !==
        canonicalJson(submitted.payload)
    ) {

      throw Error("LOAN_SAVE_CONFIRMATION_MISMATCH");
    }
  }
}
export function createCloudLoanDraftTransport(
  dependencies: Dependencies
) {

  async function request(

    operation: "create" | "save" | "get" | "list" | "commit" | "recover" | "history" | "details" | "portfolio" | "confirmations" | "document-remove" | "reject" | "rejected",

    input: Record<string, unknown>,

    externalSignal?: AbortSignal

  ): Promise<LoanDraftHttpResult> {

    const writing =
      operation === "create" ||
      operation === "save" ||
      operation === "commit" ||
      operation === "document-remove" ||
      operation === "reject";

    if (dependencies.getOrigin() !== ORIGIN) {
      throw Error("LOAN_DRAFT_ORIGIN_REQUIRED");
    }

    const scope = dependencies.getScope();

    if (
      !scope ||
      !UUID.test(scope.ownerId) ||
      !UUID.test(scope.businessId) ||
      !UUID.test(scope.branchId) ||
      !/^[a-f0-9]{64}$/.test(scope.binding) ||
      !Number.isSafeInteger(scope.revision) ||
      scope.revision < 0
    ) {
      throw Error("LOAN_DRAFT_SCOPE_REQUIRED");
    }

    const snapshot = Object.freeze({
      ...scope
    });

    if (externalSignal?.aborted) {
      throw Error("LOAN_DRAFT_REQUEST_CANCELLED");
    }

    const body = JSON.stringify(input);

    const size =
      new TextEncoder().encode(body).byteLength;

    const limit =
      (operation === "create" || operation === "save")
        ? MAX_REQUEST_BYTES
        : operation === "reject"
          ? 8192
          : 1024;

    if (size > limit) {
      throw Error("LOAN_DRAFT_REQUEST_TOO_LARGE");
    }

    const controller = new AbortController();

    const abort = () => controller.abort();

    externalSignal?.addEventListener(
      "abort",
      abort,
      { once: true }
    );

    if (externalSignal?.aborted) {
      controller.abort();
    }

    const timer = setTimeout(
      abort,
      dependencies.timeoutMs ?? 45000
    );

    let dispatched = false;

    try {

      if (
        controller.signal.aborted ||
        !sameScope(snapshot, dependencies.getScope()) ||
        dependencies.getOrigin() !== ORIGIN
      ) {
        throw Error("LOAN_DRAFT_CONTEXT_CHANGED");
      }

      dispatched = true;

      const response =
        await dependencies.fetchRequest(

          ORIGIN + PREFIX + operation,

          {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",
            redirect: "error",
            referrerPolicy: "no-referrer",

            headers: {
              "Content-Type": "application/json",
              "X-Paisarule-Session-Binding":
                snapshot.binding
            },

            body,

            signal: controller.signal
          }
        );

      if (
        response.redirected ||
        ![
          200, 201, 400, 401, 403,
          404, 409, 413, 503
        ].includes(response.status)
      ) {
        throw Error("UNEXPECTED_LOAN_DRAFT_RESPONSE");
      }

      const data =
        await readBoundedResponse(response);

      if (
        controller.signal.aborted ||
        !sameScope(snapshot, dependencies.getScope()) ||
        dependencies.getOrigin() !== ORIGIN
      ) {
        throw Error("LOAN_DRAFT_CONTEXT_CHANGED");
      }

      if (
        writing &&
        response.status === 503
      ) {
        throw Error("LOAN_DRAFT_RECONCILIATION_REQUIRED");
      }

      validateServerResponse(
        operation,
        response.status,
        data,
        object(JSON.parse(body))
      );

      return Object.freeze({

        httpStatus: response.status,

        data
      });

    } catch (error) {

      if (writing && dispatched) {

        // The server may have committed before
        // a response was lost. Never retry blindly.

        throw Error(
          operation === "commit"
            ? "LOAN_FINAL_COMMIT_OUTCOME_UNKNOWN"
            : "LOAN_DRAFT_WRITE_OUTCOME_UNKNOWN"
        );
      }

      throw error;

    } finally {

      clearTimeout(timer);

      externalSignal?.removeEventListener(
        "abort",
        abort
      );
    }
  }

  async function removeDocument(
    input: {
      draftId: string;
      customerId: string;
      mediaId: string;
      expectedRevision: number;
    },
    signal?: AbortSignal
  ) {

    validateDraftId(input.draftId);
    validateDraftId(input.mediaId);
    validateRevision(input.expectedRevision);
    validateCloudReadCustomerId(input.customerId);

    return request(
      "document-remove",
      {
        draftId: input.draftId,
        customerId: input.customerId,
        mediaId: input.mediaId,
        expectedRevision: input.expectedRevision
      },
      signal
    );
  }

  return Object.freeze({
    removeDocument,

    listRejectedApplications(signal?: AbortSignal) {

      return request(
        "rejected",
        {},
        signal
      );
    },

    reject(
      input: Readonly<{
        draftId: string;
        customerId: string;
        expectedRevision: number;
        requestId: string;
        rejectionReason: string;
      }>,
      signal?: AbortSignal
    ) {

      exactKeys(object(input), [
        "draftId",
        "customerId",
        "expectedRevision",
        "requestId",
        "rejectionReason"
      ]);

      validateDraftId(input.draftId);
      validateCloudReadCustomerId(input.customerId);
      validateRevision(input.expectedRevision);

      if (
        input.expectedRevision >= Number.MAX_SAFE_INTEGER ||
        typeof input.requestId !== "string" ||
        !UUID_V4.test(input.requestId) ||
        typeof input.rejectionReason !== "string"
      ) {
        throw Error("INVALID_LOAN_REJECT_INPUT");
      }

      const reason = input.rejectionReason.trim();

      if (
        reason.length === 0 ||
        reason.length > 1000 ||
        reason.includes("\u0000")
      ) {
        throw Error("INVALID_LOAN_REJECTION_REASON");
      }

      return request("reject", {
        draftId: input.draftId,
        customerId: input.customerId,
        expectedRevision: input.expectedRevision,
        requestId: input.requestId,
        rejectionReason: reason
      }, signal);
    },


    create(
      input: LoanDraftCreateInput,
      signal?: AbortSignal
    ) {

      if (!UUID_V4.test(input.requestId)) {
        throw Error("INVALID_LOAN_CREATE_REQUEST_ID");
      }

      if (
        input.mode !== "STANDARD" &&
        input.mode !== "GOLD"
      ) {
        throw Error("INVALID_LOAN_DRAFT_MODE");
      }

      validateStep(input.currentStep);

      validatePayload(
        object(input.payload)
      );

      return request("create", {

        requestId: input.requestId,

        mode: input.mode,

        currentStep: input.currentStep,

        payload: input.payload

      }, signal);
    },

    save(
      input: LoanDraftSaveInput,
      signal?: AbortSignal
    ) {

      validateDraftId(input.draftId);

      validateRevision(input.revision);

      validateStep(input.currentStep);

      validatePayload(
        object(input.payload)
      );

      return request("save", {

        draftId: input.draftId,

        expectedRevision: input.revision,

        currentStep: input.currentStep,

        payload: input.payload

      }, signal);
    },

    get(
      draftId: string,
      signal?: AbortSignal
    ) {

      validateDraftId(draftId);

      return request(
        "get",
        { draftId },
        signal
      );
    },

    listCommittedConfirmations(
      limit: number = 7,
      signal?: AbortSignal
    ) {

      if (
        !Number.isSafeInteger(limit) ||
        limit < 1 ||
        limit > 25
      ) {

        throw Error(
          "INVALID_COMMITTED_DISCOVERY_LIMIT"
        );
      }

      return request(
        "confirmations",
        {limit},
        signal
      );
    },
    listBranchLoans(
      input: Readonly<{
        page: number;
        pageSize: number;
      }>,
      signal?: AbortSignal
    ) {

      exactKeys(object(input), [
        "page",
        "pageSize"
      ]);

      validateCloudReadPagination(
        input.page,
        input.pageSize
      );

      return request(
        "portfolio",
        {
          page: input.page,
          pageSize: input.pageSize
        },
        signal
      );
    },
    async getServerBusinessDate(
      signal?: AbortSignal
    ): Promise<string> {

      const response = await request(
        "list",
        {},
        signal
      );

      const date =
        response.data.serverBusinessDate;

      if (
        response.httpStatus !== 200 ||
        response.data.success !== true ||
        typeof date !== "string"
      ) {
        throw Error("SERVER_LOAN_DATE_UNAVAILABLE");
      }

      return date;
    },

    listCustomerLoans(
      input: Readonly<{
        customerId: string;
        page: number;
        pageSize: number;
      }>,
      signal?: AbortSignal
    ) {

      exactKeys(object(input), [
        "customerId",
        "page",
        "pageSize"
      ]);

      validateCloudReadCustomerId(
        input.customerId
      );

      validateCloudReadPagination(
        input.page,
        input.pageSize
      );

      return request(
        "history",
        {
          customerId: input.customerId,
          page: input.page,
          pageSize: input.pageSize
        },
        signal
      );
    },

    getLoanDetails(
      loanId: string,
      signal?: AbortSignal
    ) {

      validateDraftId(loanId);

      return request(
        "details",
        {loanId},
        signal
      );
    },
    recover(
      draftId: string,
      signal?: AbortSignal
    ) {

      validateDraftId(draftId);

      return request(
        "recover",
        {draftId},
        signal
      );
    },

    commit(
      input: LoanFinalCommitInput,
      signal?: AbortSignal
    ) {

      exactKeys(
        object(input),
        ["draftId","requestId","revision"]
      );

      validateDraftId(input.draftId);

      if (
        typeof input.requestId !== "string" ||
        !UUID_V4.test(input.requestId)
      ) {
        throw Error("INVALID_FINAL_LOAN_REQUEST_ID");
      }

      validateRevision(input.revision);

      if (input.revision >= Number.MAX_SAFE_INTEGER) {
        throw Error("INVALID_FINAL_LOAN_REVISION");
      }

      return request("commit", {
        draftId: input.draftId,
        requestId: input.requestId,
        revision: input.revision
      }, signal);
    },

    list(
      signal?: AbortSignal
    ) {

      return request(
        "list",
        {},
        signal
      );
    }
  });
}