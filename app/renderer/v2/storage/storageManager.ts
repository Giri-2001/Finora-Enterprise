// ============================================================
// FINORA ENTERPRISE OS™
//
// V2 STORAGE FOUNDATION
// STORAGE MODE MANAGER
//
// RESPONSIBILITY:
//
// - Manage the active FINORA V2 storage mode
// - Select LOCAL / USB / CLOUD adapter
// - Manage REAL / DEMO data context
// - Initialize the selected storage adapter
// - Expose unified storage operations
// - Provide current storage status
// - Provide FINORA-owned data reset boundary
// - Keep domain business logic outside storage
//
// IMPORTANT:
//
// - DEMO is a DataContext, not a StorageMode.
// - REAL is a DataContext, not a StorageMode.
// - LOCAL / USB / CLOUD are physical storage modes.
// - No Customer logic.
// - No Loan logic.
// - No Collection logic.
// - No Payment logic.
// - No Report logic.
// - No direct filesystem access.
// - USB is the default FINORA V2 storage mode.
// - USB is NEVER silently replaced by LOCAL when disconnected.
//
// VERSION : 2.0
// STATUS  : Production Foundation
// ============================================================

// ============================================================
// IMPORTS
// ============================================================

import {
  DataContext,
  StorageAdapter,
  StorageAvailability,
  StorageConfiguration,
  StorageMode,
  StorageQuery,
  StorageResult,
  StorageStatus,
  StorageWriteOptions,
} from "./storage.types";

import { localStorageAdapter } from "./adapters/localStorage.adapter";

import { cloudStorageAdapter } from "./adapters/cloudStorage.adapter";
import { isNativeCustomerPlatform } from "./adapters/paisaruleCloudCustomerTransport.D521";

import { usbStorageAdapter } from "./adapters/usbStorage.adapter";

// ============================================================
// STORAGE MANAGER
// ============================================================

export class StorageManager {

  // FINORA_P1_589R_LIFECYCLE_REVISION
  // Invalidate operations as soon as a context transition starts.
  private lifecycleRevision = 0;
  // ==========================================================
  // REGISTERED ADAPTERS
  // ==========================================================

  private readonly adapters: Map<StorageMode, StorageAdapter>;

  // ==========================================================
  // CURRENT CONFIGURATION
  // ==========================================================

  private configuration: StorageConfiguration;

  // ==========================================================
  // CURRENT INITIALIZATION STATE
  // ==========================================================

  private initialized = false;

  // ==========================================================
  // AUTHENTICATED SESSION TOKEN
  // ==========================================================

  private authenticatedSessionId:
    string | undefined =
      undefined;

  setAuthenticatedSessionId(
    sessionId:
      string | undefined,
  ): void {
    const normalizedSessionId =
      typeof sessionId === "string"
        ? sessionId.trim()
        : "";

    this.authenticatedSessionId =
      normalizedSessionId ||
      undefined;
  }

  // ==========================================================
  // CONSTRUCTOR
  // ==========================================================

  constructor() {
    const adapterEntries: Array<[StorageMode, StorageAdapter]> = [
      [StorageMode.LOCAL, localStorageAdapter],

      [StorageMode.USB, usbStorageAdapter],

      [StorageMode.CLOUD, cloudStorageAdapter],
    ];

    this.adapters = new Map<StorageMode, StorageAdapter>(adapterEntries);

    // --------------------------------------------------------
    // IMPORTANT:
    //
    // USB is the default V2 storage mode.
    //
    // We deliberately DO NOT fall back to LOCAL when USB is
    // disconnected.
    //
    // This prevents old LOCAL customer data from appearing
    // when the configured business storage is USB.
    // --------------------------------------------------------

    this.configuration = {
      storageMode: StorageMode.USB,

      dataContext: DataContext.REAL,
    };
  }

  // ==========================================================
  // INITIALIZE
  // ==========================================================

