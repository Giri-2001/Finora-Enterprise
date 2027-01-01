"use strict";

const http = require("node:http");

// PAISARULE_D518_R468_SIGNED_GATEWAY
const {
  createRegistrationSignedGatewayHttp
} = require("./registrationSignedGatewayHttp");

const {
  createSignedRegistrationHandlers,
  resolveSignedRegistrationIp
} = require("./registrationSignedGatewayDispatch");
const { Pool } = require("pg");
const {
  createRegistrationPublicSecurityGate
} = require("./registrationPublicSecurityGate");

const {
  ROUTE: USERNAME_ROUTE,
  createUsernameHttpHandler
} = require("./registrationUsernameHttpHandler");

const {
  createUsernamePgRepository
} = require("./registrationUsernamePgRepository");

const {
  createUsernameCors
} = require("./registrationUsernameCors");
const SERVICE_NAME = "PAISARULE";
const SERVICE_ID = "paisarule-cloud-api";
const API_VERSION = "0.1.0";

const parsedPort = Number(process.env.PORT || 4100);

if (
  !Number.isInteger(parsedPort) ||
  parsedPort < 1 ||
  parsedPort > 65535
) {
  throw new Error("Invalid PORT");
}

const HOST = process.env.HOST ||
  (process.env.RAILWAY_PROJECT_ID
    ? "0.0.0.0"
    : "127.0.0.1");

function sendJson(res, status, data) {
  const body = JSON.stringify(data);

  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY"
  });

  res.end(body);
}

const dbPool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 3,
      connectionTimeoutMillis: 4000,
      idleTimeoutMillis: 10000,
      query_timeout: 4000,
      application_name: "paisarule-cloud-api"
    })
  : null;

if (dbPool) {
  dbPool.on("error", () => {
    console.error("PAISARULE_DATABASE_IDLE_CLIENT_ERROR");
  });
}

const {
  createUsernameRateLimiter,
  sendUsernameRateLimit
} = require("./registrationUsernameRateLimiter");

const configuredUsernameCorsOrigins =
  process.env.PAISARULE_USERNAME_CORS_ORIGINS;

const usernameCors = createUsernameCors({
  origins: configuredUsernameCorsOrigins
    ? configuredUsernameCorsOrigins.split(",")
    : []
});
// PAISARULE_R481_SIGNED_USERNAME_RUNTIME

const {
  createReplaySafeUsernameIngress
} = require("./registrationUsernameReplaySafeIngress");

const {
  createUsernameNoncePgRepository
} = require("./registrationUsernameNoncePgRepository");

const {
  createSharedUsernamePgLimiter
} = require("./registrationUsernameSharedRateLimitPgRepository");

// PAISARULE_R481_G5_ATOMIC_RUNTIME

const signedUsernameRuntime = (() => {

  try {

    if (!dbPool) {
      return null;
    }

    const secretHex =
      process.env.PAISARULE_REGISTRATION_GATEWAY_SECRET_HEX;

    if (
      typeof secretHex !== "string" ||
      !/^[a-f0-9]{64}$/.test(secretHex)
    ) {
      return null;
    }

    const ingressSecret =
      Buffer.from(secretHex, "hex");

    // Preserve the existing peer-key derivation domain.

    const peerSecret = require("node:crypto")
      .createHmac("sha256", ingressSecret)
      .update("PAISARULE_USERNAME_PEER_KEY_V1")
      .digest();

    const {
      createUsernameAtomicAdmission
    } = require("./registrationUsernameAtomicAdmissionPgRepository");

    const {
      createUsernameAtomicSignedIngress
    } = require("./registrationUsernameAtomicSignedIngress");

    const admission =
      createUsernameAtomicAdmission({
        pool: dbPool
      });

    const ingress =
      createUsernameAtomicSignedIngress({
        ingressSecret,
        peerSecret,
        admission
      });

    return Object.freeze({
      ingress
    });

  } catch (_) {

    return null;
  }
})();

// END PAISARULE_R481_G5_ATOMIC_RUNTIME

// END PAISARULE_R481_SIGNED_USERNAME_RUNTIME
const usernameHttpHandler = dbPool
  ? createUsernameHttpHandler({
      existsByUsername:
        createUsernamePgRepository({
          pool: dbPool
        }).existsByUsername
    })
  : null;
const {
  createRegistrationSubmitHttpRoute
} = require("./registrationSubmitHttpRoute");

const {
  createRegistrationSubmitAdapter
} = require("./registrationSubmitAdapter");

// Disabled by default. Explicit local activation only
// after registration OTP and database readiness.
const submitRequested =
  process.env.PAISARULE_REGISTRATION_SUBMIT_ENABLED === "1";

const submitTokenSecret =
  process.env.PAISARULE_REGISTRATION_INTENT_TOKEN_SECRET;

const submitRateSecret =
  process.env.PAISARULE_REGISTRATION_RATE_SECRET;

/*
 * PAISARULE_D215_R3_SUBMIT_ENVIRONMENT
 *
 * Additional production construction guard.
 * Existing submit secrets, database checks and
 * HTTP security gates are preserved.
 *
 * This does not activate public registration.
 */
const submitPublicEnvironment =
  typeof process.env.RAILWAY_PROJECT_ID === "string" &&
  process.env.RAILWAY_PROJECT_ID.length > 0 &&
  typeof process.env.RAILWAY_ENVIRONMENT_ID === "string" &&
  process.env.RAILWAY_ENVIRONMENT_ID.length > 0 &&
  process.env.PAISARULE_REGISTRATION_PUBLIC_ENABLED === "1";

const submitEnvironmentAllowed =
  !process.env.RAILWAY_PROJECT_ID ||
  submitPublicEnvironment;

  // PAISARULE_D515_R85_AUTOMATIC_LOCAL_CONSTRUCTION
  // Default disabled. Never construct on Railway.
  // The coordinator alone owns the database transaction.
  let registrationAutomaticSubmitRoute = null;

  if (
    HOST === "127.0.0.1" &&
    !Object.prototype.hasOwnProperty.call(
      process.env, "RAILWAY_PROJECT_ID"
    ) &&
    process.env.PAISARULE_REGISTRATION_AUTOMATIC_LOCAL_ENABLED === "1" &&
    dbPool &&
    typeof submitTokenSecret === "string" &&
    Buffer.byteLength(submitTokenSecret, "utf8") >= 32 &&
    typeof submitRateSecret === "string" &&
    Buffer.byteLength(submitRateSecret, "utf8") >= 32 &&
    submitTokenSecret !== submitRateSecret
  ) {
    const {
      createRegistrationAutomaticSubmitHttpRoute
    } = require("./registrationAutomaticSubmitHttpRoute");

    const {
      createRegistrationAutomaticSubmitAdapter
    } = require("./registrationAutomaticSubmitAdapter");

    registrationAutomaticSubmitRoute =
      createRegistrationAutomaticSubmitHttpRoute({
        adapter: createRegistrationAutomaticSubmitAdapter({
          pool: dbPool,
          tokenSecret: submitTokenSecret,
          rateSecret: submitRateSecret
        })
      });
  }
  // END PAISARULE_D515_R85_AUTOMATIC_LOCAL_CONSTRUCTION
let registrationSubmitRoute = null;

if (
  submitRequested &&
  submitEnvironmentAllowed &&
  dbPool &&
  typeof submitTokenSecret === "string" &&
  Buffer.byteLength(submitTokenSecret, "utf8") >= 32 &&
  typeof submitRateSecret === "string" &&
  Buffer.byteLength(submitRateSecret, "utf8") >= 32 &&
  submitTokenSecret !== submitRateSecret
) {
  registrationSubmitRoute = createRegistrationSubmitHttpRoute({
    adapter: createRegistrationSubmitAdapter({
      pool: dbPool,
      tokenSecret: submitTokenSecret,
      rateSecret: submitRateSecret
    })
  });
}
const {
  createRegistrationIntentHttpRoute
} = require("./registrationIntentHttpRoute");

const {
  createRegistrationIntentAdapter
} = require("./registrationIntentAdapter");

const {
  createRegistrationIntentRateLimiter
} = require("./registrationIntentRateLimitPg");

// LOCALHOST ONLY until authenticated reverse-proxy
// identity, migrations and OTP delivery are verified.
// A feature flag alone can NEVER enable public ingress.
const intentRequested =
  process.env.PAISARULE_REGISTRATION_INTENT_ENABLED === "1";

const intentLocalOnly =
  HOST === "127.0.0.1" &&
  !process.env.RAILWAY_PROJECT_ID;

const intentTokenSecret =
  process.env.PAISARULE_REGISTRATION_INTENT_TOKEN_SECRET;

const intentRateSecret =
  process.env.PAISARULE_REGISTRATION_RATE_SECRET;

