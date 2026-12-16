import {
  getVerifiedAllocationEvidence
} from "../../components/collections/CollectionAllocationEvidence.D521";

import {
  reconstructHistoricalAllocation
} from "../../components/collections/CollectionHistoricalAllocation.D521";

// PAISARULE_R199B_R88F5C2
// Historical evidence enrichment is presentation-only.
import type {
  CollectionReviewData
} from "../../components/collections/CollectionReviewData";

import type {
  Loan
} from "../../components/customers/office/CustomerOffice/types";

import {
  customerService
} from "../customer/customerService";

import {
  readAccountsCloudLoans
} from "../accounts/accountsCloudLoanReader";

import {
  requireCollectionCloudScope,
  assertCollectionCloudScope
} from "../../storage/adapters/paisaruleCollectionRefresh.D521";

// PAISARULE T154-R170B
// Read-only display enrichment.
// Historical transaction values remain immutable.

function present(value: unknown): boolean {

  return (
    typeof value === "string" &&
    value.trim() !== "" &&
    value.trim() !== "--"
  );
}

export async function enrichCollectionReadMetadata(
  records: CollectionReviewData[],
  suppliedLoans?: Loan[]
): Promise<CollectionReviewData[]> {

  const scope = requireCollectionCloudScope();

  const [result, loans] = await Promise.all([
    customerService.getAll(),
    suppliedLoans
      ? Promise.resolve(suppliedLoans)
      : readAccountsCloudLoans()
  ]);

  assertCollectionCloudScope(scope);

  if (!result.success || !Array.isArray(result.data)) {

    throw Error(
      "COLLECTION_CUSTOMER_METADATA_READ_FAILED"
    );
  }

  const verifiedCustomers = result.data;

  // Index the already-loaded records once.
  // No additional API requests or database reads.
  const receiptIndex = new Map<
    string,
    CollectionReviewData[]
  >();

  function receiptKey(
    record: CollectionReviewData,
    receiptNumber: string
  ): string {

    const scoped =
      record as unknown as Record<string, unknown>;

    return JSON.stringify([
      scoped.ownerId,
      scoped.businessId,
      scoped.branchId,
      record.loanId,
      record.customerId,
      receiptNumber
    ]);
  }

  for (const record of records) {

    const key = receiptKey(
      record,
      record.receiptNumber
    );

    const matches =
      receiptIndex.get(key) ?? [];

    matches.push(record);

    receiptIndex.set(key, matches);
  }

  return records.map(record => {

    const customers = verifiedCustomers.filter(
      customer =>
        customer.identity.customerId ===
        record.customerId
    );

    const matchingLoans = loans.filter(
      loan =>
        loan.id === record.loanId &&
        loan.customerId === record.customerId &&
        loan.loanNumber === record.loanNumber
    );

    const metadata: CollectionReviewData = {
      ...record
    };

    if (customers.length === 1) {

      const customer = customers[0];

      if (!present(metadata.customerName)) {

        metadata.customerName =
          customer.basic.displayName ||
          customer.basic.fullName ||
          "";
      }

      if (!present(metadata.customerPhone)) {

        metadata.customerPhone =
          customer.basic.mobileNumber || "";
      }
    }

    if (matchingLoans.length === 1) {

      const loan = matchingLoans[0];

      if (
        !(Number.isFinite(metadata.loanAmount) &&
          metadata.loanAmount > 0) &&
        Number.isFinite(loan.amount) &&
        loan.amount > 0
      ) {

        metadata.loanAmount = loan.amount;
      }

      if (!present(metadata.loanDate)) {

        metadata.loanDate =
          String(loan.loanDate ?? "");
      }

      if (
        (
          typeof metadata.loanInterestRate !== "number" ||
          !Number.isFinite(metadata.loanInterestRate)
        ) &&
        Number.isFinite(loan.interest)
      ) {

        metadata.loanInterestRate = loan.interest;
      }
    }

    // Native evidence takes precedence.
    const nativeEvidence =
      getVerifiedAllocationEvidence(record);

    if (nativeEvidence) {

      metadata.allocationEvidence =
        nativeEvidence;

    } else if (
      record.allocationEvidence === undefined
    ) {

      const match =
        /^PAISA-RCP-(\d{6})-(\d{3})-(\d{3})$/
          .exec(record.receiptNumber);

      if (match && Number(match[3]) > 1) {

        const priorReceipt =
          "PAISA-RCP-" +
          match[1] + "-" +
          match[2] + "-" +
          String(Number(match[3]) - 1)
            .padStart(3, "0");

        const currentMatches =
          receiptIndex.get(
            receiptKey(
              record,
              record.receiptNumber
            )
          ) ?? [];

        const priorMatches =
          receiptIndex.get(
            receiptKey(
              record,
              priorReceipt
            )
          ) ?? [];

        if (
          currentMatches.length === 1 &&
          priorMatches.length === 1
        ) {

          const reconstructed =
            reconstructHistoricalAllocation(
              priorMatches[0],
              record
            );

          if (reconstructed) {

            // Attach only to the read-only display copy.
            metadata.allocationEvidence =
              reconstructed;
          }
        }
      }
    }

    return metadata;
  });
}