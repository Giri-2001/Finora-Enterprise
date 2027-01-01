"use strict";

const crypto=require("node:crypto");

const {
  readLoginAccess
}=require("./paisaruleSubscriberAccessRepository.T2.cjs");

const {
  verifyOwnerPassword
}=require("./ownerPasswordSecurity");

const INVALID=Object.freeze({
  success:false,
  status:"INVALID_CREDENTIALS"
});

const ALREADY_LOGGED_IN=Object.freeze({
  success:false,
  status:"ALREADY_LOGGED_IN"
});

const OWNER_SQL=`
  SELECT
    c.registration_intent_id AS owner_id,
    c.password_hash,
    a.business_id,
    a.branch_id,
    p.username

  FROM public.paisarule_owner_credentials c

  JOIN public.paisarule_registration_applications a
    ON a.registration_intent_id=
       c.registration_intent_id

  JOIN public.paisarule_registration_application_profiles p
    ON p.registration_intent_id=
       c.registration_intent_id

  JOIN public.paisarule_owner_username_reservations u
    ON u.registration_intent_id=
       c.registration_intent_id
   AND u.username=p.username

  JOIN public.paisarule_businesses b
    ON b.registration_intent_id=
       c.registration_intent_id
   AND b.business_id=a.business_id

  JOIN public.paisarule_branches br
    ON br.registration_intent_id=
       c.registration_intent_id
   AND br.branch_id=a.branch_id
   AND br.business_id=b.business_id

  WHERE p.username=$1
    AND a.approval_status IN ('APPROVED','SELF_REGISTERED')
    AND u.reservation_status='ACTIVE'
    AND b.access_status='ACTIVE'
    AND br.access_status='ACTIVE'
`;