/*
 * PAISARULE_D214_PUBLIC_INTENT
 * Production Intent may be constructed only under
 * an explicitly configured Railway environment.
 * Existing secret and database checks remain mandatory.
 */
const intentPublicEnvironment =
  HOST === "0.0.0.0" &&
  typeof process.env.RAILWAY_PROJECT_ID === "string" &&
  process.env.RAILWAY_PROJECT_ID.length > 0 &&
  typeof process.env.RAILWAY_ENVIRONMENT_ID === "string" &&
  process.env.RAILWAY_ENVIRONMENT_ID.length > 0 &&
  process.env.PAISARULE_REGISTRATION_PUBLIC_ENABLED === "1";
// END PAISARULE_D214_PUBLIC_INTENT
let registrationIntentRoute = null;

if (
  intentRequested &&
  (intentLocalOnly || intentPublicEnvironment) &&
  dbPool &&
  typeof intentTokenSecret === "string" &&
  Buffer.byteLength(intentTokenSecret, "utf8") >= 32 &&
  typeof intentRateSecret === "string" &&
  Buffer.byteLength(intentRateSecret, "utf8") >= 32 &&
  intentTokenSecret !== intentRateSecret
) {
  const intentRateLimiter =
    createRegistrationIntentRateLimiter({
      pool: dbPool,
      rateSecret: intentRateSecret
    });

  registrationIntentRoute =
    createRegistrationIntentHttpRoute({
        ...(intentPublicEnvironment
          ? { trustedIpResolver: resolveSignedRegistrationIp }
          : {}),
      adapter: createRegistrationIntentAdapter({
        pool: dbPool,
        tokenSecret: intentTokenSecret,
        reserveRateLimit:
          intentRateLimiter.reserveRateLimit
      })
    });
}

/*
 * PAISARULE OTP - LOCAL TESTING ONLY.
 *
 * Both OTP endpoints share the same localhost gate.
 * A feature flag alone cannot enable remote access.
 *
 * No real email is sent during construction.
 * Production schema and ingress are not ready.
 */
const {
  createRegistrationOtpLocalSecurityGate
} = require("./registrationOtpLocalSecurityGate");

const {
  createRegistrationOtpSendHttpRoute
} = require("./registrationOtpSendHttpRoute");

const {
  createRegistrationOtpVerifyHttpRoute
} = require("./registrationOtpVerifyHttpRoute");

const {
  createRegistrationOtpResendIntegration
} = require("./registrationOtpResendIntegration");

const {
  createRegistrationOtpVerifyAdapter
} = require("./registrationOtpVerifyAdapter");

const otpLocalRequested =
  process.env.PAISARULE_REGISTRATION_OTP_LOCAL_ENABLED === "1";

const otpLocalEnvironment =
  HOST === "127.0.0.1" &&
  !process.env.RAILWAY_PROJECT_ID;

const otpSecret =
  process.env.PAISARULE_REGISTRATION_OTP_SECRET;

const otpRateSecret =
  process.env.PAISARULE_REGISTRATION_RATE_SECRET;

const otpTokenSecret =
  process.env.PAISARULE_REGISTRATION_INTENT_TOKEN_SECRET;

const otpResendKey =
  process.env.PAISARULE_RESEND_API_KEY;

const otpSecrets = [
  otpSecret,
  otpRateSecret,
  otpTokenSecret
];

const otpSecretsReady =
  otpSecrets.every(value =>
    typeof value === "string" &&
    Buffer.byteLength(value, "utf8") >= 32
  ) &&
  new Set(otpSecrets).size === 3;

const otpResendReady =
  typeof otpResendKey === "string" &&
  /^re_[^\s]{16,}$/.test(otpResendKey);

/*
 * PAISARULE_D213_PUBLIC_OTP
 *
 * Production OTP service construction.
 * No public activation in this patch.
 */
// PAISARULE_D518_R468_SIGNED_GATEWAY_CONSTRUCTION
const signedRegistrationHttp = (() => {
  const key =
    process.env.PAISARULE_REGISTRATION_GATEWAY_SECRET_HEX;

  if (
    !dbPool ||
    typeof key !== "string" ||
    !/^[a-f0-9]{64}$/.test(key)
  ) {
    return null;
  }

  try {
    return createRegistrationSignedGatewayHttp({
      secret: Buffer.from(key, "hex"),
      pool: dbPool
    });
  } catch (_) {
    return null;
  }
})();

let registrationOtpProductionIngressReady = false;
let registrationOtpPublicRoutes = null;

const publicOtpRequested =
  process.env.PAISARULE_REGISTRATION_OTP_PUBLIC_ENABLED === "1";

const publicOtpEnvironment =
  HOST === "0.0.0.0" &&
  typeof process.env.RAILWAY_PROJECT_ID === "string" &&
  process.env.RAILWAY_PROJECT_ID.length > 0 &&
  typeof process.env.RAILWAY_ENVIRONMENT_ID === "string" &&
  process.env.RAILWAY_ENVIRONMENT_ID.length > 0;

if (
  publicOtpRequested &&
  publicOtpEnvironment &&
  dbPool &&
  otpSecretsReady &&
  otpResendReady
) {
  const publicOtpSendService =
    createRegistrationOtpResendIntegration({
      pool: dbPool,
      env: process.env
    });

  const publicOtpVerifyAdapter =
    createRegistrationOtpVerifyAdapter({
      pool: dbPool,
      otpSecret,
      rateSecret: otpRateSecret,
      tokenSecret: otpTokenSecret
    });

  // PAISARULE_D518_R479_F_SIGNED_INGRESS
  // Registration identity is supplied exclusively by
  // the authenticated signed gateway dispatcher.
  // This release gate requires independent live edge
  // verification before activation.
  const productionTrustedIngress =
    process.env.PAISARULE_REGISTRATION_SIGNED_INGRESS_VERIFIED === "1" &&
    signedRegistrationHttp !== null
      ? Object.freeze({
          resolve: resolveSignedRegistrationIp
        })
      : null;
  registrationOtpProductionIngressReady =
    productionTrustedIngress !== null &&
    typeof productionTrustedIngress.resolve === "function";
  registrationOtpPublicRoutes = Object.freeze({
    send: require("./registrationProductionOtpSendRoute")
      .createRegistrationProductionOtpSendRoute({
        service: publicOtpSendService,
        trustedIngress: productionTrustedIngress,
        enabled:
          process.env.PAISARULE_REGISTRATION_RELEASE_APPROVED === "1" &&
          process.env.PAISARULE_REGISTRATION_PUBLIC_ENABLED === "1" &&
          process.env.PAISARULE_REGISTRATION_OTP_PUBLIC_ENABLED === "1" &&
          process.env.PAISARULE_REGISTRATION_SIGNED_INGRESS_VERIFIED === "1" &&
          productionTrustedIngress !== null
      }),

    verify: createRegistrationOtpVerifyHttpRoute({
      adapter: publicOtpVerifyAdapter
    })
  });
}
// END PAISARULE_D213_PUBLIC_OTP
let registrationOtpLocalGate = null;

if (
  otpLocalRequested &&
  otpLocalEnvironment &&
  dbPool &&
  otpSecretsReady &&
  otpResendReady
) {
  const otpSendService =
    createRegistrationOtpResendIntegration({
      pool: dbPool,
      premiumEmail: true,
      env: process.env
    });

  const otpVerifyAdapter =
    createRegistrationOtpVerifyAdapter({
      pool: dbPool,
      otpSecret,
      rateSecret: otpRateSecret,
      tokenSecret: otpTokenSecret
    });

  registrationOtpLocalGate =
    createRegistrationOtpLocalSecurityGate({
      sendRoute: createRegistrationOtpSendHttpRoute({
        service: otpSendService
      }),
      verifyRoute: createRegistrationOtpVerifyHttpRoute({
        adapter: otpVerifyAdapter
      }),
      host: HOST,
      railwayProjectId: process.env.RAILWAY_PROJECT_ID
    });
}
// PAISARULE_C5_T2_R10_B2
// Strict localhost development-only Admin Pending API.

const {
  timingSafeEqual: prPendingTimingSafeEqual
} = require("node:crypto");

const {
  createRegistrationAdminPendingHttpRoute:
    createPaisaruleAdminPendingRoute
} = require("./registrationAdminPendingHttpRoute");

const prPendingAdminPath =
  "/registration/admin/applications/pending";

const prPendingAdminSecret =
  process.env.PAISARULE_REGISTRATION_ADMIN_LOCAL_TOKEN;

const prPendingAdminEnabled =
  HOST === "127.0.0.1" &&
  !process.env.RAILWAY_PROJECT_ID &&
  !!dbPool &&
  typeof prPendingAdminSecret === "string" &&
  /^[A-Za-z0-9_-]{43,128}$/.test(prPendingAdminSecret);

