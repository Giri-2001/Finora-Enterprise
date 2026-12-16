import { readApprovedCloudCollections } from "../collection/collectionDepartmentReader.D521";

import {
    readAccountsCloudLoans
} from "./accountsCloudLoanReader";

import {
    getPaisaruleVerifiedNumberingScope
} from "../business/businessContextService";

import type {
    CollectionReviewData
} from "../../components/collections/CollectionReviewData";

/* ===========================================================
   FINORA ENTERPRISE OS™
   ACCOUNTS ENGINE™

   ACCOUNTS DATA SERVICE

   RESPONSIBILITY:
   - Read authoritative persisted Loans
   - Read authoritative persisted Collections
   - Convert Loans into Money Out entries
   - Convert Collections into Money In entries
   - Build one Accounts financial activity read model
   - Build customer filter options
   - Defensively prevent duplicate account rows
   - Preserve mapping issues for diagnostics

   IMPORTANT:
   - Accounts does NOT persist a duplicate ledger.
   - LOAN remains authoritative for disbursements.
   - COLLECTION remains authoritative for money received.
   - No React.
   - No styles.
   - No filtering.
   - No totals.
   - No currency formatting.
   - No theme logic.
   - No responsive logic.
   - No mutation of Loan or Collection records.

   READ MODEL:

   LOAN
      ↓
   Loan Account Mapper
      ↓
   MONEY OUT

   COLLECTION
      ↓
   Collection Account Mapper
      ↓
   MONEY IN

          ↓
   ACCOUNTS DATA RESULT

   VERSION : 1.0
=========================================================== */

import { mapCollectionsToAccountEntries } from "../../mappers/accounts/collectionAccount.mapper";

import { mapLoansToAccountEntries } from "../../mappers/accounts/loanAccount.mapper";











import type {
  AccountDataIssue,
  AccountEntry,
  AccountsCustomerOption,
  AccountsDataResult,
} from "../../types/accounts/accounts.types";

/* ===========================================================
   SAFE TEXT
=========================================================== */

function safeText(value: unknown, fallback = ""): string {
  const text = String(value ?? "").trim();

  return text || fallback;
}

/* ===========================================================
   AUTHORITATIVE STORAGE READINESS

   Accounts must never interpret an unavailable storage device
   as an empty financial ledger.

   IMPORTANT:

   - No USB → LOCAL fallback.
   - No fake zero totals.
   - Preserve the active authenticated storage mode.
=========================================================== */


function readAccountsScopeKey(): string {

    const scope =
        getPaisaruleVerifiedNumberingScope();

    return scope
        ? JSON.stringify([
            scope.ownerId,
            scope.businessId,
            scope.branchId,
            scope.binding,
            scope.revision
        ])
        : "";
}

// Explicit fail-closed integration boundaries.
// Never substitute unavailable data with empty arrays.

async function readAccountsCloudCollections(): Promise<CollectionReviewData[]> {
    return readApprovedCloudCollections();
}


