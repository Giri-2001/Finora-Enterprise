"use strict";

const {
  createAtomicRegistrationReviewRepository
} = require("./registrationAtomicReviewRepository");

const {
  createRegistrationCloudAdminReviewRoute
} = require("./registrationCloudAdminReviewRoute.R22");

const {
  createRegistrationAutoApprovalWorker
} = require("./registrationAutoApprovalWorker");

const {
  createRegistrationAutoApprovalScheduler
} = require("./registrationAutoApprovalScheduler");

function createRegistrationReviewRuntime({
  enabled = false,
  automaticEnabled = false,
  pool,
  registrationAuth,
  assertDatabaseIdentity,
  encryptionKey,
  keyId,
  onError = () => {}
} = {}) {

  // Disabled mode does not require secrets,
  // database connections or worker construction.

  if (enabled !== true) {

    if (automaticEnabled === true) {
      throw Error("MANUAL_RELEASE_GATE_REQUIRED");
    }

    return Object.freeze({
      enabled:false,
      automaticEnabled:false,

      handle:createRegistrationCloudAdminReviewRoute({
        enabled:false
      }),

      startAutomatic:()=>false,
      stopAutomatic:()=>false
    });
  }

  if (
    !pool ||
    typeof pool.connect !== "function" ||
    !registrationAuth ||
    typeof registrationAuth.authenticateWrite !== "function" ||
    typeof assertDatabaseIdentity !== "function" ||
    typeof onError !== "function"
  ) {
    throw Error("REVIEW_RUNTIME_DEPENDENCIES_REQUIRED");
  }

  const atomic =
    createAtomicRegistrationReviewRepository({
      assertDatabaseIdentity,
      encryptionKey,
      keyId
    });

  const handle =
    createRegistrationCloudAdminReviewRoute({
      enabled:true,
      pool,
      registrationAuth,

      review: input => atomic.review({
        ...input,
        pool
      })
    });

  let scheduler = null;

  if (automaticEnabled === true) {

    // The existing worker uses pool.query to select
    // pending candidates. Route that read through
    // the guarded database connection.

    const guardedSelectionPool = {

      async query(sql,params) {

        const client = await pool.connect();

        let discard = false;

        try {

          await client.query("BEGIN READ ONLY");

          await assertDatabaseIdentity(client);

          await client.query(
            "SET LOCAL search_path = pg_catalog, public"
          );

          await client.query(
            "SET LOCAL statement_timeout = '10s'"
          );

          const result = await client.query(
            sql,params
          );

          await client.query("COMMIT");

          return result;

        } catch {

          discard = true;

          await client.query("ROLLBACK")
            .catch(()=>{});

          throw Error(
            "AUTOMATIC_SELECTION_FAILED"
          );

        } finally {

          client.release(
            discard ? true : undefined
          );
        }
      }
    };

    const worker =
      createRegistrationAutoApprovalWorker({

        pool:guardedSelectionPool,

        review:async input => {

          const outcome =
            await atomic.reviewAutomatically({
              ...input,
              pool
            });

          // A candidate can become ineligible
          // between selection and locked review.

          if (outcome.status === "NOT_DUE") {

            return {
              success:false,
              status:"ALREADY_REVIEWED"
            };
          }

          return outcome;
        },

        // Never expose raw database errors.
        onError:()=>{
          try {
            onError(
              Error("AUTOMATIC_REVIEW_FAILED")
            );
          } catch {}
        },

        batchSize:25
      });

    scheduler =
      createRegistrationAutoApprovalScheduler({
        worker,
        intervalMs:60000,

        onError:()=>{
          try {
            onError(
              Error("AUTOMATIC_SCHEDULER_FAILED")
            );
          } catch {}
        }
      });
  }

  return Object.freeze({

    enabled:true,

    automaticEnabled:automaticEnabled === true,

    handle,

    startAutomatic(){

      if (!scheduler) return false;

      scheduler.start();
      return true;
    },

    stopAutomatic(){

      if (!scheduler) return false;

      scheduler.stop();
      return true;
    },

    async runAutomaticOnce(){

      if (!scheduler) {
        return {
          status:"AUTOMATIC_APPROVAL_DISABLED"
        };
      }

      return scheduler.runNow();
    }
  });
}

module.exports = Object.freeze({
  createRegistrationReviewRuntime
});