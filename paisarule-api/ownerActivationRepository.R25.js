"use strict";

const {
  hashOwnerSetupToken
} = require("./registrationOwnerSetupToken");

const {
  hashOwnerPassword
} = require("./ownerPasswordSecurity");

const INVALID = Object.freeze({
  success:false,
  status:"INVALID_OR_EXPIRED_SETUP"
});

const ACTIVATED = Object.freeze({
  success:true,
  status:"OWNER_ACTIVATED"
});

function createAtomicOwnerActivationRepository({
  assertDatabaseIdentity
} = {}) {

  if (
    typeof assertDatabaseIdentity !== "function"
  ) {
    throw Error(
      "ACTIVATION_DATABASE_GUARD_REQUIRED"
    );
  }

  async function activate({
    pool,
    token,
    password
  } = {}) {

    if (
      !pool ||
      typeof pool.connect !== "function"
    ) {
      throw Error("DATABASE_POOL_REQUIRED");
    }

    let tokenHash;

    try {

      tokenHash=hashOwnerSetupToken(token);

    } catch {

      return INVALID;
    }

    if (!/^[0-9a-f]{64}$/.test(tokenHash)) {
      return INVALID;
    }

    // Retain the existing scrypt password policy.
    // Never store or return the plaintext password.

    const passwordHash =
      await hashOwnerPassword(password);

    const client = await pool.connect();

    let transactionStarted = false;
    let discard = false;

    async function invalid(){

      await client.query("ROLLBACK");
      transactionStarted=false;

      return INVALID;
    }

    async function requireOne(sql,params){

      const result=await client.query(
        sql,params
      );

      if (
        result.rowCount!==1 ||
        result.rows.length!==1
      ) {
        throw Error(
          "ACTIVATION_WRITE_NOT_CONFIRMED"
        );
      }
    }

    try {

      await client.query("BEGIN");
      transactionStarted=true;

      // Verify identity using the same connection
      // that executes every activation write.

      await assertDatabaseIdentity(client);

      await client.query(
        "SET LOCAL search_path = pg_catalog, public"
      );

      await client.query(
        "SET LOCAL lock_timeout = '5s'"
      );

      await client.query(
        "SET LOCAL statement_timeout = '15s'"
      );

      // Lock the approved application, invitation,
      // reserved username and existing business/branch.

      // Find the invitation identity without locking
      // the invitation ahead of its application.

      const tokenLookup=await client.query(`
        SELECT registration_intent_id

        FROM public.paisarule_owner_setup_invitations

        WHERE token_hash=$1

          AND consumed_at IS NULL

          AND revoked_at IS NULL

          AND expires_at > clock_timestamp()
      `,[tokenHash]);

      if(tokenLookup.rowCount!==1){
        return await invalid();
      }

      const lockedRegistrationId=
        tokenLookup.rows[0].registration_intent_id;

      // Match the application-first lock order
      // used by manual email requests and rotation.

      const applicationLock=await client.query(`
        SELECT registration_intent_id

        FROM public.paisarule_registration_applications

        WHERE registration_intent_id=$1::uuid

          AND approval_status='APPROVED'

        FOR UPDATE
      `,[lockedRegistrationId]);

      if(applicationLock.rowCount!==1){
        return await invalid();
      }

      // Revalidate the original token after acquiring
      // the application lock. A rotated token fails.

      const selected=await client.query(
        `SELECT
           i.registration_intent_id,
           a.business_id,
           a.branch_id,
           p.username

         FROM public.paisarule_owner_setup_invitations i

         JOIN public.paisarule_registration_applications a
           ON a.registration_intent_id =
              i.registration_intent_id

         JOIN public.paisarule_registration_application_profiles p
           ON p.registration_intent_id =
              a.registration_intent_id

         JOIN public.paisarule_owner_username_reservations u
           ON u.registration_intent_id =
              a.registration_intent_id
          AND u.username=p.username

         JOIN public.paisarule_businesses b
           ON b.registration_intent_id =
              a.registration_intent_id
          AND b.business_id=a.business_id

         JOIN public.paisarule_branches br
           ON br.registration_intent_id =
              a.registration_intent_id
          AND br.branch_id=a.branch_id
          AND br.business_id=b.business_id

         WHERE i.token_hash=$1
           AND i.registration_intent_id=$2::uuid
           AND i.consumed_at IS NULL
           AND i.revoked_at IS NULL
           AND i.expires_at > clock_timestamp()
           AND a.approval_status='APPROVED'
           AND u.reservation_status='PENDING'
           AND b.access_status='LOCKED'
           AND br.access_status='LOCKED'

           AND NOT EXISTS (
             SELECT 1
             FROM public.paisarule_owner_credentials c
             WHERE c.registration_intent_id =
                   a.registration_intent_id
           )

         FOR UPDATE OF i,a,p,u,b,br`,
        [tokenHash,lockedRegistrationId]
      );

      if (
        selected.rowCount!==1 ||
        selected.rows.length!==1
      ) {
        return await invalid();
      }

      const row=selected.rows[0];

      const id=row.registration_intent_id;

      // WRITE 1: create exactly one credential.
      // Recheck invitation expiry after row locks.

      const inserted=await client.query(
        `INSERT INTO
           public.paisarule_owner_credentials (
             registration_intent_id,
             password_hash,
             activated_at,
             created_at,
             updated_at
           )

         SELECT
           i.registration_intent_id,
           $2,
           clock_timestamp(),
           clock_timestamp(),
           clock_timestamp()

         FROM public.paisarule_owner_setup_invitations i

         WHERE i.registration_intent_id=$1
           AND i.token_hash=$3
           AND i.consumed_at IS NULL
           AND i.revoked_at IS NULL
           AND i.expires_at > clock_timestamp()

         ON CONFLICT (registration_intent_id)
         DO NOTHING

         RETURNING registration_intent_id`,
        [id,passwordHash,tokenHash]
      );

      if (
        inserted.rowCount!==1 ||
        inserted.rows.length!==1
      ) {
        return await invalid();
      }

      // WRITE 2: consume this exact invitation.

      const consumed=await client.query(
        `UPDATE public.paisarule_owner_setup_invitations
         SET consumed_at=clock_timestamp(),
             updated_at=clock_timestamp()

         WHERE registration_intent_id=$1
           AND token_hash=$2
           AND consumed_at IS NULL
           AND revoked_at IS NULL
           AND expires_at > clock_timestamp()

         RETURNING registration_intent_id`,
        [id,tokenHash]
      );

      if (
        consumed.rowCount!==1 ||
        consumed.rows.length!==1
      ) {
        return await invalid();
      }

      // WRITE 3: activate the reserved username.

      await requireOne(
        `UPDATE public.paisarule_owner_username_reservations

         SET reservation_status='ACTIVE',
             updated_at=clock_timestamp()

         WHERE registration_intent_id=$1
           AND username=$2
           AND reservation_status='PENDING'

         RETURNING registration_intent_id`,
        [id,row.username]
      );

      // WRITE 4: activate the existing business.

      await requireOne(
        `UPDATE public.paisarule_businesses

         SET access_status='ACTIVE',
             updated_at=clock_timestamp()

         WHERE registration_intent_id=$1
           AND business_id=$2
           AND access_status='LOCKED'

         RETURNING business_id`,
        [id,row.business_id]
      );

      // WRITE 5: activate the existing branch.
      // Business identity must match as well.

      await requireOne(
        `UPDATE public.paisarule_branches

         SET access_status='ACTIVE',
             updated_at=clock_timestamp()

         WHERE registration_intent_id=$1
           AND branch_id=$2
           AND business_id=$3
           AND access_status='LOCKED'

         RETURNING branch_id`,
        [id,row.branch_id,row.business_id]
      );

      // All five writes commit together.
      // No login session or subscription is created.

      await client.query("COMMIT");
      transactionStarted=false;

      return ACTIVATED;

    } catch {

      discard=true;

      if (transactionStarted) {

        try {
          await client.query("ROLLBACK");
        } catch {}
      }

      throw Error(
        "OWNER_ACTIVATION_FAILED_OR_UNCONFIRMED"
      );

    } finally {

      client.release(
        discard ? true : undefined
      );
    }
  }

  return Object.freeze({activate});
}

module.exports=Object.freeze({
  createAtomicOwnerActivationRepository
});