
import type { Loan } from "../../components/customers/office/CustomerOffice/types";

import {
    createVerifiedLoanDraftTransport
} from "../../storage/adapters/paisaruleCloudLoanDraftBinding.D521";

import {
    getPaisaruleVerifiedNumberingScope
} from "../business/businessContextService";

// PAISARULE T152: Existing portfolio reader reuse.
// Read-only. No local storage or USB fallback.

function readScopeKey(): string {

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

async function readAccountsCloudLoansOriginal(
    signal?: AbortSignal
): Promise<Loan[]> {

    const expectedScope = readScopeKey();

    if (!expectedScope) {
        throw new Error(
            "VERIFIED_ACCOUNTS_SCOPE_REQUIRED"
        );
    }

    const assertCurrent = (): void => {

        if (
            signal?.aborted ||
            readScopeKey() !== expectedScope
        ) {
            throw new Error(
                "ACCOUNTS_CLOUD_SCOPE_CHANGED"
            );
        }
    };

    assertCurrent();

    const transport =
          createVerifiedLoanDraftTransport();

        const records: Loan[] = [];

        const seen = new Set<string>();

        const pageSize = 25;

        let expectedCount: number | null = null;

        let expectedPages: number | null = null;

        let complete = false;

        // Bounded client-side compatibility loader.
        // A larger portfolio requires server-side filters.

        const maximumPages = 400;

        for (
          let page = 1;
          page <= maximumPages;
          page++
        ) {

          assertCurrent();

          const response =
            await transport.listBranchLoans(
              {page, pageSize},
              signal
            );

          assertCurrent();

          if (
            response.httpStatus !== 200 ||
            response.data.success !== true
          ) {
            throw Error("CLOUD_PORTFOLIO_UNAVAILABLE");
          }

          const portfolio =
            response.data.portfolio as
              Record<string, unknown>;

          if (
            !portfolio ||
            portfolio.page !== page ||
            portfolio.pageSize !== pageSize ||
            typeof portfolio.totalCount !== "number" ||
            typeof portfolio.totalPages !== "number" ||
            typeof portfolio.hasMore !== "boolean" ||
            !Array.isArray(portfolio.loans)
          ) {
            throw Error("INVALID_PORTFOLIO_RESPONSE");
          }

          if (expectedCount === null) {

            expectedCount = portfolio.totalCount;

            expectedPages = portfolio.totalPages;

            if (expectedPages > maximumPages) {
              throw Error("PORTFOLIO_REQUIRES_SERVER_FILTERS");
            }
          }

          if (
            portfolio.totalCount !== expectedCount ||
            portfolio.totalPages !== expectedPages
          ) {
            throw Error("PORTFOLIO_CHANGED_DURING_LOAD");
          }

          for (const raw of portfolio.loans) {

            const record =
              raw as Record<string, unknown>;

            if (
              typeof record.id !== "string" ||
              seen.has(record.id)
            ) {
              throw Error("DUPLICATE_PORTFOLIO_RECORD");
            }

            seen.add(record.id);

            records.push(
              raw as unknown as Loan
            );
          }

          if (!portfolio.hasMore) {

            complete = true;

            break;
          }
        }

        if (
          !complete ||
          records.length !== expectedCount
        ) {
          throw Error("INCOMPLETE_CLOUD_PORTFOLIO");
        }

        

    assertCurrent();

    return records;
}


// PAISARULE EXPRESS-2
// Concurrent identical read sharing.
// No completed response cache and no financial writes.

let expressLoanRead:
    { scope: string; pending: Promise<Loan[]> } | null = null;

export async function readAccountsCloudLoans(
    signal?: AbortSignal
): Promise<Loan[]> {
    const scope = readScopeKey();

    if (!scope || signal) {
        return readAccountsCloudLoansOriginal(signal);
    }

    let entry = expressLoanRead;

    if (!entry || entry.scope !== scope) {
        const pending = readAccountsCloudLoansOriginal();

        const created = { scope, pending };
        expressLoanRead = created;
        entry = created;

        const release = () => {
            if (expressLoanRead === created) {
                expressLoanRead = null;
            }
        };

        void pending.then(release, release);
    }

    const loans = await entry.pending;

    if (readScopeKey() !== scope) {
        throw new Error("EXPRESS_LOAN_SCOPE_CHANGED");
    }

    return structuredClone(loans);
}
