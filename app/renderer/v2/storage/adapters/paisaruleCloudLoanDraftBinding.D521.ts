/**
 * PAISARULE D521 TASK H
 * Verified Website session transport binding.
 *
 * Does not mount or release Loan Studio.
 */

import {
  getPaisaruleVerifiedNumberingScope,
} from "../../services/business/businessContextService";

import {
  createCloudLoanDraftTransport,
} from "./paisaruleCloudLoanDraftTransport.D521";

export function createVerifiedLoanDraftTransport() {

  return createCloudLoanDraftTransport({

    getScope:
      getPaisaruleVerifiedNumberingScope,

    getOrigin:
      () => window.location.origin,

    fetchRequest:
      (input, init) =>
        globalThis.fetch(input, init),

    timeoutMs: 45000,

  });
}