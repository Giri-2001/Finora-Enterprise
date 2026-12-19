import {
  getBusinessContext,
} from "../../services/business/businessContextService";

import {
  isCloudSettingsPlatform,
  isNativeSettingsPlatform,
  readVerifiedSettingsOwnerSession,
  requestNativeSettings,
} from "./paisaruleNativeSettingsTransport.R199";

import {
  createCloudSettingsTransport,
  type VerifiedSettingsScope,
} from "./paisaruleCloudSettingsTransport.D521";

// Website and native platform selection is centralized.

export function createAuthenticatedSettings(
  cloudBinding: string | undefined
) {

  if (
    typeof cloudBinding !== "string" ||
    !/^[a-f0-9]{64}$/i.test(cloudBinding)
  ) {

    throw Error("AUTHENTICATED_SETTINGS_BINDING_REQUIRED");

  }

  if (!isCloudSettingsPlatform()) {
    throw Error("AUTHENTICATED_SETTINGS_PLATFORM_REQUIRED");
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
      !isCloudSettingsPlatform()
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

    await readVerifiedSettingsOwnerSession(expected);

    assertCurrentContext();

    return expected;

  }

  const transport =
    createCloudSettingsTransport({

      readVerifiedScope,

      ...(isNativeSettingsPlatform()
        ? {nativeRequest:requestNativeSettings}
        : {})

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