async function readAccountsCloudGoldHistory():
    Promise<Set<string>> {

    const expectedScope =
        readAccountsScopeKey();

    if (!expectedScope) {
        throw new Error(
            "VERIFIED_ACCOUNTS_SCOPE_REQUIRED"
        );
    }

    if (
        window.location.origin !==
            "https://paisarule.com"
    ) {
        throw new Error(
            "PAISARULE_CLOUD_ORIGIN_REQUIRED"
        );
    }

    const assertCurrent = (): void => {

        if (
            readAccountsScopeKey() !==
                expectedScope
        ) {
            throw new Error(
                "ACCOUNTS_CLOUD_SCOPE_CHANGED"
            );
        }
    };

    assertCurrent();

    const response = await fetch(
        "https://paisarule.com/owner/settings/gold-custody",
        {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            redirect: "error",
            referrerPolicy: "no-referrer",
            signal: AbortSignal.timeout(30000),
            headers: {
                Accept: "application/json"
            }
        }
    );

    assertCurrent();

    const contentType = (
        response.headers.get("content-type") ?? ""
    ).split(";")[0].trim().toLowerCase();

    if (
        contentType !== "application/json"
    ) {
        throw new Error(
            "INVALID_GOLD_CLOUD_RESPONSE"
        );
    }

    const envelope: unknown =
        await response.json();

    assertCurrent();

    if (
        !envelope ||
        typeof envelope !== "object" ||
        Array.isArray(envelope)
    ) {
        throw new Error(
            "INVALID_GOLD_CLOUD_ENVELOPE"
        );
    }

    const result =
        envelope as Record<string, unknown>;

    if (
        response.status !== 200 ||
        result.success !== true
    ) {
        throw new Error(
            "CLOUD_GOLD_CUSTODY_UNAVAILABLE"
        );
    }

    if (
        result.section !== "GOLD_CUSTODY" ||
        !Array.isArray(result.data)
    ) {
        throw new Error(
            "INVALID_GOLD_CUSTODY_CONTRACT"
        );
    }

    const goldLoanIds = new Set<string>();

    for (const raw of result.data) {

        if (
            !raw ||
            typeof raw !== "object" ||
            Array.isArray(raw)
        ) {
            throw new Error(
                "INVALID_GOLD_CUSTODY_RECORD"
            );
        }

        const allocation =
            raw as Record<string, unknown>;

        if (
            typeof allocation.loanId !== "string" ||
            !allocation.loanId.trim()
        ) {
            throw new Error(
                "INVALID_GOLD_CUSTODY_LOAN_ID"
            );
        }

        // All historical custody statuses are retained.
        // RELEASED / RELOCATED loans remain Gold Loans.

        goldLoanIds.add(
            allocation.loanId.trim()
        );
    }

    assertCurrent();

    return goldLoanIds;
}



/* ===========================================================
   ENTRY TIME

   Used only for deterministic read-model ordering.

   Screen selectors can still apply their own visible sorting.
=========================================================== */

function getAccountEntryTime(entry: AccountEntry): number {
  const time = new Date(entry.occurredAt).getTime();

  return Number.isFinite(time) ? time : 0;
}

/* ===========================================================
   STABLE ACCOUNT ENTRY SORT

   Latest financial activity first.

   Original mapper arrays are never mutated.
=========================================================== */

function sortAccountEntries(entries: readonly AccountEntry[]): AccountEntry[] {
  return [...entries].sort((left, right) => {
    const timeDifference =
      getAccountEntryTime(right) - getAccountEntryTime(left);

    if (timeDifference !== 0) {
      return timeDifference;
    }

    return right.id.localeCompare(left.id);
  });
}

/* ===========================================================
   DUPLICATE ISSUE
=========================================================== */

function createDuplicateEntryIssue(entry: AccountEntry): AccountDataIssue {
  return {
    sourceType: entry.sourceType,

    sourceId: entry.sourceId,

    message: `Duplicate Accounts entry was ignored: ${entry.id}`,
  };
}

/* ===========================================================
   DEDUPLICATE ACCOUNT ENTRIES

   IMPORTANT:

   Duplicate read-model rows must never inflate:
   - Money Out
   - Money In
   - Net Movement
   - Transaction count

   The first occurrence is preserved.
=========================================================== */

function deduplicateAccountEntries(entries: readonly AccountEntry[]): {
  entries: AccountEntry[];

  issues: AccountDataIssue[];
} {
  const uniqueEntries: AccountEntry[] = [];

  const issues: AccountDataIssue[] = [];

  const seenIds = new Set<string>();

  for (const entry of entries) {
    const entryId = safeText(entry.id);

    if (!entryId) {
      issues.push({
        sourceType: entry.sourceType,

        sourceId: safeText(entry.sourceId, "UNKNOWN"),

        message: "Accounts entry ID is missing.",
      });

      continue;
    }

    if (seenIds.has(entryId)) {
      issues.push(createDuplicateEntryIssue(entry));

      continue;
    }

    seenIds.add(entryId);

    uniqueEntries.push(entry);
  }

  return {
    entries: uniqueEntries,

    issues,
  };
}

/* ===========================================================
   CUSTOMER QUALITY

   Customer options are derived from actual financial activity.

   If multiple entries belong to the same customer:
   - preserve one option
   - prefer a real name over "--"
   - prefer an available phone number
=========================================================== */

