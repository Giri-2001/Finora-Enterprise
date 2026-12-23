/**
 * PAISARULE TASK4 T4R19-F-R3
 * Read-only Gold Loan workspace adapter.
 * Reuses existing Gold Settings authority.
 */

import {
  getPaisaruleVerifiedNumberingScope,
} from "../../services/business/businessContextService";

import {
  createGoldSettingsPersistence,
} from "./paisaruleGoldSettingsPersistence.R199";

import {
  projectGoldCloudStorageReads,
} from "../../services/gold-loan/goldCloudStorageRead.T4R19E";

export async function loadVerifiedGoldCloudStorage() {
  const verified = getPaisaruleVerifiedNumberingScope();

  if (
    !verified ||
    !/^[a-f0-9]{64}$/.test(verified.binding)
  ) {
    throw Error("GOLD_STORAGE_SCOPE_REQUIRED");
  }

  const scope = Object.freeze({ ...verified });

  function assertScope(): void {
    const current =
      getPaisaruleVerifiedNumberingScope();

    if (
      !current ||
      current.ownerId !== scope.ownerId ||
      current.businessId !== scope.businessId ||
      current.branchId !== scope.branchId ||
      current.binding !== scope.binding ||
      current.revision !== scope.revision
    ) {
      throw Error("GOLD_STORAGE_SESSION_CHANGED");
    }
  }

  assertScope();

  const persistence =
    createGoldSettingsPersistence(scope.binding);

  try {
    const result =
      await persistence.readWorkspaceSnapshot();

    assertScope();

    if (!result.success || !result.data) {
      throw Error("GOLD_STORAGE_READ_FAILED");
    }

    const snapshot = result.data;

    const projected = projectGoldCloudStorageReads(
      {
        success: true,
        section: "GOLD_STORAGE",
        data: {
          settings: snapshot.settings,
          revision: snapshot.revision,
        },
      },
      {
        success: true,
        section: "GOLD_CUSTODY",
        data: snapshot.allocations,
      },
    );

    assertScope();

    return projected;
  } finally {
    persistence.dispose();
  }
}