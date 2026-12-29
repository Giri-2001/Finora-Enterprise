"use strict";

const path = require("node:path");

const {
    createDispatcherDatabase
} = require("./paisaruleNotificationDispatcherDatabase.T7.cjs");

const {
    createDispatchWorker
} = require("./paisaruleNotificationDispatchWorker.T7.cjs");

const {
    createTemplates
} = require("./paisaruleNotificationTemplates.T7.cjs");

const {
    createCustomerBrandedResendTransport
} = require("./paisaruleNotificationBrandedResend.T7.cjs");

const LOGIN = "paisarule_notification_dispatcher_login";

const URL_ENV =
    "PAISARULE_NOTIFICATION_DISPATCH_DATABASE_URL";

const RELEASE_FLAG =
    "PAISARULE_NOTIFICATION_DISPATCH_RELEASE_APPROVED";

const ENABLE_FLAG =
    "PAISARULE_NOTIFICATION_DISPATCH_ENABLED";

const INTERVAL_MS = 5000;

const DEPLOYMENT = Object.freeze({
    RAILWAY_PROJECT_ID:
        "f8882895-93dd-41c1-abda-e3a72b66ec75",
    RAILWAY_ENVIRONMENT_ID:
        "f321e654-92cc-437a-9781-241e4a994b45",
    RAILWAY_SERVICE_ID:
        "02f67f89-0d21-42aa-a24f-c54495ba32b2"
});

function deploymentApproved(env) {
    return Boolean(
        env &&
        Object.entries(DEPLOYMENT).every(
            ([key,value]) => env[key] === value
        ) &&
        env.PAISARULE_NOTIFICATION_RELEASE_APPROVED === "1" &&
        env[RELEASE_FLAG] === "1" &&
        env[ENABLE_FLAG] === "1"
    );
}

function dedicatedConnectionString(env) {
    const value = env[URL_ENV];

    if (
        typeof value !== "string" ||
        !value ||
        value.trim() !== value ||
        value === env.DATABASE_URL ||
        value === env.PAISARULE_NOTIFICATION_REMINDER_DATABASE_URL
    ) {
        throw Error("DISPATCH_DEDICATED_URL_REQUIRED");
    }

    let parsed;
    let scheduler;

    try {
        parsed = new URL(value);
        scheduler = new URL(
            env.PAISARULE_NOTIFICATION_REMINDER_DATABASE_URL
        );
    } catch {
        throw Error("DISPATCH_DEDICATED_URL_INVALID");
    }

    if (
        !["postgres:", "postgresql:"].includes(parsed.protocol) ||
        decodeURIComponent(parsed.username) !== LOGIN ||
        !parsed.password ||
        parsed.pathname !== "/railway" ||
        !parsed.hostname.endsWith(".railway.internal") ||
        parsed.hostname !== scheduler.hostname ||
        !["", "5432"].includes(parsed.port) ||
        parsed.search ||
        parsed.hash
    ) {
        throw Error("DISPATCH_DEDICATED_URL_INVALID");
    }

    return value;
}

async function verifyDatabaseIdentity(client) {
    const result = await client.query(`
        SELECT
            current_database()::text AS db,
            current_user::text AS role,
            session_user::text AS login_role,
            rolcanlogin,rolinherit,rolsuper,
            rolbypassrls,rolcreatedb,
            rolcreaterole,rolreplication
        FROM pg_catalog.pg_roles
        WHERE rolname=current_user
    `);

    const row = result.rows[0];

    return Boolean(
        result.rowCount === 1 &&
        row.db === "railway" &&
        row.role === LOGIN &&
        row.login_role === LOGIN &&
        row.rolcanlogin === true &&
        row.rolinherit === false &&
        row.rolsuper === false &&
        row.rolbypassrls === false &&
        row.rolcreatedb === false &&
        row.rolcreaterole === false &&
        row.rolreplication === false
    );
}