const prPendingAdminRoute =
  prPendingAdminEnabled
    ? createPaisaruleAdminPendingRoute({
        pool: dbPool,
        authenticateAdmin: async (req) => {
          const header = req.headers.authorization;

          if (
            typeof header !== "string" ||
            !header.startsWith("Bearer ")
          ) {
            return null;
          }

          const supplied = header.slice(7);

          if (!/^[A-Za-z0-9_-]{43,128}$/.test(supplied)) {
            return null;
          }

          const expectedBytes =
            Buffer.from(prPendingAdminSecret, "utf8");

          const suppliedBytes =
            Buffer.from(supplied, "utf8");

          if (
            suppliedBytes.length !== expectedBytes.length ||
            !prPendingTimingSafeEqual(
              suppliedBytes,
              expectedBytes
            )
          ) {
            return null;
          }

          return {
            authenticated: true,
            role: "PAISARULE_ADMIN",
            canReviewRegistrations: true
          };
        }
      })
    : null;

// PAISARULE_C5_T2_R13_D
// Review writes stay disabled unless explicitly enabled.
// The local registration API on 55439 cannot enable this route.
// No production or Railway review route is permitted.

const {
  createRegistrationAdminReviewHttpRoute:
    createPaisaruleAdminReviewRoute
} = require("./registrationAdminReviewHttpRoute");

const prReviewAdminPath =
  "/registration/admin/applications/review";

// PAISARULE_C5_T2_R13_J5_B2
// Configuration preflight is mandatory for review activation.
// Same-connection database isolation is separately enforced
// inside the Review Repository transaction.

const prReviewAdminEnabled =
  prPendingAdminEnabled &&
  process.env.PORT === "55440" &&
  process.env.PAISARULE_REGISTRATION_ADMIN_REVIEW_ENABLED === "1" &&
  !process.env.RAILWAY_PROJECT_ID &&
  require("./registrationAdminReviewActivationGate")
    .isIsolatedReviewStartupAllowed();

const prReviewAdminRoute =
  prReviewAdminEnabled
    ? createPaisaruleAdminReviewRoute({
        pool: dbPool,
        authenticateAdmin: async (req) => {
          const header = req.headers &&
            req.headers.authorization;

          if (
            typeof header !== "string" ||
            !header.startsWith("Bearer ")
          ) {
            return null;
          }

          const supplied = header.slice(7);

          if (!/^[A-Za-z0-9_-]{43,128}$/.test(supplied)) {
            return null;
          }

          const expectedBytes =
            Buffer.from(prPendingAdminSecret, "utf8");

          const suppliedBytes =
            Buffer.from(supplied, "utf8");

          if (
            expectedBytes.length !== suppliedBytes.length ||
            !prPendingTimingSafeEqual(
              expectedBytes,
              suppliedBytes
            )
          ) {
            return null;
          }

          return {
            authenticated: true,
            role: "PAISARULE_ADMIN",
            canReviewRegistrations: true,
            reviewerId: "PAISARULE_LOCAL_ADMIN"
          };
        }
      })
    : null;

// PAISARULE_C5_T2_R13_I3
// Registration History is READ ONLY.
// Available exclusively on the isolated Admin Sidecar.
// Disabled by default; never enabled on Railway.

const prHistoryAdminPath =
  "/registration/admin/applications/history";

const prHistoryAdminEnabled =
  prPendingAdminEnabled &&
  process.env.PORT === "55440" &&
  process.env.PAISARULE_REGISTRATION_ADMIN_HISTORY_ENABLED === "1" &&
  !process.env.RAILWAY_PROJECT_ID;

// PAISARULE_OWNER_SETUP_R14D
// Local-only route. Password activation hard-disabled.
// Requires verified rate limiter and browser origin
// protection before future enablement.
const prOwnerSetupPath =
  "/registration/owner/setup-password";

const prOwnerSetupLocalGate =
  process.platform === "win32" &&
  HOST === "127.0.0.1" &&
  process.env.PORT === "55439" &&
  !process.env.RAILWAY_PROJECT_ID &&
  !process.env.RAILWAY_ENVIRONMENT_ID &&
  !process.env.RAILWAY_SERVICE_ID &&
  !!dbPool;

// PAISARULE_OWNER_SETUP_E4C
// The localhost Gateway handles strict Origin,
// CORS preflight, request limits and token limits.
//
// Password activation is intentionally HARD DISABLED.
// No environment flag can enable it in this patch.
const prOwnerSetupRoute =
  prOwnerSetupLocalGate
    ? require("./ownerPasswordSetupLocalGateway")
        .createOwnerPasswordSetupLocalGateway({
          pool: dbPool,
          enabled: false,
          activationReady: false
        })
    : null;

// PAISARULE_C_ADMIN_R11_F1
// Cloud Admin endpoints are disabled until security activation.
const {
  createCloudAdminHttpRoute
} = require("./paisaruleCloudAdminHttpRoute");

const {
  createCloudAdminService
} = require("./paisaruleCloudAdminService");

const prCloudAdminReadsEnabled = false;

const prCloudAdminHttpHandler =
  createCloudAdminHttpRoute({
    enabled: prCloudAdminReadsEnabled,
    service: prCloudAdminReadsEnabled && dbPool
      ? createCloudAdminService(dbPool)
      : null
  });

// PAISARULE_C_ADMIN_R17
// Central Cloud Admin Login / Disconnect HTTP transport.
// Disabled until verified enrollment, MFA and DB migration.

const {
  createCloudAdminAuthHttp
} = require("./paisaruleCloudAdminAuthHttp");

const prCloudAdminAuthEnabled = false;

const prCloudAdminAuthHandler =
  createCloudAdminAuthHttp({
    enabled: prCloudAdminAuthEnabled,
    service: null
  });

/*
 * PR_D114_CLOUD_AUTH_BOUNDARY
 * Cloud Admin routes registered but disabled.
 */
const {
  createCloudAdminCloudRuntime
} = require("./paisaruleCloudAdminCloudRuntime");

// D518-R369: Full Cloud Admin runtime composition.
//
// Fail closed unless Railway production deployment,
// explicit release authorization and complete secure
// configuration are all present.
//
// Never trust request headers alone for Admin identity.
const prCloudAdminRuntimeRequested =
  process.env.RAILWAY_PROJECT_ID &&
  HOST !== "127.0.0.1" &&
  process.env.PAISARULE_CLOUD_ADMIN_RELEASE_APPROVED === "1";

function prAdminHexSecret(name) {
  const value = process.env[name];
  if (typeof value !== "string" ||
      !/^[a-f0-9]{64}$/i.test(value)) {
    throw new Error("CLOUD_ADMIN_SECRET_INVALID_" + name);
  }
  return Buffer.from(value, "hex");
}

const prCloudAdminRuntime =
  prAdminCloudRuntimeFactory();

function prAdminCloudRuntimeFactory() {
  if (!prCloudAdminRuntimeRequested) {
    return createCloudAdminCloudRuntime({
      enabled: false
    });
  }

  if (!dbPool) {
    throw new Error("CLOUD_ADMIN_DATABASE_REQUIRED");
  }

  const resendApiKey =
    process.env.PAISARULE_ADMIN_RESEND_API_KEY;

  const teamName =
    process.env.PAISARULE_ADMIN_CF_TEAM;

  const audience =
    process.env.PAISARULE_ADMIN_CF_AUDIENCE;

  const allowedEmail =
    process.env.PAISARULE_ADMIN_ALLOWED_EMAIL;

  if (typeof resendApiKey !== "string" ||
      !resendApiKey.startsWith("re_") ||
      typeof teamName !== "string" ||
      !/^[a-z0-9-]{3,63}$/.test(teamName) ||
      typeof audience !== "string" ||
      !/^[a-f0-9]{64}$/i.test(audience) ||
      typeof allowedEmail !== "string" ||
      !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(allowedEmail)) {
    throw new Error("CLOUD_ADMIN_CONFIGURATION_INCOMPLETE");
  }

  return createCloudAdminCloudRuntime({
    enabled: true,
    pool: dbPool,
    otpSecret: prAdminHexSecret(
      "PAISARULE_ADMIN_OTP_SECRET_HEX"
    ),
    csrfSecret: prAdminHexSecret(
      "PAISARULE_ADMIN_CSRF_SECRET_HEX"
    ),
    resendApiKey,
    teamName,
    audience,
    allowedEmail
  });
}

const prCloudAdminGateway =
  prCloudAdminRuntime.handle;

/*
 * PAISARULE D518-R368
 * Cloud Admin Pending registration route.
 *
 * Authentication comes exclusively from the
 * existing Cloud Admin Authentication Gateway.
 * Disabled gateway => disabled pending route.
 * Do not use request headers as authentication.
 */
