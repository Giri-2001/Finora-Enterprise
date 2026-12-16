"use strict";

const {
  performance
} = require("node:perf_hooks");

const {
  prepareRequest
} = require("./nativeAccountHttps.cjs");

const URL =
  "https://native-api.paisarule.com/native/v1/registration/automatic/submit";

function prepareAutomaticRequest(input) {

  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    throw Error("INVALID_AUTOMATIC_REGISTRATION");
  }

  const keys = [

    "registrationIntentId",

    "email",

    "challengeId",

    "bearerToken",

    "profile",

    "password",

    "confirmPassword"
  ];

  if (

    Object.keys(input).length !== keys.length ||

    !keys.every(key=>Object.hasOwn(input,key))

  ) {
    throw Error("INVALID_AUTOMATIC_FIELDS");
  }

  if (

    typeof input.password !== "string" ||

    input.password.length < 12 ||

    input.password.length > 128 ||

    input.password !== input.confirmPassword

  ) {

    throw Error("INVALID_AUTOMATIC_PASSWORD");
  }

  // Reuse existing validated registration fields.

  const checked = prepareRequest(

    "REGISTRATION_SUBMIT",

    {

      registrationIntentId:
        input.registrationIntentId,

      email:input.email,

      challengeId:input.challengeId,

      bearerToken:input.bearerToken,

      profile:input.profile
    }
  );

  const payload = {

    ...JSON.parse(checked.body),

    password:input.password,

    confirmPassword:input.confirmPassword
  };

  const body = JSON.stringify(payload);

  if (Buffer.byteLength(body,"utf8") > 4096) {

    throw Error("AUTOMATIC_PAYLOAD_TOO_LARGE");
  }

  return Object.freeze({

    url:URL,

    method:"POST",

    headers:Object.freeze({

      Accept:"application/json",

      "Content-Type":"application/json",

      Authorization:
        "Bearer "+input.bearerToken
    }),

    body
  });
}

function failure(code,status) {

  return Object.freeze({

    code,

    data:Object.freeze({

      success:false,

      status
    })
  });
}

function projectAutomaticResult(
  result,intentId
) {

  const data=result?.data;

  if (

    result?.code !== 201 ||

    data?.success !== true ||

    data.status !== "SELF_REGISTERED" ||

    data.accessStatus !== "LOCKED" ||

    data.registrationIntentId !== intentId

  ) {

    return failure(
      503,
      "AUTOMATIC_REGISTRATION_NOT_CONFIRMED"
    );
  }

  return Object.freeze({

    code:201,

    data:Object.freeze({

      success:true,

      status:"SELF_REGISTERED",

      accessStatus:"LOCKED",

      registrationIntentId:intentId
    })
  });
}

async function readJson(response) {

  const type=response.headers.get(
    "content-type"
  ) || "";

  if (

    !/^application\/json(?:\s*;|$)/i.test(type) ||

    !response.body

  ) {

    throw Error("INVALID_RESPONSE");
  }

  const reader=response.body.getReader();

  const decoder=new TextDecoder(
    "utf-8",{fatal:true}
  );

  let text="";
  let bytes=0;

  try {

    while (true) {

      const part=await reader.read();

      if (part.done) break;

      bytes+=part.value.byteLength;

      if (bytes>16384) {

        await reader.cancel();

        throw Error("RESPONSE_TOO_LARGE");
      }

      text+=decoder.decode(

        part.value,

        {stream:true}
      );
    }

    text+=decoder.decode();

  } finally {

    reader.releaseLock();
  }

  return JSON.parse(text);
}

function createAutomaticRegistration({

  enabled=false,

  production=false,

  testOnly=false,

  fetchImpl

}={}) {

  if (production && testOnly) {

    throw Error("CONFLICTING_MODES");
  }

  if (production && fetchImpl!==undefined) {

    throw Error("PRODUCTION_OVERRIDE_DENIED");
  }

  // Existing automatic registration production
  // authority has not been released for Native.

  if (production && enabled) {

    throw Error(
      "AUTOMATIC_REGISTRATION_RELEASE_PENDING"
    );
  }

  if (

    enabled &&

    (!testOnly || typeof fetchImpl!=="function")

  ) {

    throw Error("TEST_TRANSPORT_REQUIRED");
  }

  let pending=false;

  async function submit(input) {

    if (!enabled) {

      return failure(
        503,
        "AUTOMATIC_REGISTRATION_DISABLED"
      );
    }

    if (pending) {

      return failure(
        409,"REQUEST_IN_PROGRESS"
      );
    }

    let request;

    try {

      request=prepareAutomaticRequest(input);

    } catch {

      return failure(
        400,"INVALID_AUTOMATIC_REQUEST"
      );
    }

    pending=true;

    const controller=new AbortController();

    const started=performance.now();

    const timer=setTimeout(

      ()=>controller.abort(),

      20000
    );

    try {

      const response=await fetchImpl(

        request.url,

        {

          method:request.method,

          headers:request.headers,

          body:request.body,

          signal:controller.signal,

          cache:"no-store",

          credentials:"omit",

          redirect:"error"
        }
      );

      const data=await readJson(response);

      if (

        controller.signal.aborted ||

        performance.now()-started>20000

      ) {

        return failure(
          503,
          "AUTOMATIC_REGISTRATION_UNCONFIRMED"
        );
      }

      return projectAutomaticResult(

        {

          code:response.status,

          data
        },

        input.registrationIntentId
      );

    } catch {

      return failure(
        503,
        "AUTOMATIC_REGISTRATION_UNCONFIRMED"
      );

    } finally {

      clearTimeout(timer);

      controller.abort();

      pending=false;
    }
  }

  return Object.freeze({submit});
}

module.exports=Object.freeze({

  prepareAutomaticRequest,

  projectAutomaticResult,

  createAutomaticRegistration
});