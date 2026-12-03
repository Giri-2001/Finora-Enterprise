"use strict";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const SELECTION_SQL = `
  SELECT registration_intent_id, decision
  FROM (
    SELECT o.registration_intent_id,
           o.created_at,
           'APPROVED'::text AS decision
    FROM public.paisarule_owner_welcome_outbox o

    JOIN public.paisarule_registration_applications a
      ON a.registration_intent_id =
         o.registration_intent_id

    JOIN public.paisarule_owner_setup_invitations i
      ON i.registration_intent_id =
         o.registration_intent_id

    WHERE o.delivery_status = 'NOT_SENT'
      AND i.delivery_status = 'NOT_SENT'
      AND a.approval_status = 'APPROVED'
      AND i.consumed_at IS NULL
      AND i.revoked_at IS NULL
      AND i.expires_at > clock_timestamp()
      AND NOT EXISTS (
        SELECT 1
        FROM public.paisarule_owner_credentials c
        WHERE c.registration_intent_id =
              o.registration_intent_id
      )

    UNION ALL

    SELECT o.registration_intent_id,
           o.created_at,
           'REJECTED'::text AS decision
    FROM public.paisarule_owner_rejection_outbox o

    JOIN public.paisarule_registration_applications a
      ON a.registration_intent_id =
         o.registration_intent_id

    WHERE o.delivery_status = 'NOT_SENT'
      AND a.approval_status = 'REJECTED'

  ) pending_delivery

  ORDER BY created_at, registration_intent_id

  LIMIT $1
`;

function createOwnerEmailPollingRuntime({
  enabled = false,
  pool,
  assertDatabaseIdentity,
  deliveryWorker,
  recoveryWorker,
  intervalMs = 30000,
  batchSize = 25,
  onError = () => {},
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval
} = {}) {

  if (enabled !== true) {

    return Object.freeze({
      enabled:false,
      start:()=>false,
      stop:()=>false,
      runOnce:async()=>({
        success:false,
        status:"EMAIL_POLLING_DISABLED"
      })
    });
  }

  if (
    !pool ||
    typeof pool.connect !== "function" ||
    typeof assertDatabaseIdentity !== "function" ||
    !deliveryWorker ||
    typeof deliveryWorker.deliver !== "function" ||
    !recoveryWorker ||
    typeof recoveryWorker.recover !== "function" ||
    typeof onError !== "function" ||
    typeof setIntervalFn !== "function" ||
    typeof clearIntervalFn !== "function" ||
    !Number.isInteger(intervalMs) ||
    intervalMs < 10000 ||
    intervalMs > 3600000 ||
    !Number.isInteger(batchSize) ||
    batchSize < 1 ||
    batchSize > 100
  ) {
    throw Error("EMAIL_POLLING_DEPENDENCIES_INVALID");
  }

  let running = false;
  let timer = null;
  let generation = 0;

  function notify(code) {
    try {
      onError(Error(code));
    } catch {}
  }

  async function selectPending() {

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
        SELECTION_SQL,[batchSize]
      );

      if (
        !Array.isArray(result.rows) ||
        result.rows.length > batchSize
      ) {
        throw Error("PENDING_SELECTION_INVALID");
      }

      await client.query("COMMIT");

      return result.rows;

    } catch {

      discard = true;

      await client.query("ROLLBACK")
        .catch(()=>{});

      throw Error("EMAIL_SELECTION_FAILED");

    } finally {

      client.release(discard ? true : undefined);
    }
  }

  async function runOnce() {

    if (running) {

      return {
        success:false,
        status:"EMAIL_POLLING_ALREADY_RUNNING"
      };
    }

    running = true;

    const cycleGeneration = generation;

    const summary = {
      success:true,
      status:"EMAIL_POLLING_COMPLETED",
      selected:0,
      attempted:0,
      accepted:0,
      failed:0,
      uncertain:0,
      skipped:0,
      unconfirmed:0,
      recovered:0
    };

    try {

      // Recover abandoned claims without sending mail.

      const recovery =
        await recoveryWorker.recover({
          authorized:true
        });

      if (!recovery || recovery.success !== true) {

        notify("EMAIL_RECOVERY_UNCONFIRMED");

        return {
          ...summary,
          success:false,
          status:"EMAIL_RECOVERY_UNCONFIRMED"
        };
      }

      summary.recovered =
        Number.isInteger(recovery.recovered)
          ? recovery.recovered
          : 0;

      if (cycleGeneration !== generation) {
        return {
          ...summary,
          status:"EMAIL_POLLING_STOPPED"
        };
      }

      const rows = await selectPending();

      summary.selected = rows.length;

      const seen = new Set();

      for (const row of rows) {

        if (cycleGeneration !== generation) {

          summary.status="EMAIL_POLLING_STOPPED";
          break;
        }

        if (
          !row ||
          typeof row.registration_intent_id !== "string" ||
          !UUID.test(row.registration_intent_id) ||
          !["APPROVED","REJECTED"].includes(row.decision)
        ) {

          summary.unconfirmed++;
          continue;
        }

        const id =
          row.registration_intent_id.toLowerCase();

        const key =
          row.decision + ":" + id;

        if (seen.has(key)) {

          summary.skipped++;
          continue;
        }

        seen.add(key);

        summary.attempted++;

        try {

          // The actual worker owns atomic claim fencing.
          // Selection itself never authorizes a send.

          const result = await deliveryWorker.deliver({
            authorized:true,
            registrationIntentId:id,
            decision:row.decision
          });

          switch (result && result.status) {

            case "PROVIDER_ACCEPTED":

              if (result.success === true) {
                summary.accepted++;
              } else {
                summary.unconfirmed++;
              }

              break;

            case "DELIVERY_FAILED":
              summary.failed++;
              break;

            case "DELIVERY_UNCERTAIN":
              summary.uncertain++;
              break;

            case "OUTBOX_NOT_CLAIMABLE":
              summary.skipped++;
              break;

            default:
              summary.unconfirmed++;
          }

        } catch {

          summary.unconfirmed++;
          notify("OWNER_EMAIL_DELIVERY_UNCONFIRMED");
        }
      }

      summary.success =
        summary.unconfirmed === 0;

      if (
        !summary.success &&
        summary.status === "EMAIL_POLLING_COMPLETED"
      ) {
        summary.status =
          "EMAIL_POLLING_PARTIALLY_UNCONFIRMED";
      }

      return Object.freeze(summary);

    } catch {

      notify("EMAIL_POLLING_CYCLE_FAILED");

      return {
        ...summary,
        success:false,
        status:"EMAIL_POLLING_CYCLE_FAILED"
      };

    } finally {

      running = false;
    }
  }

  function start() {

    if (timer !== null) return false;

    timer = setIntervalFn(
      ()=>{
        void runOnce();
      },
      intervalMs
    );

    return true;
  }

  function stop() {

    // Prevent a running cycle from starting
    // additional deliveries after stop is requested.
    // An already active delivery may finish.

    generation++;

    if (timer === null) return false;

    clearIntervalFn(timer);
    timer = null;

    return true;
  }

  return Object.freeze({
    enabled:true,
    start,
    stop,
    runOnce
  });
}

module.exports = Object.freeze({
  createOwnerEmailPollingRuntime
});