
import type { Loan } from "../../components/customers/office/CustomerOffice/types";

import { getPersistedSchedule } from "../../repositories/loan/loanRepository";

import { readAccountsCloudLoans } from "../accounts/accountsCloudLoanReader";

import { getPaisaruleVerifiedNumberingScope } from "../business/businessContextService";

// PAISARULE T154-R165.
// Original LoanService calculation bodies are reused.
// Only the source of persisted Loan data changes.

export function collectionFinancialScopeKey(): string {

    const scope=getPaisaruleVerifiedNumberingScope();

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

export async function fetchCollectionCloudLoan(
    loanId:string,
    signal?:AbortSignal
):Promise<Loan | undefined>{

    if(!loanId)return undefined;

    const key=collectionFinancialScopeKey();

    if(!key){
        throw Error("COLLECTION_FINANCIAL_SCOPE_REQUIRED");
    }

    const loans=await readAccountsCloudLoans(signal);

    if(
        signal?.aborted ||
        collectionFinancialScopeKey()!==key
    ){
        throw Error("COLLECTION_FINANCIAL_SCOPE_CHANGED");
    }

    const matches=loans.filter(
        loan=>loan.id===loanId
    );

    if(matches.length!==1){
        throw Error("COLLECTION_FINANCIAL_LOAN_NOT_FOUND");
    }

    return matches[0];
}

export function originalPrincipalDueFromLoan(loan: Loan): number | undefined {
const rawPrincipal = Number(
    (
      loan as Loan & {
        amount?: unknown;
      }
    ).amount,
  );

  const originalPrincipal =
    Number.isFinite(rawPrincipal) && rawPrincipal > 0
      ? rawPrincipal
      : 0;

  // ==========================================================
  // MANUAL PRINCIPAL CURTAILMENTS
  //
  // These are direct reductions of contractual principal.
  // They are already part of Collection cash and must not
  // be inferred from EMI paidAmount.
  // ==========================================================

  const manualPrincipalCurtailmentTotal = Array.isArray(
    loan.principalCurtailments,
  )
    ? loan.principalCurtailments.reduce(
        (total, curtailment) =>
          total + Math.max(
            0,
            Number(curtailment?.amount) || 0,
          ),
        0,
      )
    : 0;

  if (originalPrincipal <= 0) {
    return 0;
  }

  const persistedSchedule =
    getPersistedSchedule(loan);

  const schedule =
    persistedSchedule.schedule;

  if (!schedule || schedule.length === 0) {
    return originalPrincipal;
  }

  const principalPaid =
    schedule.reduce(
      (total, installment) => {
        const rawPrincipalAmount =
          Number(installment.principalAmount ?? 0);

        const rawInterestAmount =
          Number(installment.interestAmount ?? 0);

        const rawPaidAmount =
          Number(installment.paidAmount ?? 0);


        const rawWaivedAmount =
          Number(installment.waivedAmount ?? 0);
        const principalAmount =
          Number.isFinite(rawPrincipalAmount)
            ? Math.max(0, rawPrincipalAmount)
            : 0;

        const interestAmount =
          Number.isFinite(rawInterestAmount)
            ? Math.max(0, rawInterestAmount)
            : 0;

        const paidAmount =
          Number.isFinite(rawPaidAmount)
            ? Math.max(0, rawPaidAmount)
            : 0;

        const waivedAmount =
          Number.isFinite(rawWaivedAmount)
            ? Math.max(0, rawWaivedAmount)
            : 0;

        const settledAmount =
          paidAmount + waivedAmount;

        if (
          principalAmount <= 0 ||
          settledAmount <= interestAmount
        ) {
          return total;
        }

        const principalPaidForInstallment =
          Math.min(
            principalAmount,
            Math.max(
              0,
              settledAmount - interestAmount,
            ),
          );

        return (
          total +
          principalPaidForInstallment
        );
      },
      0,
    );

  return Math.max(
    0,
    originalPrincipal - principalPaid - manualPrincipalCurtailmentTotal,
  );
}

export function originalContractualInterestFromLoan(loan: Loan): number | undefined {
const persistedSchedule =
    getPersistedSchedule(loan);

  const schedule =
    persistedSchedule.schedule;

  if (!schedule || schedule.length === 0) {
    return undefined;
  }

  const totalInterest =
    schedule.reduce(
      (total, installment) => {
        const rawInterestAmount =
          Number(
            installment.interestAmount ?? 0,
          );

        const interestAmount =
          Number.isFinite(rawInterestAmount)
            ? Math.max(0, rawInterestAmount)
            : 0;

        return total + interestAmount;
      },
      0,
    );

  return Math.max(
    0,
    totalInterest,
  );
}
