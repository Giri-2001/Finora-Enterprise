"use strict";

// PAISARULE R199S6
// Privileged native Settings transport.
// Never expose this module or its bearer to renderer.
// Existing authentication transport remains unchanged.

const BASE =
  "https://native-api.paisarule.com/native/v1";

const SMALL_LIMIT = 32 * 1024;
const PHOTO_LIMIT = 22 * 1024 * 1024;
const PHOTO_RESPONSE_LIMIT = 24 * 1024 * 1024;

const ROUTES = Object.freeze({
  BUSINESS:"/owner/settings/business",
  BRANCH:"/owner/settings/branch",
  OWNER:"/owner/settings/profile",
  NUMBERING:"/owner/settings/numbering",
  GOLD_STORAGE:"/owner/settings/gold-storage",
  GOLD_CUSTODY:"/owner/settings/gold-custody"
});

const FIELDS = Object.freeze({
  BUSINESS:["address","phone","email","gst","revision"],
  BRANCH:["officePhotos","revision"],
  OWNER:["ownerPhotos","revision"],
  NUMBERING:["startingCustomerNumber"],
  GOLD_STORAGE:["revision","settings"]
});

function failure(errorCode,httpStatus=503) {

  return Object.freeze({
    httpStatus,
    body:Object.freeze({
      success:false,
      errorCode
    })
  });
}

function isObject(value) {

  return value !== null &&
    typeof value === "object" &&
    !Array.isArray(value);
}

function validPhotos(value,maximum) {

  return Array.isArray(value) &&
    value.length <= maximum &&
    value.every(photo =>
      typeof photo === "string" &&
      /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/
        .test(photo)
    );
}

// PAISARULE R199S42
// Gold revisions remain exact PostgreSQL bigint strings.

function validGoldRevision(value) {

  return value === null || (
    typeof value === "string" &&
    /^[1-9][0-9]{0,18}$/.test(value) &&
    BigInt(value) <= 9223372036854775807n
  );
}

function validGoldConfiguration(value) {

  if (!isObject(value)) {
    return false;
  }

  const fields = [
    "rooms","lockers","racks",
    "updatedAt","updatedBy"
  ];

  if (
    Object.keys(value).length !== fields.length ||
    !fields.every(key =>
      Object.prototype.hasOwnProperty.call(value,key)
    ) ||
    containsPrivateField(value)
  ) {
    return false;
  }

  return (
    Array.isArray(value.rooms) &&
    Array.isArray(value.lockers) &&
    Array.isArray(value.racks) &&
    value.rooms.every(isObject) &&
    value.lockers.every(isObject) &&
    value.racks.every(isObject) &&
    typeof value.updatedAt === "string" &&
    Number.isFinite(Date.parse(value.updatedAt)) &&
    typeof value.updatedBy === "string" &&
    value.updatedBy.trim().length > 0
  );
}

function validGoldSnapshot(value,method) {

  if (
    !isObject(value) ||
    !Object.prototype.hasOwnProperty.call(
      value,"settings"
    ) ||
    !Object.prototype.hasOwnProperty.call(
      value,"revision"
    ) ||
    !validGoldRevision(value.revision)
  ) {
    return false;
  }

  if (value.settings === null) {
    return (
      method === "GET" &&
      value.revision === null
    );
  }

  return (
    value.revision !== null &&
    validGoldConfiguration(value.settings)
  );
}


function validatedContactFields(input,fields) {

  const limits={
    address:4000,
    phone:64,
    email:320
  };

  const result={};

  for (const key of fields) {

    const text=input[key];

    if (
      typeof text !== "string" ||
      text.length > limits[key] ||
      text.includes("\u0000")
    ) {
      throw Error("INVALID_BUSINESS_FIELD");
    }

    result[key]=text.trim();
  }

  return result;
}

