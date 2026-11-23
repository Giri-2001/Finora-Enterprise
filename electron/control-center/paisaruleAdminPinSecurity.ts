import { app, safeStorage } from "electron";
import {
  randomBytes,
  scryptSync,
  timingSafeEqual
} from "node:crypto";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync
} from "node:fs";
import { join } from "node:path";

// PAISARULE_R91_ADMIN_PIN_SECURITY
// Dedicated PAISARULE development Control Center security.
// No FINORA legacy authentication imports.

type StoredPin = {
  version: 1;
  salt: string;
  hash: string;
  failures: number;
  lockedUntil: number;
};

const PIN_PATTERN = /^[0-9]{10}$/;
const MAX_FAILURES = 5;
const LOCK_TIME_MS = 15 * 60 * 1000;
const SESSION_TIME_MS = 30 * 60 * 1000;

let authorizedUntil = 0;

function requireSafeEnvironment(): void {
  if (
    app.isPackaged ||
    process.platform !== "win32" ||
    Boolean(process.env.RAILWAY_PROJECT_ID) ||
    process.env.PAISARULE_DEV_CONTROL_DIRECT_ENTRY !== "1" ||
    app.getName() !== "PAISARULE Developer Control Center"
  ) {
    throw new Error("PAISARULE_ADMIN_DEV_MODE_REQUIRED");
  }

  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("WINDOWS_SECURE_STORAGE_UNAVAILABLE");
  }
}

function recordPath(): string {
  requireSafeEnvironment();
  return join(app.getPath("userData"), "paisarule-admin-pin.v1");
}

function calculateHash(pin: string, salt: Buffer): Buffer {
  return scryptSync(pin, salt, 32, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024
  });
}

function persistRecord(record: StoredPin): void {
  const destination = recordPath();
  const temporary = destination + "." +
    randomBytes(8).toString("hex") + ".tmp";

  const encrypted = safeStorage.encryptString(
    JSON.stringify(record)
  );

  try {
    writeFileSync(temporary, encrypted, { flag: "wx", mode: 0o600 });
    renameSync(temporary, destination);
  } finally {
    if (existsSync(temporary)) {
      unlinkSync(temporary);
    }
  }
}

function loadRecord(): StoredPin {
  const path = recordPath();

  if (!existsSync(path)) {
    throw new Error("PAISARULE_PIN_NOT_INITIALIZED");
  }

  const encrypted = readFileSync(path);
  const parsed: unknown = JSON.parse(
    safeStorage.decryptString(encrypted)
  );

  if (!parsed || typeof parsed !== "object") {
    throw new Error("INVALID_PIN_RECORD");
  }

  const record = parsed as Partial<StoredPin>;

  if (
    record.version !== 1 ||
    typeof record.salt !== "string" ||
    typeof record.hash !== "string" ||
    typeof record.failures !== "number" ||
    typeof record.lockedUntil !== "number" ||
    !/^[0-9a-f]{32}$/.test(record.salt) ||
    !/^[0-9a-f]{64}$/.test(record.hash)
  ) {
    throw new Error("INVALID_PIN_RECORD");
  }

  return record as StoredPin;
}

export function isPaisarulePinInitialized(): boolean {
  return existsSync(recordPath());
}

// Enrollment must be invoked only from a separately authorized,
// explicit one-time local setup flow. Never expose this function
// as an unauthenticated renderer IPC handler.
export function initializePaisaruleAdminPin(pin: string): void {
  requireSafeEnvironment();

  if (!PIN_PATTERN.test(pin)) {
    throw new Error("ADMIN_PIN_MUST_HAVE_10_DIGITS");
  }

  if (isPaisarulePinInitialized()) {
    throw new Error("ADMIN_PIN_ALREADY_INITIALIZED");
  }

  const salt = randomBytes(16);
  const hash = calculateHash(pin, salt);

  persistRecord({
    version: 1,
    salt: salt.toString("hex"),
    hash: hash.toString("hex"),
    failures: 0,
    lockedUntil: 0
  });

  authorizedUntil = 0;
}

export function verifyPaisaruleAdminPin(pin: string): boolean {
  requireSafeEnvironment();
  authorizedUntil = 0;

  const record = loadRecord();
  const now = Date.now();

  if (record.lockedUntil > now) {
    return false;
  }

  if (record.lockedUntil !== 0 &&
      record.lockedUntil <= now) {
    record.failures = 0;
    record.lockedUntil = 0;
  }

  const candidate = PIN_PATTERN.test(pin)
    ? calculateHash(pin, Buffer.from(record.salt, "hex"))
    : Buffer.alloc(32);

  const expected = Buffer.from(record.hash, "hex");
  const valid = timingSafeEqual(candidate, expected) &&
    PIN_PATTERN.test(pin);

  if (!valid) {
    record.failures += 1;

    if (record.failures >= MAX_FAILURES) {
      record.lockedUntil = now + LOCK_TIME_MS;
    }

    persistRecord(record);
    return false;
  }

  record.failures = 0;
  record.lockedUntil = 0;
  persistRecord(record);

  authorizedUntil = now + SESSION_TIME_MS;
  return true;
}

export function isPaisaruleAdminAuthorized(): boolean {
  requireSafeEnvironment();

  if (!isPaisarulePinInitialized()) {
    return false;
  }

  return authorizedUntil > Date.now();
}

export function disconnectPaisaruleAdmin(): void {
  authorizedUntil = 0;
}