function shouldReplaceCustomerName(
  currentName: string,
  nextName: string,
): boolean {
  const normalizedCurrent = safeText(currentName);

  const normalizedNext = safeText(nextName);

  if (!normalizedNext) {
    return false;
  }

  if (!normalizedCurrent || normalizedCurrent === "--") {
    return normalizedNext !== "--";
  }

  return false;
}

/* ===========================================================
   BUILD CUSTOMER OPTIONS
=========================================================== */

function buildAccountsCustomerOptions(
  entries: readonly AccountEntry[],
): AccountsCustomerOption[] {
  const customerMap = new Map<string, AccountsCustomerOption>();

  for (const entry of entries) {
    const customerId = safeText(entry.customerId);

    if (!customerId) {
      continue;
    }

    const customerName = safeText(entry.customerName, "--");

    const customerPhone = safeText(entry.customerPhone);

    const existing = customerMap.get(customerId);

    if (!existing) {
      customerMap.set(customerId, {
        customerId,

        customerName,

        customerPhone: customerPhone || undefined,
      });

      continue;
    }

    const nextCustomer: AccountsCustomerOption = {
      ...existing,
    };

    if (shouldReplaceCustomerName(existing.customerName, customerName)) {
      nextCustomer.customerName = customerName;
    }

    if (!safeText(existing.customerPhone) && customerPhone) {
      nextCustomer.customerPhone = customerPhone;
    }

    customerMap.set(customerId, nextCustomer);
  }

  return Array.from(customerMap.values()).sort((left, right) => {
    const nameCompare = left.customerName.localeCompare(
      right.customerName,
      "en-IN",
      {
        sensitivity: "base",

        numeric: true,
      },
    );

    if (nameCompare !== 0) {
      return nameCompare;
    }

    return left.customerId.localeCompare(right.customerId);
  });
}

/* ===========================================================
   BUILD ACCOUNTS DATA FROM SOURCE RECORDS

   This pure composition function is intentionally exported.

   Benefits:
   - runtime service can use it
   - tests can use it
   - future cloud sync can use the same read-model builder
   - no repository dependency is required for pure verification
=========================================================== */

export function buildAccountsDataResult(
  loanEntries: readonly AccountEntry[],

  collectionEntries: readonly AccountEntry[],

  sourceIssues: readonly AccountDataIssue[] = [],
): AccountsDataResult {
  const combinedEntries = [...loanEntries, ...collectionEntries];

  const deduplicated = deduplicateAccountEntries(combinedEntries);

  const entries = sortAccountEntries(deduplicated.entries);

  const customers = buildAccountsCustomerOptions(entries);

  return {
    entries,

    customers,

    issues: [...sourceIssues, ...deduplicated.issues],
  };
}

/* ===========================================================
   LOAD ACCOUNTS DATA

   AUTHORITATIVE SOURCES:

   getLoans()
     →
   persisted LOAN records

   collectionRepository.getAll()
     →
   persisted COLLECTION records

   No Accounts entity is created or persisted.
=========================================================== */



export async function loadAccountsData():
    Promise<AccountsDataResult> {

    const expectedScope =
        readAccountsScopeKey();

    if (!expectedScope) {
        throw new Error(
            "Verified PAISARULE Cloud session required."
        );
    }

    // T152 - Loans to Accounts.
    // Collections integration belongs to the next task.

    const [loans, collections] = await Promise.all([
        readAccountsCloudLoans(),
        readAccountsCloudCollections(),
    ]);

    if (
        readAccountsScopeKey() !== expectedScope
    ) {
        throw new Error(
            "ACCOUNTS_CLOUD_SCOPE_CHANGED"
        );
    }

    // Existing mapper retains Loan Type / Title
    // classification for persisted Loan records.
    // Full custody history integration remains pending.

    const loanMapping =
        mapLoansToAccountEntries(loans);

    const collectionMapping = mapCollectionsToAccountEntries(collections, loans);
    return buildAccountsDataResult(
        loanMapping.entries,
        collectionMapping.entries,
        [...loanMapping.issues, ...collectionMapping.issues]
    );
}


/* ===========================================================
   COMPATIBILITY / SEMANTIC ALIAS

   Useful for callers that prefer "fetch" terminology.
=========================================================== */

export const fetchAccountsData = loadAccountsData;

/* ===========================================================
   END
=========================================================== */
