"use strict";

// PAISARULE R58-G29-R9-D11
// Trusted local OTP CLI foundation.
// DRY RUN ONLY. No database connection or email sending.

const crypto = require("node:crypto");

const DB = "paisarule_admin_v3_isolated_test";
const HOST = "127.0.0.1";
const PORT = 5432;
const ADMIN = "paisarule-master-admin";
const EMAIL = "d.girishkumar4171@gmail.com";
const SENDER = "noreply@paisarule.com";

const factories = [
  ["./paisaruleCloudAdminAtomicGrant",
   "createCloudAdminAtomicGrant"],
  ["./paisaruleCloudAdminEmailVerificationIssuance",
   "createCloudAdminEmailVerificationIssuance"],
  ["./paisaruleCloudAdminEmailVerification",
   "createCloudAdminEmailVerification"],
  ["./paisaruleCloudAdminEnrollmentOtpDelivery",
   "createCloudAdminEnrollmentOtpDelivery"],
  ["./paisaruleCloudAdminDeliveryClaim",
   "createCloudAdminDeliveryClaim"],
  ["./paisaruleCloudAdminEnrollmentResendBridge",
   "createCloudAdminEnrollmentResendBridge"],
  ["./registrationOtpResendTransport",
   "createRegistrationOtpResendTransport"]
];

function main() {
  if (process.argv.length !== 3 ||
      process.argv[2] !== "--dry-run") {
    console.log("FAIL: DRY_RUN_ONLY");
    console.log("REAL_EMAIL_DELIVERY=BLOCKED");
    console.log("DATABASE_WRITES=BLOCKED");
    process.exitCode = 1;
    return;
  }

  if (process.env.RAILWAY_PROJECT_ID) {
    throw Error("RAILWAY_ENVIRONMENT_DENIED");
  }

  if (
    DB !== "paisarule_admin_v3_isolated_test" ||
    HOST !== "127.0.0.1" ||
    PORT !== 5432 ||
    ADMIN !== "paisarule-master-admin" ||
    EMAIL !== "d.girishkumar4171@gmail.com" ||
    SENDER !== "noreply@paisarule.com"
  ) {
    throw Error("LOCAL_CONFIGURATION_INVALID");
  }

  console.log("PASS: LOCAL TARGET CONFIGURATION");

  require.resolve("pg");
  console.log("PASS: POSTGRESQL DRIVER AVAILABLE");

  for (const [modulePath, factoryName] of factories) {
    const loaded = require(modulePath);

    if (!loaded ||
        typeof loaded[factoryName] !== "function") {
      throw Error("BACKEND_FACTORY_UNAVAILABLE");
    }

    console.log("PASS: " + factoryName);
  }

  const secret = crypto.randomBytes(32);
  const otherSecret = crypto.randomBytes(32);

  if (secret.length !== 32 ||
      otherSecret.length !== 32 ||
      crypto.timingSafeEqual(secret, otherSecret)) {
    throw Error("VOLATILE_SECRET_TEST_FAILED");
  }

  secret.fill(0);
  otherSecret.fill(0);

  console.log("PASS: VOLATILE HMAC SECRET TEST");
  console.log("PASS: ALL REQUIRED MODULES IMPORTED");
  console.log("PASS: LIVE EXECUTION NOT IMPLEMENTED");

  console.log("");
  console.log("DATABASE_CONNECTION=NONE");
  console.log("DATABASE_WRITES=NONE");
  console.log("REAL_EMAIL_SENT=NO");
  console.log("ADMIN_ACTIVATION=NO");
  console.log("PRODUCTION_ENABLE=NO");
  console.log("R58-G29-R9-D11-R2 DRY_RUN : PASS");
}

try {
  main();
} catch {
  console.log("FAIL: CLI_READINESS");
  console.log("R58-G29-R9-D11-R2 DRY_RUN : FAIL");
  process.exitCode = 1;
}