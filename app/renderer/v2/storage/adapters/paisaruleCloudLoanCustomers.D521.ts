/**
 * PAISARULE D521 TASK H
 * Authenticated Loan Customer selection foundation.
 *
 * Existing Customer transport remains authoritative.
 * No USB / LOCAL fallback.
 * No Customer writes.
 * No duplicate photo storage.
 */

export type LoanCustomerScope = Readonly<{
  ownerId: string;
  businessId: string;
  branchId: string;
  binding: string;
  revision: number;
}>;

export type CloudLoanCustomerOption = Readonly<{
  customerId: string;
  customerName: string;
  phoneNumber: string;
}>;

type Dependencies = {
  getScope(): LoanCustomerScope | null;

  readCustomers(
    scope: LoanCustomerScope
  ): Promise<unknown[]>;
};

function object(
  value: unknown
): Record<string, unknown> {

  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw Error("INVALID_LOAN_CUSTOMER_RECORD");
  }

  return value as Record<string, unknown>;
}

function sameScope(
  before: LoanCustomerScope,
  after: LoanCustomerScope | null
): boolean {

  return !!after &&
    before.ownerId === after.ownerId &&
    before.businessId === after.businessId &&
    before.branchId === after.branchId &&
    before.binding === after.binding &&
    before.revision === after.revision;
}

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function createCloudLoanCustomerLoader(
  dependencies: Dependencies
) {

  let generation = 0;

  let photoScope: LoanCustomerScope | null = null;

  let photoReferences = new Map<string, string>();

  const privatePhotoPattern =
    /^\/owner\/storage\/customers\/media\/original\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

  function clearPhotos(): void {
    photoScope = null;
    photoReferences.clear();
  }

  function getPhotoReference(
    customerId: string
  ): string {

    if (
      !photoScope ||
      !sameScope(
        photoScope,
        dependencies.getScope()
      )
    ) {
      clearPhotos();
      return "";
    }

    return photoReferences.get(customerId) ?? "";
  }

  async function load():
    Promise<CloudLoanCustomerOption[]> {

    const requestGeneration = ++generation;

    clearPhotos();

    const scope = dependencies.getScope();

    if (
      !scope ||
      !UUID.test(scope.ownerId) ||
      !UUID.test(scope.businessId) ||
      !UUID.test(scope.branchId) ||
      typeof scope.binding !== "string" ||
      !scope.binding.trim() ||
      !Number.isSafeInteger(scope.revision)
    ) {
      throw Error("LOAN_CUSTOMER_SCOPE_REQUIRED");
    }

    const snapshot = Object.freeze({
      ...scope
    });

    const records =
      await dependencies.readCustomers(snapshot);

    if (
      requestGeneration !== generation ||
      !sameScope(
        snapshot,
        dependencies.getScope()
      )
    ) {
      throw Error("STALE_LOAN_CUSTOMER_REQUEST");
    }

    if (!Array.isArray(records)) {
      throw Error("INVALID_LOAN_CUSTOMER_RESULT");
    }

    const seen = new Set<string>();

    const options: CloudLoanCustomerOption[] = [];

    const nextPhotoReferences = new Map<string, string>();

    for (const raw of records) {

      const customer = object(raw);

      const identity = object(
        customer.identity
      );

      const basic = object(
        customer.basic
      );

      const internal = object(
        customer.internal
      );

      if (
        (Object.prototype.hasOwnProperty.call(identity, "ownerId") &&
          identity.ownerId !== snapshot.ownerId) ||
        identity.businessId !== snapshot.businessId ||
        identity.branchId !== snapshot.branchId
      ) {
        throw Error("LOAN_CUSTOMER_SCOPE_MISMATCH");
      }

      const id = identity.customerId;

      if (
        typeof id !== "string" ||
        !id.trim() ||
        seen.has(id)
      ) {
        throw Error("INVALID_LOAN_CUSTOMER_ID");
      }

      seen.add(id);

      if (
        identity.isDeleted === true ||
        internal.isArchived === true
      ) {
        continue;
      }

      if (
        typeof basic.fullName !== "string" ||
        !basic.fullName.trim()
      ) {
        throw Error("INVALID_LOAN_CUSTOMER_NAME");
      }

      // Preserve only an existing authenticated
      // same-origin private photo reference.
      // Never persist photo bytes or arbitrary URLs.

      const photo = customer.photo;

      if (
        typeof photo === "string" &&
        privatePhotoPattern.test(photo)
      ) {
        nextPhotoReferences.set(id, photo);
      }

      // Missing or invalid photo references return
      // an empty string so the original UI can
      // display the PAISARULE brand icon.

      options.push(Object.freeze({

        customerId: id,

        customerName: basic.fullName,

        phoneNumber:
          typeof basic.mobileNumber === "string"
            ? basic.mobileNumber
            : ""

      }));
    }

    if (
      requestGeneration !== generation ||
      !sameScope(
        snapshot,
        dependencies.getScope()
      )
    ) {
      throw Error("STALE_LOAN_CUSTOMER_REQUEST");
    }

    photoScope = snapshot;
    photoReferences = nextPhotoReferences;

    return options;
  }

  function invalidate(): void {
    generation++;
    clearPhotos();
  }

  return Object.freeze({
    load,
    invalidate,
    getPhotoReference
  });
}