/**
 * PAISARULE TASK4 T4R19-E
 *
 * Verified Gold Storage read response projection.
 * No local fallback, fabricated storage or financial writes.
 */

import type {
  GoldStorageSettings,
  GoldCustodyAllocation,
} from "../../types/gold-loan/goldStorage.types";

import {
  buildGoldStorageRoomViews,
} from "./goldStorageService";

function object(
  input: unknown
): Record<string, unknown> {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    throw Error("INVALID_GOLD_STORAGE_RESPONSE");
  }

  return input as Record<string, unknown>;
}

function id(value: unknown): string {
  if (
    typeof value !== "string" ||
    !value.trim()
  ) {
    throw Error("INVALID_GOLD_STORAGE_ID");
  }

  return value;
}

function integer(
  value: unknown,
  minimum: number
): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < minimum
  ) {
    throw Error("INVALID_GOLD_STORAGE_CAPACITY");
  }

  return value;
}

function status(value: unknown): void {
  if (
    value !== "ACTIVE" &&
    value !== "INACTIVE" &&
    value !== "MAINTENANCE"
  ) {
    throw Error("INVALID_GOLD_STORAGE_STATUS");
  }
}

function records(
  value: unknown
): Record<string, unknown>[] {
  if (!Array.isArray(value)) {
    throw Error("INVALID_GOLD_STORAGE_ARRAY");
  }

  return value.map(object);
}

function index(
  values: Record<string, unknown>[]
) {
  const result =
    new Map<string, Record<string, unknown>>();

  for (const value of values) {
    const key = id(value.id);

    if (result.has(key)) {
      throw Error("DUPLICATE_GOLD_STORAGE_ID");
    }

    result.set(key, value);
  }

  return result;
}

export function projectGoldCloudStorageReads(
  settingsResponse: unknown,
  custodyResponse: unknown
) {
  const settingsBody = object(settingsResponse);
  const custodyBody = object(custodyResponse);

  if (
    settingsBody.success !== true ||
    settingsBody.section !== "GOLD_STORAGE" ||
    custodyBody.success !== true ||
    custodyBody.section !== "GOLD_CUSTODY"
  ) {
    throw Error("GOLD_STORAGE_READ_UNCONFIRMED");
  }

  const configuration = object(settingsBody.data);
  const allocations = records(custodyBody.data);

  if (configuration.settings === null) {
    if (
      configuration.revision !== null ||
      allocations.some(
        item => item.status === "OCCUPIED"
      )
    ) {
      throw Error("GOLD_CONFIGURATION_MISSING");
    }

    return {
      rooms: [],
      revision: null,
      configured: false,
    };
  }

  if (
    typeof configuration.revision !== "string" ||
    !/^[1-9][0-9]{0,18}$/.test(
      configuration.revision
    )
  ) {
    throw Error("INVALID_GOLD_SETTINGS_REVISION");
  }

  const settings = object(configuration.settings);

  const rooms = index(records(settings.rooms));
  const lockers = index(records(settings.lockers));
  const racks = index(records(settings.racks));

  for (const room of rooms.values()) {
    status(room.status);
    id(room.roomName);
    integer(room.roomNumber, 1);
    integer(room.lockerCount, 0);
  }

  for (const locker of lockers.values()) {
    status(locker.status);
    id(locker.lockerName);
    integer(locker.lockerNumber, 1);
    integer(locker.rackCount, 0);
    integer(locker.defaultRackCapacity, 1);

    if (!rooms.has(id(locker.roomId))) {
      throw Error("INVALID_GOLD_ROOM_RELATIONSHIP");
    }
  }

  for (const rack of racks.values()) {
    status(rack.status);
    id(rack.rackName);
    integer(rack.rackNumber, 1);
    integer(rack.capacity, 1);

    if (!lockers.has(id(rack.lockerId))) {
      throw Error("INVALID_GOLD_LOCKER_RELATIONSHIP");
    }
  }

  const allocationIds = new Set<string>();
  const occupiedBags = new Set<string>();
  const occupiedLoans = new Set<string>();

  for (const allocation of allocations) {
    const allocationId = id(allocation.id);

    if (allocationIds.has(allocationId)) {
      throw Error("DUPLICATE_GOLD_CUSTODY");
    }

    allocationIds.add(allocationId);

    if (
      allocation.status !== "OCCUPIED" &&
      allocation.status !== "RELEASED" &&
      allocation.status !== "RELOCATED"
    ) {
      throw Error("INVALID_GOLD_CUSTODY_STATUS");
    }

    if (allocation.status !== "OCCUPIED") {
      continue;
    }

    const location = object(allocation.location);
    const locationCode = object(allocation.locationCode);

    const roomId = id(location.roomId);
    const lockerId = id(location.lockerId);
    const rackId = id(location.rackId);

    const room = rooms.get(roomId);
    const locker = lockers.get(lockerId);
    const rack = racks.get(rackId);

    if (
      !room ||
      !locker ||
      !rack ||
      locker.roomId !== roomId ||
      rack.lockerId !== lockerId
    ) {
      throw Error("INVALID_GOLD_CUSTODY_HIERARCHY");
    }

    const bagNumber = integer(location.bagNumber, 1);

    if (bagNumber > integer(rack.capacity, 1)) {
      throw Error("GOLD_BAG_OUTSIDE_CAPACITY");
    }

    id(location.bagId);
    id(locationCode.bagCode);

    const loanId = id(allocation.loanId);
    id(allocation.loanNumber);
    id(allocation.customerId);

    const bagKey = JSON.stringify([
      rackId,
      bagNumber,
    ]);

    if (occupiedBags.has(bagKey)) {
      throw Error("DUPLICATE_OCCUPIED_GOLD_BAG");
    }

    if (occupiedLoans.has(loanId)) {
      throw Error("DUPLICATE_ACTIVE_GOLD_LOAN_CUSTODY");
    }

    occupiedBags.add(bagKey);
    occupiedLoans.add(loanId);
  }

  return {
    rooms: buildGoldStorageRoomViews(
      settings as unknown as GoldStorageSettings,
      allocations as unknown as GoldCustodyAllocation[]
    ),
    revision: configuration.revision,
    configured: true,
  };
}