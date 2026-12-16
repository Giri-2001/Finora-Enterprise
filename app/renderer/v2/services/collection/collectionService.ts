// ============================================================
// FINORA ENTERPRISE OS™
//
// COLLECTIONS ENGINE™
//
// COLLECTION SERVICE
//
// RESPONSIBILITY
//
// - Provide application-level Collection service boundary
// - Build and persist collection records
// - Preserve complete collection workflow state
// - Preserve selected EMI payment information
// - Preserve EMI receipt / paid-date information
// - Load persisted collection records
// - Keep Collection UI independent from repositories
// - Keep StorageManager details outside UI code
//
// IMPORTANT
//
// - No direct localStorage access.
// - No filesystem access.
// - No Electron IPC.
// - No direct StorageManager access.
// - No direct LoanRepository access.
// - No UI logic.
// - CollectionRepository owns Collection persistence.
// - CollectionBuilder owns Collection record construction.
// - LoanService remains the Loan persistence boundary.
// - Selected EMI state belongs to the collection workflow payload
//   and must never be silently discarded by this service.
//
// EMI PAYMENT STATE
//
// The following controller values are intentionally preserved
// when building the persisted Collection:
//
// - selectedEmiNumbers
// - selectedEmiAmount
// - receiptNumber
// - receiptDate
//
// These values are required so Collection history retains the
// exact EMI selection/payment context associated with a receipt.
//
// IMPORTANT:
//
// CollectionService does NOT mutate Loan EMI rows.
// Loan EMI mutation remains exclusively inside LoanService /
// LoanRepository.
//
// VERSION : 2.1
// STATUS  : Production
// ============================================================

// ============================================================
// IMPORTS
// ============================================================

import type {
  FinoraCommercialWriteOperationAuthorization,
} from "../activation/finoraCommercialWriteOperation";

import {
  consumeFinoraPostCollectionOperationStage,
} from "../activation/finoraCommercialWriteOperation";

import type {
  CollectionReviewData,
} from "../../components/collections/CollectionReviewData";

import {
  buildCollection,
} from "./collectionBuilder";

import {
  collectionRepository,
} from "../../repositories/collection/collectionRepository";

import {
  readCloudCollections,
} from "../../storage/adapters/paisaruleCloudCollectionReader.D521";

import {
  requireCollectionCloudScope,
  assertCollectionCloudScope,
} from "../../storage/adapters/paisaruleCollectionRefresh.D521";

import {
  getSession,
} from "../../store/authStore";

import {
  resolveBusinessDate,
} from "../business/businessDateService";
import {
  resolveOperationalDate,
  validateCollectionDate,
} from "./collectionDateService";

// ============================================================
// COLLECTION WORKFLOW NORMALIZATION
// ============================================================
//
// CollectionBuilder remains the canonical Collection builder.
//
// This service-level normalization exists only to guarantee
// that workflow metadata carried by CollectionReviewData is
// not accidentally lost before persistence.
//
// No financial calculation is performed here.
//
// ============================================================

function normalizeCollectionWorkflow(
  reviewData: CollectionReviewData,
): CollectionReviewData {

  // ==========================================================
  // SELECTED EMI NUMBERS
  // ==========================================================
  //
  // Preserve only valid positive integer EMI numbers.
  //
  // Duplicates are removed.
  //
  // ==========================================================

  const selectedEmiNumbers = Array.isArray(
    reviewData.selectedEmiNumbers,
  )
    ? Array.from(
        new Set(
          reviewData.selectedEmiNumbers
            .map((value) => Number(value))
            .filter(
              (value) =>
                Number.isInteger(value) &&
                value > 0,
            ),
        ),
      )
    : [];

  // ==========================================================
  // SELECTED EMI AMOUNT
  // ==========================================================

  const selectedEmiAmountValue =
    Number(
      reviewData.selectedEmiAmount ?? 0,
    );

  const selectedEmiAmount =
    Number.isFinite(
      selectedEmiAmountValue,
    )
      ? Math.max(
          0,
          selectedEmiAmountValue,
        )
      : 0;

  // ==========================================================
  // RECEIPT NUMBER
  // ==========================================================

  const receiptNumber =
    String(
      reviewData.receiptNumber ?? "",
    ).trim();

  // ==========================================================
  // RECEIPT DATE
  // ==========================================================

  const receiptDate =
    String(
      reviewData.receiptDate ?? "",
    ).trim();

  // ==========================================================
  // RETURN COMPLETE COLLECTION STATE
  // ==========================================================
  //
  // IMPORTANT:
  //
  // Spread the complete reviewData first.
  //
  // This prevents unrelated CollectionReviewData fields from
  // being dropped by the service boundary.
  //
  // Workflow fields are then explicitly normalized.
  //
  // ==========================================================

  return {
    ...reviewData,

    selectedEmiNumbers,

    selectedEmiAmount,

    receiptNumber,

    receiptDate,
  };
}