  async initialize(
    configuration?: StorageConfiguration,
  ): Promise<StorageResult<void>> {
    if (this.cloudOwnerMode) {

      return {
        success: false,
        error: "Authenticated Cloud activation required."
      };
    }

    // PAISARULE_C125_R215_USB_ONLY_INITIALIZE
    // Owner business records must use the USB adapter.
    if (
      configuration?.storageMode !== undefined &&
      configuration.storageMode !== StorageMode.USB
    ) {
      return {
        success: false,
        error: "PAISARULE requires USB storage for Owner business records.",
      };
    }

    this.lifecycleRevision++;

    // --------------------------------------------------------
    // EXPLICIT CONFIGURATION
    //
    // If the application supplies a configuration, respect it.
    // --------------------------------------------------------

    if (configuration) {
      this.configuration = {
        ...configuration,
      };
    }

    const adapter = this.getActiveAdapter();

    if (!adapter) {
      this.initialized = false;

      return {
        success: false,

        error: `No storage adapter is registered for ${this.configuration.storageMode}.`,
      };
    }

    // --------------------------------------------------------
    // INITIALIZE SELECTED ADAPTER
    //
    // IMPORTANT:
    //
    // If USB is disconnected, the USB adapter is allowed to
    // report its unavailable state.
    //
    // We do NOT switch to LOCAL.
    // --------------------------------------------------------

    const initializationRevision = this.lifecycleRevision;

    const result = await adapter.initialize(this.configuration);

    if (
      initializationRevision !== this.lifecycleRevision ||
      this.cloudOwnerMode
    ) {
      return {
        success: false,
        error: "Storage initialization superseded."
      };
    }

    this.initialized = result.success;

    if (!result.success) {
      return {
        success: false,

        error: result.error ?? "Unable to initialize storage.",
      };
    }

    return {
      success: true,
    };
  }

  // ==========================================================
  // SELECT STORAGE MODE
  // ==========================================================