const {
  createRegistrationCloudAdminPendingRoute
} = require("./registrationCloudAdminPendingRoute");

const prSubscriberAdminRoute =
  require("./paisaruleSubscriberAdminRoute.T2.cjs")
    .createSubscriberAdminRoute({
      enabled:
        !!dbPool &&
        !!prCloudAdminGateway.registrationAuth &&
        process.env.PAISARULE_CLOUD_ADMIN_RELEASE_APPROVED === "1",
      pool: dbPool,
      registrationAuth:
        prCloudAdminGateway.registrationAuth || null
    });

const prCloudAdminPendingCloudRoute =
  createRegistrationCloudAdminPendingRoute({
    enabled:
      !!dbPool &&
      !!prCloudAdminGateway.registrationAuth,
    pool: dbPool,
    registrationAuth:
      prCloudAdminGateway.registrationAuth || null
  });
// PAISARULE D518-R472-C
// Cloud registration history uses existing verified
// Access + Master Admin session authentication.
// Local review and history guards remain unchanged.

const prCloudAdminHistoryCloudRoute =
  require("./registrationCloudAdminHistoryRoute")
    .createRegistrationCloudAdminHistoryRoute({
      enabled:
        !!dbPool &&
        !!prCloudAdminGateway.registrationAuth &&
        process.env.PAISARULE_CLOUD_ADMIN_RELEASE_APPROVED === "1",
      pool: dbPool,
      registrationAuth:
        prCloudAdminGateway.registrationAuth || null
    });

// PAISARULE D518-R472-F
// Separate cloud review release gate.
// Legacy isolated review repository remains unchanged.

const prProductionOwnerReview =
  require("./ownerProductionReviewRuntime.D521")
    .createProductionReviewRuntime({
      pool: dbPool,
      registrationAuth:
        prCloudAdminGateway.registrationAuth || null
    });

const prCloudAdminReviewCloudRoute =
  prProductionOwnerReview.handle;

// PAISARULE_D519_R4_PRIVATE_ADMIN_BROWSER

const prPrivateAdminBrowserRoute = (() => {

  if (
    process.env.PAISARULE_ADMIN_BROWSER_ENABLED !== "1"
  ) {
    return async () => false;
  }

  const access =
    require("./paisaruleCloudAdminAccessIntegration")
      .createCloudAdminAccessIntegration({
        enabled:true,
        teamName:process.env.PAISARULE_ADMIN_CF_TEAM,
        audience:process.env.PAISARULE_ADMIN_CF_AUDIENCE,
        allowedEmail:process.env.PAISARULE_ADMIN_ALLOWED_EMAIL
      });

  return require("./paisarulePrivateAdminBrowserRoute")
    .createPrivateAdminBrowserRoute({
      directory:require("node:path").join(
        __dirname,"private-admin-browser"
      ),
      verifyAccess:access.verifyAccess
    });
})();

// END_PAISARULE_D519_R4_PRIVATE_ADMIN_BROWSER

// PAISARULE_D521_R35_OWNER_AUTH_BINDING

const prRemoteLogoutRequested =
  process.env.PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED === "1";

const prConnectRemoteListener =
  prRemoteLogoutRequested
    ? require(
        "./remote-logout/remoteLogoutDedicatedListener.R117.js"
      ).createDedicatedRemoteListener({
        connectionString: process.env.DATABASE_URL,
        ssl: dbPool?.options?.ssl
      })
    : undefined;

const prOwnerAuthServerBinding =
  require("./ownerAuthServerBinding.R116.js")
    .createOwnerAuthServerBinding({
      pool: dbPool,
      connectRemoteListener: prConnectRemoteListener
    });

// END PAISARULE R117 REMOTE LOGOUT RELEASE CANDIDATE

const prCustomerCloudBinding =
  require("./paisaruleCustomerProductionBinding.D521.js")
    .createCustomerProductionBinding({
      pool: dbPool
    });

const prSettingsLimitedAuthority =
  require("./paisaruleSettingsLimitedAuthority.D521.js")
    .createLimitedSettingsWriteAuthority();

const prSettingsCloudBinding =
  require("./paisaruleSettingsProductionBinding.D521.js")
    .createSettingsProductionBinding({
      pool: dbPool,
      authorizeWrite: prSettingsLimitedAuthority
    });

// PAISARULE D521 R98-R12-H CUSTOMER WRITE

const prCustomerWriteCloudBinding =
  require("./paisaruleCustomerWriteProductionBinding.D521.js")
    .createCustomerWriteProductionBinding({
      pool: dbPool,
      env: process.env
    });

// PAISARULE D521 R98-R12-S MEDIA RUNTIME

let prMediaRuntimePromise;

const prMediaLockPool =
  require("./paisaruleMediaLockPool.D521.js")
    .createMediaLockPool({

      Pool,

      env:process.env,

      onError(code) {

        console.error(code);

      }

    });

async function prMediaRuntimeHandle(req,res) {

  const path=String(req.url || "").split("?")[0];

  if (

    !path.startsWith("/owner/storage/customers/media/") &&

    path!=="/internal/storage-authority/nonce" &&

    path!=="/internal/storage-authority/authority"

  ) {

    return false;
  }

  try {

    if (!prMediaRuntimePromise) {

      prMediaRuntimePromise=import(
        "./paisaruleMediaProductionRuntime.D521.mjs"
      ).then(module=>module.createMediaProductionRuntime({

        pool:dbPool,

        // Dedicated media advisory-lock connections.

        lockPool:prMediaLockPool,

        env:process.env

      }));
    }

    const runtime=await prMediaRuntimePromise;

    return await runtime.handle(req,res);

  } catch {

    if (!res.headersSent) {

      res.writeHead(503,{

        "Content-Type":"application/json",

        "Cache-Control":"no-store"

      });

      res.end(JSON.stringify({

        error:"MEDIA_RUNTIME_UNAVAILABLE"

      }));

    } else {

      res.destroy();
    }

    return true;
  }
}

let prPhotoReadRuntime;

async function prPhotoReadHandle(req,res) {

  if (
    String(req.url || "").split("?")[0] !==
    "/internal/customer-photo/authorize"
  ) {

    return false;
  }

  try {

    if (!prPhotoReadRuntime) {

      prPhotoReadRuntime = import(
        "./paisarulePhotoReadHttp.D521.mjs"
      ).then(module=>module.createProductionPhotoReadHttp({

        pool:dbPool,

        assertDatabaseIdentity:

          require("./ownerProductionReviewRuntime.D521.js")
            .assertDatabaseIdentity,

        env:process.env

      }));
    }

    return await (await prPhotoReadRuntime)(req,res);

  } catch {

    if (!res.headersSent) {

      res.writeHead(503,{

        "Content-Type":"application/json",

        "Cache-Control":"no-store"

      });

      res.end('{"allowed":false}');

    } else {

      res.destroy();
    }

    return true;
  }
}

// PAISARULE D521 TASK H LOAN PRODUCTION BINDING
// Independent source-level release lock.
// Do not remove until schema, permissions,
// business validation and release approval pass.

const PR_LOAN_RELEASE_SOURCE_APPROVED=true;

const prLoanDraftRuntime =
    require("./paisaruleLoanProductionBinding.D521.js")
        .createLoanProductionBinding({

            pool:dbPool,

            env:PR_LOAN_RELEASE_SOURCE_APPROVED
                ?process.env
                :Object.create(null)
        });

const prLoanDraftHttp =
    prLoanDraftRuntime.handle;

const prNotificationOwnerBinding =
    require("./paisaruleNotificationOwnerHttp.T7.cjs")
        .createNotificationProductionBinding({
            pool:dbPool
        });

// BEGIN PAISARULE_T1_DELIVERY_COMPOSITION
const prDeliveryLifecycle =
  require("./paisaruleNotificationDeliveryLifecycle.T1.cjs")
    .createDeliveryLifecycle({
      env: process.env,
      createPool: options => new Pool(options),
      log: code => console.log(code)
    });
// END PAISARULE_T1_DELIVERY_COMPOSITION