// ============================================================
// BUILD COLLECTION PAYLOAD
// ============================================================
//
// The CollectionBuilder remains responsible for constructing
// the canonical persisted Collection object.
//
// This wrapper guarantees the complete workflow state reaches
// the builder.
//
// ============================================================

function buildPersistedCollection(
  reviewData: CollectionReviewData,
): CollectionReviewData {

  const normalizedReviewData =
    normalizeCollectionWorkflow(
      reviewData,
    );

  const collection =
    buildCollection(
      normalizedReviewData,
    );

  // ==========================================================
  // FINAL WORKFLOW STATE PRESERVATION
  // ==========================================================
  //
  // The builder may intentionally normalize Collection fields.
  //
  // These workflow fields must nevertheless remain available
  // on the persisted Collection record.
  //
  // ==========================================================

  return {
    ...collection,

        // PAISARULE_C126_R92_PRESERVE_RECEIVED_LATE_FEE
    // Preserve the validated transaction's recorded penalty after
    // CollectionBuilder normalization. Do not recalculate or invent fees.
    penaltyAmount: reviewData.penaltyAmount,
selectedEmiNumbers:
      normalizedReviewData.selectedEmiNumbers,

    selectedEmiAmount:
      normalizedReviewData.selectedEmiAmount,

    receiptSnapshot:

      normalizedReviewData.receiptSnapshot,


    receiptNumber:
      normalizedReviewData.receiptNumber,

    receiptDate:
      normalizedReviewData.receiptDate,
  };
}

// ============================================================
// APPROVE COLLECTION
// ============================================================
//
// Collection persistence boundary.
//
// IMPORTANT:
//
// This function does NOT update the Loan.
//
// Loan outstanding / EMI mutation has already been delegated
// through LoanService by the Collection workflow action.
//
// Keeping the responsibilities separate prevents accidental
// double deduction of the Loan outstanding balance.
//
// ============================================================

/**
 * PAISARULE_C125_R239
 *
 * Validate Collection workflow/date and build canonical data
 * without writing a Collection record.
 *
 * This is a precommit preparation step, NOT authorization
 * to commit. Native atomic commit must revalidate current
 * authoritative USB state under its exclusive lock.
 */
export async function prepareApprovedCollectionForSettlement(
  reviewData: CollectionReviewData,
): Promise<CollectionReviewData> {

  // ==========================================================
  // ACTIVE LOGIN BUSINESS DATE
  // ==========================================================

  const activeBusinessDate =
    resolveBusinessDate(
      getSession()
        ?.businessDate,
    );

  if (!activeBusinessDate) {
    throw new Error(
      "A valid PAISARULE Login Date is required before Collection persistence.",
    );
  }

  // ==========================================================
  // LATEST SAVED COLLECTION DATE
  // ==========================================================
  //
  // Multiple Collections on the latest operational date are
  // valid. Backdating behind an existing ledger entry is not.
  // ==========================================================

  const loanId =
    String(
      reviewData.loanId ?? "",
    ).trim();

  const savedCollections =
    await collectionRepository.getAll();

  const collectionDates =
    savedCollections
      .filter(
        (collection) =>
          String(
            collection.loanId ?? "",
          ).trim() === loanId,
      )
      .map(
        (collection) =>
          resolveOperationalDate(
            collection.receiptDate,
          ),
      )
      .filter(
        (value): value is string =>
          Boolean(value),
      )
      .sort();

  const latestCollectionDate =
    collectionDates.length > 0
      ? collectionDates[
          collectionDates.length - 1
        ]
      : undefined;

  // ==========================================================
  // AUTHORITATIVE COLLECTION DATE VALIDATION
  // ==========================================================

  const validatedDate =
    validateCollectionDate({
      collectionDate:
        reviewData.receiptDate,

      loanDate:
        reviewData.loanDate,

      activeBusinessDate,

      latestCollectionDate,
    });

  // ==========================================================
  // BUILD AUTHORITATIVE COLLECTION
  // ==========================================================
  //
  // Owner-selected Collection Date is preserved.
  // Audit timestamps remain repository-generated system time.
  // ==========================================================

  const collection =
    buildPersistedCollection({
      ...reviewData,

      receiptDate:
        validatedDate.collectionDate,
    });

  // ==========================================================
  // PERSIST COLLECTION
  // ==========================================================


  return collection;
}