function validatePayload(section,input) {

  let fields=FIELDS[section];

  if (isObject(input)) {

    const contacts =
      section === "BRANCH"
        ? ["address","phone","email"]
        : section === "OWNER"
          ? ["phone","email"]
          : [];

    if (contacts.some(key =>
      Object.prototype.hasOwnProperty.call(input,key)
    )) {
      fields=[...fields,...contacts];
    }
  }

  if (!Array.isArray(fields)) {
    throw Error("SETTINGS_FIELDS_NOT_ALLOWED");
  }

  if(
    !isObject(input) ||
    Object.keys(input).length !== fields.length ||
    !fields.every(key =>
      Object.prototype.hasOwnProperty.call(input,key)
    )
  ) {
    throw Error("SETTINGS_FIELDS_NOT_ALLOWED");
  }

  if (section === "GOLD_STORAGE") {

    if (
      !validGoldRevision(input.revision) ||
      !validGoldConfiguration(input.settings)
    ) {
      throw Error("INVALID_GOLD_SETTINGS_INPUT");
    }

    return {
      revision:input.revision,
      settings:structuredClone(input.settings)
    };
  }

  if(section === "NUMBERING") {

    const n=input.startingCustomerNumber;

    if(
      !Number.isSafeInteger(n) ||
      n < 1 ||
      n > 991000
    ) {
      throw Error("INVALID_STARTING_CUSTOMER_NUMBER");
    }

    return {startingCustomerNumber:n};
  }

  if(
    !Number.isSafeInteger(input.revision) ||
    input.revision < 0
  ) {
    throw Error("INVALID_SETTINGS_REVISION");
  }

  if(section === "BRANCH") {

    if(!validPhotos(input.officePhotos,3)) {
      throw Error("INVALID_SETTINGS_PHOTOS");
    }

    return {
      officePhotos:input.officePhotos.slice(),
      ...validatedContactFields(
        input,
        fields.filter(key =>
          key !== "officePhotos" && key !== "revision"
        )
      ),
      revision:input.revision
    };
  }

  if(section === "OWNER") {

    if(!validPhotos(input.ownerPhotos,2)) {
      throw Error("INVALID_SETTINGS_PHOTOS");
    }

    return {
      ownerPhotos:input.ownerPhotos.slice(),
      ...validatedContactFields(
        input,
        fields.filter(key =>
          key !== "ownerPhotos" && key !== "revision"
        )
      ),
      revision:input.revision
    };
  }

  const limits={
    address:4000,
    phone:64,
    email:320,
    gst:64
  };

  const result={revision:input.revision};

  for(const [key,limit] of Object.entries(limits)) {

    const value=input[key];

    if(
      typeof value !== "string" ||
      value.length > limit ||
      value.includes("\u0000")
    ) {
      throw Error("INVALID_BUSINESS_FIELD");
    }

    result[key]=value.trim();
  }

  return result;
}

async function readBounded(response,limit) {

  const declared=response.headers.get("content-length");

  if(
    declared !== null &&
    (
      !/^\d+$/.test(declared) ||
      Number(declared) > limit
    )
  ) {
    throw Error("SETTINGS_RESPONSE_LIMIT");
  }

  if(!response.body) {
    throw Error("EMPTY_SETTINGS_RESPONSE");
  }

  const reader=response.body.getReader();
  const chunks=[];
  let size=0;

  try {

    while(true) {

      const {done,value}=await reader.read();

      if(done) break;

      size+=value.byteLength;

      if(size > limit) {
        await reader.cancel();
        throw Error("SETTINGS_RESPONSE_LIMIT");
      }

      chunks.push(Buffer.from(value));
    }

  } finally {

    reader.releaseLock();
  }

  const parsed=JSON.parse(
    new TextDecoder("utf-8",{fatal:true})
      .decode(Buffer.concat(chunks))
  );

  if(!isObject(parsed)) {
    throw Error("INVALID_SETTINGS_RESPONSE");
  }

  return parsed;
}

function containsPrivateField(value) {

  const pending=[value];

  while(pending.length) {

    const current=pending.pop();

    if(!current || typeof current !== "object") {
      continue;
    }

    for(const [key,child] of Object.entries(current)) {

      if(
        /^(authorization|bearer|token|sessionToken|sessionId|password|secret|privateKey|accessToken|refreshToken|apiKey|cookie)$/i
          .test(key)
      ) {
        return true;
      }

      if(child && typeof child === "object") {
        pending.push(child);
      }
    }
  }

  return false;
}