const server = http.createServer(async (req, res) => {

  if (await prDeliveryLifecycle.handle(req,res)) {
    return;
  }

  if (await prNotificationOwnerBinding.handle(req,res)) {
    return;
  }

  if (await prLoanDraftHttp(req,res)) {
    return;
  }

  if (await prPhotoReadHandle(req,res)) {

    return;
  }

  if (await prMediaRuntimeHandle(req,res)) {

    return;
  }

  if (await prOwnerAuthServerBinding.handle(req,res)) {
    return;
  }

  // PAISARULE D521 TASK6 CUSTOMER CLOUD READ
  if (await prCustomerCloudBinding.handle(req,res)) {
    return;
  }

  // CUSTOMER WRITE: authenticated exact routes only.
  if (await prCustomerWriteCloudBinding.handle(req,res)) {
    return;
  }

  if (await prSettingsCloudBinding.handle(req,res)) {
    return;
  }

  // END_PAISARULE_D521_R35_OWNER_AUTH_BINDING

  if (await prPrivateAdminBrowserRoute(req,res)) {
    return;
  }

  if (
    !!process.env.RAILWAY_PROJECT_ID &&
    await prCloudAdminReviewCloudRoute(req, res)
  ) {
    return;
  }

  if (await prSubscriberAdminRoute(req, res)) {
    return;
  }

  if (
    !prPendingAdminEnabled &&
    await prCloudAdminHistoryCloudRoute(req, res)
  ) {
    return;
  }

  // D518-R368: Cloud Admin PENDING, fail closed.
  // Preserve the separate localhost Admin handler.
  if (
    req.url === "/registration/admin/applications/pending" &&
    !prPendingAdminEnabled
  ) {
    await prCloudAdminPendingCloudRoute(req, res);
    return;
  }

  // PAISARULE_D198_PUBLIC_GATEWAY
  // Production gateway remains disabled until the
  // four public route adapters and cloud security
  // prerequisites are explicitly activated.
  //
  // This marker reserves the production integration
  // point without bypassing localhost-only guards.
  // END PAISARULE_D198_PUBLIC_GATEWAY


  // PAISARULE_D182_DB_IDENTITY
  // Disabled by default. Strict localhost development diagnostic.
  if (
    req.method === "GET" &&
    req.url === "/__local/db-identity"
  ) {
    const peer = req.socket && req.socket.remoteAddress;

    const allowed =
      process.env.PAISARULE_DB_IDENTITY_DIAGNOSTIC === "1" &&
      HOST === "127.0.0.1" &&
      parsedPort === 55439 &&
      !process.env.RAILWAY_PROJECT_ID &&
      (peer === "127.0.0.1" ||
       peer === "::1" ||
       peer === "::ffff:127.0.0.1");

    if (!allowed) {
      sendJson(res, 404, { error: "NOT_FOUND" });
      return;
    }

    if (!dbPool) {
      sendJson(res, 503, {
        error: "DATABASE_POOL_NOT_CONFIGURED"
      });
      return;
    }

    let client = null;
    let transactionStarted = false;

    try {
      client = await dbPool.connect();

      await client.query("BEGIN READ ONLY");
      transactionStarted = true;

      const result = await client.query(
        "SELECT current_database() AS database_name, " +
        "inet_server_addr()::text AS server_address, " +
        "current_setting('transaction_read_only') AS read_only"
      );

      await client.query("ROLLBACK");
      transactionStarted = false;

      if (!result || result.rowCount !== 1) {
        throw Error("DATABASE_IDENTITY_UNAVAILABLE");
      }

      const row = result.rows[0];
      const address = row.server_address;

      const scope =
        address === "127.0.0.1" ||
        address === "::1"
          ? "LOCAL_POSTGRES"
          : address === null
            ? "UNDETERMINED"
            : "NON_LOOPBACK_POSTGRES";

      sendJson(res, 200, {
        status: "READ_ONLY",
        databaseName: row.database_name,
        serverScope: scope,
        transactionReadOnly: row.read_only,
        productionSafetyVerified: false
      });
    } catch {
      if (client && transactionStarted) {
        try {
          await client.query("ROLLBACK");
        } catch {}
      }

      sendJson(res, 503, {
        error: "DATABASE_IDENTITY_CHECK_FAILED"
      });
    } finally {
      if (client) client.release();
    }

    return;
  }
  // END PAISARULE_D182_DB_IDENTITY

  const pathname = (req.url || "/").split("?")[0];

  // PR_D114_CLOUD_AUTH_BOUNDARY
  if (await prCloudAdminGateway(req, res, pathname)) {
    return;
  }

  // PAISARULE_C_ADMIN_R17
  // Cloud Admin Login and Disconnect are disabled.
  if (
    await prCloudAdminAuthHandler(
      req,
      res,
      pathname
    )
  ) {
    return;
  }

  // PAISARULE_C_ADMIN_R11_F1
  if (await prCloudAdminHttpHandler(req, res, pathname)) {
    return;
  }

  // PAISARULE_FAST_TRACK_R14
  // Manual approval confirmation email.
  // Disabled by default. Never enabled on Railway.
  // No setup-token generation or password activation.
  if (
    pathname ===
    "/registration/admin/applications/approval-confirmation/send"
  ) {
    const reply = (statusCode, error) => {
      res.writeHead(statusCode, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
      });
      res.end(JSON.stringify({
        success: false,
        error
      }));
    };

    const localOnly =
      process.platform === "win32" &&
      HOST === "127.0.0.1" &&
      process.env.PORT === "55440" &&
      process.env.PAISARULE_APPROVAL_CONFIRMATION_LOCAL_ENABLED === "1" &&
      !process.env.RAILWAY_PROJECT_ID &&
      !process.env.RAILWAY_ENVIRONMENT_ID &&
      !process.env.CI &&
      prPendingAdminEnabled === true &&
      otpResendReady === true &&
      !!dbPool;

    if (!localOnly) {
      reply(503, "CONFIRMATION_DELIVERY_DISABLED");
      return;
    }

    // Verify the database before any possibility of sending.
    // Do not use a production, Railway or unexpected cluster.
    let verifiedDb = false;

    try {
      const identity = await dbPool.query(
        `SELECT
           current_database() AS db,
           current_user AS role,
           inet_server_port() AS port,
           host(inet_server_addr()) AS host,
           current_setting('data_directory') AS dir,
           to_regclass(
             'public.paisarule_approval_confirmation_deliveries'
           ) IS NOT NULL AS ledger`
      );

      const value = identity.rows[0];
      const path = require("node:path");
      const root = path.win32.resolve(
        process.env.LOCALAPPDATA || "",
        "PAISARULE-PG17-FRESH-DEV"
      ).toLowerCase();

      const dataDir = typeof value.dir === "string"
        ? path.win32.resolve(value.dir).toLowerCase()
        : "";

      verifiedDb =
        value.db === "paisarule_atomic_test" &&
        value.role === "paisarule_dev_admin" &&
        Number(value.port) === 55441 &&
        value.host === "127.0.0.1" &&
        value.ledger === true &&
        typeof process.env.LOCALAPPDATA === "string" &&
        path.win32.isAbsolute(process.env.LOCALAPPDATA) &&
        dataDir === root;
    } catch {
      verifiedDb = false;
    }

    if (!verifiedDb) {
      reply(503, "ISOLATED_DATABASE_REQUIRED");
      return;
    }

    try {
      const {
        createApprovalConfirmationIntegration
      } = require("./registrationApprovalConfirmationIntegration");

      const {
        createRegistrationOtpResendTransport
      } = require("./registrationOtpResendTransport");

      const crypto = require("node:crypto");

      const transport =
        createRegistrationOtpResendTransport({
          apiKey: otpResendKey
        });

      const integration =
        createApprovalConfirmationIntegration({
          enabled: true,
          pool: dbPool,
          sender: "noreply@paisarule.com",
          transportSendMail: transport.sendMail,
          authenticateAdmin: async (request) => {
            const header = request.headers &&
              request.headers.authorization;

            if (
              typeof header !== "string" ||
              !header.startsWith("Bearer ") ||
              typeof prPendingAdminSecret !== "string"
            ) {
              return null;
            }

            const supplied = header.slice(7);

            if (!/^[A-Za-z0-9_-]{43,128}$/.test(supplied)) {
              return null;
            }

            const a = Buffer.from(supplied, "utf8");
            const b = Buffer.from(
              prPendingAdminSecret,
              "utf8"
            );

            if (
              a.length !== b.length ||
              !crypto.timingSafeEqual(a, b)
            ) {
              return null;
            }

            return {
              authenticated: true,
              role: "PAISARULE_ADMIN",
              canSendApprovalConfirmations: true
            };
          }
        });

      await integration.handler(req, res);
    } catch {
      reply(503, "CONFIRMATION_DELIVERY_UNAVAILABLE");
    }

    return;
  }
  // PAISARULE_OWNER_SETUP_R14D
  // Reject token-bearing query strings.
  if (pathname === prOwnerSetupPath) {
    const peer = req.socket && req.socket.remoteAddress;

    const localPeer =
      peer === "127.0.0.1" ||
      peer === "::1" ||
      peer === "::ffff:127.0.0.1";

    res.setHeader("Cache-Control", "no-store");

    if (
      !prOwnerSetupLocalGate ||
      !localPeer ||
      req.url !== prOwnerSetupPath ||
      !prOwnerSetupRoute
    ) {
      sendJson(res, 404, {
        success: false,
        error: "NOT_FOUND"
      });
      return;
    }

    // This route is deliberately disabled.
    await prOwnerSetupRoute(req, res);
    return;
  }
  // PAISARULE_C5_T2_R13_I3
  // History requests cannot reach the review-write route.
  if (pathname === prHistoryAdminPath) {
    const peer = req.socket && req.socket.remoteAddress;

    const localPeer =
      peer === "127.0.0.1" ||
      peer === "::1" ||
      peer === "::ffff:127.0.0.1";

    res.setHeader("Cache-Control", "no-store");

    if (
      !prHistoryAdminEnabled ||
      !localPeer ||
      req.headers.origin !== undefined
    ) {
      sendJson(res, 503, {
        success: false,
        error: "REGISTRATION_ADMIN_HISTORY_DISABLED"
      });
      return;
    }

    // Lazy import: the new handler is loaded only
    // when the isolated History API is enabled.
    const {
      createRegistrationAdminReviewHistoryHttpRoute
    } = require("./registrationAdminReviewHistoryHttpRoute");

    const handleHistory =
      createRegistrationAdminReviewHistoryHttpRoute({
        pool: dbPool,
        authenticateAdmin: async (request) => {
          const header =
            request.headers &&
            request.headers.authorization;

          if (
            typeof header !== "string" ||
            !header.startsWith("Bearer ")
          ) {
            return null;
          }

          const supplied = header.slice(7);

          if (!/^[A-Za-z0-9_-]{43,128}$/.test(supplied)) {
            return null;
          }

          const expectedBytes =
            Buffer.from(prPendingAdminSecret, "utf8");

          const suppliedBytes =
            Buffer.from(supplied, "utf8");

          if (
            expectedBytes.length !== suppliedBytes.length ||
            !prPendingTimingSafeEqual(
              expectedBytes,
              suppliedBytes
            )
          ) {
            return null;
          }

          return {
            authenticated: true,
            role: "PAISARULE_ADMIN",
            canReviewRegistrations: true
          };
        }
      });

    await handleHistory(req, res);
    return;
  }
  // PAISARULE_C5_T2_R13_D
  // Only the isolated Admin API can accept review requests.
  // Browser Origin requests are not accepted.
  if (pathname === prReviewAdminPath) {
    const peer = req.socket && req.socket.remoteAddress;

    const localPeer =
      peer === "127.0.0.1" ||
      peer === "::1" ||
      peer === "::ffff:127.0.0.1";

    res.setHeader("Cache-Control", "no-store");

    if (
      !prReviewAdminRoute ||
      !localPeer ||
      req.headers.origin !== undefined
    ) {
      sendJson(res, 503, {
        success: false,
        error: "REGISTRATION_ADMIN_REVIEW_DISABLED"
      });
      return;
    }

    await prReviewAdminRoute(req, res);
    return;
  }
  // PAISARULE_C5_T2_R10_B2
  // No browser CORS access and no production activation.
  if (pathname === prPendingAdminPath) {
    const peer = req.socket.remoteAddress;

    const localPeer =
      peer === "127.0.0.1" ||
      peer === "::1" ||
      peer === "::ffff:127.0.0.1";

    res.setHeader("Cache-Control", "no-store");

    if (!prPendingAdminRoute || !localPeer) {
      sendJson(res, 503, {
        success: false,
        error: "REGISTRATION_ADMIN_LOCAL_DISABLED"
      });
      return;
    }

    await prPendingAdminRoute(req, res);
    return;
  }

  // PAISARULE_D202_PUBLIC_DISPATCH
  // Production ingress is isolated from localhost routes.
  // Do not enable until all four production handlers,
  // OTP protections, database schema and admin review
  // dependencies are verified.

    // PAISARULE_D515_R85_PRODUCTION_DENY
  // Automatic registration is NOT a production endpoint.
  if (
    pathname === "/registration/automatic/submit" &&
    Object.prototype.hasOwnProperty.call(
      process.env, "RAILWAY_PROJECT_ID"
    )
  ) {
    sendJson(res, 503, {
      success: false,
      error: "REGISTRATION_SERVICE_NOT_READY"
    });
    return;
  }
  // END PAISARULE_D515_R85_PRODUCTION_DENY
const productionRegistrationPaths = new Set([
    "/registration/intents",
    "/registration/otp/send",
    "/registration/otp/verify",
    "/registration/applications/submit"
  ]);

  const productionRegistrationEnvironment =
    typeof process.env.RAILWAY_PROJECT_ID === "string" &&
    process.env.RAILWAY_PROJECT_ID.length > 0;

  if (
    productionRegistrationEnvironment &&
    productionRegistrationPaths.has(pathname)
  ) {
    const unavailableHandler = {
      async handle(_request, response) {
        sendJson(response, 503, {
          success: false,
          error: "REGISTRATION_SERVICE_NOT_READY"
        });
        return true;
      }
    };

    // Preserve existing adapters. Null services never
    // become publicly accessible through this fallback.
    const handlers = {
      "/registration/intents":
        registrationIntentRoute || unavailableHandler,

      "/registration/otp/send":
        registrationOtpPublicRoutes?.send || unavailableHandler,

      "/registration/otp/verify":
        registrationOtpPublicRoutes?.verify || unavailableHandler,

      "/registration/applications/submit":
        registrationSubmitRoute || unavailableHandler
    };

    const publicGateway =
      createRegistrationPublicSecurityGate({
        handlers: createSignedRegistrationHandlers({
          handlers,
          adapter: signedRegistrationHttp
        }),

        // Explicitly disabled until production OTP,
        // migrations, anti-abuse and admin readiness pass.
        enabled:
          process.env.PAISARULE_REGISTRATION_RELEASE_APPROVED === "1" &&
          process.env.PAISARULE_REGISTRATION_PUBLIC_ENABLED === "1" &&
          process.env.PAISARULE_REGISTRATION_INTENT_ENABLED === "1" &&
          process.env.PAISARULE_REGISTRATION_SUBMIT_ENABLED === "1" &&
          process.env.PAISARULE_REGISTRATION_OTP_PUBLIC_ENABLED === "1" &&
          process.env.PAISARULE_REGISTRATION_SIGNED_INGRESS_VERIFIED === "1" &&
          registrationIntentRoute !== null &&
          registrationSubmitRoute !== null &&
          registrationOtpPublicRoutes !== null &&
          signedRegistrationHttp !== null &&
          registrationOtpProductionIngressReady
      });

    await publicGateway.handle(req, res, pathname);
    return;
  }

  // END PAISARULE_D202_PUBLIC_DISPATCH

  // PAISARULE_LOCAL_REGISTRATION_CORS_R17
  // Local development only. Never enable on Railway.
  // Does not bypass intent, OTP, or submit authentication.

  const localRegistrationCorsEnabled =
    HOST === "127.0.0.1" &&
    !process.env.RAILWAY_PROJECT_ID &&
    process.env.PAISARULE_REGISTRATION_INTENT_ENABLED === "1" &&
    process.env.PAISARULE_REGISTRATION_SUBMIT_ENABLED === "1" &&
    process.env.PAISARULE_REGISTRATION_OTP_LOCAL_ENABLED === "1";

  const localRegistrationPaths = new Set([
    "/registration/intents",
    "/registration/otp/send",
    "/registration/otp/verify",
    "/registration/applications/submit"
  ]);

  const browserOrigin = req.headers.origin;

  const allowedBrowserOrigins = new Set([
    "http://localhost:5173",
    "http://127.0.0.1:5173"
  ]);

  const peerAddress = req.socket.remoteAddress;

  const peerIsLoopback =
    peerAddress === "127.0.0.1" ||
    peerAddress === "::1" ||
    peerAddress === "::ffff:127.0.0.1";

  if (
    localRegistrationCorsEnabled &&
    localRegistrationPaths.has(pathname) &&
    peerIsLoopback
  ) {
    if (
      browserOrigin !== undefined &&
      !allowedBrowserOrigins.has(browserOrigin)
    ) {
      sendJson(res, 403, {
        success: false,
        error: "REGISTRATION_BROWSER_ORIGIN_DENIED"
      });
      return;
    }

    if (typeof browserOrigin === "string") {
      res.setHeader(
        "Access-Control-Allow-Origin",
        browserOrigin
      );
      res.setHeader("Vary", "Origin");
    }

    if (req.method === "OPTIONS") {
      const requestedMethod =
        req.headers["access-control-request-method"];

      const requestedHeaders =
        req.headers["access-control-request-headers"];

      const headerNames =
        typeof requestedHeaders === "string"
          ? requestedHeaders
              .split(",")
              .map(value => value.trim().toLowerCase())
          : [];

      const safeHeaders = headerNames.every(
        value =>
          value === "authorization" ||
          value === "content-type"
      );

      if (
        typeof browserOrigin !== "string" ||
        requestedMethod !== "POST" ||
        !safeHeaders
      ) {
        sendJson(res, 403, {
          success: false,
          error: "REGISTRATION_PREFLIGHT_DENIED"
        });
        return;
      }

      res.setHeader(
        "Access-Control-Allow-Methods",
        "POST, OPTIONS"
      );

      res.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type, Authorization"
      );

      res.setHeader("Access-Control-Max-Age", "300");
      res.setHeader("Cache-Control", "no-store");

      res.writeHead(204);
      res.end();
      return;
    }
  }
  // OTP routes are denied unless their common
  // localhost-only gate was constructed safely.
  if (
    pathname === "/registration/otp/send" ||
    pathname === "/registration/otp/verify"
  ) {
    if (!registrationOtpLocalGate) {
      sendJson(res, 503, {
        success: false,
        status: "OTP_LOCAL_DISABLED"
      });
      return;
    }

    await registrationOtpLocalGate.handle(req, res);
    return;
  }
  // Localhost-only, explicitly feature-gated Intent API.
  // Must precede the existing GET-only guard.
  if (pathname === "/registration/intents") {
    if (!registrationIntentRoute) {
      sendJson(res, 503, {
        success: false,
        error: "REGISTRATION_INTENT_DISABLED"
      });
      return;
    }

    await registrationIntentRoute.handle(req, res);
    return;
  }

  // PAISARULE_D515_R85_AUTOMATIC_LOCAL_DISPATCH
  // Isolated from the legacy registration submission route.
  if (pathname === "/registration/automatic/submit") {

    const peer = req.socket && req.socket.remoteAddress;

    const loopback =
      peer === "127.0.0.1" ||
      peer === "::1" ||
      peer === "::ffff:127.0.0.1";

    if (
      HOST !== "127.0.0.1" ||
      !loopback ||
      Object.prototype.hasOwnProperty.call(
        process.env, "RAILWAY_PROJECT_ID"
      )
    ) {
      sendJson(res, 403, {
        success: false,
        error: "REGISTRATION_LOCAL_ONLY"
      });
      return;
    }

    if (!registrationAutomaticSubmitRoute) {
      sendJson(res, 503, {
        success: false,
        error: "AUTOMATIC_REGISTRATION_DISABLED"
      });
      return;
    }

    const origin = req.headers.origin;

    const allowedOrigins = new Set([
      "http://localhost:5173",
      "http://127.0.0.1:5173"
    ]);

    if (
      origin !== undefined &&
      (
        typeof origin !== "string" ||
        !allowedOrigins.has(origin)
      )
    ) {
      sendJson(res, 403, {
        success: false,
        error: "REGISTRATION_BROWSER_ORIGIN_DENIED"
      });
      return;
    }

    if (typeof origin === "string") {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
    }

    if (req.method === "OPTIONS") {
      const requestedMethod =
        req.headers["access-control-request-method"];

      const requestedHeaders =
        req.headers["access-control-request-headers"];

      const headerNames =
        typeof requestedHeaders === "string"
          ? requestedHeaders
              .split(",")
              .map(value => value.trim().toLowerCase())
          : [];

      const safeHeaders =
        headerNames.every(value =>
          value === "content-type" ||
          value === "authorization"
        );

      if (
        typeof origin !== "string" ||
        requestedMethod !== "POST" ||
        !safeHeaders
      ) {
        sendJson(res, 403, {
          success: false,
          error: "REGISTRATION_PREFLIGHT_DENIED"
        });
        return;
      }

      res.setHeader(
        "Access-Control-Allow-Methods",
        "POST, OPTIONS"
      );

      res.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type, Authorization"
      );

      res.setHeader("Access-Control-Max-Age", "300");
      res.setHeader("Cache-Control", "no-store");

      res.writeHead(204);
      res.end();
      return;
    }

    await registrationAutomaticSubmitRoute.handle(req, res);
    return;
  }
  // END PAISARULE_D515_R85_AUTOMATIC_LOCAL_DISPATCH
  // Explicitly gated registration submission.
  // This branch must precede the existing GET-only guard.
  if (pathname === "/registration/applications/submit") {
    if (!registrationSubmitRoute) {
      sendJson(res, 503, {
        success: false,
        error: "REGISTRATION_SUBMIT_DISABLED"
      });
      return;
    }

    await registrationSubmitRoute.handle(req, res);
    return;
  }


  // PAISARULE_R481_SIGNED_USERNAME_DISPATCH

  if (pathname === USERNAME_ROUTE) {

    function usernameDenied(status, error) {
      sendJson(res, status, {
        success: false,
        verified: false,
        available: false,
        error
      });
    }

    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      usernameDenied(405, "METHOD_NOT_ALLOWED");
      return;
    }

    // Public release remains disabled until
    // separately authorized after integration tests.
    if (
      process.env.PAISARULE_REGISTRATION_RELEASE_APPROVED !== "1" ||
      process.env.PAISARULE_REGISTRATION_PUBLIC_ENABLED !== "1" ||
      process.env.PAISARULE_REGISTRATION_SIGNED_INGRESS_VERIFIED !== "1" ||
      process.env.PAISARULE_USERNAME_SIGNED_INGRESS_ENABLED !== "1" ||
      !signedUsernameRuntime ||
      !usernameHttpHandler
    ) {
      usernameDenied(
        503, "AVAILABILITY_CHECK_UNAVAILABLE"
      );
      return;
    }

    const raw = req.rawHeaders;

    function singleton(name) {

      if (
        !Array.isArray(raw) ||
        raw.length % 2 !== 0
      ) {
        return null;
      }

      let count = 0;

      for (let i = 0; i < raw.length; i += 2) {
        if (
          typeof raw[i] === "string" &&
          raw[i].toLowerCase() === name
        ) {
          count++;
        }
      }

      const value = req.headers[name];

      return count === 1 &&
        typeof value === "string"
        ? value
        : null;
    }

    if (
      singleton("host") !== "api.paisarule.com" ||
      singleton("origin") !== "https://paisarule.com" ||
      req.headers.authorization !== undefined ||
      req.headers["content-encoding"] !== undefined ||
      req.headers["transfer-encoding"] !== undefined ||
      (
        req.headers["content-length"] !== undefined &&
        req.headers["content-length"] !== "0"
      )
    ) {
      usernameDenied(403, "USERNAME_INGRESS_DENIED");
      return;
    }

    if (
      typeof req.url !== "string" ||
      !/^\/registration\/username-availability\?username=[a-z][a-z0-9._]{3,23}$/.test(req.url)
    ) {
      usernameDenied(400, "INVALID_USERNAME_REQUEST");
      return;
    }

    try {

      // PAISARULE_R481_G5_ATOMIC_DISPATCH

      const admissionResult =
        await signedUsernameRuntime.ingress.resolve(req);

      if (
        admissionResult?.allowed === true &&
        admissionResult.reason === null &&
        admissionResult.retryAfterSeconds === 0
      ) {

        await usernameHttpHandler(req, res);

        return;
      }

      if (
        admissionResult?.allowed === false &&
        admissionResult.reason === "RATE_LIMITED" &&
        admissionResult.retryAfterSeconds === 60
      ) {

        sendUsernameRateLimit(
          res,
          admissionResult
        );

        return;
      }

      if (
        admissionResult?.allowed === false &&
        admissionResult.reason === "USERNAME_INGRESS_DENIED" &&
        admissionResult.retryAfterSeconds === 0
      ) {

        usernameDenied(
          403,
          "USERNAME_INGRESS_DENIED"
        );

        return;
      }

      usernameDenied(
        503,
        "AVAILABILITY_CHECK_UNAVAILABLE"
      );

      return;

      // END PAISARULE_R481_G5_ATOMIC_DISPATCH

    } catch (_) {

      if (!res.headersSent) {
        usernameDenied(
          503, "AVAILABILITY_CHECK_UNAVAILABLE"
        );
      } else if (!res.writableEnded) {
        res.end();
      }
    }

    return;
  }

  // END PAISARULE_R481_SIGNED_USERNAME_DISPATCH

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    sendJson(res, 405, {
      success: false,
      error: "METHOD_NOT_ALLOWED"
    });
    return;
  }

  if (pathname === "/health") {
    sendJson(res, 200, {
      success: true,
      service: SERVICE_ID,
      brand: SERVICE_NAME,
      version: API_VERSION,
      status: "LIVE",
      databaseChecked: false
    });
    return;
  }

  if (pathname === "/db-health") {
    // Public, read-only health route only.
    // Do not extend wildcard CORS to authenticated APIs.
    res.setHeader("Access-Control-Allow-Origin", "*");
    if (!dbPool) {
      sendJson(res, 503, {
        success: false,
        service: SERVICE_ID,
        brand: SERVICE_NAME,
        database: "NOT_CONFIGURED",
        status: "NOT_READY"
      });
      return;
    }

    try {
      const result = await dbPool.query("SELECT 1 AS ok");

      if (
        result.rows.length !== 1 ||
        Number(result.rows[0].ok) !== 1
      ) {
        throw new Error("DB_HEALTH_RESULT_INVALID");
      }

      sendJson(res, 200, {
        success: true,
        service: SERVICE_ID,
        brand: SERVICE_NAME,
        database: "CONNECTED",
        status: "READY"
      });
    } catch (_error) {
      sendJson(res, 503, {
        success: false,
        service: SERVICE_ID,
        brand: SERVICE_NAME,
        database: "UNAVAILABLE",
        status: "NOT_READY"
      });
    }
    return;
  }

  sendJson(res, 404, {
    success: false,
    error: "NOT_FOUND"
  });
});

