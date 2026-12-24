import { readVerifiedCloudOwnerSession } from "./paisaruleCloudCustomerTransport.D521";
// ============================================================
// FINORA ENTERPRISE OS™
//
// V2 STORAGE FOUNDATION
// CLOUD STORAGE ADAPTER
//
// RESPONSIBILITY:
//
// - Define the Cloud Storage implementation boundary
// - Safely report cloud availability
// - Prevent fake cloud persistence
// - Prepare the adapter for the future FINORA backend
// - Implement the common StorageAdapter contract
//
// IMPORTANT:
//
// - This adapter does NOT fake cloud persistence.
// - No external API is assumed.
// - No hard-coded cloud URL.
// - No customer business logic.
// - No loan business logic.
// - No collection business logic.
// - No payment business logic.
// - No report business logic.
// - No authentication logic.
//
// Until the real FINORA cloud backend is connected,
// write/read operations explicitly return a controlled
// NOT_CONFIGURED result.
//
// VERSION : 2.0
// STATUS  : Production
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
} from "../storage.types";


// ============================================================
// CLOUD CONFIGURATION
//
// The real cloud endpoint will be supplied later through
// the FINORA backend configuration.
//
// We intentionally do NOT hard-code a production URL here.
// ============================================================

const CLOUD_NOT_CONFIGURED_MESSAGE =
  "PAISARULE Cloud Storage is not configured yet.";


// ============================================================
// CLOUD STORAGE ADAPTER
// ============================================================

import {
  readCloudCustomers,
  probeCloudCustomerReadiness,
  verifyCloudCustomerSession,
} from "./paisaruleCloudCustomerTransport.D521";