function createNativeSettingsHttps({
  enabled=false,
  fetchImpl=globalThis.fetch
}={}) {

  if(
    typeof enabled !== "boolean" ||
    typeof fetchImpl !== "function"
  ) {
    throw Error("INVALID_SETTINGS_CONFIGURATION");
  }

  async function execute(
    section,
    method,
    bearer,
    input
  ) {

    if(!enabled) {
      return failure("NATIVE_SETTINGS_DISABLED");
    }

    if(
      typeof section !== "string" ||
      !Object.prototype.hasOwnProperty.call(
        ROUTES,section
      ) ||
      !["GET","PUT"].includes(method) ||
      (section === "GOLD_CUSTODY" && method !== "GET")
    ) {
      return failure("SETTINGS_OPERATION_DENIED",400);
    }

    if(
      typeof bearer !== "string" ||
      !/^[a-f0-9]{64}$/.test(bearer)
    ) {
      return failure("SESSION_REQUIRED",401);
    }

    const photo =
      section === "BRANCH" ||
      section === "OWNER";

    const requestLimit =
      photo ? PHOTO_LIMIT : SMALL_LIMIT;

    const responseLimit =
      section === "GOLD_CUSTODY"
        ? 8 * 1024 * 1024
        : section === "GOLD_STORAGE"
          ? 1024 * 1024
          : photo
            ? PHOTO_RESPONSE_LIMIT
            : SMALL_LIMIT;

    let body;

    if(method === "GET" && input !== undefined) {
      return failure("UNEXPECTED_GET_BODY",400);
    }

    if(method === "PUT") {

      try {

        body=JSON.stringify(
          validatePayload(section,input)
        );

      } catch {

        return failure("INVALID_SETTINGS_INPUT",400);
      }

      if(
        Buffer.byteLength(body,"utf8") >
        requestLimit
      ) {
        return failure("REQUEST_BODY_TOO_LARGE",413);
      }
    }

    try {

      const response=await fetchImpl(
        BASE+ROUTES[section],
        {
          method,
          headers:{
            Accept:"application/json",
            Authorization:"Bearer "+bearer,
            ...(method === "PUT"
              ? {"Content-Type":"application/json"}
              : {})
          },
          credentials:"omit",
          cache:"no-store",
          redirect:"manual",
          signal:AbortSignal.timeout(30000),
          ...(method === "PUT" ? {body} : {})
        }
      );

      if(
        response.redirected ||
        ![200,400,401,403,405,409,413,415,503]
          .includes(response.status)
      ) {
        return failure("SETTINGS_SERVICE_UNAVAILABLE");
      }

      const type=(
        response.headers.get("content-type") || ""
      ).split(";")[0].trim().toLowerCase();

      if(type !== "application/json") {
        return failure("INVALID_SETTINGS_RESPONSE");
      }

      const parsed=await readBounded(
        response,responseLimit
      );

      if(containsPrivateField(parsed)) {
        return failure("INVALID_SETTINGS_RESPONSE");
      }

      if(response.status !== 200) {

        const errorCode=
          typeof parsed.errorCode === "string" &&
          /^[A-Z0-9_]{1,100}$/.test(parsed.errorCode)
            ? parsed.errorCode
            : "CLOUD_SETTINGS_UNAVAILABLE";

        return failure(errorCode,response.status);
      }

      if(
        parsed.success !== true ||
        parsed.section !== section ||
        (
          section === "GOLD_CUSTODY"
            ? !Array.isArray(parsed.data) ||
              !parsed.data.every(isObject)
            : section === "GOLD_STORAGE"
              ? !validGoldSnapshot(parsed.data,method)
              : !isObject(parsed.data)
        )
      ) {
        return failure("INVALID_SETTINGS_RESPONSE");
      }

      return Object.freeze({
        httpStatus:200,
        body:Object.freeze({
          success:true,
          section,
          data:parsed.data
        })
      });

    } catch {

      return failure("SETTINGS_SERVICE_UNAVAILABLE");
    }
  }

  return Object.freeze({execute});
}

module.exports=Object.freeze({
  createNativeSettingsHttps
});