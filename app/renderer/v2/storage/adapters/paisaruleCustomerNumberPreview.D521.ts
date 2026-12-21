import {
  isNativeCustomerPlatform,
} from "./paisaruleCloudCustomerTransport.D521";

import type {
  openNativeCustomerWizardScope,
} from "./paisaruleNativeCustomerWizardScope.T3";

type NativeNumberPreviewScope = Pick<
  Awaited<ReturnType<typeof openNativeCustomerWizardScope>>,
  "getCurrentScope" | "verifyCurrentScope"
>;

import {
  getPaisaruleVerifiedNumberingScope,
} from "../../services/business/businessContextService";

import {
  createAuthenticatedSettings,
} from "./paisaruleAuthenticatedSettings.D521";

import {
  formatCustomerId,
} from "../../utils/numbering/numbering.formatter";

export type CloudCustomerNumberPreview = Readonly<{
  customerNumber: number;
  customerId: string;
}>;

export async function readCloudCustomerNumberPreview(
  nativeScope?: NativeNumberPreviewScope
): Promise<CloudCustomerNumberPreview> {

  const native = isNativeCustomerPlatform();

  if (native !== Boolean(nativeScope)) {
    throw Error("NUMBERING_PLATFORM_SCOPE_MISMATCH");
  }

  const scope = nativeScope
    ? await nativeScope.verifyCurrentScope()
    : getPaisaruleVerifiedNumberingScope();

  if (!scope) {

    throw Error(
      "VERIFIED_NUMBERING_SCOPE_REQUIRED"
    );

  }

  const client =
    createAuthenticatedSettings(
      scope.binding
    );

  try {

    // GET only. This does not reserve,
    // increment or consume a number.

    const result =
      await client.read("NUMBERING");

    const currentScope = nativeScope
      ? await nativeScope.verifyCurrentScope()
      : getPaisaruleVerifiedNumberingScope();

    if (
      currentScope !== scope ||
      (nativeScope &&
        nativeScope.getCurrentScope() !== scope)
    ) {

      throw Error(
        "NUMBERING_SCOPE_CHANGED"
      );

    }

    if (
      result.status === "UNCONFIGURED"
    ) {

      throw Error(
        "CUSTOMER_SERIES_NOT_CONFIGURED"
      );

    }

    if (
      result.status !== "LOCKED" ||
      !result.configuration ||
      typeof result.configuration !== "object" ||
      Array.isArray(result.configuration)
    ) {

      throw Error(
        "CUSTOMER_SERIES_UNAVAILABLE"
      );

    }

    const config =
      result.configuration as
        Record<string,unknown>;

    if (
      config.status !== "LOCKED" ||
      config.ownerId !== scope.ownerId ||
      config.businessId !== scope.businessId ||
      config.branchId !== scope.branchId
    ) {

      throw Error(
        "CUSTOMER_SERIES_SCOPE_MISMATCH"
      );

    }

    const number =
      config.nextCustomerNumber;

    if (number === null) {

      throw Error(
        "CUSTOMER_SERIES_EXHAUSTED"
      );

    }

    if (
      typeof number !== "number" ||
      !Number.isSafeInteger(number) ||
      number < 1 ||
      number > 999999 ||
      typeof config.businessCode !== "string" ||
      !config.businessCode ||
      typeof config.branchCode !== "string" ||
      !config.branchCode
    ) {

      throw Error(
        "INVALID_CUSTOMER_NUMBER_PREVIEW"
      );

    }

    return Object.freeze({

      customerNumber: number,

      customerId: formatCustomerId(

        config.businessCode,

        config.branchCode,

        number

      )

    });

  } finally {

    client.dispose();

  }

}