server.requestTimeout = 10000;
server.headersTimeout = 5000;

// PAISARULE_R481_E5_RETENTION_LIFECYCLE

const {
  createUsernameSecurityRetention
} = require("./registrationUsernameSecurityRetention");

const {
  createUsernameRetentionScheduler
} = require("./registrationUsernameRetentionScheduler");

let usernameRetentionScheduler = null;
let shutdownStarted = false;

function initializeUsernameRetention() {

  if (
    shutdownStarted ||
    !dbPool ||
    !signedUsernameRuntime ||
    usernameRetentionScheduler !== null ||
    process.env.PAISARULE_USERNAME_RETENTION_ENABLED !== "1"
  ) {
    return;
  }

  try {

    const retention =
      createUsernameSecurityRetention({
        pool: dbPool
      });

    usernameRetentionScheduler =
      createUsernameRetentionScheduler({

        retention,

        onOutcome(outcome) {

          if (
            outcome.status === "COMPLETE" &&
            outcome.deletedNonces === 0 &&
            outcome.deletedRateWindows === 0
          ) {
            return;
          }

          console.log(
            "USERNAME_SECURITY_RETENTION=" +
            JSON.stringify({
              status: outcome.status,
              deletedNonces: outcome.deletedNonces,
              deletedRateWindows: outcome.deletedRateWindows,
              nextDelayMs: outcome.nextDelayMs
            })
          );
        }
      });

    usernameRetentionScheduler.start();

    console.log(
      "USERNAME_RETENTION_SCHEDULER=STARTED"
    );

  } catch (_) {

    console.error(
      "USERNAME_RETENTION_SCHEDULER=UNAVAILABLE"
    );
  }
}

