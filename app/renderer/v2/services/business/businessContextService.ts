// ============================================================
// FINORA ENTERPRISE OS™
//
// V2 BUSINESS DOMAIN
// BUSINESS CONTEXT SERVICE
//
// RESPONSIBILITY:
//
// - Maintain the active FINORA business access context
// - Reuse the canonical BusinessAccessContext contract
// - Provide explicit business-context lifecycle operations
// - Synchronize the active data context with StorageManager
// - Safely reset storage context during logout
// - Keep authentication implementation outside the service
// - Keep React/UI implementation outside the service
//
// IMPORTANT:
//
// - Does NOT call getSession().
// - Does NOT call authStore.
// - Does NOT depend on React.
// - Does NOT initialize storage.
// - Does NOT read localStorage directly.
// - Does NOT access filesystem.
// - Does NOT use Electron IPC.
// - Does NOT load legacy mutable business identity records automatically.
// - Does NOT contain Customer logic.
// - Does NOT contain Loan logic.
// - Does NOT contain Collection logic.
// - Does NOT contain Payment logic.
// - Does NOT contain Report logic.
//
// DATA CONTEXT:
//
// REAL
// - Requires ownerId.
// - Uses owner-scoped production storage.
//
// DEMO
// - Requires demoId.
// - Uses isolated demonstration storage.
//
// LOGOUT RESET:
//
// clearBusinessContext()
//      ↓
// StorageManager.resetDataContext()
//      ↓
// Neutral REAL storage context
//      ↓
// Clear in-memory business context
//
// VERSION : 2.1
// STATUS  : Production Foundation
// ============================================================

// ============================================================
// IMPORTS
// ============================================================

import type {
  BusinessAccessContext,
} from "../../components/auth/types";

import {
  DataContext,
} from "../../storage/storage.types";

import {
  storageManager,
} from "../../storage/storageManager";

import type {
  StorageResult,
} from "../../storage/storage.types";

// ============================================================
// INTERNAL STATE
// ============================================================
//
// The runtime context is intentionally kept in memory.
//
// It is NOT persisted independently.
//
// AuthSession remains the authentication/session source.
//
// This prevents a second competing source of truth for:
//
// - ownerId
// - businessId
// - branchId
// - dataContext
// - demoId
// ============================================================

let activeBusinessContext:
  BusinessAccessContext | null = null;

// ============================================================
// VALIDATION
// ============================================================
//
// BusinessAccessContext is optional at the authentication
// type level for backward compatibility.
//
// An ACTIVE V2 business context requires:
//
// - ownerId
// - businessId
// - branchId
//
// REAL requires ownerId.
//
// DEMO requires demoId.
//
// This prevents an accidental switch into an unscoped
// data environment.
// ============================================================

function validateBusinessContext(
  context:
    BusinessAccessContext,
): string | null {

  if (!context.ownerId) {

    return "Owner ID is required.";
  }

  if (!context.businessId) {

    return "Business ID is required.";
  }

  if (!context.branchId) {

    return "Branch ID is required.";
  }

  if (!context.businessProfile) {

    return "Signed FINORA Business Profile is required.";
  }

  if (
    context.businessProfile.ownerId !==
      context.ownerId ||
    context.businessProfile.businessId !==
      context.businessId ||
    context.businessProfile.branchId !==
      context.branchId
  ) {

    return "FINORA Business Profile does not match the active business context.";
  }

  if (
    context.businessProfile.schemaVersion !== 1
  ) {

    return "Unsupported FINORA Business Profile schema version.";
  }

  // ----------------------------------------------------------
  // Backward-compatible default
  // ----------------------------------------------------------

  const dataContext =
    context.dataContext ??
    "REAL";

  if (
    dataContext !== "REAL" &&
    dataContext !== "DEMO"
  ) {

    return "Invalid FINORA data context.";
  }

  // ----------------------------------------------------------
  // DEMO REQUIRES DEMO ID
  // ----------------------------------------------------------

  if (
    dataContext === "DEMO" &&
    !context.demoId
  ) {

    return "Demo ID is required for DEMO data context.";
  }

  return null;
}

// ============================================================
// SET BUSINESS CONTEXT
// ============================================================
//
// Authentication/business-switching code explicitly calls
// this function.
//
// The service does NOT discover the session by itself.
//
// This keeps authentication lifecycle and storage lifecycle
// independent from one another.
// ============================================================

export async function setBusinessContext(
  context:
    BusinessAccessContext,
): Promise<
  StorageResult<void>
