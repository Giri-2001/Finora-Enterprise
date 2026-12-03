"use strict";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ROUTES = new Set([
  "/owner/storage/customers/save",
  "/owner/storage/customers/draft/patch",
  "/owner/storage/customers/draft/recover",
    "/owner/storage/customers/draft/discover",
    "/owner/storage/customers/draft/cancel",
  "/owner/storage/customers/update",
  "/owner/storage/customers/draft/edit/start",
  "/owner/storage/customers/draft/edit/recover",
  "/owner/storage/customers/draft/edit/discover"
]);

function validUuid(value) {
  return typeof value === "string" &&
    UUID.test(value);
}

function createLimitedCustomerWriteAuthority({
  env = process.env,
  now = Date.now
} = {}) {

  return async function authorizeWrite(scope,req) {

    if (
      env.PAISARULE_CUSTOMER_LIMITED_TEST_ENABLED !== "1"
    ) {
      return false;
    }

    const allowed = [
      env.PAISARULE_CUSTOMER_TEST_OWNER_ID,
      env.PAISARULE_CUSTOMER_TEST_BUSINESS_ID,
      env.PAISARULE_CUSTOMER_TEST_BRANCH_ID
    ];

    if (!allowed.every(validUuid)) {
      return false;
    }

    if (
      !scope ||
      typeof scope !== "object"
    ) {
      return false;
    }

    const actual = [
      scope.ownerId,
      scope.businessId,
      scope.branchId
    ];

    if (!actual.every(validUuid)) {
      return false;
    }

    if (
      actual.some((value,index)=>
        value.toLowerCase() !==
        allowed[index].toLowerCase()
      )
    ) {
      return false;
    }

    const expiresAt =
      env.PAISARULE_CUSTOMER_TEST_EXPIRES_AT;

    if (
      typeof expiresAt !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
        .test(expiresAt)
    ) {
      return false;
    }

    const expiry = Date.parse(expiresAt);
    const current = now();

    if (
      !Number.isFinite(expiry) ||
      !Number.isFinite(current) ||
      new Date(expiry).toISOString() !== expiresAt ||
      expiry <= current ||
      expiry-current > 24*60*60*1000
    ) {
      return false;
    }

    if (
      !req ||
      req.method !== "POST" ||
      !ROUTES.has(req.url)
    ) {
      return false;
    }

    // Authentication and signed request verification
    // are performed by the existing Customer HTTP layer.
    // No subscription or payment status is fabricated.

    return true;

  };

}

module.exports = Object.freeze({
  createLimitedCustomerWriteAuthority
});