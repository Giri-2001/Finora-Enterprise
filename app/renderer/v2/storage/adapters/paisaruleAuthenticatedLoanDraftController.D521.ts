/**
 * PAISARULE D521 TASK H
 * Authenticated Website Loan Draft Controller.
 *
 * Controller lifetime belongs to one verified session.
 * No LOCAL / USB storage.
 * No automatic release or final disbursement.
 */

import {
  getPaisaruleVerifiedNumberingScope,
} from "../../services/business/businessContextService";

import {
  createVerifiedLoanDraftTransport,
} from "./paisaruleCloudLoanDraftBinding.D521";

import {
  createCloudLoanDraftController,
} from "./paisaruleCloudLoanDraftController.D521";

export function createAuthenticatedLoanDraftController() {

  if (
    typeof window === "undefined" ||
    window.location.origin !== "https://paisarule.com"
  ) {
    throw Error(
      "LOAN_CONTROLLER_ORIGIN_REQUIRED"
    );
  }

  if (!getPaisaruleVerifiedNumberingScope()) {

    throw Error(
      "LOAN_CONTROLLER_SCOPE_REQUIRED"
    );
  }

  return createCloudLoanDraftController({

    transport:
      createVerifiedLoanDraftTransport(),

    getScope:
      getPaisaruleVerifiedNumberingScope,

    createRequestId:
      () => globalThis.crypto.randomUUID(),

  });
}