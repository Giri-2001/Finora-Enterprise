import {
  formatCustomerId,
  formatLoanNumber,
  formatCollectionReceiptPair,
} from "../../utils/numbering/numbering.formatter";

export type NumberingScope = {
  ownerId: string;
  businessId: string;
  branchId: string;
};

export type NumberingPreviewInput =
  | { entity: "CUSTOMER" }
  | { entity: "LOAN"; customerId: string }
  | {
      entity: "COLLECTION";
      customerId: string;
      loanNumber: string;
    };

export type NumberingPreview =
  | {
      entity: "CUSTOMER";
      customerNumber: number;
      customerId: string;
    }
  | {
      entity: "LOAN";
      customerNumber: number;
      customerId: string;
      loanSequence: number;
      loanNumber: string;
    }
  | {
      entity: "COLLECTION";
      customerNumber: number;
      customerId: string;
      loanSequence: number;
      loanNumber: string;
      collectionSequence: number;
      collectionNumber: string;
      receiptNumber: string;
    };

type Dependencies = {
  readVerifiedScope(): Promise<NumberingScope>;

  requestPreview(
    input: NumberingPreviewInput
  ): Promise<unknown>;
};

function object(
  value: unknown
): Record<string, unknown> {

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw Error("INVALID_NUMBERING_RESPONSE");
  }

  return value as Record<string, unknown>;
}

function reference(value: unknown): string {

  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 256 ||
    value.trim() !== value ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    throw Error("INVALID_NUMBERING_REFERENCE");
  }

  return value;
}

function integer(
  value: unknown,
  maximum: number
): number {

  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > maximum
  ) {
    throw Error("INVALID_NUMBERING_SEQUENCE");
  }

  return value;
}

function validateScope(
  value: unknown
): NumberingScope {

  const data = object(value);

  const uuid =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

  for (
    const field of [
      "ownerId","businessId","branchId"
    ]
  ) {

    if (
      typeof data[field] !== "string" ||
      !uuid.test(data[field] as string)
    ) {
      throw Error("INVALID_NUMBERING_SCOPE");
    }
  }

  return {
    ownerId: data.ownerId as string,
    businessId: data.businessId as string,
    branchId: data.branchId as string
  };
}

function sameScope(
  a: NumberingScope,
  b: NumberingScope
): boolean {

  return (
    a.ownerId === b.ownerId &&
    a.businessId === b.businessId &&
    a.branchId === b.branchId
  );
}

export function createCloudNumberingPreview(
  dependencies: Dependencies
) {

  let revision = 0;

  async function preview(
    input: NumberingPreviewInput
  ): Promise<NumberingPreview> {

    const currentRevision = ++revision;

    let request: NumberingPreviewInput;

    if (input.entity === "CUSTOMER") {

      request = {
        entity: "CUSTOMER"
      };

    } else if (input.entity === "LOAN") {

      request = {
        entity: "LOAN",
        customerId: reference(input.customerId)
      };

    } else if (
      input.entity === "COLLECTION"
    ) {

      request = {
        entity: "COLLECTION",
        customerId: reference(input.customerId),
        loanNumber: reference(input.loanNumber)
      };

    } else {

      throw Error("INVALID_NUMBERING_ENTITY");

    }

    const before = validateScope(
      await dependencies.readVerifiedScope()
    );

    if (currentRevision !== revision) {
      throw Error("STALE_NUMBERING_PREVIEW");
    }

    const response = object(
      await dependencies.requestPreview(request)
    );

    const after = validateScope(
      await dependencies.readVerifiedScope()
    );

    if (
      currentRevision !== revision ||
      !sameScope(before,after)
    ) {
      throw Error("STALE_NUMBERING_PREVIEW");
    }

    if (
      response.success !== true ||
      response.status !== "PREVIEW_AVAILABLE"
    ) {
      throw Error("CLOUD_NUMBERING_PREVIEW_UNAVAILABLE");
    }

    const responseScope = validateScope(
      response.scope
    );

    if (!sameScope(before,responseScope)) {
      throw Error("NUMBERING_SCOPE_MISMATCH");
    }

    const result = object(response.preview);

    if (result.entity !== request.entity) {
      throw Error("NUMBERING_ENTITY_MISMATCH");
    }

    const customerNumber = integer(
      result.customerNumber,999999
    );

    

    const customerId =
      reference(result.customerId);

    if (request.entity === "CUSTOMER") {

      if (
        customerId !==
        formatCustomerId("", "", customerNumber)
      ) {
        throw Error("CUSTOMER_PREVIEW_FORMAT_MISMATCH");
      }

      return {
        entity: "CUSTOMER",
        customerNumber,
        customerId
      };
    }

    if (customerId !== request.customerId) {
      throw Error("CUSTOMER_SELECTION_MISMATCH");
    }

    const loanSequence = integer(
      result.loanSequence,999
    );

    

    const loanNumber =
      reference(result.loanNumber);

    if (request.entity === "LOAN") {

      if (
        loanNumber !==
        formatLoanNumber("", "", customerNumber, loanSequence)
      ) {
        throw Error("LOAN_PREVIEW_FORMAT_MISMATCH");
      }

      return {
        entity: "LOAN",
        customerNumber,
        customerId,
        loanSequence,
        loanNumber
      };
    }

    if (loanNumber !== request.loanNumber) {
      throw Error("LOAN_SELECTION_MISMATCH");
    }

    const collectionSequence = integer(
      result.collectionSequence,999
    );

    

    const pair = formatCollectionReceiptPair("", "", customerNumber, loanSequence, collectionSequence);
      

    const collectionNumber =
      reference(result.collectionNumber);

    const receiptNumber =
      reference(result.receiptNumber);

    if (
      collectionNumber !== pair.collectionNumber ||
      receiptNumber !== pair.receiptNumber
    ) {
      throw Error("COLLECTION_RECEIPT_PAIR_MISMATCH");
    }

    return {
      entity: "COLLECTION",
      customerNumber,
      customerId,
      loanSequence,
      loanNumber,
      collectionSequence,
      collectionNumber,
      receiptNumber
    };
  }

  function invalidate(): void {
    revision++;
  }

  return Object.freeze({
    preview,
    invalidate
  });
}