"use strict";

// PAISARULE R50E-R10
// Native-only IPC policy foundation.
// No actual Electron handler registration.
// No live authentication or business writes.

const CHANNELS = Object.freeze({
  SESSION_STATUS: "paisarule:cloud:session-status",
  CONNECTIVITY: "paisarule:cloud:connectivity"
});

function denied(status) {
  return Object.freeze({
    success: false,
    status
  });
}

function createNativeIpcContract({
  vault,
  transport,
  authorizeSender
} = {}) {

  if (
    typeof vault?.snapshot !== "function" ||
    typeof transport?.checkDatabaseHealth !== "function" ||
    typeof authorizeSender !== "function"
  ) {
    throw Error("TRUSTED_IPC_DEPENDENCIES_REQUIRED");
  }

  let healthPending = null;

  async function handle(sender, channel, ...args) {

    try {
      if (authorizeSender(sender) !== true) {
        return denied("IPC_SENDER_DENIED");
      }

      if (
        channel !== CHANNELS.SESSION_STATUS &&
        channel !== CHANNELS.CONNECTIVITY
      ) {
        return denied("IPC_OPERATION_DENIED");
      }

      // Both current operations accept no arguments.
      // Caller supplied identities, URLs and tokens
      // are not accepted.

      if (args.length !== 0) {
        return denied("IPC_INVALID_ARGUMENTS");
      }

      if (channel === CHANNELS.SESSION_STATUS) {

        const scope = vault.snapshot();

        if (!scope) {
          return Object.freeze({
            success: true,
            status: "NO_LOCAL_SESSION"
          });
        }

        // Local metadata is not proof of live
        // server authorization.

        return Object.freeze({
          success: true,
          status: "LOCAL_SESSION_PRESENT",
          ownerId: scope.ownerId,
          businessId: scope.businessId,
          branchId: scope.branchId,
          binding: scope.binding,
          expiresAt: scope.expiresAt
        });
      }

      if (!healthPending) {
        healthPending = Promise.resolve()
          .then(() =>
            transport.checkDatabaseHealth()
          )
          .then(result => {

            if (
              result?.success === true &&
              result.status ===
                "HEALTH_ENDPOINT_REACHABLE" &&
              result.httpStatus === 200
            ) {
              return Object.freeze({
                success: true,
                status:
                  "HEALTH_ENDPOINT_REACHABLE",
                httpStatus: 200
              });
            }

            return denied(
              "CONNECTION_UNAVAILABLE"
            );

          })
          .catch(() =>
            denied("CONNECTION_UNAVAILABLE")
          )
          .finally(() => {
            healthPending = null;
          });
      }

      return await healthPending;

    } catch {
      return denied("IPC_OPERATION_FAILED");
    }
  }

  return Object.freeze({ handle });
}

module.exports = Object.freeze({
  CHANNELS,
  createNativeIpcContract
});