// PAISARULE_R198V2_REMOTE_LOGOUT_SHUTDOWN

let prRemoteLogoutStopPromise = null;

function stopRemoteLogoutOnce() {

  if (!prOwnerAuthServerBinding.remoteLogoutEnabled) {

    return Promise.resolve();
  }

  if (!prRemoteLogoutStopPromise) {

    prRemoteLogoutStopPromise = Promise.resolve()
      .then(() =>
        prOwnerAuthServerBinding.stopRemoteLogout()
      );
  }

  return prRemoteLogoutStopPromise;
}

// Fallback for server close outside signal shutdown.

server.once("close",()=>{

  void stopRemoteLogoutOnce().catch(()=>{

    console.error(
      "REMOTE_LOGOUT_LISTENER_STOP=FAILED"
    );
  });
});

// BEGIN PAISARULE_T7_REMINDER_SERVER_COMPOSITION

const prReminderServerLifecycle =
  require("./paisaruleNotificationReminderServerLifecycle.T7.cjs")
    .createReminderServerLifecycle({
      createPool: options => new Pool(options),
      env: process.env,
      log: code => console.log(code)
    });

server.once("close", () => {
  void prReminderServerLifecycle.stop().catch(() => {
    console.error("REMINDER_SCHEDULER_STOP_FAILED");
  });
});

