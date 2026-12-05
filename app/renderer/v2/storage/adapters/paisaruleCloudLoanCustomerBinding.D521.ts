/**
 * PAISARULE D521 TASK H
 * Existing authenticated Customer read authority.
 * No Customer writes or LOCAL / USB fallback.
 *
 * Website origin only under current scope authority.
 * Native application authentication integration
 * remains a separate release requirement.
 */

import {
  getPaisaruleVerifiedNumberingScope,
} from "../../services/business/businessContextService";

import {
  readCloudCustomers,
} from "./paisaruleCloudCustomerTransport.D521";

import {
  createCloudLoanCustomerLoader,
} from "./paisaruleCloudLoanCustomers.D521";

export function createVerifiedLoanCustomerLoader() {

  return createCloudLoanCustomerLoader({

    getScope:
      getPaisaruleVerifiedNumberingScope,

    readCustomers:
      (scope) => readCloudCustomers<unknown>(scope),

  });
}