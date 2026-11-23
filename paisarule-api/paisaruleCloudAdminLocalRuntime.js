"use strict";

// PAISARULE R58-G29-R9-D29
// Local isolated Master Admin Login Runtime.
//
// Does not create DB pool or read secrets.
// Does not start HTTP listener automatically.
// Never enables Railway or production routes.

const {
  createCloudAdminLocalLoginFlow
} = require("./paisaruleCloudAdminLocalLoginFlow");

const {
  createCloudAdminLocalGateway
} = require("./paisaruleCloudAdminLocalGateway");

const {
  startCloudAdminLocalListener
} = require("./paisaruleCloudAdminLocalListener");

const {
  createCloudAdminLoginService
} = require("./paisaruleCloudAdminLoginService");

const {
  createCloudAdminPinRepository
} = require("./paisaruleCloudAdminPinRepository");

const {
  createRegistrationOtpResendTransport
} = require("./registrationOtpResendTransport");

const ADMIN = "paisarule-master-admin";
const EMAIL = "d.girishkumar4171@gmail.com";
const DB = "paisarule_admin_v3_isolated_test";

function createCloudAdminLocalRuntime(options = {}) {
  if (options.enabled !== true) {
    return Object.freeze({
      enabled: false,
      async start() {
        throw Error("LOCAL_RUNTIME_DISABLED");
      }
    });
  }

  if (
    process.env.RAILWAY_PROJECT_ID ||
    process.env.RAILWAY_ENVIRONMENT ||
    process.env.RAILWAY_SERVICE_ID
  ) {
    throw Error("PRODUCTION_ENVIRONMENT_DENIED");
  }

  const {
    pool,
    otpSecret,
    resendApiKey,
    allowedOrigins,
    port
  } = options;

  if (
    !pool ||
    typeof pool.connect !== "function" ||
    typeof pool.query !== "function" ||
    !Buffer.isBuffer(otpSecret) ||
    otpSecret.length < 32 ||
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535 ||
    !Array.isArray(allowedOrigins) ||
    allowedOrigins.length === 0 ||
    allowedOrigins.some(origin =>
      typeof origin !== "string" ||
      !/^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}$/.test(origin)
    )
  ) {
    throw Error("LOCAL_RUNTIME_CONFIGURATION_INVALID");
  }

  const transport = createRegistrationOtpResendTransport({
    apiKey: resendApiKey
  });

  const pins = createCloudAdminPinRepository(pool);
  const loginService = createCloudAdminLoginService(pool);

  async function verifyDatabaseIdentity() {
    const result = await pool.query(
      `SELECT current_database() AS db,
              host(inet_server_addr())::text AS host,
              inet_server_port() AS port`
    );

    const row = result?.rows?.[0];

    if (
      result.rowCount !== 1 ||
      row?.db !== DB ||
      row.host !== "127.0.0.1" ||
      Number(row.port) !== 5432
    ) {
      throw Error("ISOLATED_DATABASE_IDENTITY_DENIED");
    }
  }

  async function verifyAdminState() {
    const result = await pool.query(
      `SELECT a.role,
              a.enabled,
              e.verified_at IS NOT NULL AS verified,
              EXISTS (
                SELECT 1
                FROM paisarule_admin.pin_credentials p
                WHERE p.admin_id = a.admin_id
              ) AS pin_present
       FROM paisarule_admin.admins a
       JOIN paisarule_admin.admin_emails e
         ON e.admin_id = a.admin_id
       WHERE a.admin_id = $1
         AND e.email = $2`,
      [ADMIN, EMAIL]
    );

    if (
      result.rowCount !== 1 ||
      result.rows[0].role !== "MASTER_ADMIN" ||
      result.rows[0].enabled !== true ||
      result.rows[0].verified !== true ||
      result.rows[0].pin_present !== true
    ) {
      throw Error("MASTER_ADMIN_NOT_READY");
    }
  }

  const flow = createCloudAdminLocalLoginFlow({
    enabled: true,
    pool,
    otpSecret,

    authorizeAdmin: async () => {
      await verifyAdminState();

      return {
        authorized: true,
        role: "MASTER_ADMIN",
        adminId: ADMIN
      };
    },

    verifyPinRateLimited: input =>
      pins.verifyPinRateLimited(input),

    transportSendMail: message =>
      transport.sendMail(message),

    loginService
  });

  const gateway = createCloudAdminLocalGateway({
    enabled: true,
    allowedOrigins,
    flow,
    sessionService: loginService
  });

  let activeListener = null;

  async function start() {
    if (activeListener) {
      throw Error("LOCAL_LISTENER_ALREADY_RUNNING");
    }

    // Mandatory verification before opening an HTTP port.
    await verifyDatabaseIdentity();
    await verifyAdminState();

    activeListener = await startCloudAdminLocalListener({
      enabled: true,
      gateway,
      port
    });

    return {
      host: activeListener.host,
      port: activeListener.port
    };
  }

  async function stop() {
    if (!activeListener) {
      return;
    }

    const current = activeListener;
    activeListener = null;

    await current.close();
  }

  return Object.freeze({
    enabled: true,
    start,
    stop
  });
}

module.exports = Object.freeze({
  createCloudAdminLocalRuntime
});