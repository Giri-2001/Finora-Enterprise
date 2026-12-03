"use strict";

// Trusted server-side repository.
// Never derive scope from request body.

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

const SECTIONS = Object.freeze({
  BUSINESS: {
    table: "paisarule_business_settings",
    keys: ["owner_id","business_id"],
    fields: ["address","phone","email","gst"],
    columns: ["address","phone","email","gst"]
  },
  BRANCH: {
    table: "paisarule_branch_settings",
    keys: ["owner_id","business_id","branch_id"],
    fields: ["officePhotos"],
    columns: ["office_photos"],
    photoLimit: 3
  },
  OWNER: {
    table: "paisarule_owner_profile_settings",
    keys: ["owner_id","business_id","branch_id"],
    fields: ["ownerPhotos"],
    columns: ["owner_photos"],
    photoLimit: 2
  }
});

function validateScope(scope) {

  if (!scope || scope.role !== "OWNER") {
    throw Error("AUTHENTICATED_OWNER_REQUIRED");
  }

  const values = [
    scope.ownerId,
    scope.businessId,
    scope.branchId
  ];

  if (
    values.some(
      value =>
        typeof value !== "string" ||
        !UUID.test(value)
    )
  ) {
    throw Error("INVALID_SETTINGS_SCOPE");
  }

  return values;
}

function sectionContract(section) {

  if (
    !Object.prototype.hasOwnProperty.call(
      SECTIONS,section
    )
  ) {
    throw Error("INVALID_SETTINGS_SECTION");
  }

  return SECTIONS[section];
}

function validatePhoto(value) {

  if (
    typeof value !== "string" ||
    value.length >
      Math.ceil(MAX_PHOTO_BYTES / 3) * 4 + 64
  ) {
    throw Error("PHOTO_SIZE_LIMIT_EXCEEDED");
  }

  const match = value.match(
    /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/
  );

  if (!match) {
    throw Error("INVALID_PHOTO_DATA");
  }

  const type = match[1];
  const encoded = match[2];

  const bytes = Buffer.from(encoded,"base64");

  if (
    bytes.length === 0 ||
    bytes.length > MAX_PHOTO_BYTES ||
    bytes.toString("base64") !== encoded
  ) {
    throw Error("INVALID_PHOTO_ENCODING");
  }

  const pngSignature =
    Buffer.from([137,80,78,71,13,10,26,10]);

  const valid =
    (
      type === "jpeg" &&
      bytes.length >= 4 &&
      bytes[0] === 255 &&
      bytes[1] === 216 &&
      bytes[2] === 255 &&
      bytes[bytes.length - 2] === 255 &&
      bytes[bytes.length - 1] === 217
    ) ||
    (
      type === "png" &&
      bytes.length >= 33 &&
      bytes.subarray(0,8).equals(pngSignature) &&
      bytes.toString("ascii",12,16) === "IHDR"
    ) ||
    (
      type === "webp" &&
      bytes.length >= 20 &&
      bytes.toString("ascii",0,4) === "RIFF" &&
      bytes.toString("ascii",8,12) === "WEBP" &&
      bytes.readUInt32LE(4) + 8 === bytes.length
    );

  if (!valid) {
    throw Error("PHOTO_CONTENT_SIGNATURE_MISMATCH");
  }

  return value;
}

function validateInput(section,input) {

  const contract = sectionContract(section);

  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    throw Error("INVALID_SETTINGS_INPUT");
  }

  const allowed = [
    ...contract.fields,
    "revision"
  ];

  if (
    Object.keys(input).length !== allowed.length ||
    !allowed.every(
      key =>
        Object.prototype.hasOwnProperty.call(
          input,key
        )
    )
  ) {
    throw Error("SETTINGS_FIELDS_NOT_ALLOWED");
  }

  if (
    !Number.isSafeInteger(input.revision) ||
    input.revision < 0
  ) {
    throw Error("INVALID_SETTINGS_REVISION");
  }

  if (section === "BUSINESS") {

    const limits = {
      address:4000,
      phone:64,
      email:320,
      gst:64
    };

    const result = {};

    for (const field of contract.fields) {

      const value = input[field];

      if (
        typeof value !== "string" ||
        value.length > limits[field] ||
        value.includes("\u0000")
      ) {
        throw Error("INVALID_BUSINESS_FIELD");
      }

      result[field] = value.trim();
    }

    return {
      ...result,
      revision:input.revision
    };
  }

  const field = contract.fields[0];

  const photos = input[field];

  if (
    !Array.isArray(photos) ||
    photos.length > contract.photoLimit
  ) {
    throw Error("PHOTO_COUNT_LIMIT_EXCEEDED");
  }

  return {
    [field]:photos.map(validatePhoto),
    revision:input.revision
  };
}

function project(section,row,scope) {

  const contract = sectionContract(section);

  const result = {
    businessId:scope.businessId,
    revision:0,
    createdAt:"",
    updatedAt:""
  };

  if (section !== "BUSINESS") {

    result.branchId = scope.branchId;

    result[contract.fields[0]] = [];

  } else {

    Object.assign(result,{
      address:"",
      phone:"",
      email:"",
      gst:"",
      currency:"INR",
      timeZone:"Asia/Kolkata"
    });
  }

  if (!row) {
    return result;
  }

  if (
    row.owner_id !== scope.ownerId ||
    row.business_id !== scope.businessId ||
    (
      section !== "BUSINESS" &&
      row.branch_id !== scope.branchId
    )
  ) {
    throw Error("SETTINGS_SCOPE_MISMATCH");
  }

  const revision = Number(row.revision);

  if (
    !Number.isSafeInteger(revision) ||
    revision < 1
  ) {
    throw Error("INVALID_STORED_REVISION");
  }

  result.revision = revision;

  result.createdAt =
    new Date(row.created_at).toISOString();

  result.updatedAt =
    new Date(row.updated_at).toISOString();

  contract.fields.forEach((field,index)=>{

    result[field] =
      row[contract.columns[index]];

  });

  if (section === "BUSINESS") {

    if (
      row.currency !== "INR" ||
      row.time_zone !== "Asia/Kolkata"
    ) {
      throw Error("INVALID_STORED_OPERATIONS_SETTINGS");
    }
  }

  return result;
}