> {

  const validationError =
    validateBusinessContext(
      context,
    );

  if (validationError) {

    return {

      success: false,

      error:
        validationError,
    };
  }

  // ----------------------------------------------------------
  // Backward-compatible default
  //
  // Existing sessions created before DEMO support remain REAL.
  // ----------------------------------------------------------

  const dataContext =
    context.dataContext ??
    "REAL";

  // ----------------------------------------------------------
  // Establish selected data context in StorageManager.
  //
  // REAL:
  // - ownerId identifies production owner.
  //
  // DEMO:
  // - demoId identifies isolated demonstration storage.
  // ----------------------------------------------------------

  const storageResult =
    await storageManager.setDataContext(
      dataContext === "DEMO"
        ? DataContext.DEMO
        : DataContext.REAL,
      {
        ownerId:
          context.ownerId,

        businessId:
          context.businessId,

        branchId:
          context.branchId,

        demoId:
          dataContext === "DEMO"
            ? context.demoId
            : undefined,
      },
    );

  if (!storageResult.success) {

    return {

      success: false,

      error:
        storageResult.error ??
        "Unable to establish FINORA business storage context.",
    };
  }

  // ----------------------------------------------------------
  // Only update runtime context after StorageManager accepts
  // the requested data context.
  // ----------------------------------------------------------

  activeBusinessContext = {

    ownerId:
      context.ownerId,

    businessId:
      context.businessId,

    branchId:
      context.branchId,

    dataContext:
      dataContext,

    ...(dataContext === "DEMO"
      ? {
          demoId:
            context.demoId,
        }
      : {}),

    businessProfile: {
      ...context.businessProfile!,
    },
  };

  return {

    success: true,
  };
}

// FINORA_P1_717I_SERVER_RECEPTION_CONTEXT
// This function establishes runtime context only. It does not
// authenticate a user or grant native USB/business-data access.
// Caller must first validate the server Reception session.
// Native Electron Main independently authorizes operational access.
export async function setFinoraServerReceptionBusinessContext(
  scope: {
    ownerId: string;
    businessId: string;
    branchId: string;
  },
): Promise<StorageResult<void>> {
  if (
    !scope ||
    ![scope.ownerId, scope.businessId, scope.branchId].every(
      value => typeof value === "string" && value.trim().length > 0
    )
  ) {
    return {
      success: false,
      error: "Server Reception business scope is required.",
    };
  }

  // FINORA_P1_721W - No identities, credentials, tokens or USB contents logged.
  console.info("FINORA_DIAG CONTEXT_SCOPE_VALIDATED");
  console.info("FINORA_DIAG STORAGE_CONTEXT_START");
  const result = await storageManager.setDataContext(
    DataContext.REAL,
    {
      ownerId: scope.ownerId,
      businessId: scope.businessId,
      branchId: scope.branchId,
    },
  );

  console.info(
    result.success
      ? "FINORA_DIAG STORAGE_CONTEXT_PASS"
      : "FINORA_DIAG STORAGE_CONTEXT_FAIL"
  );
  if (!result.success) return result;

  activeBusinessContext = {
    ownerId: scope.ownerId,
    businessId: scope.businessId,
    branchId: scope.branchId,
    dataContext: "REAL",
  };

  console.info("FINORA_DIAG BUSINESS_CONTEXT_READY");
  return { success: true };
}
// ============================================================
// GET BUSINESS CONTEXT
// ============================================================

// PAISARULE D521 TASK6 R14 A
// Cloud runtime context only.
// Existing Customer and business models unchanged.

let authenticatedCloudContextRevision = 0;

type PaisaruleVerifiedNumberingScope = Readonly<{
  ownerId: string;
  businessId: string;
  branchId: string;
  binding: string;
  revision: number;
}>;

let paisaruleVerifiedNumberingScope:
  PaisaruleVerifiedNumberingScope | null = null;

export function getPaisaruleVerifiedNumberingScope():
  PaisaruleVerifiedNumberingScope | null {

  const scope = paisaruleVerifiedNumberingScope;

  const current = activeBusinessContext;

  if (
    window.location.origin !==
      "https://paisarule.com" ||
    !scope ||
    !current ||
    scope.revision !==
      authenticatedCloudContextRevision ||
    current.dataContext !== "REAL" ||
    current.ownerId !== scope.ownerId ||
    current.businessId !== scope.businessId ||
    current.branchId !== scope.branchId
  ) {

    return null;

  }

  return scope;

}

export async function setPaisaruleAuthenticatedCloudContext(
  scope: Readonly<{
    ownerId: string;
    businessId: string;
    branchId: string;
    binding: string;
  }>
): Promise<StorageResult<void>> {

  if (
    typeof window === "undefined" ||
    window.location.origin !== "https://paisarule.com"
  ) {
    return {
      success: false,
      error: "Cloud origin not authorized."
    };
  }

  paisaruleVerifiedNumberingScope = null;

  const revision =
    ++authenticatedCloudContextRevision;

  activeBusinessContext = null;

  storageManager.clearAuthenticatedCloud();

  const verifiedScope = Object.freeze({
    ownerId: scope.ownerId,
    businessId: scope.businessId,
    branchId: scope.branchId,
    binding: scope.binding
  });

  try {

    const result =
      await storageManager.activateAuthenticatedCloud(
        verifiedScope
      );

    if (
      revision !== authenticatedCloudContextRevision
    ) {

      return {
        success: false,
        error: "Cloud context superseded."
      };
    }

    if (!result.success) {

      storageManager.clearAuthenticatedCloud();

      return {
        success: false,
        error: result.error ??
          "Cloud storage unavailable."
      };
    }

    activeBusinessContext = {
      ownerId: verifiedScope.ownerId,
      businessId: verifiedScope.businessId,
      branchId: verifiedScope.branchId,
      dataContext: "REAL"
    };

    paisaruleVerifiedNumberingScope =
      Object.freeze({
        ownerId: verifiedScope.ownerId,
        businessId: verifiedScope.businessId,
        branchId: verifiedScope.branchId,
        binding: verifiedScope.binding,
        revision
      });

    return {
      success: true
    };

  } catch {

    if (
      revision === authenticatedCloudContextRevision
    ) {

      storageManager.clearAuthenticatedCloud();

      activeBusinessContext = null;
    }

    return {
      success: false,
      error: "Cloud business context unavailable."
    };
  }
}

