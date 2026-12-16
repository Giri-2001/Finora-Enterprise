"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.listSavedOwnerLogins = listSavedOwnerLogins;
exports.updateSavedOwnerLoginLabel = updateSavedOwnerLoginLabel;
exports.saveOwnerLogin = saveOwnerLogin;
exports.getSavedOwnerLogin = getSavedOwnerLogin;
exports.removeSavedOwnerLogin = removeSavedOwnerLogin;
const electron_1 = require("electron");
const node_crypto_1 = require("node:crypto");
const node_fs_1 = require("node:fs");
const node_path_1 = __importDefault(require("node:path"));
const MAX_ACCOUNTS = 100;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_FIELD_LENGTH = 256;
let mutationQueue = Promise.resolve();
function requireWindowsEncryption() {
    if (process.platform !== "win32") {
        throw new Error("PAISARULE_CLOUD_VAULT_WINDOWS_ONLY");
    }
    if (!electron_1.safeStorage.isEncryptionAvailable()) {
        throw new Error("PAISARULE_CLOUD_VAULT_ENCRYPTION_UNAVAILABLE");
    }
}
function vaultPath() {
    return node_path_1.default.join(electron_1.app.getPath("userData"), "PAISARULE-CLOUD", "secure-login", "cloud-owner-logins.v1.enc");
}
function validatedField(value, name) {
    if (typeof value !== "string" ||
        value.length === 0 ||
        value.length > MAX_FIELD_LENGTH ||
        !value.trim()) {
        throw new Error(`PAISARULE_CLOUD_VAULT_INVALID_${name}`);
    }
    return value.trim();
}
function accountId(branchId, ownerId, username) {
    const identity = JSON.stringify([
        branchId,
        ownerId,
        username,
    ]);
    return (0, node_crypto_1.createHash)("sha256")
        .update(identity, "utf8")
        .digest("hex");
}
function validateRecord(value) {
    if (typeof value !== "object" ||
        value === null ||
        Array.isArray(value)) {
        throw new Error("PAISARULE_CLOUD_VAULT_CORRUPTED");
    }
    const record = value;
    const branchId = validatedField(record.branchId, "BRANCH");
    const ownerId = validatedField(record.ownerId, "OWNER");
    const username = validatedField(record.username, "USERNAME");
    const branchLabel = validatedField(record.branchLabel, "LABEL");
    if (typeof record.password !== "string" ||
        record.password.length === 0 ||
        record.password.length > 4096 ||
        typeof record.savedAt !== "string" ||
        !Number.isFinite(Date.parse(record.savedAt)) ||
        record.id !== accountId(branchId, ownerId, username)) {
        throw new Error("PAISARULE_CLOUD_VAULT_CORRUPTED");
    }
    return {
        id: record.id,
        branchId,
        ownerId,
        username,
        branchLabel,
        password: record.password,
        savedAt: record.savedAt,
    };
}
async function readVault() {
    requireWindowsEncryption();
    let bytes;
    try {
        bytes = await node_fs_1.promises.readFile(vaultPath());
    }
    catch (error) {
        if (error.code === "ENOENT") {
            return { version: 1, records: [] };
        }
        throw new Error("PAISARULE_CLOUD_VAULT_READ_FAILED");
    }
    if (bytes.length === 0 ||
        bytes.length > MAX_FILE_BYTES) {
        throw new Error("PAISARULE_CLOUD_VAULT_CORRUPTED");
    }
    try {
        const outer = JSON.parse(bytes.toString("utf8"));
        if (outer.version !== 1 ||
            typeof outer.ciphertext !== "string") {
            throw new Error("Invalid vault envelope");
        }
        const ciphertext = Buffer.from(outer.ciphertext, "base64");
        const plaintext = electron_1.safeStorage.decryptString(ciphertext);
        const decoded = JSON.parse(plaintext);
        if (decoded.version !== 1 ||
            !Array.isArray(decoded.records) ||
            decoded.records.length > MAX_ACCOUNTS) {
            throw new Error("Invalid vault records");
        }
        const records = decoded.records.map(validateRecord);
        const identities = new Set(records.map((record) => record.id));
        if (identities.size !== records.length) {
            throw new Error("Duplicate vault account");
        }
        return { version: 1, records };
    }
    catch {
        // Never treat encrypted or corrupted data as an empty vault.
        throw new Error("PAISARULE_CLOUD_VAULT_DECRYPT_OR_FORMAT_FAILED");
    }
}
async function writeVault(data) {
    requireWindowsEncryption();
    const location = vaultPath();
    const directory = node_path_1.default.dirname(location);
    await node_fs_1.promises.mkdir(directory, {
        recursive: true,
        mode: 0o700,
    });
    const ciphertext = electron_1.safeStorage.encryptString(JSON.stringify(data));
    const envelope = {
        version: 1,
        ciphertext: ciphertext.toString("base64"),
    };
    const temporary = node_path_1.default.join(directory, `.owner-logins-${(0, node_crypto_1.randomUUID)()}.tmp`);
    try {
        await node_fs_1.promises.writeFile(temporary, JSON.stringify(envelope), { flag: "wx", mode: 0o600 });
        await node_fs_1.promises.rename(temporary, location);
    }
    finally {
        await node_fs_1.promises.rm(temporary, { force: true }).catch(() => undefined);
    }
}
function withMutation(action) {
    const result = mutationQueue.then(action);
    mutationQueue = result.then(() => undefined, () => undefined);
    return result;
}
async function listSavedOwnerLogins() {
    await mutationQueue;
    const data = await readVault();
    return data.records
        .map(({ password: _password, ...entry }) => entry)
        .sort((a, b) => a.branchLabel.localeCompare(b.branchLabel));
}
// PAISARULE_CLOUD_SECURE_LABEL_REFRESH
// Caller must authorize the exact Owner/Branch against server identity.
// This function cannot authenticate a caller by itself.
// Never update or expose stored passwords.
async function updateSavedOwnerLoginLabel(id, branchId, ownerId, username, businessName) {
    return withMutation(async () => {
        const exactBranchId = validatedField(branchId, "BRANCH");
        const exactOwnerId = validatedField(ownerId, "OWNER");
        const exactUsername = validatedField(username, "USERNAME");
        const exactBusinessName = validatedField(businessName, "LABEL");
        const expectedId = accountId(exactBranchId, exactOwnerId, exactUsername);
        if (id !== expectedId) {
            throw new Error("PAISARULE_CLOUD_VAULT_SCOPE_MISMATCH");
        }
        const data = await readVault();
        const index = data.records.findIndex((record) => record.id === expectedId);
        if (index < 0) {
            return null;
        }
        const existing = data.records[index];
        if (existing.branchId !== exactBranchId ||
            existing.ownerId !== exactOwnerId ||
            existing.username !== exactUsername) {
            throw new Error("PAISARULE_CLOUD_VAULT_SCOPE_MISMATCH");
        }
        if (existing.branchLabel !== exactBusinessName) {
            data.records[index] = {
                ...existing,
                branchLabel: exactBusinessName,
            };
            await writeVault(data);
        }
        const record = data.records[index];
        return {
            id: record.id,
            branchId: record.branchId,
            ownerId: record.ownerId,
            username: record.username,
            branchLabel: record.branchLabel,
            savedAt: record.savedAt,
        };
    });
}
async function saveOwnerLogin(input) {
    return withMutation(async () => {
        const branchId = validatedField(input.branchId, "BRANCH");
        const ownerId = validatedField(input.ownerId, "OWNER");
        const username = validatedField(input.username, "USERNAME");
        const branchLabel = validatedField(input.branchLabel, "LABEL");
        if (typeof input.password !== "string" ||
            input.password.length === 0 ||
            input.password.length > 4096) {
            throw new Error("PAISARULE_CLOUD_VAULT_INVALID_PASSWORD");
        }
        const id = accountId(branchId, ownerId, username);
        const data = await readVault();
        const record = {
            id,
            branchId,
            ownerId,
            username,
            branchLabel,
            password: input.password,
            savedAt: new Date().toISOString(),
        };
        const index = data.records.findIndex((entry) => entry.id === id);
        if (index >= 0) {
            data.records[index] = record;
        }
        else {
            if (data.records.length >= MAX_ACCOUNTS) {
                throw new Error("PAISARULE_CLOUD_VAULT_ACCOUNT_LIMIT");
            }
            data.records.push(record);
        }
        await writeVault(data);
        const { password: _password, ...metadata } = record;
        return metadata;
    });
}
async function getSavedOwnerLogin(id) {
    await mutationQueue;
    if (!/^[a-f0-9]{64}$/.test(id)) {
        throw new Error("PAISARULE_CLOUD_VAULT_INVALID_ID");
    }
    const data = await readVault();
    return data.records.find((entry) => entry.id === id) ?? null;
}
async function removeSavedOwnerLogin(id) {
    return withMutation(async () => {
        if (!/^[a-f0-9]{64}$/.test(id)) {
            throw new Error("PAISARULE_CLOUD_VAULT_INVALID_ID");
        }
        const data = await readVault();
        const remaining = data.records.filter((entry) => entry.id !== id);
        if (remaining.length === data.records.length) {
            return false;
        }
        await writeVault({
            version: 1,
            records: remaining,
        });
        return true;
    });
}
