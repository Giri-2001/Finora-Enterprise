"use strict";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createClaimedOwnerProfileLoader({
  pool,
  assertDatabaseIdentity
} = {}) {

  if (
    !pool ||
    typeof pool.connect !== "function" ||
    typeof assertDatabaseIdentity !== "function"
  ) {
    throw Error("PROFILE_DEPENDENCIES_REQUIRED");
  }

  return async function loadClaimedProfile({
    registrationIntentId,
    claimId,
    decision
  } = {}) {

    if (
      typeof registrationIntentId !== "string" ||
      !UUID.test(registrationIntentId) ||
      typeof claimId !== "string" ||
      !UUID.test(claimId) ||
      !["APPROVED","REJECTED"].includes(decision)
    ) {
      return null;
    }

    const client = await pool.connect();

    let discard = false;

    try {

      await client.query("BEGIN READ ONLY");

      await assertDatabaseIdentity(client);

      await client.query(
        "SET LOCAL statement_timeout = '10s'"
      );

      const common = `
        SELECT a.registration_intent_id,
               a.approval_status,
               a.owner_email,
               a.decline_reason,
               p.owner_name,
               p.business_name,
               p.branch_area,
               p.username
      `;

      const base = `
        FROM public.paisarule_registration_applications a
        JOIN public.paisarule_registration_application_profiles p
          ON p.registration_intent_id = a.registration_intent_id
        JOIN public.paisarule_owner_username_reservations u
          ON u.registration_intent_id = a.registration_intent_id
        JOIN public.paisarule_businesses b
          ON b.registration_intent_id =
             a.registration_intent_id
         AND b.business_id = a.business_id
        JOIN public.paisarule_branches br
          ON br.registration_intent_id =
             a.registration_intent_id
         AND br.branch_id = a.branch_id
         AND br.business_id = b.business_id
      `;

      let sql;

      if (decision === "APPROVED") {

        sql = common + `,
          i.token_hash,
          i.expires_at
        ` + base + `
          JOIN public.paisarule_owner_setup_invitations i
          ON i.registration_intent_id = a.registration_intent_id
          JOIN public.paisarule_owner_welcome_outbox o
          ON o.registration_intent_id = a.registration_intent_id
          WHERE a.registration_intent_id = $1
            AND a.approval_status = 'APPROVED'
            AND o.claim_id = $2::uuid
            AND o.delivery_status = 'SENDING'
            AND i.delivery_status = 'NOT_SENT'
            AND i.consumed_at IS NULL
            AND i.revoked_at IS NULL
            AND i.expires_at > clock_timestamp()
            AND u.reservation_status = 'PENDING'
            AND u.username = p.username
            AND b.access_status = 'LOCKED'
            AND br.access_status = 'LOCKED'
            AND NOT EXISTS (
              SELECT 1
              FROM public.paisarule_owner_credentials c
              WHERE c.registration_intent_id = $1
            )
        `;

      } else {

        sql = common + base + `
          JOIN public.paisarule_owner_rejection_outbox o
          ON o.registration_intent_id = a.registration_intent_id
          WHERE a.registration_intent_id = $1
            AND a.approval_status = 'REJECTED'
            AND o.claim_id = $2::uuid
            AND o.delivery_status = 'SENDING'
            AND u.reservation_status = 'CANCELLED'
            AND u.username = p.username
            AND b.access_status = 'LOCKED'
            AND br.access_status = 'LOCKED'
            AND a.decline_reason IS NOT NULL
        `;
      }

      const result = await client.query(
        sql,[registrationIntentId,claimId]
      );

      await client.query("COMMIT");

      if (result.rowCount !== 1) {
        return null;
      }

      const row = result.rows[0];

      return Object.freeze({
        registrationIntentId: row.registration_intent_id,
        approvalStatus: row.approval_status,
        email: row.owner_email,
        ownerName: row.owner_name,
        businessName: row.business_name,
        branchName: row.branch_area,
        username: row.username,
        declineReason: row.decline_reason,
        tokenHash: row.token_hash,
        expiresAt: row.expires_at
      });

    } catch (error) {

      const code = error && error.code;

      if (
        typeof code === "string" &&
        /^[A-Z0-9]{5}$/.test(code)
      ) {
        process.stderr.write(
          "PROFILE_SQLSTATE=" + code + "\n"
        );
      }

      discard = true;

      await client.query("ROLLBACK").catch(()=>{});

      throw Error("CLAIMED_PROFILE_LOAD_FAILED");

    } finally {

      client.release(discard ? true : undefined);
    }
  };
}

module.exports = Object.freeze({
  createClaimedOwnerProfileLoader
});