export class CloudStorageAdapter
  implements StorageAdapter {

  // ==========================================================
  // MODE
  // ==========================================================

  readonly mode =
    StorageMode.CLOUD;


  // ==========================================================
  // CURRENT CONFIGURATION
  // ==========================================================

  private configuration:
    StorageConfiguration | null =
      null;


  // ==========================================================
  // INITIALIZE
  // ==========================================================

  // PAISARULE D521 TASK6 R13 C
  // Authenticated browser scope, memory only.

  private cloudScope: Readonly<{
    ownerId: string;
    businessId: string;
    branchId: string;
    binding: string;
  }> | null = null;

  private cloudGeneration = 0;

  // PAISARULE_R88H14R7
  // Share only concurrent verification requests.
  // Never cache completed session results.

  private sessionVerification: {
    key: string;
    promise: Promise<void>;
  } | null = null;

  private verifyScopedSession(
    scope: Readonly<{
      ownerId: string;
      businessId: string;
      branchId: string;
      binding: string;
    }>
  ): Promise<void> {

    const key = JSON.stringify([
      this.cloudGeneration,
      scope.ownerId,
      scope.businessId,
      scope.branchId,
      scope.binding
    ]);

    const current = this.sessionVerification;

    if (current && current.key === key) {
      return current.promise;
    }

    const promise = (async () => {
      await verifyCloudCustomerSession(scope);
    })();

    this.sessionVerification = {
      key,
      promise
    };

    const release = () => {
      if (
        this.sessionVerification?.promise === promise
      ) {
        this.sessionVerification = null;
      }
    };

    void promise.then(release, release);

    return promise;
  }

  async readAuthenticatedSettingsIdentity(
    expected: Readonly<{
      ownerId: string;
      businessId: string;
      branchId: string;
    }>
  ): Promise<{
    ownerId: string;
    businessId: string;
    branchId: string;
    businessName: string;
    branchName: string;
    storageMode: "CLOUD";
  }> {

    if (
      typeof window === "undefined" ||
      window.location.origin !== "https://paisarule.com"
    ) {
      throw new Error("CLOUD_IDENTITY_ORIGIN_INVALID");
    }

    const scope = this.cloudScope;
    const generation = this.cloudGeneration;

    if (
      !scope ||
      scope.ownerId !== expected.ownerId ||
      scope.businessId !== expected.businessId ||
      scope.branchId !== expected.branchId
    ) {
      throw new Error("CLOUD_IDENTITY_SCOPE_INVALID");
    }

    const verified =
      await readVerifiedCloudOwnerSession(scope);

    if (
      generation !== this.cloudGeneration ||
      this.cloudScope !== scope
    ) {
      throw new Error("CLOUD_CONTEXT_CHANGED");
    }

    const businessName =
      typeof verified.businessName === "string"
        ? verified.businessName.trim()
        : "";

    const branchName =
      typeof verified.branchName === "string"
        ? verified.branchName.trim()
        : "";

    if (
      !businessName ||
      !branchName ||
      businessName.length > 256 ||
      branchName.length > 256 ||
      /[\u0000-\u001f\u007f]/.test(businessName) ||
      /[\u0000-\u001f\u007f]/.test(branchName)
    ) {
      throw new Error("CLOUD_SETTINGS_IDENTITY_UNAVAILABLE");
    }

    return {
      ownerId: scope.ownerId,
      businessId: scope.businessId,
      branchId: scope.branchId,
      businessName,
      branchName,
      storageMode: "CLOUD",
    };
  }

  clearAuthenticatedCloudScope(): void {
    this.customerReadFlights.clear();

    this.cloudGeneration++;

    this.sessionVerification = null;

    this.cloudScope = null;
  }

  async bindAuthenticatedCloudScope(
    scope: Readonly<{
      ownerId: string;
      businessId: string;
      branchId: string;
      binding: string;
    }>
  ): Promise<void> {

    this.clearAuthenticatedCloudScope();

    const generation = this.cloudGeneration;

    const uuid =
      /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

    if (
      !uuid.test(scope.ownerId) ||
      !uuid.test(scope.businessId) ||
      !uuid.test(scope.branchId) ||
      !/^[a-f0-9]{64}$/.test(scope.binding)
    ) {

      throw new Error(
        "INVALID_AUTHENTICATED_CLOUD_SCOPE"
      );
    }

    const next = Object.freeze({
      ...scope
    });

    await this.verifyScopedSession(next);

    if (generation !== this.cloudGeneration) {

      throw new Error(
        "CLOUD_SCOPE_CHANGED"
      );
    }

    this.cloudScope = next;
  }

  private requireCustomerScope(
    query: StorageQuery
  ) {

    const scope = this.cloudScope;

    const configuration = this.configuration;

    if (
      !scope ||
      !configuration ||
      configuration.storageMode !== StorageMode.CLOUD ||
      configuration.dataContext !== DataContext.REAL ||
      configuration.demoId !== undefined ||
      configuration.ownerId !== scope.ownerId ||
      configuration.businessId !== scope.businessId ||
      configuration.branchId !== scope.branchId
    ) {

      throw new Error(
        "CLOUD_STORAGE_SCOPE_NOT_READY"
      );
    }

    if (
      query.entity !== "CUSTOMER" ||
      query.demoId !== undefined ||
      (
        query.ownerId !== undefined &&
        query.ownerId !== scope.ownerId
      ) ||
      (
        query.businessId !== undefined &&
        query.businessId !== scope.businessId
      ) ||
      (
        query.branchId !== undefined &&
        query.branchId !== scope.branchId
      )
    ) {

      throw new Error(
        "CLOUD_CUSTOMER_QUERY_NOT_AUTHORIZED"
      );
    }

    return scope;
  }

  async initialize(
    configuration:
      StorageConfiguration,
  ): Promise<StorageResult> {

    this.clearAuthenticatedCloudScope(); this.configuration = { ...configuration };


    return {
      success:
        true,
    };
  }


  // ==========================================================
  // AVAILABILITY
  //
  // Cloud is unavailable until the real FINORA cloud
  // backend has been configured.
  // ==========================================================

  // PAISARULE_R88H14R8A

  async probeAuthenticatedCustomerReadiness():
    Promise<StorageResult<void>> {

    const generation = this.cloudGeneration;

    try {

      const scope = this.requireCustomerScope({
        entity: "CUSTOMER"
      });

      await probeCloudCustomerReadiness(scope);

      if (
        generation !== this.cloudGeneration ||
        scope !== this.cloudScope
      ) {
        throw new Error(
          "CLOUD_READINESS_CONTEXT_CHANGED"
        );
      }

      return { success: true };

    } catch {

      return {
        success: false,
        error: "Cloud Customer readiness unavailable."
      };
    }
  }

  async isAvailable(): Promise<boolean> {

    const generation = this.cloudGeneration;

    try {

      const scope = this.requireCustomerScope({
        entity: "CUSTOMER"
      });

      await this.verifyScopedSession(scope);

      return (
        generation === this.cloudGeneration &&
        scope === this.cloudScope
      );

    } catch {

      return false;
    }
  }


  // ==========================================================
  // STATUS
  // ==========================================================

  async getStatus():
    Promise<StorageStatus> {

    return {

      mode:
        StorageMode.CLOUD,

      availability:
        StorageAvailability.NOT_CONFIGURED,

      dataContext:
        this.configuration?.dataContext ??
        DataContext.REAL,

      ownerId:
        this.configuration?.ownerId,

      demoId:
        this.configuration?.demoId,

      storageId:
        this.configuration?.storageId,

      message:
        CLOUD_NOT_CONFIGURED_MESSAGE,

      checkedAt:
        new Date().toISOString(),
    };
  }


  // ==========================================================
  // GET ONE
  // ==========================================================

  async get<T = unknown>(
    query: StorageQuery
  ): Promise<StorageResult<T | undefined>> {

    const generation = this.cloudGeneration;

    try {

      const scope = this.requireCustomerScope(query);

      if (
        typeof query.id !== "string" ||
        query.id.length === 0
      ) {

        throw new Error(
          "CUSTOMER_ID_REQUIRED"
        );
      }

      const records = await readCloudCustomers<T>(
        scope,
        { id: query.id }
      );

      if (
        generation !== this.cloudGeneration ||
        scope !== this.cloudScope ||
        records.length > 1
      ) {

        throw new Error(
          "CLOUD_READ_CONTEXT_CHANGED"
        );
      }

      return {
        success: true,
        data: records[0]
      };

    } catch {

      return {
        success: false,
        error: "Cloud Customer read unavailable."
      };
    }
  }


  // ==========================================================
  // GET ALL
  // ==========================================================

  private customerReadFlights = new Map<
    string,
    Promise<StorageResult<unknown[]>>
  >();

  async getAll<T = unknown>(
    query: StorageQuery
  ): Promise<StorageResult<T[]>> {
    const generation = this.cloudGeneration;
    let scope: ReturnType<CloudStorageAdapter["requireCustomerScope"]>;

    try {
      scope = this.requireCustomerScope(query);
    } catch {
      return this.readCustomersOriginal<T>(query);
    }

    const key = JSON.stringify([
      generation,
      scope.ownerId,
      scope.businessId,
      scope.branchId,
      scope.binding,
      query.id ?? null,
      query.offset ?? 0,
      query.limit ?? null
    ]);

    // Invalid pagination must follow the original validator.
    if (
      (query.offset !== undefined &&
        (!Number.isSafeInteger(query.offset) || query.offset < 0)) ||
      (query.limit !== undefined &&
        (!Number.isSafeInteger(query.limit) || query.limit < 0))
    ) {
      return this.readCustomersOriginal<T>(query);
    }

    let pending = this.customerReadFlights.get(key);

    if (!pending) {
      pending = this.readCustomersOriginal<unknown>(query);
      this.customerReadFlights.set(key, pending);

      const current = pending;
      const release = () => {
        if (this.customerReadFlights.get(key) === current) {
          this.customerReadFlights.delete(key);
        }
      };

      void pending.then(release, release);
    }

    const result = await pending;

    if (
      generation !== this.cloudGeneration ||
      scope !== this.cloudScope
    ) {
      return {
        success: false,
        error: "Cloud Customer read unavailable."
      };
    }

    return structuredClone(result) as StorageResult<T[]>;
  }

  private async readCustomersOriginal<T = unknown>(
    query: StorageQuery
  ): Promise<StorageResult<T[]>> {

    const generation = this.cloudGeneration;

    try {

      const scope = this.requireCustomerScope(query);

      const offset = query.offset ?? 0;

      const limit = query.limit;

      if (
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        (
          limit !== undefined &&
          (
            !Number.isSafeInteger(limit) ||
            limit < 0
          )
        )
      ) {

        throw new Error(
          "INVALID_CUSTOMER_PAGINATION"
        );
      }

      let activeCustomerCount: number | undefined;

      const records = await readCloudCustomers<T>(
        scope,
        query.id === undefined
          ? {}
          : { id: query.id },
        count => {
          activeCustomerCount = count;
        }
      );

      if (
        generation !== this.cloudGeneration ||
        scope !== this.cloudScope
      ) {

        throw new Error(
          "CLOUD_READ_CONTEXT_CHANGED"
        );
      }

      return {

        success: true,

        activeCustomerCount,

        data: limit === undefined
          ? records.slice(offset)
          : records.slice(offset, offset + limit)
      };

    } catch {

      return {
        success: false,
        error: "Cloud Customer read unavailable."
      };
    }
  }


  // ==========================================================
  // SAVE
  // ==========================================================

  async save<T = unknown>(
    _record:
      T,

    _options?:
      StorageWriteOptions,
  ):
    Promise<
      StorageResult
    > {

    return {

      success:
        false,

      error:
        CLOUD_NOT_CONFIGURED_MESSAGE,
    };
  }


  // ==========================================================
  // UPDATE
  // ==========================================================

  async update<T = unknown>(
    _record:
      T,

    _options?:
      StorageWriteOptions,
  ):
    Promise<
      StorageResult
    > {

    return {

      success:
        false,

      error:
        CLOUD_NOT_CONFIGURED_MESSAGE,
    };
  }


  // ==========================================================
  // DELETE
  // ==========================================================

  async delete(
    _query:
      StorageQuery,
  ):
    Promise<
      StorageResult
    > {

    return {

      success:
        false,

      error:
        CLOUD_NOT_CONFIGURED_MESSAGE,
    };
  }


  // ==========================================================
  // REPLACE ALL
  // ==========================================================

  async replaceAll<T = unknown>(
    _records:
      T[],

    _options?:
      StorageWriteOptions,
  ):
    Promise<
      StorageResult
    > {

    return {

      success:
        false,

      error:
        CLOUD_NOT_CONFIGURED_MESSAGE,
    };
  }


  // ==========================================================
  // CLEAR
  // ==========================================================

  async clear(
    _query:
      StorageQuery,
  ):
    Promise<
      StorageResult
    > {

    return {

      success:
        false,

      error:
        CLOUD_NOT_CONFIGURED_MESSAGE,
    };
  }


  // ==========================================================
  // RESET FINORA DATA
  //
  // IMPORTANT:
  //
  // Cloud persistence is not configured yet.
  //
  // Therefore reset does NOT pretend to perform a cloud wipe.
  //
  // Once the real FINORA cloud backend is connected, this
  // method will reset ONLY the active FINORA owner/demo
  // boundary through the authenticated cloud service.
  //
  // No fake cloud operation is performed here.
  // ==========================================================

  async resetFinoraData():
    Promise<
      StorageResult<void>
    > {

    return {

      success:
        false,

      error:
        CLOUD_NOT_CONFIGURED_MESSAGE,
    };
  }
}


// ============================================================
// SINGLETON
// ============================================================

export const cloudStorageAdapter =
  new CloudStorageAdapter();


// ============================================================
// END
// ============================================================
