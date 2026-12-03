"use strict";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const GMAIL =
  /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/i;

const TERMINAL_LEGACY = new Set([
  "PROVIDER_ACCEPTED",
  "DELIVERY_FAILED"
]);

function validId(value) {

  return typeof value==="string" &&
    UUID.test(value);
}

function one(result,code) {

  if(
    !result ||
    result.rowCount!==1 ||
    !Array.isArray(result.rows) ||
    result.rows.length!==1
  ) {

    throw Error(code);
  }

  return result.rows[0];
}

function createEmailPreparationAdapter({
  rotation,
  loadVerifiedRecipient
}={}) {

  if(
    !rotation ||
    typeof rotation.prepare!=="function" ||
    typeof loadVerifiedRecipient!=="function"
  ) {

    throw Error(
      "PREPARATION_DEPENDENCIES_REQUIRED"
    );
  }

  // This adapter deliberately owns no pool.
  // The R5 repository owns BEGIN and COMMIT.
  // All operations use its locked client.

  async function prepareDelivery(
    client,
    input={}
  ) {

    if(
      !client ||
      typeof client.query!=="function" ||
      !validId(input.deliveryId) ||
      !validId(input.registrationIntentId) ||
      !["APPROVED","REJECTED"].includes(
        input.decision
      ) ||
      !["RETRY","RESEND"].includes(
        input.action
      ) ||
      typeof input.recipientEmail!=="string" ||
      input.recipientEmail.length>254 ||
      !GMAIL.test(input.recipientEmail)
    ) {

      throw Error(
        "PREPARATION_INPUT_INVALID"
      );
    }

    const id=
      input.registrationIntentId.toLowerCase();

    const deliveryId=
      input.deliveryId.toLowerCase();

    // Ensure this adapter is called within
    // the same authorized request transaction.

    const delivery=one(
      await client.query(`
        SELECT delivery_id,
               registration_intent_id,
               decision,
               delivery_kind,
               template_kind,
               recipient_email,
               requested_by,
               delivery_status
        FROM public.paisarule_owner_email_deliveries
        WHERE delivery_id=$1::uuid
        FOR UPDATE
      `,[deliveryId]),
      "QUEUED_DELIVERY_REQUIRED"
    );

    if(
      delivery.registration_intent_id!==id ||
      delivery.decision!==input.decision ||
      delivery.delivery_kind!==input.action ||
      delivery.template_kind!==input.templateKind ||
      delivery.recipient_email!==input.recipientEmail ||
      delivery.requested_by!==input.actorId ||
      delivery.delivery_status!=="QUEUED"
    ) {

      throw Error(
        "DELIVERY_CONTEXT_MISMATCH"
      );
    }

    const application=one(
      await client.query(`
        SELECT registration_intent_id,
               approval_status,
               owner_email,
               decline_reason
        FROM public.paisarule_registration_applications
        WHERE registration_intent_id=$1::uuid
        FOR UPDATE
      `,[id]),
      "REGISTRATION_REQUIRED"
    );

    if(
      application.approval_status!==input.decision ||
      application.owner_email!==input.recipientEmail
    ) {

      throw Error(
        "APPLICATION_CONTEXT_MISMATCH"
      );
    }

    // Do not infer Gmail verification from
    // Gmail address format alone.

    const recipient=
      await loadVerifiedRecipient(
        client,id
      );

    if(
      !recipient ||
      recipient.verified!==true ||
      recipient.registrationIntentId!==id ||
      recipient.email!==application.owner_email
    ) {

      throw Error(
        "VERIFIED_RECIPIENT_REQUIRED"
      );
    }

    // Never prepare V2 manual delivery while
    // the legacy automatic outbox is unresolved.

    const welcome=await client.query(`
      SELECT delivery_status
      FROM public.paisarule_owner_welcome_outbox
      WHERE registration_intent_id=$1::uuid
      FOR UPDATE
    `,[id]);

    const rejection=await client.query(`
      SELECT delivery_status
      FROM public.paisarule_owner_rejection_outbox
      WHERE registration_intent_id=$1::uuid
      FOR UPDATE
    `,[id]);

    for(const result of [welcome,rejection]) {

      if(
        !result ||
        !Array.isArray(result.rows) ||
        result.rows.length>1
      ) {

        throw Error(
          "LEGACY_OUTBOX_STATE_UNCONFIRMED"
        );
      }

      for(const row of result.rows) {

        if(
          !TERMINAL_LEGACY.has(
            row.delivery_status
          )
        ) {

          throw Error(
            "LEGACY_DELIVERY_RECONCILIATION_REQUIRED"
          );
        }
      }
    }

    if(
      input.decision==="APPROVED" &&
      rejection.rowCount!==0
    ) {

      throw Error(
        "LEGACY_DECISION_CONFLICT"
      );
    }

    if(
      input.decision==="REJECTED" &&
      welcome.rowCount!==0
    ) {

      throw Error(
        "LEGACY_DECISION_CONFLICT"
      );
    }

    const invitationResult=await client.query(`
      SELECT token_hash,
             delivery_status,
             consumed_at,
             revoked_at
      FROM public.paisarule_owner_setup_invitations
      WHERE registration_intent_id=$1::uuid
      FOR UPDATE
    `,[id]);

    if(
      !Array.isArray(invitationResult.rows) ||
      invitationResult.rows.length>1
    ) {

      throw Error(
        "INVITATION_STATE_UNCONFIRMED"
      );
    }

    const invitation=
      invitationResult.rows[0] || null;

    const credentials=await client.query(`
      SELECT registration_intent_id
      FROM public.paisarule_owner_credentials
      WHERE registration_intent_id=$1::uuid
      FOR UPDATE
    `,[id]);

    if(
      !Array.isArray(credentials.rows) ||
      credentials.rows.length>1
    ) {

      throw Error(
        "ACTIVATION_STATE_UNCONFIRMED"
      );
    }

    const activated=
      credentials.rows.length===1;

    let expectedTemplate;

    if(input.decision==="REJECTED") {

      if(
        activated ||
        invitation!==null ||
        typeof application.decline_reason!=="string" ||
        application.decline_reason.trim().length<10 ||
        application.decline_reason.length>500
      ) {

        throw Error(
          "REJECTION_STATE_INVALID"
        );
      }

      expectedTemplate="REJECTION_NOTICE";

    } else if(activated) {

      if(
        !invitation ||
        invitation.consumed_at===null
      ) {

        throw Error(
          "ACTIVATED_INVITATION_STATE_INVALID"
        );
      }

      expectedTemplate=
        "APPROVAL_CONFIRMATION";

    } else {

      if(
        !invitation ||
        invitation.consumed_at!==null ||
        invitation.revoked_at!==null ||
        ![
          "NOT_SENT",
          "PROVIDER_ACCEPTED",
          "DELIVERY_FAILED"
        ].includes(invitation.delivery_status)
      ) {

        throw Error(
          "INVITATION_NOT_ROTATABLE"
        );
      }

      expectedTemplate="OWNER_SETUP";
    }

    if(input.templateKind!==expectedTemplate) {

      throw Error(
        "OWNER_STATE_CHANGED_REFRESH_REQUIRED"
      );
    }

    const clock=one(
      await client.query(`
        SELECT clock_timestamp() AS db_now
      `),
      "DATABASE_CLOCK_UNCONFIRMED"
    );

    const prepared=rotation.prepare({
      registrationIntentId:id,
      recipientEmail:recipient.email,
      decision:input.decision,
      templateKind:expectedTemplate,
      activated,
      databaseNow:new Date(clock.db_now),
      previousTokenHash:
        invitation ? invitation.token_hash : null
    });

    if(
      !prepared ||
      prepared.success!==true ||
      prepared.templateKind!==expectedTemplate ||
      prepared.rotateInvitation!==
        (expectedTemplate==="OWNER_SETUP")
    ) {

      throw Error(
        "INVITATION_PREPARATION_UNCONFIRMED"
      );
    }

    if(prepared.rotateInvitation) {

      // Replace old hash atomically.
      // Old links cannot authenticate
      // against the newly stored hash.
      //
      // Do not modify legacy outbox records.

      const updated=one(
        await client.query(`
          UPDATE public.paisarule_owner_setup_invitations
          SET token_hash=$2,
              issued_at=$3::timestamptz,
              expires_at=$4::timestamptz,
              delivery_status='NOT_SENT',
              provider_message_id=NULL,
              updated_at=clock_timestamp()
          WHERE registration_intent_id=$1::uuid
            AND token_hash=$5
            AND consumed_at IS NULL
            AND revoked_at IS NULL
            AND delivery_status IN (
              'NOT_SENT',
              'PROVIDER_ACCEPTED',
              'DELIVERY_FAILED'
            )
            AND NOT EXISTS (
              SELECT 1
              FROM public.paisarule_owner_credentials c
              WHERE c.registration_intent_id=$1::uuid
            )
          RETURNING registration_intent_id
        `,[
          id,
          prepared.tokenHash,
          prepared.issuedAt,
          prepared.expiresAt,
          prepared.previousTokenHash
        ]),
        "INVITATION_ROTATION_CONFLICT"
      );

      if(updated.registration_intent_id!==id) {

        throw Error(
          "INVITATION_ROTATION_ID_MISMATCH"
        );
      }
    }

    const inserted=one(
      await client.query(`
        INSERT INTO
          public.paisarule_owner_email_payloads (
            delivery_id,
            registration_intent_id,
            template_kind,
            encrypted_payload,
            invitation_token_hash,
            invitation_expires_at
          )
        VALUES (
          $1::uuid,
          $2::uuid,
          $3,
          $4::jsonb,
          $5,
          $6::timestamptz
        )
        RETURNING delivery_id
      `,[
        deliveryId,
        id,
        expectedTemplate,
        prepared.rotateInvitation
          ? JSON.stringify(
              prepared.encryptedPayload
            )
          : null,
        prepared.rotateInvitation
          ? prepared.tokenHash
          : null,
        prepared.rotateInvitation
          ? prepared.expiresAt
          : null
      ]),
      "EMAIL_PAYLOAD_INSERT_UNCONFIRMED"
    );

    if(inserted.delivery_id!==deliveryId) {

      throw Error(
        "PAYLOAD_DELIVERY_ID_MISMATCH"
      );
    }

    // No token, hash or encrypted payload
    // may enter an Admin API response.

    return Object.freeze({
      success:true,
      deliveryId,
      templateKind:expectedTemplate
    });
  }

  return prepareDelivery;
}

module.exports=Object.freeze({
  createEmailPreparationAdapter
});