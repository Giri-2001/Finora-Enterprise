"use strict";

const {
  loadVerifiedRecipient
}=require("./ownerVerifiedEmailRecipient.D521.js");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const USERNAME =
  /^[a-z0-9._]{3,64}$/;

const GMAIL =
  /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/;

function normalizeIdentity(username,email){

  if(
    typeof username!=="string" ||
    typeof email!=="string" ||
    username.length>128 ||
    email.length>254
  ){
    return null;
  }

  username=username.trim().toLowerCase();
  email=email.trim().toLowerCase();

  if(
    !USERNAME.test(username) ||
    !GMAIL.test(email)
  ){
    return null;
  }

  return Object.freeze({username,email});
}

const LOOKUP_SQL=`
SELECT
  c.registration_intent_id::text AS owner_id,
  u.username
FROM public.paisarule_owner_credentials c

JOIN public.paisarule_registration_applications a
  ON a.registration_intent_id=c.registration_intent_id

JOIN public.paisarule_registration_application_profiles p
  ON p.registration_intent_id=c.registration_intent_id

JOIN public.paisarule_owner_username_reservations u
  ON u.registration_intent_id=c.registration_intent_id
 AND u.username=p.username

JOIN public.paisarule_businesses b
  ON b.registration_intent_id=c.registration_intent_id
 AND b.business_id=a.business_id

JOIN public.paisarule_branches br
  ON br.registration_intent_id=c.registration_intent_id
 AND br.branch_id=a.branch_id
 AND br.business_id=b.business_id

WHERE u.username=$1
  AND a.owner_email=$2
  AND a.approval_status='APPROVED'
  AND u.reservation_status='ACTIVE'
  AND b.access_status='ACTIVE'
  AND br.access_status='ACTIVE'
LIMIT 2
`;

function createRecoveryIdentityLookup({
  verifiedRecipient=loadVerifiedRecipient
}={}){

  if(typeof verifiedRecipient!=="function"){
    throw Error("VERIFIED_RECIPIENT_REQUIRED");
  }

  async function lookup(client,input){

    const identity=normalizeIdentity(
      input?.username,
      input?.email
    );

    if(!identity){
      return null;
    }

    if(
      !client ||
      typeof client.query!=="function"
    ){
      throw Error("DATABASE_CLIENT_REQUIRED");
    }

    const result=await client.query(
      LOOKUP_SQL,
      [identity.username,identity.email]
    );

    if(
      !result ||
      !Array.isArray(result.rows)
    ){
      throw Error("INVALID_RECOVERY_QUERY");
    }

    if(
      result.rowCount!==1 ||
      result.rows.length!==1
    ){
      return null;
    }

    const row=result.rows[0];

    if(
      typeof row.owner_id!=="string" ||
      !UUID.test(row.owner_id) ||
      row.username!==identity.username
    ){
      return null;
    }

    const recipient=await verifiedRecipient(
      client,
      row.owner_id
    );

    if(
      !recipient ||
      recipient.verified!==true ||
      recipient.approvalStatus!=="APPROVED" ||
      recipient.registrationIntentId!==row.owner_id ||
      recipient.username!==identity.username ||
      recipient.email!==identity.email
    ){
      return null;
    }

    // Internal result only.
    // Never serialize this object to the browser.

    return Object.freeze({
      ownerId:row.owner_id,
      username:recipient.username,
      recipientEmail:recipient.email
    });
  }

  return Object.freeze({lookup});
}

module.exports=Object.freeze({
  normalizeIdentity,
  createRecoveryIdentityLookup
});