/**
 * PAISARULE R199S39
 *
 * Session-bound Gold Storage Settings persistence.
 * Website foundation only. Native transport is not
 * activated until its explicit route allowlist,
 * private authority and bridge tests are complete.
 *
 * No LOCAL / USB fallback.
 * No automatic saves.
 * No custody allocation or Gold release operations.
 */

import {
  getBusinessContext,
} from "../../services/business/businessContextService";

import {
  validateGoldStorageSettings,
} from "../../services/gold-loan/goldStorageSettingsService";

import {
  validateGoldCustody,
} from "./paisaruleCloudGoldReader.D521";

import {
  readVerifiedSettingsOwnerSession,
  isNativeSettingsPlatform,
  requestNativeSettings,
} from "./paisaruleNativeSettingsTransport.R199";

import type {
  GoldStorageSettingsPersistence,
} from "../../pages/settings/GoldStorageSettingsPage";

import type {
  GoldStorageSettings,
  GoldCustodyAllocation,
} from "../../types/gold-loan/goldStorage.types";

import type {
  StorageResult,
} from "../storage.types";

const WEBSITE = "https://paisarule.com";

// PAISARULE R199S48
// Website and native use the same persistence lifecycle.
function currentGoldPlatform(): "WEBSITE" | "NATIVE" | null {

  if (
    typeof window === "undefined" ||
    window.top !== window
  ) {
    return null;
  }

  if (window.location.origin === WEBSITE) {
    return "WEBSITE";
  }

  return isNativeSettingsPlatform()
    ? "NATIVE"
    : null;
}
const MAX_REVISION = 9223372036854775807n;
const REQUEST_LIMIT = 32 * 1024;
const SETTINGS_RESPONSE_LIMIT = 1024 * 1024;
const CUSTODY_RESPONSE_LIMIT = 8 * 1024 * 1024;

type Revision = string | null;

type GoldSnapshot = {
  settings: GoldStorageSettings | null;
  revision: Revision;
};

function check(
  condition: unknown,
  code: string,
): asserts condition {
  if (!condition) {
    throw Error(code);
  }
}

function object(value: unknown): Record<string, unknown> {
  check(
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value),
    "INVALID_GOLD_OBJECT",
  );

  return value as Record<string, unknown>;
}

function revision(value: unknown): Revision {

  if (value === null) {
    return null;
  }

  check(
    typeof value === "string" &&
    /^[1-9][0-9]{0,18}$/.test(value) &&
    BigInt(value) <= MAX_REVISION,
    "INVALID_GOLD_REVISION",
  );

  return value;
}

function validText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

function validInteger(
  value: unknown,
  minimum = 1,
): boolean {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= minimum
  );
}

function validDate(value: unknown): boolean {
  return (
    typeof value === "string" &&
    Number.isFinite(Date.parse(value))
  );
}

function validateConfiguration(
  value: unknown,
): GoldStorageSettings {

  const raw = object(value);

  check(
    Array.isArray(raw.rooms) &&
    Array.isArray(raw.lockers) &&
    Array.isArray(raw.racks) &&
    validDate(raw.updatedAt) &&
    validText(raw.updatedBy),
    "INVALID_GOLD_CONFIGURATION",
  );

  const groups = [
    {
      rows: raw.rooms,
      name: "roomName",
      number: "roomNumber",
      integers: ["lockerCount"],
      parent: null,
    },
    {
      rows: raw.lockers,
      name: "lockerName",
      number: "lockerNumber",
      integers: ["rackCount"],
      parent: "roomId",
    },
    {
      rows: raw.racks,
      name: "rackName",
      number: "rackNumber",
      integers: [],
      parent: "lockerId",
    },
  ];

  for (const group of groups) {

    const seen = new Set<string>();

    for (const value of group.rows) {

      const row = object(value);

      check(
        validText(row.id) &&
        validText(row[group.name]) &&
        validInteger(row[group.number]) &&
        validDate(row.createdAt) &&
        validDate(row.updatedAt) &&
        ["ACTIVE", "INACTIVE", "MAINTENANCE"]
          .includes(String(row.status)),
        "INVALID_GOLD_CONFIGURATION_ITEM",
      );

      if (group.parent !== null) {
        check(
          validText(row[group.parent]),
          "INVALID_GOLD_PARENT",
        );
      }

      for (const field of group.integers) {
        check(
          validInteger(row[field], 0),
          "INVALID_GOLD_CONFIGURATION_COUNT",
        );
      }

      if (group.name === "lockerName") {
        check(
          validInteger(row.defaultRackCapacity),
          "INVALID_GOLD_CAPACITY",
        );
      }

      if (group.name === "rackName") {
        check(
          validInteger(row.capacity),
          "INVALID_GOLD_CAPACITY",
        );
      }

      const key = JSON.stringify([
        group.parent === null
          ? null
          : row[group.parent],
        row[group.number],
      ]);

      check(
        !seen.has(key),
        "DUPLICATE_GOLD_CONFIGURATION_NUMBER",
      );

      seen.add(key);
    }
  }

  const settings =
    structuredClone(raw) as unknown as GoldStorageSettings;

  check(
    validateGoldStorageSettings(settings).valid,
    "GOLD_STRUCTURAL_VALIDATION_FAILED",
  );

  return settings;
}

