"use strict";

// PAISARULE C5-T2-R13-J5-B1
// Local isolated REVIEW activation preflight.
//
// This is a configuration guard, NOT proof of a live
// PostgreSQL connection. The same-connection isolation
// guard remains mandatory inside the review transaction.
//
// Does not activate routes or perform database writes.

const path = require("node:path");

function isIsolatedReviewStartupAllowed() {
  const env = process.env;

  if (process.platform !== "win32") {
    return false;
  }

  if (
    env.RAILWAY_PROJECT_ID ||
    env.RAILWAY_ENVIRONMENT_ID ||
    env.RAILWAY_SERVICE_ID ||
    env.CI === "true"
  ) {
    return false;
  }

  if (
    env.HOST !== "127.0.0.1" ||
    env.PORT !== "55440" ||
    env.PAISARULE_REGISTRATION_ADMIN_REVIEW_ENABLED
      !== "1"
  ) {
    return false;
  }

  const token =
    env.PAISARULE_REGISTRATION_ADMIN_LOCAL_TOKEN;

  if (
    typeof token !== "string" ||
    !/^[A-Za-z0-9_-]{43,128}$/.test(token)
  ) {
    return false;
  }

  if (
    typeof env.LOCALAPPDATA !== "string" ||
    !path.win32.isAbsolute(env.LOCALAPPDATA)
  ) {
    return false;
  }

  const connectionString = env.DATABASE_URL;

  if (
    typeof connectionString !== "string" ||
    connectionString.length > 4096
  ) {
    return false;
  }

  let databaseUrl;

  try {
    databaseUrl = new URL(connectionString);
  } catch {
    return false;
  }

  if (
    databaseUrl.protocol !== "postgresql:" &&
    databaseUrl.protocol !== "postgres:"
  ) {
    return false;
  }

  if (
    databaseUrl.hostname !== "127.0.0.1" ||
    databaseUrl.port !== "55438" ||
    databaseUrl.username !== "paisarule_schema_admin" ||
    !databaseUrl.password ||
    databaseUrl.pathname !==
      "/paisarule_registration_schema_test" ||
    databaseUrl.search !== "" ||
    databaseUrl.hash !== ""
  ) {
    return false;
  }

  return true;
}

module.exports = {
  isIsolatedReviewStartupAllowed
};