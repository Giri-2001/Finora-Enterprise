"use strict";

function createRecoveryTransactionService({

    pool,

    assertDatabaseIdentity,

    repository

} = {}) {

    if (

        !pool ||

        typeof pool.connect !== "function"

    ) {

        throw Error("RECOVERY_DATABASE_POOL_REQUIRED");

    }

    if (

        typeof assertDatabaseIdentity !== "function"

    ) {

        throw Error("DATABASE_IDENTITY_GUARD_REQUIRED");

    }

    if (

        !repository ||

        typeof repository.consumeLimits !== "function"

    ) {

        throw Error("RECOVERY_REPOSITORY_REQUIRED");

    }

    // Internal trusted backend helper.
    // Never expose runTransaction to HTTP clients.
    //
    // The caller must not issue BEGIN, COMMIT
    // or ROLLBACK inside the supplied operation.

    async function runTransaction(operation) {

        if (typeof operation !== "function") {

            throw Error("TRANSACTION_OPERATION_REQUIRED");

        }

        const client = await pool.connect();

        let transactionOpen = false;

        let discardConnection = false;

        try {

            await client.query("BEGIN");

            transactionOpen = true;

            await client.query(

                "SET LOCAL search_path = pg_catalog, public"

            );

            await client.query(

                "SET LOCAL lock_timeout = '5s'"

            );

            await client.query(

                "SET LOCAL statement_timeout = '15s'"

            );

            await client.query(

                "SET LOCAL idle_in_transaction_session_timeout = '30s'"

            );

            // Mandatory environment-specific guard.
            // Throw or return false if identity is invalid.

            const identityResult =
                await assertDatabaseIdentity(client);

            if (identityResult !== true) {

                throw Error("RECOVERY_DATABASE_IDENTITY_FAILED");

            }

            // Business rejection is a normal result.
            // INVALID, INCORRECT, LOCKED, COOLDOWN,
            // or false must not trigger rollback.

            const result = await operation(client);

            let commitResult;

            try {

                commitResult =
                    await client.query("COMMIT");

            } catch {

                // A network error may leave commit
                // outcome uncertain. Never retry
                // automatically or disclose tokens.

                discardConnection = true;

                throw Error("RECOVERY_COMMIT_NOT_CONFIRMED");

            }

            transactionOpen = false;

            // PostgreSQL may report ROLLBACK instead
            // of COMMIT for an aborted transaction.

            if (

                !commitResult ||

                commitResult.command !== "COMMIT"

            ) {

                discardConnection = true;

                throw Error("RECOVERY_COMMIT_NOT_CONFIRMED");

            }

            // Return results only after commit.

            return result;

        } catch (error) {

            if (transactionOpen) {

                try {

                    await client.query("ROLLBACK");

                    transactionOpen = false;

                } catch {

                    discardConnection = true;

                }

            } else {

                discardConnection = true;

            }

            // Preserve only sanitized error categories.

            if (

                error &&

                error.message ===
                    "RECOVERY_COMMIT_NOT_CONFIRMED"

            ) {

                throw Error("RECOVERY_COMMIT_NOT_CONFIRMED");

            }

            if (

                error &&

                error.message ===
                    "RECOVERY_DATABASE_IDENTITY_FAILED"

            ) {

                throw Error("RECOVERY_DATABASE_IDENTITY_FAILED");

            }

            throw Error("RECOVERY_TRANSACTION_FAILED");

        } finally {

            client.release(discardConnection);

        }

    }

    // Always consume rate limits in a separate
    // committed transaction before sensitive work.
    //
    // Later OTP, identity or delivery failures
    // cannot rollback these committed counters.

    async function consumeRateLimit(input) {

        const allowed = await runTransaction(

            async client => {

                return repository.consumeLimits(

                    client,

                    input

                );

            }

        );

        return allowed === true;

    }

    return Object.freeze({

        runTransaction,

        consumeRateLimit

    });

}

module.exports = Object.freeze({

    createRecoveryTransactionService

});