"use strict";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const GMAIL =
  /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/;

async function loadRecoveryVerifiedRecipient(
  client,
  registrationIntentId
) {

  if(
    !client ||
    typeof client.query!=="function" ||
    typeof registrationIntentId!=="string" ||
    !UUID.test(registrationIntentId)
  ) {

    return null;
  }

  const id=registrationIntentId.toLowerCase();

  // Historical OTP evidence is checked against
  // registration time, not the current OTP expiry.
  //
  // No bearer token, OTP hash or password is loaded.

  const result=await client.query(`
    SELECT
      a.registration_intent_id,
      a.owner_email,
      a.approval_status,
      p.owner_name,
      p.business_name,
      p.branch_area,
      p.username,
      a.decline_reason,

      (
        SELECT count(*)::int
        FROM public.paisarule_registration_otp o

        JOIN public.paisarule_otp_request_events d
          ON d.request_id=o.request_id
         AND d.challenge_id=o.challenge_id

        WHERE o.registration_intent_id=
              a.registration_intent_id

          AND o.email=a.owner_email

          AND o.verified_at IS NOT NULL
          AND o.consumed_at IS NOT NULL
          AND o.revoked_at IS NULL

          AND d.delivery_status='SENT'

          AND o.issued_at < o.expires_at
          AND o.verified_at >= o.issued_at
          AND o.verified_at <= o.expires_at

          AND a.submitted_at >= o.verified_at
          AND o.consumed_at >= a.submitted_at

          AND i.consumed_at >= o.consumed_at

      ) AS verified_evidence_count

    FROM public.paisarule_registration_applications a

    JOIN public.paisarule_registration_intents i
      ON i.registration_intent_id=
         a.registration_intent_id
     AND i.email=a.owner_email

    JOIN public.paisarule_registration_application_profiles p
      ON p.registration_intent_id=
         a.registration_intent_id

    WHERE a.registration_intent_id=$1::uuid

      AND a.approval_status IN (
        'APPROVED','SELF_REGISTERED'
      )

      AND i.consumed_at IS NOT NULL
      AND i.revoked_at IS NULL

      AND i.consumed_at >= a.submitted_at
      AND i.consumed_at < i.expires_at

      AND i.consumed_at <= clock_timestamp()

  `,[id]);

  if(
    !result ||
    !Array.isArray(result.rows)
  ) {

    throw Error(
      "RECIPIENT_QUERY_RESULT_INVALID"
    );
  }

  if(
    result.rowCount!==1 ||
    result.rows.length!==1
  ) {

    return null;
  }

  const row=result.rows[0];

  if(
    row.registration_intent_id!==id ||
    !["APPROVED","SELF_REGISTERED"].includes(
      row.approval_status
    ) ||
    typeof row.owner_email!=="string" ||
    row.owner_email.length>254 ||
    !GMAIL.test(row.owner_email) ||
    row.verified_evidence_count!==1
  ) {

    return null;
  }

  return Object.freeze({
    verified:true,
    registrationIntentId:id,
    email:row.owner_email,
    approvalStatus:row.approval_status,
    ownerName:row.owner_name,
    businessName:row.business_name,
    branchName:row.branch_area,
    username:row.username,
    declineReason:row.decline_reason
  });
}

module.exports=Object.freeze({
  loadRecoveryVerifiedRecipient
});