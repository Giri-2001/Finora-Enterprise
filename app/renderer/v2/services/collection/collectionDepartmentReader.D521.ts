import { loadCollections } from "./collectionService";
import { enrichCollectionReadMetadata } from "./collectionReadMetadata.D521";
import { requireCollectionCloudScope, assertCollectionCloudScope } from "../../storage/adapters/paisaruleCollectionRefresh.D521";

export async function readApprovedCustomerFinancialRecords() {
  const scope = requireCollectionCloudScope();
  const records = await loadCollections();
  assertCollectionCloudScope(scope);
  const seen = new Set<string>();
  const approved = records.filter(row => {
    if (row.status !== "Approved" && row.status !== "Draft") {
      throw Error("REPORT_COLLECTION_STATUS_INVALID");
    }
    if (row.status !== "Approved") return false;
    const date = row.receiptDate;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0,10) !== date ||
        !Number.isFinite(row.discountAmount) || row.discountAmount < 0 ||
        seen.has(row.receiptNumber)) {
      throw Error("REPORT_COLLECTION_RECORD_INVALID");
    }
    seen.add(row.receiptNumber);
    return true;
  });

  assertCollectionCloudScope(scope);
  return approved;
}

export async function readApprovedCloudCollections(suppliedLoans?: Parameters<typeof enrichCollectionReadMetadata>[1]) {
  const scope = requireCollectionCloudScope();

  const approved =
    await readApprovedCustomerFinancialRecords();

  assertCollectionCloudScope(scope);
  const enriched = await enrichCollectionReadMetadata(approved, suppliedLoans);
  assertCollectionCloudScope(scope);
  return enriched;
}