function parseSnapshot(value: unknown): GoldSnapshot {

  const raw = object(value);
  const currentRevision = revision(raw.revision);

  if (raw.settings === null) {

    check(
      currentRevision === null,
      "INVALID_EMPTY_GOLD_CONFIGURATION",
    );

    return {
      settings: null,
      revision: null,
    };
  }

  check(
    currentRevision !== null,
    "INVALID_GOLD_CONFIGURATION_REVISION",
  );

  return {
    settings: validateConfiguration(raw.settings),
    revision: currentRevision,
  };
}

/**
 * Same hierarchy protection as the existing
 * Gold Storage Settings service.
 *
 * The server performs its own authoritative check
 * inside the save transaction.
 */
function checkCustody(
  settings: GoldStorageSettings,
  allocations: GoldCustodyAllocation[],
): void {

  const rooms = new Map(
    settings.rooms.map(item => [item.id, item]),
  );

  const lockers = new Map(
    settings.lockers.map(item => [item.id, item]),
  );

  const racks = new Map(
    settings.racks.map(item => [item.id, item]),
  );

  for (const allocation of allocations) {

    if (allocation.status !== "OCCUPIED") {
      continue;
    }

    const location = allocation.location;

    const room = rooms.get(location.roomId);
    const locker = lockers.get(location.lockerId);
    const rack = racks.get(location.rackId);

    check(
      room &&
      locker &&
      rack &&
      locker.roomId === room.id &&
      rack.lockerId === locker.id,
      "ACTIVE_GOLD_CUSTODY_BLOCKS_CHANGE",
    );

    check(
      rack.capacity >= location.bagNumber,
      "ACTIVE_GOLD_BAG_CAPACITY_CONFLICT",
    );
  }
}

async function boundedJson(
  response: Response,
  limit: number,
): Promise<unknown> {

  const contentType = (
    response.headers.get("content-type") ?? ""
  ).split(";")[0].trim().toLowerCase();

  check(
    contentType === "application/json",
    "INVALID_GOLD_RESPONSE_TYPE",
  );

  const declared =
    response.headers.get("content-length");

  if (declared !== null) {

    check(
      /^[0-9]+$/.test(declared) &&
      Number(declared) <= limit,
      "GOLD_RESPONSE_TOO_LARGE",
    );
  }

  check(
    response.body,
    "GOLD_RESPONSE_BODY_REQUIRED",
  );

  const reader = response.body.getReader();

  const decoder = new TextDecoder(
    "utf-8",
    { fatal: true },
  );

  let size = 0;
  let text = "";
  let complete = false;

  try {

    while (true) {

      const chunk = await reader.read();

      if (chunk.done) {
        complete = true;
        break;
      }

      size += chunk.value.byteLength;

      check(
        size <= limit,
        "GOLD_RESPONSE_TOO_LARGE",
      );

      text += decoder.decode(
        chunk.value,
        { stream: true },
      );
    }

    text += decoder.decode();

    return JSON.parse(text);

  } finally {

    if (!complete) {
      await reader.cancel().catch(() => {});
    }

    reader.releaseLock();
  }
}

function publicFailure<T>(
  error: unknown,
): StorageResult<T> {

  const code =
    error instanceof Error ? error.message : "";

  let message =
    "Gold Storage is unavailable. Reload Saved and try again.";

  if (code === "GOLD_REVISION_CONFLICT") {

    message =
      "Gold Storage has changed. Reload Saved before saving again.";

  } else if (
    code === "OWNER_WRITE_NOT_AUTHORIZED"
  ) {

    message =
      "Gold Storage changes are not authorized for this session.";

  } else if (
    code === "ACTIVE_GOLD_CUSTODY_BLOCKS_CHANGE" ||
    code === "ACTIVE_GOLD_BAG_CAPACITY_CONFLICT"
  ) {

    message =
      "This change conflicts with active Gold custody.";

  } else if (
    code === "GOLD_OPERATION_IN_PROGRESS"
  ) {

    message =
      "Another Gold Storage operation is in progress.";
  }

  return {
    success: false,
    error: message,
  };
}

