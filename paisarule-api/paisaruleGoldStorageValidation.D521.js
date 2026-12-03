"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateGoldStorageSettings = validateGoldStorageSettings;
exports.validateActiveCustodyAgainstSettings = validateActiveCustodyAgainstSettings;
function normalizeString(value) {
    return String(value ?? "").trim();
}
function validateActiveCustodyAgainstSettings(settings, allocations) {
    const roomsById = new Map(settings.rooms.map((room) => [normalizeString(room.id), room]));
    const lockersById = new Map(settings.lockers.map((locker) => [normalizeString(locker.id), locker]));
    const racksById = new Map(settings.racks.map((rack) => [normalizeString(rack.id), rack]));
    const activeAllocations = allocations.filter((allocation) => allocation.status === "OCCUPIED");
    for (const allocation of activeAllocations) {
        const roomId = normalizeString(allocation.location.roomId);
        const lockerId = normalizeString(allocation.location.lockerId);
        const rackId = normalizeString(allocation.location.rackId);
        const loanNumber = normalizeString(allocation.loanNumber) ||
            normalizeString(allocation.loanId);
        /* --------------------------------------------------------
           ROOM MUST STILL EXIST
        -------------------------------------------------------- */
        if (!roomId || !roomsById.has(roomId)) {
            return `Cannot remove Gold Locker Room while active custody exists for Loan ${loanNumber}. Release or relocate the Gold bag first.`;
        }
        /* --------------------------------------------------------
           LOCKER MUST STILL EXIST IN SAME ROOM
        -------------------------------------------------------- */
        const locker = lockersById.get(lockerId);
        if (!locker || normalizeString(locker.roomId) !== roomId) {
            return `Cannot remove or move Gold Locker while active custody exists for Loan ${loanNumber}. Release or relocate the Gold bag first.`;
        }
        /* --------------------------------------------------------
           RACK MUST STILL EXIST IN SAME LOCKER
        -------------------------------------------------------- */
        const rack = racksById.get(rackId);
        if (!rack || normalizeString(rack.lockerId) !== lockerId) {
            return `Cannot remove or move Gold Rack while active custody exists for Loan ${loanNumber}. Release or relocate the Gold bag first.`;
        }
    }
    return undefined;
}
function validateGoldStorageSettings(settings) {
    const errors = [];
    /* ==========================================================
       UNIQUE ROOM IDS
    ========================================================== */
    const roomIds = new Set();
    for (const room of settings.rooms) {
        const roomId = normalizeString(room.id);
        if (!roomId) {
            errors.push({
                field: "rooms.id",
                message: "Every Gold Locker Room requires a valid ID.",
            });
            continue;
        }
        if (roomIds.has(roomId)) {
            errors.push({
                field: `rooms.${roomId}`,
                message: "Gold Locker Room IDs must be unique.",
            });
        }
        roomIds.add(roomId);
    }
    /* ==========================================================
       UNIQUE LOCKER IDS + ROOM RELATIONSHIP
    ========================================================== */
    const lockerIds = new Set();
    for (const locker of settings.lockers) {
        const lockerId = normalizeString(locker.id);
        const roomId = normalizeString(locker.roomId);
        if (!lockerId) {
            errors.push({
                field: "lockers.id",
                message: "Every Gold Locker requires a valid ID.",
            });
            continue;
        }
        if (lockerIds.has(lockerId)) {
            errors.push({
                field: `lockers.${lockerId}`,
                message: "Gold Locker IDs must be unique.",
            });
        }
        lockerIds.add(lockerId);
        if (!roomId || !roomIds.has(roomId)) {
            errors.push({
                field: `lockers.${lockerId}.roomId`,
                message: "Every Gold Locker must belong to a configured Locker Room.",
            });
        }
        if (!Number.isFinite(locker.defaultRackCapacity) ||
            locker.defaultRackCapacity <= 0) {
            errors.push({
                field: `lockers.${lockerId}.defaultRackCapacity`,
                message: "Default Rack capacity must be greater than zero.",
            });
        }
    }
    /* ==========================================================
       UNIQUE RACK IDS + LOCKER RELATIONSHIP + CAPACITY
    ========================================================== */
    const rackIds = new Set();
    for (const rack of settings.racks) {
        const rackId = normalizeString(rack.id);
        const lockerId = normalizeString(rack.lockerId);
        if (!rackId) {
            errors.push({
                field: "racks.id",
                message: "Every Gold Rack requires a valid ID.",
            });
            continue;
        }
        if (rackIds.has(rackId)) {
            errors.push({
                field: `racks.${rackId}`,
                message: "Gold Rack IDs must be unique.",
            });
        }
        rackIds.add(rackId);
        if (!lockerId || !lockerIds.has(lockerId)) {
            errors.push({
                field: `racks.${rackId}.lockerId`,
                message: "Every Gold Rack must belong to a configured Locker.",
            });
        }
        if (!Number.isFinite(rack.capacity) || rack.capacity <= 0) {
            errors.push({
                field: `racks.${rackId}.capacity`,
                message: "Gold Rack capacity must be greater than zero.",
            });
        }
    }
    return {
        valid: errors.length === 0,
        errors,
    };
}