function createDispatchLifecycle({
    createPool,
    env = process.env,
    fetchImpl = globalThis.fetch,
    schedule = setTimeout,
    cancel = clearTimeout,
    log = () => {}
} = {}) {

    if (
        typeof createPool !== "function" ||
        typeof fetchImpl !== "function" ||
        typeof schedule !== "function" ||
        typeof cancel !== "function"
    ) {
        throw Error("DISPATCH_LIFECYCLE_DEPENDENCIES_REQUIRED");
    }

    let state = "IDLE";
    let pool = null;
    let database = null;
    let worker = null;
    let timer = null;
    let inFlight = null;
    let stopPromise = null;

    function safeLog(code) {
        try {
            log(code);
        } catch {}
    }

    function queue(delay) {
        if (state !== "RUNNING" || timer !== null) {
            return;
        }

        timer = schedule(tick, delay);

        if (typeof timer?.unref === "function") {
            timer.unref();
        }
    }

    function tick() {
        timer = null;

        if (state !== "RUNNING") {
            return;
        }

        if (!deploymentApproved(env)) {
            safeLog("DISPATCH_RELEASE_REVOKED");
            void stop().catch(() => {});
            return;
        }

        if (inFlight !== null) {
            return inFlight;
        }

        const job = Promise.resolve()
            .then(async () => {
                const due = await database.discoverDue(10);

                for (const item of due) {
                    if (
                        state !== "RUNNING" ||
                        !deploymentApproved(env)
                    ) {
                        break;
                    }

                    try {
                        const result = await worker.dispatchOne(
                            item.scope,
                            item.notificationId
                        );

                        if ([
                            "SENT",
                            "FAILED",
                            "RECONCILIATION_REQUIRED",
                            "CANCELLED_OFF",
                            "SKIPPED_EMAIL",
                            "QUOTA_PENDING"
                        ].includes(result.status)) {
                            safeLog("DISPATCH_EVENT_" + result.status);
                        }

                    } catch {
                        safeLog("DISPATCH_EVENT_FAILED_SAFE");
                    }
                }
            })
            .catch(() => {
                safeLog("DISPATCH_BATCH_FAILED");
            })
            .finally(() => {
                if (inFlight === job) {
                    inFlight = null;
                }

                if (state === "RUNNING") {
                    queue(INTERVAL_MS);
                }
            });

        inFlight = job;
        return job;
    }

    function start() {
        if (state === "RUNNING") {
            return true;
        }

        if (state !== "IDLE" || !deploymentApproved(env)) {
            return false;
        }

        try {
            const connectionString =
                dedicatedConnectionString(env);

            const templates = createTemplates({
                logoPath: path.join(
                    __dirname,
                    "branding",
                    "paisarule_official_brand.png"
                )
            });

            const transport =
                createCustomerBrandedResendTransport({
                    apiKey: env.PAISARULE_RESEND_API_KEY,
                    fetchImpl
                });

            pool = createPool({
                connectionString,
                max: 2,
                connectionTimeoutMillis: 4000,
                idleTimeoutMillis: 10000,
                query_timeout: 15000,
                application_name:
                    "paisarule-notification-dispatcher"
            });

            if (
                typeof pool?.connect !== "function" ||
                typeof pool?.end !== "function" ||
                typeof pool?.on !== "function"
            ) {
                throw Error("DISPATCH_POOL_INVALID");
            }

            pool.on("error", () => {
                safeLog("DISPATCH_POOL_ERROR");
            });

            database = createDispatcherDatabase({
                pool,
                verifyDatabaseIdentity
            });

            worker = createDispatchWorker({
                withTransaction: database.withTransaction,
                loadContext: database.loadContext,
                templates,
                transport
            });

            state = "RUNNING";

            queue(0);
            safeLog("NOTIFICATION_DISPATCHER_STARTED");

            return true;

        } catch {
            void stop().catch(() => {});
            throw Error("NOTIFICATION_DISPATCHER_START_FAILED");
        }
    }

    function stop() {
        if (stopPromise !== null) {
            return stopPromise;
        }

        state = "STOPPING";

        if (timer !== null) {
            cancel(timer);
            timer = null;
        }

        const pending = inFlight;

        stopPromise = Promise.resolve().then(async () => {
            if (pending !== null) {
                await pending;
            }

            if (pool) {
                await pool.end();
            }

            state = "STOPPED";
            safeLog("NOTIFICATION_DISPATCHER_STOPPED");
        });

        return stopPromise;
    }

    return Object.freeze({
        start,
        stop,
        getState: () => state
    });
}

module.exports = Object.freeze({
    URL_ENV,
    RELEASE_FLAG,
    ENABLE_FLAG,
    INTERVAL_MS,
    deploymentApproved,
    dedicatedConnectionString,
    verifyDatabaseIdentity,
    createDispatchLifecycle
});