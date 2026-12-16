"use strict";

const ROUTES = Object.freeze({
  "/owner/settings/business": "BUSINESS",
  "/owner/settings/branch": "BRANCH",
  "/owner/settings/profile": "OWNER",
  "/owner/settings/numbering": "NUMBERING",
  "/owner/settings/gold-storage": "GOLD_STORAGE",
  "/owner/settings/gold-custody": "GOLD_CUSTODY",
  "/owner/settings/gold-custody/release": "GOLD_CUSTODY_RELEASE"
});

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const PHOTO_BODY_LIMIT = 22 * 1024 * 1024;
const SMALL_BODY_LIMIT = 32 * 1024;

function send(res,status,value) {

  res.statusCode = status;

  res.setHeader(
    "Content-Type",
    "application/json; charset=utf-8"
  );

  res.setHeader(
    "Cache-Control",
    "private, no-store, max-age=0"
  );

  res.setHeader(
    "X-Content-Type-Options",
    "nosniff"
  );

  res.end(JSON.stringify(value));
}

function failure(res,status,code) {

  send(res,status,{
    success:false,
    errorCode:code
  });
}

function httpError(status,code) {

  const error = Error(code);

  error.httpStatus = status;

  return error;
}

function requireOwner(session) {

  if (
    !session ||
    session.role !== "OWNER" ||
    session.status !== "OWNER_SESSION_VALID"
  ) {
    throw httpError(
      401,"AUTHENTICATED_OWNER_REQUIRED"
    );
  }

  for (const key of [
    "ownerId",
    "businessId",
    "branchId"
  ]) {

    if (
      typeof session[key] !== "string" ||
      !UUID.test(session[key])
    ) {
      throw httpError(
        401,"INVALID_OWNER_SCOPE"
      );
    }
  }

  return Object.freeze({
    role:"OWNER",
    status:"OWNER_SESSION_VALID",
    ownerId:session.ownerId,
    businessId:session.businessId,
    branchId:session.branchId
  });
}

async function readJson(req,limit,verifyRequestBody) {

  const contentType =
    String(req.headers["content-type"] ?? "")
      .split(";")[0]
      .trim()
      .toLowerCase();

  if (contentType !== "application/json") {
    throw httpError(
      415,"JSON_CONTENT_REQUIRED"
    );
  }

  const length =
    req.headers["content-length"];

  if (length !== undefined) {

    if (
      typeof length !== "string" ||
      !/^\d+$/.test(length) ||
      Number(length) > limit
    ) {
      throw httpError(
        413,"REQUEST_BODY_TOO_LARGE"
      );
    }
  }

  const chunks = [];
  let size = 0;

  for await (const chunk of req) {

    const buffer = Buffer.isBuffer(chunk)
      ? chunk
      : Buffer.from(chunk);

    size += buffer.length;

    if (size > limit) {
      throw httpError(
        413,"REQUEST_BODY_TOO_LARGE"
      );
    }

    chunks.push(buffer);
  }

  if (
    length !== undefined &&
    size !== Number(length)
  ) {
    throw httpError(
      400,"REQUEST_LENGTH_MISMATCH"
    );
  }

  const rawBody = Buffer.concat(chunks);

  if (
    verifyRequestBody(req,rawBody) !== true
  ) {
    throw httpError(
      403,"SIGNED_REQUEST_BODY_MISMATCH"
    );
  }

  let data;

  try {

    data = JSON.parse(
      rawBody.toString("utf8")
    );

  } catch {

    throw httpError(
      400,"INVALID_JSON_BODY"
    );

  }

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data)
  ) {
    throw httpError(
      400,"INVALID_JSON_OBJECT"
    );
  }

  return data;
}

