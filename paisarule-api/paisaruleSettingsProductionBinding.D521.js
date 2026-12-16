"use strict";

const {
  assertDatabaseIdentity
} = require(
  "./ownerProductionReviewRuntime.D521.js"
);

const {
  createOwnerAuthNonceRepository
} = require(
  "./ownerAuthNonceRepository.D521.js"
);

const {
  createOwnerEligibleSessionRepository
} = require(
  "./ownerEligibleSessionRepository.D521.js"
);

const {
  createOwnerCloudSessionValidation
} = require(
  "./ownerCloudSessionValidation.D521.js"
);

const {
  createSettingsSessionAdapter
} = require(
  "./paisaruleSettingsSessionAdapter.D521.js"
);

const {
  createSettingsGatewayVerifier
} = require(
  "./paisaruleSettingsGatewayVerifier.D521.js"
);

const {
  createSettingsRepository
} = require(
  "./paisaruleSettingsRepository.D521.js"
);

const {
  createCustomerSeriesRepository
} = require(
  "./paisaruleCustomerSeriesRepository.D521.js"
);

const {
  createCustomerSeriesService
} = require(
  "./paisaruleCustomerSeriesService.D521.js"
);

const {
  createSettingsNumberingHttp
} = require(
  "./paisaruleSettingsNumberingHttp.D521.js"
);

const {
  createNumberingProvisioning
} = require(
  "./paisaruleNumberingProvisioning.D521.js"
);

const ROUTES = new Set([
  "/owner/settings/business",
  "/owner/settings/branch",
  "/owner/settings/profile",
  "/owner/settings/numbering",
  "/owner/settings/gold-storage",
  "/owner/settings/gold-custody",
  "/owner/settings/gold-custody/release"
]);

function createSettingsProductionBinding({

  pool,

  env = process.env,

  authorizeWrite

} = {}) {

  async function disabled(req,res) {

    const path =
      String(req?.url ?? "").split("?")[0];

    if (!ROUTES.has(path)) {
      return false;
    }

    res.statusCode = 503;

    res.setHeader(
      "Content-Type",
      "application/json; charset=utf-8"
    );

    res.setHeader(
      "Cache-Control",
      "private, no-store"
    );

    res.end(JSON.stringify({
      success:false,
      errorCode:"SETTINGS_SERVICE_UNAVAILABLE"
    }));

    return true;
  }

  const releaseApproved =
    env.PAISARULE_SETTINGS_RELEASE_APPROVED === "1";

  // Never activate an incomplete write authority.
  // No default allow, no fabricated system codes.

  if (
    !releaseApproved ||
    typeof authorizeWrite !== "function"
  ) {

    return Object.freeze({
      enabled:false,
      handle:disabled
    });

  }

  if (
    env.RAILWAY_PROJECT_ID !==
      "f8882895-93dd-41c1-abda-e3a72b66ec75" ||

    env.RAILWAY_ENVIRONMENT_ID !==
      "f321e654-92cc-437a-9781-241e4a994b45" ||

    env.RAILWAY_SERVICE_ID !==
      "02f67f89-0d21-42aa-a24f-c54495ba32b2" ||

    env.PAISARULE_OWNER_AUTH_RELEASE_APPROVED !== "1" ||

    env.PAISARULE_OWNER_HANDOVER_RELEASE_APPROVED !== "1" ||

    env.PAISARULE_CLOUD_ADMIN_REVIEW_RELEASE_APPROVED !== "1"
  ) {

    throw Error("SETTINGS_RELEASE_IDENTITY_DENIED");

  }

  const secret =
    env.PAISARULE_SETTINGS_GATEWAY_SECRET_HEX;

  if (
    typeof secret !== "string" ||
    !/^[a-f0-9]{64}$/i.test(secret) ||
    [
      env.PAISARULE_CUSTOMER_GATEWAY_SECRET,
      env.PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX,
      env.PAISARULE_OWNER_AUTH_RATE_SECRET_HEX
    ].some(value=>
      typeof value === "string" &&
      value.toLowerCase() === secret.toLowerCase()
    )
  ) {

    throw Error(
      "INDEPENDENT_SETTINGS_GATEWAY_SECRET_REQUIRED"
    );

  }


  const goldWriteAuthority = require(
    "./paisaruleGoldProductionAuthority.D521.js"
  ).createGoldProductionAuthority({env});

  async function authorizeSettingsOperation(scope,req) {

    if (req?.url === "/owner/settings/gold-custody/release") {

      return goldWriteAuthority(scope,req);
    }

    return authorizeWrite(scope,req);
  }

  const transactionWriteGuard =
    require("./paisaruleSettingsTransactionGuard.D521.js")
      .createTransactionWriteGuard({authorizeWrite:authorizeSettingsOperation});

  const databaseBinding = {
    pool,
    assertDatabaseIdentity,
    transactionWriteGuard
  };

  const nonceAdmission =
    createOwnerAuthNonceRepository(
      databaseBinding
    );

  const sessionRepository =
    createOwnerEligibleSessionRepository(
      databaseBinding
    );

  const sessionValidator =
    createOwnerCloudSessionValidation({
      enabled:true,
      sessionRepository
    });

  const sessionAdapter =
    createSettingsSessionAdapter({
      sessionValidator
    });

  const gateway =
    createSettingsGatewayVerifier({
      secretHex:secret,
      nonceAdmission
    });

  const settingsRepository =
    createSettingsRepository(
      databaseBinding
    );

  const seriesRepository =
    createCustomerSeriesRepository(
      databaseBinding
    );

  const numberingProvisioning =
    createNumberingProvisioning(
      databaseBinding
    );

  const customerSeriesService =
    createCustomerSeriesService({

      repository:seriesRepository,

      async authenticateOwner(context) {
        return context.verifiedOwner;
      },

      resolveProvisionedCodes:
        numberingProvisioning.resolveProvisionedCodes

    });

  const goldRepository =
    env.PAISARULE_GOLD_STORAGE_RELEASE_APPROVED === "1"
      ? require(
          "./paisaruleGoldStorageCloudRepository.D521.js"
        ).createGoldStorageCloudRepository(
          databaseBinding
        )
      : null;

  const http =
    createSettingsNumberingHttp({

      enabled:true,

      ...gateway,

      authenticateOwner:
        sessionAdapter.authenticateOwner,

      authorizeWrite:authorizeSettingsOperation,

      settingsRepository,
      goldRepository,

      goldCustodyReleaseEnabled:
        env.PAISARULE_GOLD_CUSTODY_RELEASE_APPROVED === "1",

      customerSeriesService

    });

  return Object.freeze({

    enabled:true,

    handle:http.handle

  });
}

module.exports = Object.freeze({

  createSettingsProductionBinding

});