// END PAISARULE_T7_REMINDER_SERVER_COMPOSITION

// BEGIN PAISARULE_T1_DISPATCH_COMPOSITION
const prNotificationDispatcher =
  require("./paisaruleNotificationDispatchLifecycle.T1.cjs")
    .createDispatchLifecycle({
      createPool: options => new Pool(options),
      env: process.env,
      log: code => console.log(code)
    });

server.once("close", () => {
  void prNotificationDispatcher.stop().catch(() => {
    console.error("NOTIFICATION_DISPATCHER_STOP_FAILED");
  });
});
// END PAISARULE_T1_DISPATCH_COMPOSITION


server.once("close", () => {
  void prDeliveryLifecycle.stop().catch(() => {
    console.error("DELIVERY_RUNTIME_STOP_FAILED");
  });
});

server.listen(parsedPort, HOST, () => {

  try {
    prDeliveryLifecycle.start();
  } catch {
    console.error("DELIVERY_RUNTIME_START_FAILED");
  }

  // BEGIN PAISARULE_T7_REMINDER_SERVER_START

  try {
    prReminderServerLifecycle.start();
  } catch {
    console.error("REMINDER_SCHEDULER_START_FAILED");
  }

  // END PAISARULE_T7_REMINDER_SERVER_START

// BEGIN PAISARULE_T1_DISPATCH_START
try {
  prNotificationDispatcher.start();
} catch {
  console.error("NOTIFICATION_DISPATCHER_START_FAILED");
}
// END PAISARULE_T1_DISPATCH_START


  // PAISARULE R117: Start only when release approved.

  if(prOwnerAuthServerBinding.remoteLogoutEnabled){

    Promise.resolve()
      .then(()=>
        prOwnerAuthServerBinding.startRemoteLogout()
      )
      .then(ready=>{

        console.log(

          ready===true

            ? "REMOTE_LOGOUT_LISTENER=READY"

            : "REMOTE_LOGOUT_LISTENER=REVALIDATION_REQUIRED"
        );
      })
      .catch(()=>{

        console.log(
          "REMOTE_LOGOUT_LISTENER=UNAVAILABLE"
        );
      });
  }

  prProductionOwnerReview.start();


  initializeUsernameRetention();

  console.log("==================================");
  console.log("PAISARULE CLOUD API");
  console.log("SERVICE=" + SERVICE_ID);
  console.log("HOST=" + HOST);
  console.log("PORT=" + parsedPort);
  console.log("DATABASE=" + (dbPool ? "CONFIGURED" : "NOT_CONFIGURED"));
  console.log("==================================");
});

function shutdown() {

  if (shutdownStarted) {
    return;
  }

  shutdownStarted = true;

  // Bound shutdown even when a database operation
  // or HTTP connection cannot finish normally.
  const hardStop = setTimeout(() => {

    console.error("SERVER_SHUTDOWN_TIMEOUT");

    process.exit(1);

  }, 30000);

  // BEGIN PAISARULE_T7_REMINDER_SERVER_SHUTDOWN

  const retentionStop = Promise.all([
    prDeliveryLifecycle.stop(),
    usernameRetentionScheduler
      ? usernameRetentionScheduler.stop()
      : Promise.resolve(),

    prReminderServerLifecycle.stop(),
    prNotificationDispatcher.stop()
  ]);

  // END PAISARULE_T7_REMINDER_SERVER_SHUTDOWN

  // Close remote event subscriptions concurrently
  // with HTTP shutdown, instead of waiting for the
  // HTTP close event before stopping the listener.

  const remoteLogoutStop = stopRemoteLogoutOnce();

  const httpStop = new Promise((resolve, reject) => {

    server.close(error => {

      if (error) {
        reject(error);
      } else {
        resolve();
      }
    });

    if (
      typeof server.closeIdleConnections === "function"
    ) {
      server.closeIdleConnections();
    }
  });

  Promise.allSettled([
    retentionStop,
    remoteLogoutStop,
    httpStop
  ]).then(async outcomes => {

    const failed = outcomes.some(
      outcome => outcome.status === "rejected"
    );

    if (failed) {

      throw new Error(
        "SERVER_SHUTDOWN_COMPONENT_FAILED"
      );
    }

    if (
      dbPool &&
      typeof dbPool.end === "function"
    ) {
      await dbPool.end();
    }

    if (
      prMediaLockPool &&
      typeof prMediaLockPool.end === "function"
    ) {

      await prMediaLockPool.end();

    }

    clearTimeout(hardStop);

    console.log("SERVER_GRACEFUL_SHUTDOWN=COMPLETE");

    process.exit(0);

  }).catch(() => {

    clearTimeout(hardStop);

    console.error(
      "SERVER_GRACEFUL_SHUTDOWN=FAILED"
    );

    process.exit(1);
  });
}

// END PAISARULE_R481_E5_RETENTION_LIFECYCLE

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);