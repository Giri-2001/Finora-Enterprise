"use strict";

const {
  createNativeAccountVault
} = require("./nativeAccountVault.cjs");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TOKEN = /^[a-f0-9]{64}$/;

const USERNAME = /^[a-z][a-z0-9._]{3,23}$/;

const GMAIL =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@gmail\.com$/;

function check(condition) {

  if (!condition) {
    throw Error("ACCOUNT_RESPONSE_INVALID");
  }
}

function validId(value) {

  return typeof value === "string" &&
    UUID.test(value);
}

function validToken(value) {

  return typeof value === "string" &&
    TOKEN.test(value);
}

function identityFor(group,input) {

  check(
    typeof input?.email === "string" &&
    input.email.length <= 254 &&
    GMAIL.test(input.email)
  );

  if (group === "RECOVERY") {

    check(
      typeof input.username === "string" &&
      USERNAME.test(input.username)
    );

    return input.username+"|"+input.email;
  }

  check(group === "REGISTRATION");

  return input.email;
}

function createNativeAccountProjection({

  vault = createNativeAccountVault()

} = {}) {

  let flow = null;

  function clear() {

    flow = null;

    vault.clear();
  }

  function publicResult(code,data) {

    return Object.freeze({

      code,

      data:Object.freeze(data)
    });
  }

  function unavailable() {

    return publicResult(503,{

      success:false,

      status:"ACCOUNT_RESPONSE_INVALID"
    });
  }

  function projectRegistrationIntent(

    result,

    input,

    generation,

    elapsedMs

  ) {

    clear();

    try {

      const data = result?.data;

      check(result?.code === 201);

      check(data?.success === true);

      check(data.status === "CREATED");

      check(validId(data.registrationIntentId));

      check(validToken(data.bearerToken));

      check(data.email === input.email);

      check(data.expiresInSeconds === 900);

      check(
        Number.isSafeInteger(elapsedMs) &&
        elapsedMs >= 0 &&
        elapsedMs < 900000
      );

      const identity =
        identityFor("REGISTRATION",input);

      const lifetimeMs =
        900000-elapsedMs;

      const reference = vault.store({

        group:"REGISTRATION",

        identity,

        generation,

        flowId:data.registrationIntentId,

        token:data.bearerToken,

        lifetimeMs
      });

      flow = {

        group:"REGISTRATION",

        identity,

        generation,

        flowId:data.registrationIntentId,

        phase:"INTENT",

        challengeId:null
      };

      return publicResult(201,{

        success:true,

        status:"CREATED",

        registrationIntentId:
          data.registrationIntentId,

        // This is a local opaque reference.
        // It is not the server bearer token.

        bearerToken:reference.handle,

        email:input.email,

        expiresInSeconds:900
      });

    } catch {

      clear();

      return unavailable();
    }
  }

  function registrationRequest(

    operation,

    input,

    handle,

    generation

  ) {

    check(
      flow?.group === "REGISTRATION"
    );

    check(
      flow.identity ===
        identityFor("REGISTRATION",input)
    );

    check(
      flow.generation === generation
    );

    check(
      flow.flowId === input.registrationIntentId
    );

    const reference = {

      group:"REGISTRATION",

      identity:flow.identity,

      generation,

      flowId:flow.flowId,

      handle
    };

    const token = vault.resolve(reference);

    if (operation === "REGISTRATION_SEND") {

      check(
        ["INTENT","OTP_SENT","OTP_VERIFIED"]
          .includes(flow.phase)
      );

      flow.phase="SENDING";

      flow.challengeId=null;

      return {

        input:{

          registrationIntentId:flow.flowId,

          email:input.email
        },

        bearer:token
      };
    }

    if (operation === "REGISTRATION_VERIFY") {

      check(flow.phase === "OTP_SENT");

      check(
        input.challengeId === flow.challengeId
      );

      check(
        typeof input.otpCode === "string" &&
        /^[0-9]{6}$/.test(input.otpCode)
      );

      return {

        input:{

          registrationIntentId:flow.flowId,

          email:input.email,

          challengeId:flow.challengeId,

          otpCode:input.otpCode
        },

        bearer:token
      };
    }

    // Automatic registration submission is
    // deliberately unavailable until the exact
    // automatic server contract is integrated.

    throw Error("ACCOUNT_OPERATION_DENIED");
  }

  function projectRegistrationSend(result) {

    try {

      check(flow?.group === "REGISTRATION");

      check(flow.phase === "SENDING");

      check(vault.active());

      check(result?.code === 200);

      check(result.data?.success === true);

      check(result.data.status === "OTP_SENT");

      check(validId(result.data.challengeId));

      flow.challengeId =
        result.data.challengeId;

      flow.phase="OTP_SENT";

      return publicResult(200,{

        success:true,

        status:"OTP_SENT",

        challengeId:flow.challengeId
      });

    } catch {

      clear();

      return unavailable();
    }
  }

  function projectRegistrationVerify(result) {

    try {

      check(flow?.group === "REGISTRATION");

      check(flow.phase === "OTP_SENT");

      check(vault.active());

      check(result?.code === 200);

      check(result.data?.success === true);

      check(
        result.data.status === "OTP_VERIFIED"
      );

      flow.phase="OTP_VERIFIED";

      return publicResult(200,{

        success:true,

        status:"OTP_VERIFIED"
      });

    } catch {

      return unavailable();
    }
  }

  function projectRecoveryGrant(

    result,

    input,

    generation,

    lifetimeMs

  ) {

    clear();

    try {

      check(result?.code === 200);

      const data = result.data;

      check(data?.status === "VERIFIED");

      check(validId(input.challengeId));

      check(
        data.challengeId === input.challengeId
      );

      check(validId(data.authorizationId));

      check(validToken(data.authorizationToken));

      const identity =
        identityFor("RECOVERY",input);

      const reference = vault.store({

        group:"RECOVERY",

        identity,

        generation,

        flowId:data.authorizationId,

        token:data.authorizationToken,

        lifetimeMs
      });

      flow = {

        group:"RECOVERY",

        identity,

        generation,

        flowId:data.authorizationId,

        challengeId:input.challengeId,

        phase:"VERIFIED"
      };

      return publicResult(200,{

        status:"VERIFIED",

        challengeId:input.challengeId,

        authorizationId:data.authorizationId,

        // Local reference, not server credential.

        authorizationToken:reference.handle
      });

    } catch {

      clear();

      return unavailable();
    }
  }

  function recoveryResetRequest(

    input,

    generation,

    deferredCompletion=false

  ) {

    check(flow?.group === "RECOVERY");

    check(flow.phase === "VERIFIED");

    check(
      flow.identity ===
        identityFor("RECOVERY",input)
    );

    check(
      flow.generation === generation
    );

    check(
      flow.flowId === input.authorizationId
    );

    check(
      flow.challengeId === input.challengeId
    );

    check(
      typeof input.newPassword === "string" &&
      input.newPassword.length >= 12 &&
      input.newPassword.length <= 128 &&
      input.newPassword === input.confirmPassword
    );

    const readToken=deferredCompletion===true

      ? reference=>vault.resolve(reference)

      : reference=>vault.consume(reference);

    const token = readToken({

      group:"RECOVERY",

      identity:flow.identity,

      generation,

      flowId:flow.flowId,

      handle:input.authorizationToken
    });

    const body = {

      username:input.username,

      email:input.email,

      challengeId:flow.challengeId,

      authorizationId:flow.flowId,

      authorizationToken:token,

      newPassword:input.newPassword,

      confirmPassword:input.confirmPassword
    };

    // R178: reserve the existing authorization
    // while the reset request is pending.
    // Do not extend its original expiry.

    if (deferredCompletion===true) {

      flow.phase="RESET_PENDING";

    } else {

      flow=null;
    }

    return body;
  }

  function completeRecoveryReset(allowRetry=false) {

    if (
      allowRetry===true &&
      flow?.group==="RECOVERY" &&
      flow.phase==="RESET_PENDING" &&
      vault.active()
    ) {

      flow.phase="VERIFIED";

      return true;
    }

    clear();

    return false;
  }

  return Object.freeze({

    clear,

    projectRegistrationIntent,

    registrationRequest,

    projectRegistrationSend,

    projectRegistrationVerify,

    projectRecoveryGrant,

    recoveryResetRequest,

    completeRecoveryReset
  });
}

module.exports = Object.freeze({

  createNativeAccountProjection
});