  async selectStorageMode(
    storageMode: StorageMode,
  ): Promise<StorageResult<void>> {
    if (this.cloudOwnerMode) {

      return {
        success: false,
        error: "Cloud storage mode is locked."
      };
    }

    // PAISARULE_C125_R215_USB_ONLY_SELECTION
    if (storageMode !== StorageMode.USB) {
      return {
        success: false,
        error: "PAISARULE supports USB storage only.",
      };
    }

    this.lifecycleRevision++;
    const modeRevision = this.lifecycleRevision;

    const nextConfiguration: StorageConfiguration = {
      ...this.configuration,

      storageMode,
    };

    const adapter = this.adapters.get(storageMode);

    if (!adapter) {
      return {
        success: false,

        error: `Storage mode ${storageMode} is not registered.`,
      };
    }

    const result = await adapter.initialize(nextConfiguration);

    if (!result.success) {
      return {
        success: false,

        error: result.error ?? "Unable to initialize selected storage mode.",
      };
    }

    // --------------------------------------------------------
    // USB READINESS GATE
    //
    // USBStorageAdapter.initialize() intentionally performs
    // its first status refresh in the background so application
    // startup is not blocked.
    //
    // CustomerDepartment, however, may immediately hydrate
    // Customer data after selectStorageMode() completes.
    //
    // Without this readiness gate:
    //
    //   USB initialize()
    //        ↓
    //   Customer getAll()
    //        ↓
    //   USB root detection still running
    //        ↓
    //   "FINORA Pendrive is disconnected"
    //
    // Therefore USB selection waits briefly for the adapter to
    // report READY before exposing the selected mode to the
    // rest of the application.
    //
    // This does NOT introduce a LOCAL fallback.
    // If USB is genuinely disconnected, the selection fails.
    // --------------------------------------------------------

    if (storageMode === StorageMode.USB) {
      const maxAttempts = 5;

      const retryDelayMs = 150;

      let lastStatus: StorageStatus | undefined;

      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        lastStatus = await adapter.getStatus();

        if (lastStatus.availability === StorageAvailability.READY) {
          break;
        }

        if (attempt < maxAttempts - 1) {
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, retryDelayMs);
          });
        }
      }

      if (
        !lastStatus ||
        lastStatus.availability !== StorageAvailability.READY
      ) {
        return {
          success: false,

          error: lastStatus?.message ?? "FINORA Pendrive is not ready.",
        };
      }
    }

    // FINORA_P1_589Z_MODE_REVISION
    // Reject an older async selection after a newer transition.
    if (this.lifecycleRevision !== modeRevision) {
      return {
        success: false,
        error: "Storage mode selection superseded by a newer transition.",
      };
    }

    this.configuration = nextConfiguration;

    this.initialized = true;

    return {
      success: true,
    };
  }

  // ==========================================================
  // SET DATA CONTEXT
  // ==========================================================

  async setDataContext(
    dataContext: DataContext,

    identifiers?: {
      ownerId?: string;

      businessId?: string;

      branchId?: string;

      demoId?: string;

      deviceId?: string;

      storageId?: string;
    },
  ): Promise<StorageResult<void>> {

    if (this.cloudOwnerMode) {

      return {
        success: false,
        error: "Use authenticated Cloud context activation."
      };
    }

        // FINORA_P1_706R_USB_SESSION_RESET
    // Changing branch/data context invalidates the previous USB binding.
    this.setAuthenticatedSessionId(undefined);
    // FINORA_P1_589V_CONTEXT_REVISION
    // Invalidate pending operations before tenant transition starts.
    this.lifecycleRevision++;
    const contextRevision = this.lifecycleRevision;
    const nextConfiguration: StorageConfiguration = {
      ...this.configuration,

      dataContext,

      ownerId:
        identifiers?.ownerId,

      businessId:
        identifiers?.businessId,

      branchId:
        identifiers?.branchId,

      demoId:
        dataContext === DataContext.DEMO
          ? identifiers?.demoId
          : undefined,

      deviceId: identifiers?.deviceId ?? this.configuration.deviceId,

      storageId: identifiers?.storageId ?? this.configuration.storageId,
    };

    // --------------------------------------------------------
    // EXACT TENANT CONTEXT
    // --------------------------------------------------------

    if (
      !nextConfiguration.ownerId ||
      !nextConfiguration.businessId ||
      !nextConfiguration.branchId
    ) {
      return {
        success: false,

        error:
          "Owner, Business, and Branch IDs are required for FINORA storage context.",
      };
    }

    // --------------------------------------------------------
    // DEMO CONTEXT REQUIRES DEMO ID
    // --------------------------------------------------------

    if (dataContext === DataContext.DEMO && !nextConfiguration.demoId) {
      return {
        success: false,

        error: "A Demo ID is required for DEMO data context.",
      };
    }

    // --------------------------------------------------------
    // REAL CONTEXT REQUIRES OWNER ID
    // --------------------------------------------------------

    if (dataContext === DataContext.REAL && !nextConfiguration.ownerId) {
      return {
        success: false,

        error: "An Owner ID is required for REAL data context.",
      };
    }

    const adapter = this.getAdapter(nextConfiguration.storageMode);

    if (!adapter) {
      return {
        success: false,

        error: `Storage mode ${nextConfiguration.storageMode} is not registered.`,
      };
    }

    const result = await adapter.initialize(nextConfiguration);

    if (!result.success) {
      return {
        success: false,

        error: result.error ?? "Unable to initialize data context.",
      };
    }

    // FINORA_P1_589W_STALE_CONTEXT
    // A newer context request supersedes this async completion.
    if (this.lifecycleRevision !== contextRevision) {
      return {
        success: false,
        error: "Storage context changed during initialization. Retry from the active branch.",
      };
    }

    this.configuration = nextConfiguration;

    this.initialized = true;

    return {
      success: true,
    };
  }

  // ==========================================================
  // RESET DATA CONTEXT
  //
  // IMPORTANT:
  //
  // This only resets the ACTIVE RUNTIME CONTEXT.
  //
  // It does NOT delete persisted FINORA data.
  //
  // It does NOT:
  //
  // - format USB
  // - delete unrelated USB files
  // - clear browser localStorage globally
  // - delete cloud records
  //
  // This is intentionally different from:
  //
  // resetFinoraData()
  //
  // which is the explicit FINORA data wipe boundary.
  // ==========================================================

  async resetDataContext(): Promise<StorageResult<void>> {

    if (this.cloudOwnerMode) {

      this.clearAuthenticatedCloud();

      return {
        success: true
      };
    }

        // FINORA_P1_706R_USB_SESSION_RESET
    // Block stale USB requests during logout/context reset.
    this.setAuthenticatedSessionId(undefined);
    this.lifecycleRevision++;

    const nextConfiguration: StorageConfiguration = {
      storageMode: this.configuration.storageMode,

      dataContext: DataContext.REAL,
    };

    const adapter = this.getAdapter(nextConfiguration.storageMode);

    if (!adapter) {
      this.initialized = false;

      return {
        success: false,

        error: `Storage mode ${nextConfiguration.storageMode} is not registered.`,
      };
    }

    const result = await adapter.initialize(nextConfiguration);

    if (!result.success) {
      return {
        success: false,

        error: result.error ?? "Unable to reset storage context.",
      };
    }

    this.configuration = nextConfiguration;

    this.initialized = true;

    return {
      success: true,
    };
  }

  // ==========================================================
  // RESET FINORA DATA
  //
  // IMPORTANT:
  //
  // This is the explicit FINORA data reset boundary.
  //
  // The active adapter owns the physical implementation.
  //
  // LOCAL:
  // - FINORA-owned local storage only.
  //
  // USB:
  // - FINORA-owned USB storage namespace only.
  //
  // CLOUD:
  // - FINORA-owned cloud data only.
  //
  // NEVER:
  // - format USB
  // - delete unrelated USB files
  // - wipe the entire device
  // - wipe unrelated browser storage
  // - wipe another owner
  // - wipe another Demo environment
  // ==========================================================

  async resetFinoraData(): Promise<StorageResult<void>> {
    this.lifecycleRevision++;

    const adapter = this.getActiveAdapter();

    if (!adapter) {
      return {
        success: false,

        error: "No active FINORA storage adapter.",
      };
    }

    const result = await adapter.resetFinoraData();

    if (!result.success) {
      return {
        success: false,

        error: result.error ?? "Unable to reset FINORA data.",
      };
    }

    return {
      success: true,
    };
  }

  // ==========================================================
  // GET CURRENT CONFIGURATION
  // ==========================================================

  getLifecycleRevision(): number {
    return this.lifecycleRevision;
  }

  getConfiguration(): StorageConfiguration {
    return {
      ...this.configuration,
    };
  }

  // ==========================================================
  // GET ACTIVE STORAGE MODE
  // ==========================================================

  getStorageMode(): StorageMode {
    return this.configuration.storageMode;
  }

  // ==========================================================
  // GET DATA CONTEXT
  // ==========================================================

  getDataContext(): DataContext {
    return this.configuration.dataContext;
  }

  // ==========================================================
  // GET ACTIVE ADAPTER
  // ==========================================================

  // PAISARULE D521 TASK6 R13 D R1
  // Explicit authenticated Cloud activation.
  // No USB or LOCAL fallback.

  private cloudOwnerMode = false;

  async activateAuthenticatedCloud(
    scope: Readonly<{
      ownerId: string;
      businessId: string;
      branchId: string;
      binding: string;
    }>,
    nativeCustomerRead = false
  ): Promise<StorageResult<void>> {

    if (
      typeof window === "undefined" ||
      (window.location.origin !== "https://paisarule.com" &&
        !(nativeCustomerRead && isNativeCustomerPlatform()))
    ) {

      return {
        success: false,
        error: "Cloud origin not authorized."
      };
    }

    const revision = ++this.lifecycleRevision;

    this.cloudOwnerMode = true;
    this.initialized = false;

    this.setAuthenticatedSessionId(undefined);

    cloudStorageAdapter.clearAuthenticatedCloudScope();

    const configuration: StorageConfiguration = {

      storageMode: StorageMode.CLOUD,
      dataContext: DataContext.REAL,

      ownerId: scope.ownerId,
      businessId: scope.businessId,
      branchId: scope.branchId

    };

    this.configuration = configuration;

    try {

      const result =
        await cloudStorageAdapter.initialize(configuration);

      if (
        !result.success ||
        revision !== this.lifecycleRevision
      ) {

        throw new Error(
          "CLOUD_INITIALIZATION_FAILED"
        );
      }

      await cloudStorageAdapter
        .bindAuthenticatedCloudScope(scope);

      if (revision !== this.lifecycleRevision) {

        throw new Error(
          "CLOUD_CONTEXT_CHANGED"
        );
      }

      // PAISARULE_R88H14R8A
      // PAISARULE_R88H14R11
      // Reception requires verified identity and scope only.
      // Department data is loaded when that department opens.
      // No Customer records are requested during activation.

      if (revision !== this.lifecycleRevision) {
        throw new Error("CLOUD_CONTEXT_CHANGED");
      }

      this.initialized = true;

      return {
        success: true
      };

    } catch {

      if (revision === this.lifecycleRevision) {

        this.clearAuthenticatedCloud();
      }

      return {
        success: false,
        error: "Authenticated Cloud storage unavailable."
      };
    }
  }

  clearAuthenticatedCloud(): void {

    if (!this.cloudOwnerMode) {
      return;
    }

    this.lifecycleRevision++;
    this.initialized = false;

    this.setAuthenticatedSessionId(undefined);

    cloudStorageAdapter.clearAuthenticatedCloudScope();

    this.configuration = {

      storageMode: StorageMode.CLOUD,
      dataContext: DataContext.REAL

    };

    // Remain locked in CLOUD mode.
    // Never fall back to USB or LOCAL.
  }

  getActiveAdapter(): StorageAdapter | undefined {
    if (this.cloudOwnerMode) {

      if (
        !this.initialized ||
        this.configuration.storageMode !== StorageMode.CLOUD
      ) {
        return undefined;
      }

      return cloudStorageAdapter;
    }

    // Original USB path preserved.

    if (this.configuration.storageMode !== StorageMode.USB) {
      return undefined;
    }

    return this.adapters.get(StorageMode.USB);
  }

  // ==========================================================
  // GET ADAPTER
  // ==========================================================

  getAdapter(storageMode: StorageMode): StorageAdapter | undefined {
    if (this.cloudOwnerMode) {

      return storageMode === StorageMode.CLOUD &&
        this.initialized
        ? cloudStorageAdapter
        : undefined;
    }

    if (storageMode !== StorageMode.USB) {
      return undefined;
    }

    return this.adapters.get(StorageMode.USB);
  }

  // ==========================================================
  // IS INITIALIZED
  // ==========================================================

  isInitialized(): boolean {
    return this.initialized;
  }

  // ==========================================================
  // IS AVAILABLE
  // ==========================================================

  async isAvailable(): Promise<boolean> {
    const adapter = this.getActiveAdapter();

    if (!adapter) {
      return false;
    }

    return adapter.isAvailable();
  }

  // ==========================================================
  // GET STATUS
  // ==========================================================

  async getStatus(): Promise<StorageStatus> {
    const adapter = this.getActiveAdapter();

    if (!adapter) {
      return {
        mode: this.configuration.storageMode,

        availability: StorageAvailability.ERROR,

        dataContext: this.configuration.dataContext,

        ownerId: this.configuration.ownerId,

        demoId: this.configuration.demoId,

        storageId: this.configuration.storageId,

        message: "Active storage adapter is not registered.",

        checkedAt: new Date().toISOString(),
      };
    }

    const status = await adapter.getStatus();

    return {
      ...status,

      mode: this.configuration.storageMode,

      dataContext: this.configuration.dataContext,

      ownerId: this.configuration.ownerId,

      demoId: this.configuration.demoId,

      storageId: status.storageId ?? this.configuration.storageId,
    };
  }

  // ==========================================================
  // GET
  // ==========================================================

  async get<T = unknown>(
    query: StorageQuery,
  ): Promise<StorageResult<T | undefined>> {
    const adapter = this.getActiveAdapter();

    if (!adapter) {
      return {
        success: false,

        error: "No active FINORA storage adapter.",
      };
    }

    const result = await adapter.get<T>(this.applyContextToQuery(query));

    if (!result.success) {
      return {
        success: false,

        error: result.error ?? "Unable to read FINORA storage.",
      };
    }

    return {
      success: true,

      data: result.data as T | undefined,
    };
  }

  // ==========================================================
  // GET ALL
  // ==========================================================

  async getAll<T = unknown>(query: StorageQuery): Promise<StorageResult<T[]>> {
    const adapter = this.getActiveAdapter();

    if (!adapter) {
      return {
        success: false,

        error: "No active FINORA storage adapter.",
      };
    }

    const result = await adapter.getAll<T>(this.applyContextToQuery(query));

    if (!result.success) {
      return {
        success: false,

        error: result.error ?? "Unable to read FINORA storage records.",
      };
    }

    return {
      success: true,

      data: (result.data ?? []) as T[],

      activeCustomerCount:
        typeof result.activeCustomerCount === "number" &&
        Number.isSafeInteger(result.activeCustomerCount) &&
        result.activeCustomerCount >= 0
          ? result.activeCustomerCount
          : undefined,
    };
  }

  // ==========================================================
  // SAVE
  // ==========================================================

  async save<T = unknown>(
    record: T,

    options?: StorageWriteOptions,
  ): Promise<StorageResult<T>> {
    const adapter = this.getActiveAdapter();

    if (!adapter) {
      return {
        success: false,

        error: "No active FINORA storage adapter.",
      };
    }

    const result = await adapter.save<T>(
      record,

      this.applyContextToWriteOptions(options),
    );

    if (!result.success) {
      return {
        success: false,

        error: result.error ?? "Unable to save FINORA record.",
      };
    }

    return {
      success: true,

      data: result.data as T,

      // FINORA HF28-CH45-C63
      // Forward only a well-formed optional digest.
      ...(typeof result.usageRecordDigest === "string" &&
      /^[a-f0-9]{64}$/.test(result.usageRecordDigest)
        ? { usageRecordDigest: result.usageRecordDigest }
        : {}),
      // Native-only digest availability; not a Billing receipt.
      ...(result.usageDigestStatus ===
          "BILLING_DIGEST_UNAVAILABLE"
        ? {
            usageDigestStatus:
              "BILLING_DIGEST_UNAVAILABLE" as const,
          }
        : result.usageDigestStatus ===
            "LOCAL_USB_READBACK_DIGEST_READY" &&
          typeof result.usageRecordDigest === "string" &&
          /^[a-f0-9]{64}$/.test(result.usageRecordDigest)
        ? {
            usageDigestStatus:
              "LOCAL_USB_READBACK_DIGEST_READY" as const,
          }
        : {}),
    };
  }

  // ==========================================================
  // UPDATE
  // ==========================================================

  async update<T = unknown>(
    record: T,

    options?: StorageWriteOptions,
  ): Promise<StorageResult<T>> {
    const adapter = this.getActiveAdapter();

    if (!adapter) {
      return {
        success: false,

        error: "No active FINORA storage adapter.",
      };
    }

    const result = await adapter.update<T>(
      record,

      this.applyContextToWriteOptions(options),
    );

    if (!result.success) {
      return {
        success: false,

        error: result.error ?? "Unable to update FINORA record.",
      };
    }

    return {
      success: true,

      data: result.data as T,
    };
  }

  // ==========================================================
  // DELETE
  // ==========================================================

  async delete(query: StorageQuery): Promise<StorageResult<void>> {
    const adapter = this.getActiveAdapter();

    if (!adapter) {
      return {
        success: false,

        error: "No active FINORA storage adapter.",
      };
    }

    const result = await adapter.delete(this.applyContextToQuery(query));

    if (!result.success) {
      return {
        success: false,

        error: result.error ?? "Unable to delete FINORA record.",
      };
    }

    return {
      success: true,
    };
  }

  // ==========================================================
  // REPLACE ALL
  // ==========================================================

  async replaceAll<T = unknown>(
    records: T[],

    options?: StorageWriteOptions,
  ): Promise<StorageResult<void>> {
    const adapter = this.getActiveAdapter();

    if (!adapter) {
      return {
        success: false,

        error: "No active FINORA storage adapter.",
      };
    }

    const result = await adapter.replaceAll<T>(
      records,

      this.applyContextToWriteOptions(options),
    );

    if (!result.success) {
      return {
        success: false,

        error: result.error ?? "Unable to replace FINORA records.",
      };
    }

    return {
      success: true,
    };
  }

  // ==========================================================
  // CLEAR
  // ==========================================================

  async clear(query: StorageQuery): Promise<StorageResult<void>> {
    const adapter = this.getActiveAdapter();

    if (!adapter) {
      return {
        success: false,

        error: "No active FINORA storage adapter.",
      };
    }

    const result = await adapter.clear(this.applyContextToQuery(query));

    if (!result.success) {
      return {
        success: false,

        error: result.error ?? "Unable to clear FINORA storage.",
      };
    }

    return {
      success: true,
    };
  }

  // ==========================================================
  // APPLY AUTHORITATIVE CONTEXT TO QUERY
  //
  // SECURITY:
  //
  // The active StorageManager configuration is the only
  // authority for REAL / DEMO persistence scope.
  //
  // Callers may provide entity / record / pagination fields,
  // but they must never switch ownerId or demoId through an
  // individual storage operation.
  //
  // Context changes occur only through setDataContext().
  // ==========================================================

  private applyContextToQuery(query: StorageQuery): StorageQuery {
    return {
      ...query,

      sessionId:
        this.configuration.storageMode ===
          StorageMode.USB
          ? this.authenticatedSessionId
          : undefined,

      ownerId:
        this.configuration.ownerId,

      businessId:
        this.configuration.businessId,

      branchId:
        this.configuration.branchId,

      demoId:
        this.configuration.dataContext ===
          DataContext.DEMO
          ? this.configuration.demoId
          : undefined,
    };
  }

  // ==========================================================
  // APPLY AUTHORITATIVE CONTEXT TO WRITE OPTIONS
  //
  // SECURITY:
  //
  // Per-operation write options cannot override the active
  // REAL / DEMO storage boundary.
  // ==========================================================

  private applyContextToWriteOptions(
    options?: StorageWriteOptions,
  ): StorageWriteOptions {
    return {
      ...options,

      sessionId:
        this.configuration.storageMode ===
          StorageMode.USB
          ? this.authenticatedSessionId
          : undefined,

      ownerId:
        this.configuration.ownerId,

      businessId:
        this.configuration.businessId,

      branchId:
        this.configuration.branchId,

      demoId:
        this.configuration.dataContext ===
          DataContext.DEMO
          ? this.configuration.demoId
          : undefined,
    };
  }
}

// ============================================================
// SINGLETON
// ============================================================

export const storageManager = new StorageManager();

// ============================================================
// END
// ============================================================
