"use strict";

// Native Main Process only.
// Persisted records are never an authentication authority.
// Server verification is mandatory before session restoration.

const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const TOKEN = /^[a-f0-9]{64}$/;

const pages = new Set([
  "reception",
  "customerDepartment",
  "loans",
  "collections",
  "accounts",
  "reports",
  "settings"
]);

function text(value, max = 256) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= max
  );
}

function canonicalTime(value) {
  return (
    typeof value === "string" &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value
  );
}

function normalize(record) {
  if (
    !record ||
    record.role !== "OWNER" ||
    typeof record.sessionToken !== "string" ||
    !TOKEN.test(record.sessionToken) ||
    !text(record.sessionId) ||
    !text(record.ownerId) ||
    !text(record.businessId) ||
    !text(record.branchId) ||
    !text(record.username) ||
    !canonicalTime(record.loginAt)
  ) {
    throw Error("INVALID_RESUME_RECORD");
  }

  const page = pages.has(record.navigation?.page)
    ? record.navigation.page
    : "reception";

  return {
    version: 1,
    role: "OWNER",
    sessionToken: record.sessionToken,
    sessionId: record.sessionId,
    ownerId: record.ownerId,
    businessId: record.businessId,
    branchId: record.branchId,
    username: record.username,
    loginAt: record.loginAt,
    navigation: {
      page,
      collectionStudioOpen:
        page === "collections" &&
        record.navigation?.collectionStudioOpen === true
    }
  };
}

function createWindowsOwnerResumeStore({
  userData,
  safeStorage
}) {
  if (
    typeof userData !== "string" ||
    !path.isAbsolute(userData) ||
    !safeStorage
  ) {
    throw Error("INVALID_RESUME_STORE_CONFIGURATION");
  }

  const directory = path.join(
    userData,
    "PAISARULE-CLOUD",
    "secure-session"
  );

  const file = path.join(
    directory,
    "owner-session.v1.enc"
  );

  function assertEncryption() {
    if (!safeStorage.isEncryptionAvailable()) {
      throw Error("SESSION_ENCRYPTION_UNAVAILABLE");
    }
  }

  function hasRecord() {
    return fs.existsSync(file);
  }

  function save(record) {
    assertEncryption();

    const normalized = normalize(record);

    const encrypted = safeStorage.encryptString(
      JSON.stringify(normalized)
    );

    if (
      !Buffer.isBuffer(encrypted) ||
      encrypted.length === 0 ||
      encrypted.length > 65536
    ) {
      throw Error("INVALID_ENCRYPTED_SESSION");
    }

    fs.mkdirSync(directory, {
      recursive: true
    });

    const temporary = path.join(
      directory,
      ".resume-" + randomUUID() + ".tmp"
    );

    try {
      fs.writeFileSync(
        temporary,
        encrypted,
        {
          flag: "wx",
          mode: 0o600
        }
      );

      fs.renameSync(temporary, file);
    } finally {
      if (fs.existsSync(temporary)) {
        fs.unlinkSync(temporary);
      }
    }
  }

  function load() {
    if (!hasRecord()) {
      return null;
    }

    assertEncryption();

    const info = fs.lstatSync(file);

    if (
      !info.isFile() ||
      info.isSymbolicLink() ||
      info.size < 1 ||
      info.size > 65536
    ) {
      throw Error("INVALID_SESSION_STORE_FILE");
    }

    const decoded = JSON.parse(
      safeStorage.decryptString(
        fs.readFileSync(file)
      )
    );

    if (decoded.version !== 1) {
      throw Error("INVALID_SESSION_STORE_VERSION");
    }

    return Object.freeze(
      normalize(decoded)
    );
  }

  function clear() {
    if (hasRecord()) {
      fs.unlinkSync(file);
    }
  }

  return Object.freeze({
    save,
    load,
    clear,
    hasRecord
  });
}

module.exports = Object.freeze({
  createWindowsOwnerResumeStore
});