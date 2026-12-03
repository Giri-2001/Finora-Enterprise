"use strict";

// Internal bridge to the existing Owner session
// validation handler. No new authentication policy.
//
// Gateway authorization remains independently required.
// This adapter does not authorize subscription writes.

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function createSettingsSessionAdapter({
  sessionValidator
}) {

  if (
    !sessionValidator ||
    typeof sessionValidator.handle !== "function"
  ) {
    throw Error("EXISTING_SESSION_VALIDATOR_REQUIRED");
  }

  async function authenticateOwner(req) {

    const raw = req.rawHeaders;

    if (
      !Array.isArray(raw) ||
      raw.length % 2 !== 0
    ) {
      return null;
    }

    const authorization = [];

    for(let i=0;i<raw.length;i+=2) {

      if (
        String(raw[i]).toLowerCase() ===
        "authorization"
      ) {

        authorization.push(raw[i+1]);

      }
    }

    if (
      authorization.length !== 1 ||
      typeof authorization[0] !== "string" ||
      !/^Bearer [a-fA-F0-9]{64}$/.test(
        authorization[0]
      )
    ) {
      return null;
    }

    if (
      req.headers?.authorization !==
      authorization[0]
    ) {
      return null;
    }

    // Do not accept browser-provided owner,
    // business or branch scope.
    //
    // Invoke the existing session validator
    // internally using only the validated token.

    const internalRequest = {

      method:"GET",

      url:"/owner/auth/session",

      headers:{
        host:"api.paisarule.com",
        authorization:authorization[0]
      },

      rawHeaders:[
        "Host","api.paisarule.com",
        "Authorization",authorization[0]
      ]

    };

    let responseBody;

    let ended = false;

    const internalResponse = {

      statusCode:0,

      setHeader(){},

      end(value){

        if(ended) {
          throw Error(
            "DUPLICATE_SESSION_VALIDATION_RESPONSE"
          );
        }

        ended = true;

        responseBody = JSON.parse(
          String(value)
        );

      }
    };

    const handled =
      await sessionValidator.handle(
        internalRequest,
        internalResponse
      );

    if (
      handled !== true ||
      !ended
    ) {
      throw Error(
        "SESSION_VALIDATION_UNAVAILABLE"
      );
    }

    if (
      internalResponse.statusCode === 401 ||
      internalResponse.statusCode === 403 ||
      internalResponse.statusCode === 409
    ) {
      return null;
    }

    if (
      internalResponse.statusCode !== 200
    ) {
      throw Error(
        "SESSION_VALIDATION_UNAVAILABLE"
      );
    }

    if (
      !responseBody ||
      responseBody.success !== true ||
      responseBody.status !== "OWNER_SESSION_VALID" ||
      responseBody.role !== "OWNER"
    ) {
      return null;
    }

    for(const field of [
      "ownerId","businessId","branchId"
    ]) {

      if(
        typeof responseBody[field] !== "string" ||
        !UUID.test(responseBody[field])
      ) {
        return null;
      }
    }

    return Object.freeze({

      role:"OWNER",

      status:"OWNER_SESSION_VALID",

      ownerId:responseBody.ownerId,

      businessId:responseBody.businessId,

      branchId:responseBody.branchId

    });
  }

  return Object.freeze({
    authenticateOwner
  });
}

module.exports = Object.freeze({
  createSettingsSessionAdapter
});