/*
 * Cloud transport boundary.
 *
 * Original business validation remains unchanged.
 * Server receives untrusted JSON rather than typed UI data.
 */

function isObject(value) {
  return value !== null &&
    typeof value === "object" &&
    !Array.isArray(value);
}

function requireObject(value,field) {
  if (!isObject(value)) {
    throw Error("INVALID_GOLD_OBJECT:"+field);
  }
}

function requireString(value,field) {
  if (typeof value !== "string") {
    throw Error("INVALID_GOLD_STRING:"+field);
  }
}

function requireNumber(value,field) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value)
  ) {
    throw Error("INVALID_GOLD_NUMBER:"+field);
  }
}

function requireStatus(value) {
  if (![
    "ACTIVE",
    "INACTIVE",
    "MAINTENANCE"
  ].includes(value)) {
    throw Error("INVALID_GOLD_STORAGE_STATUS");
  }
}

function validateCloudGoldSettings(
  settings,
  allocations
) {

  requireObject(settings,"settings");

  for (const name of [
    "rooms","lockers","racks"
  ]) {
    if (!Array.isArray(settings[name])) {
      throw Error("INVALID_GOLD_ARRAY:"+name);
    }
  }

  for (const room of settings.rooms) {

    requireObject(room,"room");

    requireString(room.id,"room.id");

    requireString(
      room.roomName,"room.roomName"
    );

    requireNumber(
      room.roomNumber,"room.roomNumber"
    );

    requireNumber(
      room.lockerCount,"room.lockerCount"
    );

    requireString(room.createdAt,"room.createdAt");

    requireString(room.updatedAt,"room.updatedAt");

    requireStatus(room.status);
  }

  for (const locker of settings.lockers) {

    requireObject(locker,"locker");

    requireString(locker.id,"locker.id");

    requireString(
      locker.roomId,"locker.roomId"
    );

    requireString(
      locker.lockerName,"locker.lockerName"
    );

    requireNumber(
      locker.lockerNumber,"locker.lockerNumber"
    );

    requireNumber(
      locker.rackCount,"locker.rackCount"
    );

    requireNumber(
      locker.defaultRackCapacity,
      "locker.defaultRackCapacity"
    );

    requireString(
      locker.createdAt,"locker.createdAt"
    );

    requireString(
      locker.updatedAt,"locker.updatedAt"
    );

    requireStatus(locker.status);
  }

  for (const rack of settings.racks) {

    requireObject(rack,"rack");

    requireString(rack.id,"rack.id");

    requireString(
      rack.lockerId,"rack.lockerId"
    );

    requireString(
      rack.rackName,"rack.rackName"
    );

    requireNumber(
      rack.rackNumber,"rack.rackNumber"
    );

    requireNumber(
      rack.capacity,"rack.capacity"
    );

    requireString(rack.createdAt,"rack.createdAt");

    requireString(rack.updatedAt,"rack.updatedAt");

    requireStatus(rack.status);
  }

  if (!Array.isArray(allocations)) {
    throw Error("VERIFIED_CUSTODY_REQUIRED");
  }

  for (const allocation of allocations) {

    requireObject(allocation,"allocation");

    if (![
      "OCCUPIED","RELEASED","RELOCATED"
    ].includes(allocation.status)) {
      throw Error("INVALID_CUSTODY_STATUS");
    }

    if (allocation.status === "OCCUPIED") {

      requireObject(
        allocation.location,
        "allocation.location"
      );

      for (const key of [
        "roomId","lockerId","rackId"
      ]) {
        requireString(
          allocation.location[key],
          "allocation.location."+key
        );
      }
    }
  }

  const structural =
    validateGoldStorageSettings(settings);

  if (!structural.valid) {
    return {
      valid:false,
      errors:structural.errors
    };
  }

  const custodyError =
    validateActiveCustodyAgainstSettings(
      settings,
      allocations
    );

  if (custodyError) {
    return {
      valid:false,
      errors:[
        {
          field:"custody",
          message:custodyError
        }
      ]
    };
  }

  return {
    valid:true,
    errors:[]
  };
}

exports.validateCloudGoldSettings =
  validateCloudGoldSettings;