function createOwnerLoginRepository({
  assertDatabaseIdentity,
  remoteLogoutConflict=null
}={}){

  if(
    remoteLogoutConflict!==null &&
    typeof remoteLogoutConflict?.prepare!=="function"
  ){
    throw Error("INVALID_REMOTE_LOGOUT_CONFIGURATION");
  }

  if(
    typeof assertDatabaseIdentity!=="function"
  ){
    throw Error("LOGIN_DATABASE_GUARD_REQUIRED");
  }

  async function login({
    pool,
    username,
    password,
    context=null
  }={}){

    if(
      typeof username!=="string" ||
      typeof password!=="string"
    ){
      return INVALID;
    }

    username=username.trim().toLowerCase();

    if(
      !/^[a-z0-9._]{3,64}$/.test(username) ||
      password.length<12 ||
      password.length>128 ||
      Buffer.byteLength(password,"utf8")>256 ||
      /[\u0000-\u001f\u007f]/.test(password)
    ){
      return INVALID;
    }

    if(
      !pool ||
      typeof pool.connect!=="function"
    ){
      throw Error("DATABASE_POOL_REQUIRED");
    }

    const client=await pool.connect();

    let inTransaction=false;
    let discard=false;

    async function rollback(result){

      await client.query("ROLLBACK");

      inTransaction=false;

      return result;
    }

    try{

      await client.query("BEGIN");

      inTransaction=true;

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

      // Read the authoritative password hash.
      // Do not lock the owner during initial scrypt.

      const initial=await client.query(
        OWNER_SQL,[username]
      );

      if(initial.rowCount!==1){

        return await rollback(INVALID);
      }

      const original=initial.rows[0];

      const passwordValid=
        await verifyOwnerPassword(
          password,
          original.password_hash
        );

      if(!passwordValid){

        return await rollback(INVALID);
      }

      // Serialize session issuance for this owner.
      // Recheck all account eligibility and the
      // verified password hash after acquiring locks.

      const locked=await client.query(
        OWNER_SQL+
        " FOR UPDATE OF c,a,p,u,b,br",
        [username]
      );

      if(locked.rowCount!==1){

        return await rollback(INVALID);
      }

      const owner=locked.rows[0];

      if(
        owner.owner_id!==original.owner_id ||
        owner.branch_id!==original.branch_id ||
        owner.business_id!==original.business_id ||
        owner.password_hash!==original.password_hash
      ){

        return await rollback(INVALID);
      }

      // TASK2: Password verified and owner row locked.
      // Do not create or recover a session during a restriction.

      const subscriberAccess =
        await readLoginAccess(client,owner.owner_id);

      if (subscriberAccess.allowed !== true) {

        return await rollback({
          success:false,
          status:subscriberAccess.status,
          startsAt:subscriberAccess.startsAt,
          endsAt:subscriberAccess.endsAt
        });
      }

      // Only expired sessions may be automatically
      // revoked. Never revoke an active session.

      await client.query(
        `UPDATE public.paisarule_owner_sessions

         SET revoked_at=clock_timestamp(),
             updated_at=clock_timestamp()

         WHERE owner_id=$1
           AND revoked_at IS NULL
           AND expires_at<=clock_timestamp()`,
        [owner.owner_id]
      );

      const existing=await client.query(
        `SELECT session_id
         FROM public.paisarule_owner_sessions

         WHERE owner_id=$1
           AND revoked_at IS NULL

         FOR UPDATE`,
        [owner.owner_id]
      );

      if(existing.rowCount>0){

        if(
          existing.rowCount===1 &&
          remoteLogoutConflict!==null &&
          context?.trustedIngress===true
        ){

          // Password already verified.
          // Authoritative owner locks already held.

          const recovery=
            await remoteLogoutConflict.prepare({

              client,

              owner,

              targetSessionId:
                String(existing.rows[0].session_id),

              context
            });

          // Confirm intent and rate-counter persistence
          // before exposing any recovery token.

          await client.query("COMMIT");

          inTransaction=false;

          return recovery;
        }

        return await rollback(
          ALREADY_LOGGED_IN
        );
      }

      // Generate a cryptographically random token.
      // Only its digest is persisted.

      const token=crypto.randomBytes(32)
        .toString("hex");

      const digest=crypto.createHash("sha256")
        .update(token,"utf8")
        .digest("hex");

      const sessionId=crypto.randomUUID();

      const inserted=await client.query(
        `INSERT INTO public.paisarule_owner_sessions (
           session_id,
           owner_id,
           branch_id,
           token_digest,
           created_at,
           expires_at,
           updated_at
         )

         VALUES (
           $1,$2,$3,$4,
           clock_timestamp(),
           clock_timestamp()+interval '60 minutes',
           clock_timestamp()
         )

         ON CONFLICT DO NOTHING

         RETURNING session_id,expires_at`,
        [
          sessionId,
          owner.owner_id,
          owner.branch_id,
          digest
        ]
      );

      if(inserted.rowCount!==1){

        return await rollback({
          success:false,
          status:"SESSION_ISSUANCE_CONFLICT"
        });
      }

      const expiry=
        new Date(inserted.rows[0].expires_at);

      if(!Number.isFinite(expiry.getTime())){

        throw Error("INVALID_SESSION_EXPIRY");
      }

      await client.query("COMMIT");

      inTransaction=false;

      // Token may be returned to the authenticated
      // client only after a confirmed commit.

      return Object.freeze({
        success:true,
        status:"OWNER_LOGGED_IN",
        role:"OWNER",
        ownerId:owner.owner_id,
        businessId:owner.business_id,
        branchId:owner.branch_id,
        username:owner.username,
        sessionId,
        sessionToken:token,
        expiresAt:expiry.toISOString()
      });

    }catch{

      discard=true;

      if(inTransaction){

        await client.query("ROLLBACK")
          .catch(()=>{});
      }

      throw Error(
        "OWNER_LOGIN_FAILED_OR_UNCONFIRMED"
      );

    }finally{

      client.release(
        discard ? true : undefined
      );
    }
  }

  return Object.freeze({login});
}

module.exports=Object.freeze({
  createOwnerLoginRepository
});