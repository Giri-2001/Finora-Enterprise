"use strict";

// PAISARULE D521-R35-B4-C1
// Read-only Cloud Owner session validation.
// Never renews or revokes a session.

const crypto=require("node:crypto");

const ROUTE="/owner/auth/session";

function respond(res,status,body) {

  res.statusCode=status;

  res.setHeader(
    "Content-Type",
    "application/json; charset=utf-8"
  );

  res.setHeader(
    "Cache-Control",
    "no-store"
  );

  res.setHeader(
    "Pragma",
    "no-cache"
  );

  res.setHeader(
    "X-Content-Type-Options",
    "nosniff"
  );

  res.setHeader(
    "Referrer-Policy",
    "no-referrer"
  );

  res.end(JSON.stringify(body));
}

function deny(res,status,error) {

  respond(res,status,{
    success:false,
    error
  });
}

function canonicalTime(value) {

  if (

    typeof value!=="string" ||

    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
      .test(value)

  ) {

    return null;
  }

  const parsed=new Date(value);

  const milliseconds=parsed.getTime();

  if (

    !Number.isFinite(milliseconds) ||

    parsed.toISOString()!==value

  ) {

    return null;
  }

  return milliseconds;
}

function validId(value) {

  return (

    typeof value==="string" &&

    value.length>0 &&

    value.length<=256 &&

    value===value.trim() &&

    !/[\u0000-\u001f\u007f]/.test(value)

  );
}

function readHeaders(req) {

  const raw=req.rawHeaders;

  if (

    !Array.isArray(raw) ||

    raw.length%2!==0 ||

    raw.length>200

  ) {

    return null;
  }

  const result=new Map();

  for (let i=0;i<raw.length;i+=2) {

    const name=raw[i];

    const value=raw[i+1];

    if (

      typeof name!=="string" ||

      typeof value!=="string" ||

      /[\r\n\u0000]/.test(value)

    ) {

      return null;
    }

    const key=name.toLowerCase();

    if (result.has(key)) {

      return null;
    }

    result.set(key,value);
  }

  return result;
}

function createOwnerCloudSessionValidation({

  enabled=false,

  sessionRepository

}={}) {

  if (

    enabled===true &&

    typeof sessionRepository
      ?.lookupByTokenDigest!=="function"

  ) {

    throw Error(
      "CLOUD_SESSION_REPOSITORY_REQUIRED"
    );
  }

  async function handle(req,res) {

    const pathname=
      String(req?.url||"").split("?")[0];

    if (pathname!==ROUTE) {

      return false;
    }

    if (enabled!==true) {

      deny(res,404,"NOT_FOUND");

      return true;
    }

    if (

      req.method!=="GET" ||

      req.url!==ROUTE

    ) {

      deny(res,404,"NOT_FOUND");

      return true;
    }

    const headers=readHeaders(req);

    if (

      !headers ||

      headers.get("host")!==
        "api.paisarule.com" ||

      (

        headers.has("origin") &&

        headers.get("origin")!==
          "https://paisarule.com"

      ) ||

      headers.has("transfer-encoding") ||

      headers.has("content-encoding") ||

      (

        headers.has("content-length") &&

        headers.get("content-length")!=="0"

      )

    ) {

      deny(res,403,"REQUEST_NOT_AUTHORIZED");

      return true;
    }

    const authorization=
      headers.get("authorization")||"";

    const match=
      /^Bearer ([a-fA-F0-9]{64})$/
        .exec(authorization);

    if (!match) {

      deny(res,401,"SESSION_REQUIRED");

      return true;
    }

    const digest=crypto
      .createHash("sha256")
      .update(match[1].toLowerCase(),"utf8")
      .digest("hex");

    let record;

    try {

      record=await sessionRepository
        .lookupByTokenDigest(digest);

    } catch {

      deny(
        res,503,
        "SESSION_VALIDATION_UNAVAILABLE"
      );

      return true;
    }

    const databaseNow=
      canonicalTime(record?.databaseNow);

    const expiresAt=
      canonicalTime(record?.expiresAt);

    if (

      !record ||

      record.active!==true ||

      record.revokedAt!==null ||

      record.role!=="OWNER" ||

      !validId(record.ownerId) ||

      !validId(record.branchId) ||

      typeof record.businessId!=="string" ||

      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(record.businessId) ||

      databaseNow===null ||

      expiresAt===null ||

      expiresAt<=databaseNow

    ) {

      deny(res,401,"SESSION_INVALID");

      return true;
    }

    // Authenticated display identity.
    // No subscription or business-data permission changes.

    if (
      !validId(record.ownerName) ||
      !validId(record.businessName) ||
      !validId(record.branchName) ||
      typeof record.username !== "string" ||
      !/^[a-z0-9._]{3,64}$/.test(record.username) ||
      canonicalTime(record.loginAt) === null ||
      canonicalTime(record.loginAt) > databaseNow
    ) {
      deny(
        res,503,
        "SESSION_VALIDATION_UNAVAILABLE"
      );

      return true;
    }

    // Authentication evidence only.
    // Does not grant subscription or storage access.

    respond(res,200,{

      success:true,

      status:"OWNER_SESSION_VALID",

      role:"OWNER",

      ownerId:record.ownerId,

      branchId:record.branchId,

      businessId:record.businessId,

      ownerName:record.ownerName,

      businessName:record.businessName,

      branchName:record.branchName,

      username:record.username,

      loginAt:record.loginAt,

      databaseNow:record.databaseNow,

      expiresAt:record.expiresAt

    });

    return true;
  }

  return Object.freeze({

    enabled:enabled===true,

    handle

  });
}

module.exports=Object.freeze({

  createOwnerCloudSessionValidation

});