export function clearPaisaruleAuthenticatedCloudContext(): void {

  paisaruleVerifiedNumberingScope = null;

  authenticatedCloudContextRevision++;

  storageManager.clearAuthenticatedCloud();

  activeBusinessContext = null;
}

export function getBusinessContext():
  BusinessAccessContext | null {

  if (!activeBusinessContext) {

    return null;
  }

  return {

    ...activeBusinessContext,

    ...(activeBusinessContext.businessProfile
      ? {
          businessProfile: {
            ...activeBusinessContext.businessProfile,
          },
        }
      : {}),
  };
}

// ============================================================
// HAS BUSINESS CONTEXT
// ============================================================

export function hasBusinessContext():
  boolean {

  return activeBusinessContext !== null;
}

// ============================================================
// REQUIRE BUSINESS CONTEXT
// ============================================================

export function requireBusinessContext():
  BusinessAccessContext {

  if (!activeBusinessContext) {

    throw new Error(
      "No active FINORA Business Context.",
    );
  }

  return {

    ...activeBusinessContext,

    ...(activeBusinessContext.businessProfile
      ? {
          businessProfile: {
            ...activeBusinessContext.businessProfile,
          },
        }
      : {}),
  };
}

// ============================================================
// CLEAR BUSINESS CONTEXT
// ============================================================
//
// This operation is intentionally asynchronous.
//
// Logout must reset the active StorageManager context before
// declaring the application-level Business Context cleared.
//
// IMPORTANT:
//
// - Does NOT delete persisted customer/loan/etc. data.
// - Does NOT clear localStorage records.
// - Does NOT delete DEMO data.
// - Does NOT delete REAL data.
// - Only resets the active runtime storage boundary.
//
// If StorageManager reset fails:
//
// - activeBusinessContext remains intact.
// - Caller receives the storage error.
// - React must not falsely report a cleared context.
// ============================================================

export async function clearBusinessContext():
  Promise<StorageResult<void>> {

  authenticatedCloudContextRevision++;

  const storageResult =
    await storageManager.resetDataContext();

  if (!storageResult.success) {

    return {

      success: false,

      error:
        storageResult.error ??
        "Unable to reset FINORA storage context.",
    };
  }

  // ----------------------------------------------------------
  // Storage boundary is now safely reset.
  // ----------------------------------------------------------

  activeBusinessContext =
    null;

  return {

    success: true,
  };
}

// ============================================================
// REPLACE BUSINESS CONTEXT
// ============================================================
//
// Explicit API for future business/branch/data-context
// switching.
//
// The new context is established only if StorageManager
// accepts it.
//
// If establishment fails, the previous context remains intact.
// ============================================================

export async function replaceBusinessContext(
  context:
    BusinessAccessContext,
): Promise<
  StorageResult<void>
> {

  const validationError =
    validateBusinessContext(
      context,
    );

  if (validationError) {

    return {

      success: false,

      error:
        validationError,
    };
  }

  // ----------------------------------------------------------
  // Backward-compatible default
  // ----------------------------------------------------------

  const dataContext =
    context.dataContext ??
    "REAL";

  // ----------------------------------------------------------
  // Establish requested storage/data context.
  // ----------------------------------------------------------

  const storageResult =
    await storageManager.setDataContext(
      dataContext === "DEMO"
        ? DataContext.DEMO
        : DataContext.REAL,
      {
        ownerId:
          context.ownerId,

        businessId:
          context.businessId,

        branchId:
          context.branchId,

        demoId:
          dataContext === "DEMO"
            ? context.demoId
            : undefined,
      },
    );

  if (!storageResult.success) {

    return {

      success: false,

      error:
        storageResult.error ??
        "Unable to switch FINORA business storage context.",
    };
  }

  // ----------------------------------------------------------
  // Update runtime context only after successful storage
  // initialization.
  // ----------------------------------------------------------

  activeBusinessContext = {

    ownerId:
      context.ownerId,

    businessId:
      context.businessId,

    branchId:
      context.branchId,

    dataContext:
      dataContext,

    ...(dataContext === "DEMO"
      ? {
          demoId:
            context.demoId,
        }
      : {}),

    businessProfile: {
      ...context.businessProfile!,
    },
  };

  return {

    success: true,
  };
}

// ============================================================
// END
// ============================================================