export async function approveCollection(
  reviewData: CollectionReviewData,
  authorization:
    FinoraCommercialWriteOperationAuthorization,
): Promise<CollectionReviewData> {
  // PAISARULE_C125_R239
  // Existing approval reuses canonical precommit validation.
  const collection =
    await prepareApprovedCollectionForSettlement(reviewData);
  consumeFinoraPostCollectionOperationStage(
    authorization,
    "COLLECTION_SAVED",
  );

  return collectionRepository.save(
    collection,
  );
}
// ============================================================
// UPDATE COLLECTION
// ============================================================
//
// Existing Collection update workflows continue to use the
// same application boundary.
//
// ============================================================

export async function updateCollection(
  reviewData: CollectionReviewData,
): Promise<CollectionReviewData> {

  // ==========================================================
  // BUILD AUTHORITATIVE COLLECTION
  // ==========================================================

  const collection =
    buildPersistedCollection(
      reviewData,
    );

  // ==========================================================
  // PERSIST UPDATED COLLECTION
  // ==========================================================

  return collectionRepository.update(
    collection,
  );
}

// ============================================================
// LOAD ALL COLLECTIONS
// ============================================================
//
// Collection History uses this service boundary and then
// selects records belonging to the currently selected loan.
//
// No UI or persistence implementation is exposed to the
// component.
//
// ============================================================

// PAISARULE T154-R148B
// Permanent cloud collection read authority.
// Preserve original server fields and record IDs.

async function loadVerifiedCloudCollectionRecords(){

  const scope=requireCollectionCloudScope();

  const records=await readCloudCollections();

  assertCollectionCloudScope(scope);

  for(const row of records){

    if(
      typeof row.id!=="string" ||
      !row.id.trim() ||
      typeof row.loanId!=="string" ||
      !row.loanId.trim() ||
      typeof row.customerId!=="string" ||
      !row.customerId.trim() ||
      typeof row.collectionNumber!=="string" ||
      !row.collectionNumber.trim() ||
      typeof row.receiptNumber!=="string" ||
      !row.receiptNumber.trim() ||
      typeof row.receiptDate!=="string" ||
      !row.receiptDate.trim() ||
      typeof row.paymentAmount!=="number" ||
      !Number.isFinite(row.paymentAmount) ||
      row.paymentAmount<0 ||
      typeof row.outstandingBalance!=="number" ||
      !Number.isFinite(row.outstandingBalance) ||
      row.outstandingBalance<0
    ){

      throw Error(
        "CLOUD_COLLECTION_RECORD_INVALID"
      );
    }
  }

  assertCollectionCloudScope(scope);

  return records;
}

export async function loadCollections():
  Promise<CollectionReviewData[]> {

  const records=
    await loadVerifiedCloudCollectionRecords();

  return records as unknown as CollectionReviewData[];
}

// ============================================================
// LOAD SINGLE COLLECTION
// ============================================================

export async function loadCollection(
  id: string,
): Promise<CollectionReviewData | null> {

  if (!id) {
    return null;
  }

  const records=
    await loadVerifiedCloudCollectionRecords();

  const exact=records.find(
    record=>record.id===id
  );

  return exact
    ? exact as unknown as CollectionReviewData
    : null;
}

// ============================================================
// SINGLETON SERVICE BOUNDARY
// ============================================================
//
// Exporting the named functions above remains compatible with
// existing imports:
//
//   approveCollection
//   updateCollection
//   loadCollections
//   loadCollection
//
// The object below additionally provides a single application
// service surface for future consumers without changing the
// existing API.
//
// ============================================================

export const collectionService = {
  approveCollection,

  updateCollection,

  loadCollections,

  loadCollection,
};

// ============================================================
// END
// ============================================================