const BAD_INPUT = new Set([
  "INVALID_SETTINGS_INPUT",
  "INVALID_SETTINGS_REVISION",
  "SETTINGS_FIELDS_NOT_ALLOWED",
  "INVALID_BUSINESS_FIELD",
  "PHOTO_SIZE_LIMIT_EXCEEDED",
  "PHOTO_COUNT_LIMIT_EXCEEDED",
  "INVALID_PHOTO_DATA",
  "INVALID_PHOTO_ENCODING",
  "PHOTO_CONTENT_SIGNATURE_MISMATCH",
  "INVALID_SERIES_SETUP_INPUT",
  "INVALID_STARTING_CUSTOMER_NUMBER"
]);

const CONFLICTS = new Set([
  "SETTINGS_REVISION_CONFLICT",
  "CUSTOMER_SERIES_ALREADY_LOCKED",
  "EXISTING_CUSTOMERS_REQUIRE_RECONCILIATION"
]);

const UNAVAILABLE = new Set([
  "SYSTEM_NUMBERING_CODE_UNAVAILABLE",
  "NUMBERING_PROVISIONING_SCOPE_MISMATCH",
  "NUMBER_PREVIEW_UNAVAILABLE"
]);

function createSettingsNumberingHttp({
  enabled = false,
  settingsRepository,
  customerSeriesService,
  goldRepository = null,
  goldCustodyReleaseEnabled = false,
  verifyGateway,
  verifyRequestBody,
  authenticateOwner,
  authorizeWrite
}) {

  if (
    !settingsRepository ||
    typeof settingsRepository.read !== "function" ||
    typeof settingsRepository.save !== "function" ||
    !customerSeriesService ||
    typeof customerSeriesService.read !== "function" ||
    typeof customerSeriesService.setup !== "function" ||
    typeof verifyGateway !== "function" ||
    typeof verifyRequestBody !== "function" ||
    typeof authenticateOwner !== "function" ||
    typeof authorizeWrite !== "function"
  ) {
    throw Error(
      "VERIFIED_HTTP_DEPENDENCIES_REQUIRED"
    );
  }

  async function handle(req,res) {

    const {
      runWithSettingsRequest
    } = require("./paisaruleSettingsTransactionGuard.D521.js");

    return runWithSettingsRequest(
      req,
      ()=>handleInternal(req,res)
    );
  }

  async function handleInternal(req,res) {

    const pathname =
      String(req.url ?? "").split("?")[0];

    if (
      !Object.prototype.hasOwnProperty.call(
        ROUTES,pathname
      )
    ) {
      return false;
    }

    const section = ROUTES[pathname];

    try {

      if (req.url !== pathname) {

        failure(
          res,400,"UNEXPECTED_QUERY_PARAMETERS"
        );

        return true;
      }

      if (
        ["GOLD_STORAGE","GOLD_CUSTODY","GOLD_CUSTODY_RELEASE"].includes(section) &&
        !goldRepository
      ) {
        failure(res,503,"GOLD_SERVICE_DISABLED");
        return true;
      }

      if (!enabled) {

        failure(
          res,503,"SETTINGS_SERVICE_DISABLED"
        );

        return true;
      }

      if (
        req.method !== "GET" &&
        req.method !== "PUT"
      ) {

        res.setHeader("Allow","GET, PUT");

        failure(
          res,405,"METHOD_NOT_ALLOWED"
        );

        return true;
      }

      if (
        section === "GOLD_CUSTODY" &&
        req.method !== "GET"
      ) {
        res.setHeader("Allow","GET");
        failure(res,405,"METHOD_NOT_ALLOWED");
        return true;
      }


      if (section === "GOLD_CUSTODY_RELEASE") {

        if (

          goldCustodyReleaseEnabled !== true ||
          typeof goldRepository?.release !== "function"

        ) {

          failure(
            res,503,"GOLD_CUSTODY_RELEASE_DISABLED"
          );

          return true;
        }

        if (req.method !== "PUT") {

          res.setHeader("Allow","PUT");

          failure(
            res,405,"METHOD_NOT_ALLOWED"
          );

          return true;
        }
      }

      // The real gateway binding must verify the
      // signed method, path, body where applicable,
      // timestamp and replay protections.

      if (
        await verifyGateway(req) !== true
      ) {

        failure(
          res,403,"VERIFIED_GATEWAY_REQUIRED"
        );

        return true;
      }

      const scope = requireOwner(
        await authenticateOwner(req)
      );

      const context = Object.freeze({
        verifiedOwner:scope
      });

      if (req.method === "GET") {

        if (
          section === "GOLD_STORAGE" ||
          section === "GOLD_CUSTODY"
        ) {

          const data = section === "GOLD_STORAGE"
            ? await goldRepository.read(scope)
            : await goldRepository.readCustody(scope);

          send(res,200,{
            success:true,
            section,
            data
          });

          return true;
        }

        const data =
          section === "NUMBERING"
            ? await customerSeriesService.read(
                context
              )
            : await settingsRepository.read(
                scope,section
              );

        send(res,200,{
          success:true,
          section,
          data
        });

        return true;
      }

      // Fail closed when write authorization or
      // subscription entitlement is unavailable.

      if (
        await authorizeWrite(scope,req) !== true
      ) {

        failure(
          res,403,"OWNER_WRITE_NOT_AUTHORIZED"
        );

        return true;
      }

      const limit =
        section === "BRANCH" ||
        section === "OWNER"
          ? PHOTO_BODY_LIMIT
          : SMALL_BODY_LIMIT;

      const body =
        await readJson(req,limit,verifyRequestBody);

      // Session and entitlement must still be valid
      // after a potentially long upload.

      const latest = requireOwner(
        await authenticateOwner(req)
      );

      if (
        latest.ownerId !== scope.ownerId ||
        latest.businessId !== scope.businessId ||
        latest.branchId !== scope.branchId
      ) {
        throw httpError(
          409,"OWNER_SCOPE_CHANGED"
        );
      }

      if (
        await authorizeWrite(latest,req) !== true
      ) {
        throw httpError(
          403,"OWNER_WRITE_NOT_AUTHORIZED"
        );
      }


      if (section === "GOLD_CUSTODY_RELEASE") {

        const {
          validateReleaseInput
        }=require(
          "./paisaruleGoldReleaseAuthority.D521.cjs"
        );

        let request;

        try {

          request=validateReleaseInput(body);

        } catch {

          throw httpError(
            400,"INVALID_GOLD_RELEASE_INPUT"
          );
        }

        let data;

        try {

          data=await goldRepository.release(
            latest,request
          );

        } catch(error) {

          const code=String(
            error?.code ?? error?.message ?? ""
          );

          if (

            [
              "ACTIVE_GOLD_SCOPE_REQUIRED",
              "GOLD_SCOPE_MISMATCH"
            ].includes(code) ||

            /^TRANSACTION_[A-Z_]+$/.test(code)

          ) {

            throw httpError(
              403,"OWNER_WRITE_NOT_AUTHORIZED"
            );
          }

          if (

            [
              "GOLD_RELEASE_ALLOCATION_NOT_FOUND",
              "GOLD_RELEASE_LOAN_NOT_FOUND"
            ].includes(code)

          ) {

            throw httpError(
              409,"GOLD_RELEASE_RECORD_UNAVAILABLE"
            );
          }

          if (

            [
              "GOLD_RELEASE_REQUIRES_FULL_SETTLEMENT",
              "GOLD_RELEASE_UNSETTLED_EMI",
              "GOLD_RELEASE_UNSETTLED_PENALTY",
              "GOLD_RELEASE_EMI_STATUS_NOT_SETTLED",
              "GOLD_RELEASE_PRINCIPAL_WAIVER_DENIED"
            ].includes(code)

          ) {

            throw httpError(
              409,"GOLD_RELEASE_SETTLEMENT_REQUIRED"
            );
          }

          if (

            [
              "GOLD_RELEASE_REPLAY_CONFLICT",
              "GOLD_RELEASE_CONCURRENT_CHANGE",
              "GOLD_RELEASE_ALLOCATION_MISMATCH",
              "GOLD_RELEASE_REQUIRES_OCCUPIED_CUSTODY"
            ].includes(code)

          ) {

            throw httpError(
              409,"GOLD_RELEASE_STATE_CONFLICT"
            );
          }

          // Unknown errors never expose SQL,
          // credentials or internal stack details.

          throw error;
        }

        if (

          !data ||
          typeof data.replayed !== "boolean" ||
          !data.allocation ||
          data.allocation.status !== "RELEASED" ||
          data.allocation.id !== request.allocationId ||
          data.allocation.loanId !== request.loanId ||
          data.allocation.releasedBy !== latest.ownerId ||
          data.allocation.releaseRemarks !== request.remarks ||
          !Number.isFinite(
            Date.parse(data.allocation.releasedAt)
          )

        ) {

          throw Error(
            "GOLD_RELEASE_RESPONSE_UNCONFIRMED"
          );
        }

        send(res,200,{

          success:true,

          section,

          data
        });

        return true;
      }

      if (section === "GOLD_STORAGE") {

        const keys = Object.keys(body).sort();

        if (
          keys.length !== 2 ||
          keys[0] !== "revision" ||
          keys[1] !== "settings"
        ) {
          throw httpError(
            400,"INVALID_GOLD_SETTINGS_INPUT"
          );
        }

        let data;

        try {

          data = await goldRepository.save(
            latest,
            body.settings,
            body.revision,
            latest.ownerId
          );

        } catch (error) {

          if (
            error?.code === "GOLD_REVISION_CONFLICT"
          ) {
            throw httpError(
              409,"GOLD_REVISION_CONFLICT"
            );
          }

          if (
            [
              "GOLD_VALIDATION_FAILED",
              "INVALID_GOLD_CONFIGURATION",
              "INVALID_GOLD_REVISION",
              "INVALID_GOLD_SETTINGS_FIELD"
            ].includes(error?.code)
          ) {
            throw httpError(
              400,"INVALID_GOLD_SETTINGS_INPUT"
            );
          }

          if (
            [
              "ACTIVE_GOLD_SCOPE_REQUIRED",
              "GOLD_SCOPE_MISMATCH"
            ].includes(error?.code) ||
            /^TRANSACTION_[A-Z_]+$/.test(
              String(error?.message)
            )
          ) {
            throw httpError(
              403,"OWNER_WRITE_NOT_AUTHORIZED"
            );
          }

          throw error;
        }

        send(res,200,{
          success:true,
          section,
          data
        });

        return true;
      }

      const result =
        section === "NUMBERING"
          ? await customerSeriesService.setup(
              context,body
            )
          : await settingsRepository.save(
              scope,section,body
            );

      send(res,200,{
        success:true,
        section,
        data:result
      });

      return true;

    } catch(error) {

      const code = error?.message;

      if (
        Number.isInteger(error?.httpStatus) &&
        error.httpStatus >= 400 &&
        error.httpStatus <= 499
      ) {

        failure(
          res,error.httpStatus,code
        );

      } else if (BAD_INPUT.has(code)) {

        failure(res,400,code);

      } else if (CONFLICTS.has(code)) {

        failure(res,409,code);

      } else if (UNAVAILABLE.has(code)) {

        failure(res,503,code);

      } else if (
        code === "ACTIVE_SETTINGS_SCOPE_REQUIRED" ||
        code === "ACTIVE_NUMBERING_SCOPE_REQUIRED"
      ) {

        failure(
          res,403,"ACTIVE_OWNER_SCOPE_REQUIRED"
        );

      } else {

        // Never expose SQL, credentials or stack
        // traces to the browser.

        failure(
          res,503,"CLOUD_SETTINGS_UNAVAILABLE"
        );

      }

      return true;
    }
  }

  return Object.freeze({handle});
}

module.exports = Object.freeze({
  createSettingsNumberingHttp
});