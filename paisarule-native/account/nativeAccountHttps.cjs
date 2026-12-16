"use strict";

const {

  resolveOperation,

  prepareUsernameLookup

} = require("./nativeAccountContract.cjs");

const HOST = "https://native-api.paisarule.com";

const PREFIX = "/native/v1";

// R190: Only factory-created, explicitly approved
// production Recovery transports receive this authority.

const productionRecoveryTransports = new WeakSet();

const RECOVERY_OPERATIONS = Object.freeze([

  "RECOVERY_REQUEST",

  "RECOVERY_VERIFY",

  "RECOVERY_RESET"
]);

function isProductionRecoveryTransport(value) {

  return productionRecoveryTransports.has(value);
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TOKEN = /^[a-f0-9]{64}$/i;

const USERNAME = /^[a-z][a-z0-9._]{3,23}$/;

const GMAIL =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@gmail\.com$/i;

const OTP = /^[0-9]{6}$/;

function fail(status) {

  return Object.freeze({

    code:503,

    data:Object.freeze({

      success:false,

      status
    })
  });
}

function exactKeys(value,keys) {

  if (

    !value ||

    typeof value !== "object" ||

    Array.isArray(value)

  ) {

    throw Error("ACCOUNT_PAYLOAD_INVALID");
  }

  const actual = Object.keys(value);

  if (

    actual.length !== keys.length ||

    !keys.every(key => Object.hasOwn(value,key))

  ) {

    throw Error("ACCOUNT_PAYLOAD_INVALID");
  }
}

function stringValue(value,pattern,max) {

  if (

    typeof value !== "string" ||

    value.length > max ||

    !pattern.test(value)

  ) {

    throw Error("ACCOUNT_FIELD_INVALID");
  }

  return value;
}

function validateEmail(value) {

  return stringValue(value,GMAIL,254);
}

function validateUsername(value) {

  return stringValue(value,USERNAME,24);
}

function validateId(value) {

  return stringValue(value,UUID,36);
}

function validateToken(value) {

  return stringValue(value,TOKEN,64);
}

function validateOtp(value) {

  return stringValue(value,OTP,6);
}

function validatePassword(value) {

  if (

    typeof value !== "string" ||

    value.length < 12 ||

    value.length > 128

  ) {

    throw Error("ACCOUNT_PASSWORD_INVALID");
  }
}

function validateProfile(profile) {

  exactKeys(profile,[

    "businessName",

    "branchArea",

    "ownerName",

    "whatsapp",

    "username"
  ]);

  for (const field of [

    "businessName",

    "branchArea",

    "ownerName"

  ]) {

    const value = profile[field];

    if (

      typeof value !== "string" ||

      value.trim().length === 0 ||

      value.length > 256

    ) {

      throw Error("REGISTRATION_PROFILE_INVALID");
    }
  }

  if (

    typeof profile.whatsapp !== "string" ||

    !/^(?:\+91)?[6-9][0-9]{9}$/.test(
      profile.whatsapp
    )

  ) {

    throw Error("REGISTRATION_MOBILE_INVALID");
  }

  validateUsername(profile.username);
}

function prepareRequest(name,input,bearer) {

  const route = resolveOperation(name);

  let path = route.path;

  let body;

  const headers = {

    Accept:"application/json"
  };

  if (name === "REGISTRATION_USERNAME") {

    if (bearer !== undefined) {

      throw Error("UNEXPECTED_ACCOUNT_BEARER");
    }

    path = prepareUsernameLookup(input).path;

  } else {

    switch(name) {

      case "RECOVERY_REQUEST":

        exactKeys(input,[
          "username","email"
        ]);

        validateUsername(input.username);
        validateEmail(input.email);

        break;

      case "RECOVERY_VERIFY":

        exactKeys(input,[

          "username",

          "email",

          "challengeId",

          "code"
        ]);

        validateUsername(input.username);
        validateEmail(input.email);
        validateId(input.challengeId);
        validateOtp(input.code);

        break;

      case "RECOVERY_RESET":

        exactKeys(input,[

          "username",

          "email",

          "challengeId",

          "authorizationId",

          "authorizationToken",

          "newPassword",

          "confirmPassword"
        ]);

        validateUsername(input.username);
        validateEmail(input.email);
        validateId(input.challengeId);
        validateId(input.authorizationId);
        validateToken(input.authorizationToken);

        validatePassword(input.newPassword);
        validatePassword(input.confirmPassword);

        if (
          input.newPassword !== input.confirmPassword
        ) {

          throw Error("PASSWORD_CONFIRMATION_MISMATCH");
        }

        break;

      case "REGISTRATION_INTENT":

        exactKeys(input,["email"]);

        validateEmail(input.email);

        break;

      case "REGISTRATION_SEND":

        exactKeys(input,[

          "registrationIntentId",

          "email"
        ]);

        validateId(input.registrationIntentId);
        validateEmail(input.email);

        break;

      case "REGISTRATION_VERIFY":

        exactKeys(input,[

          "registrationIntentId",

          "email",

          "challengeId",

          "otpCode"
        ]);

        validateId(input.registrationIntentId);
        validateEmail(input.email);
        validateId(input.challengeId);
        validateOtp(input.otpCode);

        break;

      case "REGISTRATION_SUBMIT":

        exactKeys(input,[

          "registrationIntentId",

          "email",

          "challengeId",

          "bearerToken",

          "profile"
        ]);

        validateId(input.registrationIntentId);
        validateEmail(input.email);
        validateId(input.challengeId);
        validateToken(input.bearerToken);

        validateProfile(input.profile);

        break;

      default:

        throw Error("ACCOUNT_OPERATION_DENIED");
    }

    const requiresBearer = [

      "REGISTRATION_SEND",

      "REGISTRATION_VERIFY"

    ].includes(name);

    if (requiresBearer) {

      headers.Authorization =
        "Bearer "+validateToken(bearer);

    } else if (bearer !== undefined) {

      throw Error("UNEXPECTED_ACCOUNT_BEARER");
    }

    body = JSON.stringify(input);

    const maximum =
      route.group === "RECOVERY"
        ? 1024
        : 4096;

    if (
      Buffer.byteLength(body,"utf8") > maximum
    ) {

      throw Error("ACCOUNT_PAYLOAD_TOO_LARGE");
    }

    headers["Content-Type"] =
      "application/json";
  }

  return {

    url:HOST+PREFIX+path,

    method:route.method,

    headers,

    body
  };
}

async function readBoundedJson(response) {

  const contentType =
    response.headers.get("content-type") || "";

  if (

    !/^application\/json(?:\s*;|$)/i
      .test(contentType) ||

    !response.body

  ) {

    throw Error("ACCOUNT_RESPONSE_INVALID");
  }

  const reader = response.body.getReader();

  const decoder =
    new TextDecoder("utf-8",{fatal:true});

  let bytes = 0;
  let text = "";

  try {

    while (true) {

      const part = await reader.read();

      if (part.done) break;

      bytes += part.value.byteLength;

      if (bytes > 16384) {

        await reader.cancel();

        throw Error("ACCOUNT_RESPONSE_TOO_LARGE");
      }

      text += decoder.decode(

        part.value,

        {stream:true}
      );
    }

    text += decoder.decode();

  } finally {

    reader.releaseLock();
  }

  const result = JSON.parse(text);

  if (

    !result ||

    typeof result !== "object" ||

    Array.isArray(result)

  ) {

    throw Error("ACCOUNT_RESPONSE_INVALID");
  }

  return result;
}

function createAccountHttps({

  enabled = false,

  production = false,

  recoveryReleaseApproved = false,

  testOnly = false,

  fetchImpl

} = {}) {

  if (production && testOnly) {

    throw Error("CONFLICTING_ACCOUNT_MODES");
  }

  if (

    production &&

    fetchImpl !== undefined

  ) {

    throw Error("PRODUCTION_TRANSPORT_OVERRIDE_DENIED");
  }

  if (

    enabled &&

    !production &&

    !testOnly

  ) {

    throw Error("ACCOUNT_MODE_REQUIRED");
  }

  if (

    testOnly &&

    typeof fetchImpl !== "function"

  ) {

    throw Error("ACCOUNT_TEST_TRANSPORT_REQUIRED");
  }

  // Production account routes are not deployed yet.
  // Keep the release boundary closed until separately
  // authorized gateway integration is validated.

  if (

    production && enabled &&

    recoveryReleaseApproved !== true

  ) {

    throw Error("ACCOUNT_GATEWAY_RELEASE_PENDING");
  }

  const requestFetch =
    testOnly ? fetchImpl : globalThis.fetch;

  let pending = false;

  async function execute(name,input,bearer) {

    // Registration remains locked in production.
    // This guard runs before validation or network access.

    if (

      production &&

      !RECOVERY_OPERATIONS.includes(name)

    ) {

      return fail("REGISTRATION_RELEASE_PENDING");
    }

    if (!enabled) {

      return fail("ACCOUNT_TRANSPORT_DISABLED");
    }

    if (pending) {

      return fail("REQUEST_IN_PROGRESS");
    }

    let request;

    try {

      request = prepareRequest(
        name,input,bearer
      );

    } catch {

      return {

        code:400,

        data:{

          success:false,

          status:"INVALID_ACCOUNT_REQUEST"
        }
      };
    }

    pending = true;

    const controller =
      new AbortController();

    const timer = setTimeout(

      () => controller.abort(),

      20000
    );

    try {

      const response = await requestFetch(

        request.url,

        {

          method:request.method,

          headers:request.headers,

          ...(request.body !== undefined
            ? {body:request.body}
            : {}),

          credentials:"omit",

          redirect:"error",

          cache:"no-store",

          signal:controller.signal
        }
      );

      const data =
        await readBoundedJson(response);

      return {

        code:response.status,

        data
      };

    } catch {

      return fail("ACCOUNT_CONNECTION_UNAVAILABLE");

    } finally {

      clearTimeout(timer);

      controller.abort();

      pending = false;
    }
  }

  const transport = Object.freeze({execute});

  if (

    production === true &&

    enabled === true &&

    recoveryReleaseApproved === true &&

    testOnly === false

  ) {

    productionRecoveryTransports.add(transport);
  }

  return transport;
}

module.exports = Object.freeze({

  createAccountHttps,

  prepareRequest,

  isProductionRecoveryTransport
});