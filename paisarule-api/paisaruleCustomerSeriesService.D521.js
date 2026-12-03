"use strict";

// PAISARULE D521
// Authenticated Customer Series service.
//
// HTTP authentication and authoritative provisioning
// must be supplied by verified server-side bindings.
//
// No client-provided scope.
// No client-provided system codes.
// No standalone counter reservation.

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const START_MIN = 1;
const START_MAX = 991000;

function validateSetupInput(input) {

  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).length !== 1 ||
    !Object.prototype.hasOwnProperty.call(
      input,"startingCustomerNumber"
    )
  ) {
    throw Error("INVALID_SERIES_SETUP_INPUT");
  }

  const value = input.startingCustomerNumber;

  if (
    !Number.isSafeInteger(value) ||
    value < START_MIN ||
    value > START_MAX
  ) {
    throw Error("INVALID_STARTING_CUSTOMER_NUMBER");
  }

  return value;
}

function validateAuthenticatedScope(session) {

  if (
    !session ||
    session.role !== "OWNER" ||
    session.status !== "OWNER_SESSION_VALID"
  ) {
    throw Error("AUTHENTICATED_OWNER_REQUIRED");
  }

  for (const field of [
    "ownerId",
    "businessId",
    "branchId"
  ]) {

    if (
      typeof session[field] !== "string" ||
      !UUID.test(session[field])
    ) {
      throw Error("INVALID_AUTHENTICATED_SCOPE");
    }
  }

  return Object.freeze({
    role: "OWNER",
    ownerId: session.ownerId,
    businessId: session.businessId,
    branchId: session.branchId
  });
}

function validateProvisioning(scope, codes) {

  if (
    !codes ||
    codes.ownerId !== scope.ownerId ||
    codes.businessId !== scope.businessId ||
    codes.branchId !== scope.branchId
  ) {
    throw Error("NUMBERING_PROVISIONING_SCOPE_MISMATCH");
  }

  for (const field of [
    "businessCode",
    "branchCode"
  ]) {

    if (
      typeof codes[field] !== "string" ||
      !/^[A-Z0-9]+$/.test(codes[field])
    ) {
      throw Error("SYSTEM_NUMBERING_CODE_UNAVAILABLE");
    }
  }

  return Object.freeze({
    ...scope,
    businessCode: codes.businessCode,
    branchCode: codes.branchCode
  });
}

function createCustomerSeriesService({
  repository,
  authenticateOwner,
  resolveProvisionedCodes
}) {

  if (
    !repository ||
    typeof repository.read !== "function" ||
    typeof repository.setup !== "function" ||
    typeof authenticateOwner !== "function" ||
    typeof resolveProvisionedCodes !== "function"
  ) {
    throw Error("VERIFIED_NUMBERING_BINDINGS_REQUIRED");
  }

  async function authenticate(requestContext) {

    const session =
      await authenticateOwner(requestContext);

    return validateAuthenticatedScope(session);
  }

  async function read(requestContext) {

    const scope =
      await authenticate(requestContext);

    const configuration =
      await repository.read(scope);

    if (configuration !== null) {

      return {
        success: true,
        status: "LOCKED",
        configuration,
        provisioning: {
          businessCode: configuration.businessCode,
          branchCode: configuration.branchCode
        }
      };
    }

    const provisioning =
      validateProvisioning(
        scope,
        await resolveProvisionedCodes(scope)
      );

    return {
      success: true,
      status: "UNCONFIGURED",
      configuration: null,
      provisioning: {
        businessCode: provisioning.businessCode,
        branchCode: provisioning.branchCode
      }
    };
  }

  async function setup(
    requestContext,
    input
  ) {

    const scope =
      await authenticate(requestContext);

    const startingNumber =
      validateSetupInput(input);

    const provisionedScope =
      validateProvisioning(
        scope,
        await resolveProvisionedCodes(scope)
      );

    const configuration =
      await repository.setup(
        provisionedScope,
        startingNumber
      );

    return {
      success: true,
      status: "LOCKED",
      configuration
    };
  }

  return Object.freeze({
    read,
    setup
  });
}

module.exports = {
  createCustomerSeriesService
};