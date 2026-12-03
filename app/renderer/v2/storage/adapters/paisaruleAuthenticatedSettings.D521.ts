import {
  getBusinessContext,
} from "../../services/business/businessContextService";

import {
  readVerifiedCloudOwnerSession,
} from "./paisaruleCloudCustomerTransport.D521";

import {
  createCloudSettingsTransport,
  type VerifiedSettingsScope,
} from "./paisaruleCloudSettingsTransport.D521";

const ORIGIN = "https://paisarule.com";

export function createAuthenticatedSettings(
  cloudBinding: string | undefined
) {

  if (
    typeof cloudBinding !== "string" ||
    !/^[a-f0-9]{64}$/i.test(cloudBinding)
  ) {

    throw Error("AUTHENTICATED_SETTINGS_BINDING_REQUIRED");

  }

  const binding = cloudBinding;

  const context = getBusinessContext();

  if (
    !context ||
    context.dataContext !== "REAL" ||
    !context.ownerId ||
    !context.businessId ||
    !context.branchId
  ) {

    throw Error("AUTHENTICATED_SETTINGS_CONTEXT_REQUIRED");

  }

  const expected: VerifiedSettingsScope =
    Object.freeze({

      ownerId: context.ownerId,

      businessId: context.businessId,

      branchId: context.branchId,

      binding

    });

  let disposed = false;

  function assertCurrentContext(): void {

    if (
      disposed ||
      window.location.origin !== ORIGIN
    ) {

      throw Error("STALE_SETTINGS_CONTEXT");

    }

    const current = getBusinessContext();

    if (
      !current ||
      current.dataContext !== "REAL" ||
      current.ownerId !== expected.ownerId ||
      current.businessId !== expected.businessId ||
      current.branchId !== expected.branchId
    ) {

      throw Error("SETTINGS_CONTEXT_CHANGED");

    }

  }

  async function readVerifiedScope():
    Promise<VerifiedSettingsScope> {

    assertCurrentContext();

    await readVerifiedCloudOwnerSession(expected);

    assertCurrentContext();

    return expected;

  }

  const transport =
    createCloudSettingsTransport({

      readVerifiedScope

    });

  return Object.freeze({

    read: transport.read,

    save: transport.save,

    readVerifiedScope,

    dispose(): void {

      disposed = true;

      transport.invalidate();

    }

  });

}