const ACTIVE_SCOPE_SQL = `
SELECT br.branch_id
FROM public.paisarule_branches br
JOIN public.paisarule_businesses b
  ON b.business_id = br.business_id
 AND b.registration_intent_id =
     br.registration_intent_id
WHERE br.registration_intent_id = $1
  AND br.business_id = $2
  AND br.branch_id = $3
  AND br.access_status = 'ACTIVE'
  AND b.access_status = 'ACTIVE'
`;

function createSettingsRepository({
  pool,
  assertDatabaseIdentity, transactionWriteGuard
}) {

  if (
    !pool ||
    typeof pool.connect !== "function" ||
    typeof assertDatabaseIdentity !== "function"
  ) {
    throw Error("VERIFIED_DATABASE_BINDING_REQUIRED");
  }

  async function transaction(
    scope,
    writing,
    operation
  ) {

    const parameters = validateScope(scope);

    const client = await pool.connect();

    let begun = false;
    let broken = false;

    try {

      await client.query(
        writing ? "BEGIN" : "BEGIN READ ONLY"
      );

      begun = true;

      await assertDatabaseIdentity(client);

      // PAISARULE_D521_R78_SETTINGS_RLS
      await client.query(
        `SELECT
          set_config('paisarule.owner_id', $1, true),
          set_config('paisarule.business_id', $2, true),
          set_config('paisarule.branch_id', $3, true)`,
        [
          scope.ownerId,
          scope.businessId,
          scope.branchId
        ]
      );

      await client.query(
        "SET LOCAL statement_timeout = '20000'"
      );

      await client.query(
        "SET LOCAL lock_timeout = '5000'"
      );

      if (writing && transactionWriteGuard) {
        await transactionWriteGuard(client,scope);
      }

      const active = await client.query(
        ACTIVE_SCOPE_SQL +
          (writing ? " FOR UPDATE OF br,b" : ""),
        parameters
      );

      if (active.rows.length !== 1) {
        throw Error("ACTIVE_SETTINGS_SCOPE_REQUIRED");
      }

      const result =
        await operation(client,parameters);

      if (writing && transactionWriteGuard) {
        await transactionWriteGuard(client,scope);
      }

      await client.query("COMMIT");

      begun = false;

      return result;

    } catch (error) {

      if (begun) {

        try {
          await client.query("ROLLBACK");
        } catch {
          broken = true;
        }
      }

      throw error;

    } finally {

      client.release(broken);

    }
  }

  async function read(
    scope,
    section
  ) {

    const contract = sectionContract(section);

    return transaction(
      scope,false,
      async(client,parameters)=>{

        const keys = contract.keys;

        const where = keys.map(
          (key,index)=>`${key} = $${index+1}`
        ).join(" AND ");

        const result = await client.query(
          `SELECT *
           FROM public.${contract.table}
           WHERE ${where}`,
          parameters.slice(0,keys.length)
        );

        if (result.rows.length > 1) {
          throw Error("DUPLICATE_SETTINGS_RECORD");
        }

        return project(
          section,result.rows[0],scope
        );
      }
    );
  }

  async function save(
    scope,
    section,
    input
  ) {

    const contract = sectionContract(section);

    const data =
      validateInput(section,input);

    return transaction(
      scope,true,
      async(client,parameters)=>{

        const keys = contract.keys;

        const keyValues =
          parameters.slice(0,keys.length);

        const where = keys.map(
          (key,index)=>`${key} = $${index+1}`
        ).join(" AND ");

        const existing = await client.query(
          `SELECT revision
           FROM public.${contract.table}
           WHERE ${where}
           FOR UPDATE`,
          keyValues
        );

        if (existing.rows.length > 1) {
          throw Error("DUPLICATE_SETTINGS_RECORD");
        }

        const revision =
          existing.rows.length === 0
            ? 0
            : Number(existing.rows[0].revision);

        if (revision !== data.revision) {
          throw Error("SETTINGS_REVISION_CONFLICT");
        }

        const columns = [
          ...keys,
          ...contract.columns
        ];

        const fieldValues =
          contract.fields.map(field=>
            section === "BUSINESS"
              ? data[field]
              : JSON.stringify(data[field])
          );

        const values = [
          ...keyValues,
          ...fieldValues
        ];

        const placeholders =
          columns.map(
            (_,index)=>`$${index+1}`
          ).join(",");

        const assignments =
          contract.columns.map(
            column =>
              `${column} = EXCLUDED.${column}`
          ).join(",");

        const saved = await client.query(
          `INSERT INTO public.${contract.table}
             (${columns.join(",")})
           VALUES (${placeholders})
           ON CONFLICT (${keys.join(",")})
           DO UPDATE SET ${assignments}
           RETURNING *`,
          values
        );

        if (saved.rows.length !== 1) {
          throw Error("SETTINGS_SAVE_FAILED");
        }

        const result = project(
          section,saved.rows[0],scope
        );

        if (result.revision !== revision + 1) {
          throw Error("SETTINGS_REVISION_NOT_ADVANCED");
        }

        return result;
      }
    );
  }

  return Object.freeze({
    read,
    save
  });
}

module.exports = Object.freeze({
  createSettingsRepository,
  validateInput
});