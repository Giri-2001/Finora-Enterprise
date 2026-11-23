"use strict";

// PAISARULE D452
// Trusted internal approved-owner finalization.
// No HTTP listener, scheduler or external email sending.
//
// The three supplied operations MUST use the supplied
// transaction client and implement persistent idempotency.
// queueWelcome writes a durable outbox record, NOT email.
//
// Do not substitute SELF_REGISTERED activation here.

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createApprovedOwnerFinalization({
  pool,
  assertIsolatedClient,
  activateApprovedOwner,
  createSetupInvitation,
  queueWelcome
} = {}) {
  if (!pool || typeof pool.connect !== "function") {
    throw new Error("DATABASE_POOL_REQUIRED");
  }

  for (const [name, fn] of Object.entries({
    assertIsolatedClient,
    activateApprovedOwner,
    createSetupInvitation,
    queueWelcome
  })) {
    if (typeof fn !== "function") {
      throw new Error("TRUSTED_ADAPTER_REQUIRED_" + name);
    }
  }

  async function finalize({ registrationIntentId } = {}) {
    if (
      typeof registrationIntentId !== "string" ||
      !UUID.test(registrationIntentId)
    ) {
      throw new Error("INVALID_REGISTRATION_INTENT_ID");
    }

    const client = await pool.connect();
    let inTransaction = false;

    try {
      await client.query("BEGIN");
      inTransaction = true;

      // Same-connection identity verification must precede
      // any lookup, locking or writes.
      await assertIsolatedClient(client);

      const selected = await client.query(
        `SELECT registration_intent_id, approval_status
           FROM public.paisarule_registration_applications
          WHERE registration_intent_id = $1
          FOR UPDATE`,
        [registrationIntentId]
      );

      if (!selected || !Array.isArray(selected.rows) ||
          selected.rows.length !== 1) {
        await client.query("ROLLBACK");
        inTransaction = false;
        return Object.freeze({ status: "NOT_FOUND" });
      }

      if (selected.rows[0].approval_status !== "APPROVED") {
        await client.query("ROLLBACK");
        inTransaction = false;
        return Object.freeze({ status: "NOT_APPROVED" });
      }

      // The activation adapter must atomically implement:
      // CREATED, or ALREADY_FINALIZED, based on persistent
      // database state (not process-local memory).
      const activation = await activateApprovedOwner({
        client,
        registrationIntentId
      });

      if (activation?.status === "ALREADY_FINALIZED") {
        await client.query("ROLLBACK");
        inTransaction = false;
        return Object.freeze({ status: "ALREADY_FINALIZED" });
      }

      if (activation?.status !== "CREATED") {
        throw new Error("APPROVED_OWNER_ACTIVATION_FAILED");
      }

      const invitation = await createSetupInvitation({
        client,
        registrationIntentId
      });

      // Token/link must remain inside trusted adapters.
      if (invitation?.status !== "CREATED") {
        throw new Error("SETUP_INVITATION_FAILED");
      }

      const queued = await queueWelcome({
        client,
        registrationIntentId
      });

      if (queued?.status !== "QUEUED") {
        throw new Error("WELCOME_OUTBOX_FAILED");
      }

      await client.query("COMMIT");
      inTransaction = false;

      // Never return invitation secrets, email or setup URL.
      return Object.freeze({
        status: "FINALIZED",
        welcome: "QUEUED"
      });
    } catch (error) {
      if (inTransaction) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // Original failure remains authoritative.
        }
      }
      throw error;
    } finally {
      client.release();
    }
  }

  return Object.freeze({ finalize });
}

module.exports = Object.freeze({
  createApprovedOwnerFinalization
});