export function createGoldSettingsPersistence(
  cloudBinding: string | undefined,
): GoldStorageSettingsPersistence & {
  readWorkspaceSnapshot(): Promise<StorageResult<{
    settings: GoldStorageSettings | null;
    revision: Revision;
    allocations: GoldCustodyAllocation[];
  }>>;
  dispose(): void;
} {

  check(
    typeof cloudBinding === "string" &&
    /^[a-f0-9]{64}$/i.test(cloudBinding),
    "GOLD_SESSION_BINDING_REQUIRED",
  );

  const platform = currentGoldPlatform();

  check(
    platform !== null,
    "GOLD_WEBSITE_TRANSPORT_REQUIRED",
  );

  const context = getBusinessContext();

  check(
    context &&
    context.dataContext === "REAL" &&
    context.ownerId &&
    context.businessId &&
    context.branchId,
    "GOLD_REAL_OWNER_CONTEXT_REQUIRED",
  );

  const expected = Object.freeze({
    ownerId: context.ownerId,
    businessId: context.businessId,
    branchId: context.branchId,
    binding: cloudBinding,
  });

  let disposed = false;
  let busy = false;
  let loaded = false;

  // Never persist this revision in LOCAL / USB.
  // It belongs to this loaded draft and session.
  let loadedRevision: Revision = null;

  let activeController: AbortController | null = null;

  function assertContext(): void {

    check(
      !disposed &&
      currentGoldPlatform() === platform,
      "STALE_GOLD_CONTEXT",
    );

    const current = getBusinessContext();

    check(
      current &&
      current.dataContext === "REAL" &&
      current.ownerId === expected.ownerId &&
      current.businessId === expected.businessId &&
      current.branchId === expected.branchId,
      "GOLD_CONTEXT_CHANGED",
    );
  }

  async function verifyScope(): Promise<void> {

    assertContext();

    await readVerifiedSettingsOwnerSession(expected);

    assertContext();
  }

  async function exclusive<T>(
    operation: () => Promise<StorageResult<T>>,
  ): Promise<StorageResult<T>> {

    if (busy) {
      return publicFailure<T>(
        Error("GOLD_OPERATION_IN_PROGRESS"),
      );
    }

    busy = true;

    try {

      assertContext();

      return await operation();

    } catch (error) {

      return publicFailure<T>(error);

    } finally {

      busy = false;
    }
  }

  async function request(
    section: "GOLD_STORAGE" | "GOLD_CUSTODY",
    method: "GET" | "PUT",
    payload?: {
      settings: GoldStorageSettings;
      revision: Revision;
    },
  ): Promise<unknown> {

    check(
      method === "GET"
        ? payload === undefined
        : section === "GOLD_STORAGE" &&
          payload !== undefined,
      "INVALID_GOLD_REQUEST",
    );

    const body =
      payload === undefined
        ? undefined
        : JSON.stringify(payload);

    if (body !== undefined) {

      check(
        new TextEncoder().encode(body).byteLength
          <= REQUEST_LIMIT,
        "GOLD_REQUEST_TOO_LARGE",
      );
    }

    await verifyScope();

    const path = section === "GOLD_STORAGE"
      ? "/owner/settings/gold-storage"
      : "/owner/settings/gold-custody";

    const controller = new AbortController();

    activeController = controller;

    const timer = window.setTimeout(
      () => controller.abort(),
      30000,
    );

    try {

      const response = platform === "NATIVE"
        ? await requestNativeSettings(
            section,
            method,
            payload === undefined
              ? undefined
              : JSON.parse(body as string),
            expected.binding,
          )
        : await fetch(path, {
        method,
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: controller.signal,
        headers: {
          Accept: "application/json",
          ...(body === undefined
            ? {}
            : {
                "Content-Type": "application/json",
              }),
        },
        ...(body === undefined ? {} : { body }),
      });

      assertContext();

      if (response.status === 409) {
        await response.body?.cancel().catch(() => {});
        throw Error("GOLD_REVISION_CONFLICT");
      }

      if (response.status === 403) {
        await response.body?.cancel().catch(() => {});
        throw Error("OWNER_WRITE_NOT_AUTHORIZED");
      }

      if (response.status !== 200) {
        await response.body?.cancel().catch(() => {});
        throw Error("GOLD_CLOUD_REQUEST_FAILED");
      }

      const envelope = object(
        await boundedJson(
          response,
          section === "GOLD_CUSTODY"
            ? CUSTODY_RESPONSE_LIMIT
            : SETTINGS_RESPONSE_LIMIT,
        ),
      );

      check(
        envelope.success === true &&
        envelope.section === section,
        "INVALID_GOLD_RESPONSE",
      );

      await verifyScope();

      return envelope.data;

    } finally {

      window.clearTimeout(timer);

      if (activeController === controller) {
        activeController = null;
      }
    }
  }

  async function readCustody():
    Promise<GoldCustodyAllocation[]> {

    return validateGoldCustody(
      await request("GOLD_CUSTODY", "GET"),
    );
  }

  const load: GoldStorageSettingsPersistence["load"] =
    () => exclusive<GoldStorageSettings | undefined>(
      async () => {

        loaded = false;
        loadedRevision = null;

        const snapshot = parseSnapshot(
          await request("GOLD_STORAGE", "GET"),
        );

        assertContext();

        loadedRevision = snapshot.revision;
        loaded = true;

        return {
          success: true,
          data: snapshot.settings ?? undefined,
        };
      },
    );

  const validateCustodyIntegrity:
    GoldStorageSettingsPersistence["validateCustodyIntegrity"] =
    settings => exclusive<void>(
      async () => {

        check(
          loaded,
          "GOLD_CONFIGURATION_LOAD_REQUIRED",
        );

        const draft = validateConfiguration(settings);

        const allocations = await readCustody();

        checkCustody(draft, allocations);

        assertContext();

        return {
          success: true,
        };
      },
    );

  const save: GoldStorageSettingsPersistence["save"] =
    (settings, updatedBy) =>
      exclusive<GoldStorageSettings>(
        async () => {

          check(
            loaded &&
            updatedBy === expected.ownerId,
            "GOLD_CONFIGURATION_LOAD_REQUIRED",
          );

          // Snapshot the exact draft and revision
          // before starting asynchronous work.
          const draft = validateConfiguration(settings);
          const previousRevision = loadedRevision;

          // The same draft cannot be saved again after
          // an uncertain outcome without reloading.
          loaded = false;
          loadedRevision = null;

          const expectedRevision =
            previousRevision === null
              ? 1n
              : BigInt(previousRevision) + 1n;

          check(
            expectedRevision <= MAX_REVISION,
            "GOLD_REVISION_LIMIT",
          );

          const allocations = await readCustody();

          checkCustody(draft, allocations);

          const snapshot = parseSnapshot(
            await request(
              "GOLD_STORAGE",
              "PUT",
              {
                revision: previousRevision,
                settings: draft,
              },
            ),
          );

          check(
            snapshot.settings !== null &&
            snapshot.revision ===
              expectedRevision.toString() &&
            snapshot.settings.updatedBy ===
              expected.ownerId,
            "GOLD_SAVE_CONFIRMATION_INVALID",
          );

          assertContext();

          loadedRevision = snapshot.revision;
          loaded = true;

          return {
            success: true,
            data: snapshot.settings,
          };
        },
      );

  function readWorkspaceSnapshot() {
    return exclusive<{
      settings: GoldStorageSettings | null;
      revision: Revision;
      allocations: GoldCustodyAllocation[];
    }>(async () => {
      const snapshot = parseSnapshot(
        await request("GOLD_STORAGE", "GET"),
      );

      const allocations = await readCustody();

      if (snapshot.settings === null) {
        check(
          !allocations.some(
            item => item.status === "OCCUPIED",
          ),
          "GOLD_CONFIGURATION_MISSING",
        );
      } else {
        checkCustody(snapshot.settings, allocations);
      }

      await verifyScope();

      return {
        success: true,
        data: {
          settings: snapshot.settings,
          revision: snapshot.revision,
          allocations,
        },
      };
    });
  }

  return Object.freeze({
    load,
    save,
    validateCustodyIntegrity,
    readWorkspaceSnapshot,

    dispose(): void {

      disposed = true;
      loaded = false;
      loadedRevision = null;

      activeController?.abort();
    },
  });
}