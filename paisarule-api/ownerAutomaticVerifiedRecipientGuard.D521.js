"use strict";

const UUID=
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createAutomaticVerifiedRecipientGuard({
  loadVerifiedRecipient
}={}){

  if(
    typeof loadVerifiedRecipient!=="function"
  ){

    throw Error(
      "VERIFIED_RECIPIENT_LOADER_REQUIRED"
    );
  }

  async function requireVerifiedRecipient(
    client,
    {
      registrationIntentId,
      decision,
      expectedEmail
    }={}
  ){

    if(

      !client ||
      typeof client.query!=="function" ||

      typeof registrationIntentId!=="string" ||
      !UUID.test(registrationIntentId) ||

      ![
        "APPROVED","REJECTED"
      ].includes(decision)

    ){

      throw Error(
        "AUTOMATIC_RECIPIENT_CONTEXT_INVALID"
      );
    }

    const profile=await loadVerifiedRecipient(
      client,
      registrationIntentId.toLowerCase()
    );

    if(

      !profile ||
      profile.verified!==true ||

      profile.registrationIntentId!==
        registrationIntentId.toLowerCase() ||

      profile.approvalStatus!==decision ||

      typeof profile.email!=="string" ||

      profile.email.length>254 ||

      !/^[a-z0-9][a-z0-9._+-]*@gmail\.com$/
        .test(profile.email) ||

      (
        expectedEmail!==undefined &&
        expectedEmail!==profile.email
      )

    ){

      throw Error(
        "AUTOMATIC_VERIFIED_RECIPIENT_REQUIRED"
      );
    }

    return Object.freeze({

      registrationIntentId:
        profile.registrationIntentId,

      email:profile.email,

      decision,

      verified:true
    });
  }

  return Object.freeze({
    requireVerifiedRecipient
  });
}

module.exports=Object.freeze({
  createAutomaticVerifiedRecipientGuard
});