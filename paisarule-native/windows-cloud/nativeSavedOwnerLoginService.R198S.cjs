"use strict";

// PAISARULE R198S
// Main-process-only service.
// Do not expose the vault directly to renderer.

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const ID = /^[a-f0-9]{64}$/;

const USERNAME = /^[a-z0-9._]{3,64}$/;

function failure(status) {
    return Object.freeze({
        success:false,
        status
    });
}

function validPassword(value) {
    return typeof value === "string" &&
        value.length >= 12 &&
        value.length <= 128 &&
        Buffer.byteLength(value,"utf8") <= 256 &&
        !/[\u0000-\u001f\u007f]/.test(value);
}

function validText(value) {
    return typeof value === "string" &&
        value.length > 0 &&
        value.length <= 256 &&
        value === value.trim() &&
        !/[\u0000-\u001f\u007f]/.test(value);
}

function validSession(value,username) {
    return value?.success === true &&
        [
            "OWNER_LOGGED_IN",
            "OWNER_SESSION_VALID"
        ].includes(value.status) &&
        value.role === "OWNER" &&
        UUID.test(value.ownerId || "") &&
        UUID.test(value.businessId || "") &&
        UUID.test(value.branchId || "") &&
        ID.test(value.binding || "") &&
        value.username === username &&
        USERNAME.test(username || "") &&
        validText(value.businessName) &&
        validText(value.branchName) &&
        Number.isFinite(Date.parse(value.expiresAt)) &&
        Date.parse(value.expiresAt) > Date.now();
}

function metadata(value) {

    if (
        !value ||
        !ID.test(value.id || "") ||
        !UUID.test(value.ownerId || "") ||
        !UUID.test(value.branchId || "") ||
        !USERNAME.test(value.username || "") ||
        !validText(value.branchLabel) ||
        !Number.isFinite(Date.parse(value.savedAt))
    ) {
        throw Error("SAVED_ACCOUNT_INVALID");
    }

    return Object.freeze({
        id:value.id,
        ownerId:value.ownerId,
        branchId:value.branchId,
        username:value.username,
        branchLabel:value.branchLabel,
        savedAt:value.savedAt
    });
}

function createSavedLoginService({vault} = {}) {

    for (const name of [
        "listSavedOwnerLogins",
        "saveOwnerLogin",
        "getSavedOwnerLogin",
        "removeSavedOwnerLogin"
    ]) {
        if (typeof vault?.[name] !== "function") {
            throw Error("SECURE_VAULT_REQUIRED");
        }
    }

    // These functions must be called only by trusted Main IPC.
    // The Main authentication operation supplies verifiedSession.
    // Renderer must never supply the verified session object.

    async function rememberAfterVerifiedLogin({
        consent,
        username,
        password,
        verifiedSession
    } = {}) {

        if (consent !== true) {
            return failure("SAVE_NOT_REQUESTED");
        }

        if (
            !validPassword(password) ||
            !validSession(verifiedSession,username)
        ) {
            return failure("SAVE_NOT_AUTHORIZED");
        }

        try {

            const saved = await vault.saveOwnerLogin({
                ownerId:verifiedSession.ownerId,
                branchId:verifiedSession.branchId,
                username,
                branchLabel:verifiedSession.businessName,
                password
            });

            return Object.freeze({
                success:true,
                status:"SAVED_ACCOUNT_UPDATED",
                account:metadata(saved)
            });

        } catch {

            return failure("SAVED_ACCOUNTS_UNAVAILABLE");
        }
    }

    async function list() {

        try {

            const records =
                await vault.listSavedOwnerLogins();

            if (
                !Array.isArray(records) ||
                records.length > 100
            ) {
                throw Error("INVALID_VAULT");
            }

            return Object.freeze({
                success:true,
                status:"SAVED_ACCOUNTS_READY",
                accounts:Object.freeze(
                    records.map(metadata)
                )
            });

        } catch {

            return failure("SAVED_ACCOUNTS_UNAVAILABLE");
        }
    }

    // Privileged Main-only lookup.
    // Never return this result across IPC.
    // Use it only as input to existing client.login().

    async function credentialsForMain(id) {

        if (
            typeof id !== "string" ||
            !ID.test(id)
        ) {
            return null;
        }

        const record =
            await vault.getSavedOwnerLogin(id);

        if (!record) return null;

        const identity = metadata(record);

        if (
            identity.id !== id ||
            !validPassword(record.password)
        ) {
            return null;
        }

        return Object.freeze({
            identity,
            username:identity.username,
            password:record.password
        });
    }

    // Compare the server-verified login result with the
    // selected saved account before granting Reception access.

    function matchesVerifiedAccount(identity,session) {

        return !!identity &&
            validSession(session,identity.username) &&
            session.ownerId === identity.ownerId &&
            session.branchId === identity.branchId;
    }

    async function remove(id) {

        if (
            typeof id !== "string" ||
            !ID.test(id)
        ) {
            return failure("INVALID_SAVED_ACCOUNT");
        }

        try {

            const removed =
                await vault.removeSavedOwnerLogin(id);

            return removed === true
                ? Object.freeze({
                    success:true,
                    status:"SAVED_ACCOUNT_REMOVED"
                })
                : failure("SAVED_ACCOUNT_NOT_FOUND");

        } catch {

            return failure("SAVED_ACCOUNTS_UNAVAILABLE");
        }
    }

    return Object.freeze({
        rememberAfterVerifiedLogin,
        list,
        credentialsForMain,
        matchesVerifiedAccount,
        remove
    });
}

module.exports = Object.freeze({
    createSavedLoginService
});