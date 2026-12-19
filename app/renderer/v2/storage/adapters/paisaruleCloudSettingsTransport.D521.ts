const ORIGIN = "https://paisarule.com";

const ROUTES = {
  BUSINESS: "/owner/settings/business",
  BRANCH: "/owner/settings/branch",
  OWNER: "/owner/settings/profile",
  NUMBERING: "/owner/settings/numbering",
} as const;

export type SettingsSection = keyof typeof ROUTES;

export type VerifiedSettingsScope = {
  ownerId: string;
  businessId: string;
  branchId: string;
  binding: string;
};

export type BusinessSettingsInput = {
  address: string;
  phone: string;
  email: string;
  gst: string;
  revision: number;
};

export type BranchSettingsInput = {
  officePhotos: string[];
  revision: number;
  address?: string;
  phone?: string;
  email?: string;
};

export type OwnerSettingsInput = {
  ownerPhotos: string[];
  revision: number;
  phone?: string;
  email?: string;
};

export type NumberingSettingsInput = {
  startingCustomerNumber: number;
};

type Inputs = {
  BUSINESS: BusinessSettingsInput;
  BRANCH: BranchSettingsInput;
  OWNER: OwnerSettingsInput;
  NUMBERING: NumberingSettingsInput;
};

type Dependencies = {
  readVerifiedScope():
    Promise<VerifiedSettingsScope>;

  fetchImpl?: typeof fetch;

  nativeRequest?: (
    section: SettingsSection,
    method: "GET" | "PUT",
    payload: JsonObject | undefined,
    expectedBinding: string
  ) => Promise<Response>;

  getOrigin?: () => string;
};

type JsonObject = Record<string, unknown>;

function object(value: unknown): JsonObject {

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw Error("INVALID_SETTINGS_RESPONSE");
  }

  return value as JsonObject;
}

function validatedScope(
  value: unknown
): VerifiedSettingsScope {

  const data = object(value);

  const uuid =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

  for(const key of [
    "ownerId","businessId","branchId"
  ]) {

    if(
      typeof data[key] !== "string" ||
      !uuid.test(data[key] as string)
    ) {

      throw Error(
        "INVALID_AUTHENTICATED_SETTINGS_SCOPE"
      );

    }

  }

  if(
    typeof data.binding !== "string" ||
    !/^[a-f0-9]{64}$/i.test(data.binding)
  ) {

    throw Error("INVALID_SESSION_BINDING");

  }

  return {
    ownerId: data.ownerId as string,
    businessId: data.businessId as string,
    branchId: data.branchId as string,
    binding: data.binding
  };
}

function sameScope(
  a: VerifiedSettingsScope,
  b: VerifiedSettingsScope
): boolean {

  return (
    a.ownerId === b.ownerId &&
    a.businessId === b.businessId &&
    a.branchId === b.branchId &&
    a.binding === b.binding
  );

}

function validateRevision(
  value: unknown
): number {

  if(
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0
  ) {

    throw Error("INVALID_SETTINGS_REVISION");

  }

  return value;

}

function validatePhotos(
  value: unknown,
  maximum: number
): string[] {

  if(
    !Array.isArray(value) ||
    value.length > maximum ||
    value.some(photo =>
      typeof photo !== "string" ||
      !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(photo)
    )
  ) {

    throw Error("INVALID_SETTINGS_PHOTOS");

  }

  return value.slice();

}

export function parsePermanentSeriesInput(
  value: string
): number {

  if(
    typeof value !== "string" ||
    !/^\d{6}$/.test(value)
  ) {

    throw Error(
      "INVALID_STARTING_CUSTOMER_NUMBER"
    );

  }

  const number = Number(value);

  if(number < 1 || number > 991000) {

    throw Error(
      "INVALID_STARTING_CUSTOMER_NUMBER"
    );

  }

  return number;

}


function validatedContactFields(
  value: JsonObject,
  fields: string[]
): JsonObject {

  const limits: Record<string,number> = {
    address:4000,
    phone:64,
    email:320
  };

  const result: JsonObject = {};

  for (const key of fields) {

    const text = value[key];

    if (
      typeof text !== "string" ||
      text.length > limits[key] ||
      text.includes("\u0000")
    ) {
      throw Error("INVALID_BUSINESS_FIELD");
    }

    result[key] = text.trim();
  }

  return result;
}

function validateInput<S extends SettingsSection>(
  section: S,
  input: Inputs[S]
): JsonObject {

  const value = object(input);

  let fields: string[];

  switch(section) {

    case "BUSINESS":
      fields = [
        "address","phone","email","gst","revision"
      ];
      break;

    case "BRANCH":
      fields = ["officePhotos","revision"];

      if (
        ["address","phone","email"].some(key =>
          Object.prototype.hasOwnProperty.call(value,key)
        )
      ) {
        fields.push("address","phone","email");
      }
      break;

    case "OWNER":
      fields = ["ownerPhotos","revision"];

      if (
        ["phone","email"].some(key =>
          Object.prototype.hasOwnProperty.call(value,key)
        )
      ) {
        fields.push("phone","email");
      }
      break;

    case "NUMBERING":
      fields = ["startingCustomerNumber"];
      break;

  }

  if(
    Object.keys(value).length !== fields.length ||
    !fields.every(key =>
      Object.prototype.hasOwnProperty.call(
        value,key
      )
    )
  ) {

    throw Error("SETTINGS_FIELDS_NOT_ALLOWED");

  }

  if(section === "NUMBERING") {

    const number = value.startingCustomerNumber;

    if(
      typeof number !== "number" ||
      !Number.isSafeInteger(number) ||
      number < 1 ||
      number > 991000
    ) {

      throw Error(
        "INVALID_STARTING_CUSTOMER_NUMBER"
      );

    }

    return {startingCustomerNumber:number};

  }

  const revision =
    validateRevision(value.revision);

  if(section === "BRANCH") {

    return {
      officePhotos:
        validatePhotos(value.officePhotos,3),
      ...validatedContactFields(
        value,
        fields.filter(key =>
          key !== "officePhotos" && key !== "revision"
        )
      ),
      revision
    };

  }

  if(section === "OWNER") {

    return {
      ownerPhotos:
        validatePhotos(value.ownerPhotos,2),
      ...validatedContactFields(
        value,
        fields.filter(key =>
          key !== "ownerPhotos" && key !== "revision"
        )
      ),
      revision
    };

  }

  const result: JsonObject = {revision};

  const limits: Record<string,number> = {
    address:4000,
    phone:64,
    email:320,
    gst:64
  };

  for(const key of Object.keys(limits)) {

    const text = value[key];

    if(
      typeof text !== "string" ||
      text.length > limits[key] ||
      text.includes("\u0000")
    ) {

      throw Error("INVALID_BUSINESS_FIELD");

    }

    result[key] = text.trim();

  }

  return result;

}

function validateResponse(
  section: SettingsSection,
  data: JsonObject,
  scope: VerifiedSettingsScope
): JsonObject {

  if(section === "NUMBERING") {

    if(data.status === "UNCONFIGURED") {

      if(
        data.configuration !== null &&
        data.configuration !== undefined
      ) {

        throw Error(
          "INVALID_UNCONFIGURED_SERIES"
        );

      }

      return data;

    }

    if(data.status !== "LOCKED") {

      throw Error(
        "INVALID_CUSTOMER_SERIES_STATUS"
      );

    }

    const configuration =
      object(data.configuration);

    for(const key of [
      "ownerId","businessId","branchId"
    ] as const) {

      if(configuration[key] !== scope[key]) {

        throw Error("NUMBERING_SCOPE_MISMATCH");

      }

    }

    const start =
      configuration.startingCustomerNumber;

    const next =
      configuration.nextCustomerNumber;

    const last =
      configuration.lastIssuedCustomerNumber;

    if(
      typeof start !== "number" ||
      !Number.isSafeInteger(start) ||
      start < 1 ||
      start > 991000
    ) {

      throw Error(
        "INVALID_STORED_STARTING_NUMBER"
      );

    }

    for(const value of [next,last]) {

      if(
        value !== null &&
        (
          typeof value !== "number" ||
          !Number.isSafeInteger(value) ||
          value < 1 ||
          value > 999999
        )
      ) {

        throw Error(
          "INVALID_STORED_CUSTOMER_NUMBER"
        );

      }

    }

    return data;

  }

  if(data.businessId !== scope.businessId) {

    throw Error("SETTINGS_BUSINESS_MISMATCH");

  }

  if(
    section !== "BUSINESS" &&
    data.branchId !== scope.branchId
  ) {

    throw Error("SETTINGS_BRANCH_MISMATCH");

  }

  validateRevision(data.revision);

  if(section === "BUSINESS") {

    if(
      data.currency !== "INR" ||
      data.timeZone !== "Asia/Kolkata"
    ) {

      throw Error(
        "INVALID_OPERATIONS_SETTINGS"
      );

    }

    for(const key of [
      "address","phone","email","gst"
    ]) {

      if(typeof data[key] !== "string") {

        throw Error(
          "INVALID_BUSINESS_SETTINGS_RESPONSE"
        );

      }

    }

  } else if(section === "BRANCH") {

    validatePhotos(data.officePhotos,3);

    const fields = ["address","phone","email"];

    if (fields.some(key =>
      Object.prototype.hasOwnProperty.call(data,key)
    )) {
      validatedContactFields(data,fields);
    }

  } else {

    validatePhotos(data.ownerPhotos,2);

    const fields = ["phone","email"];

    if (fields.some(key =>
      Object.prototype.hasOwnProperty.call(data,key)
    )) {
      validatedContactFields(data,fields);
    }

  }

  return data;

}

export function createCloudSettingsTransport(
  dependencies: Dependencies
) {

  const fetchImpl =
    dependencies.fetchImpl ?? fetch;

  const getOrigin =
    dependencies.getOrigin ??
    (() => window.location.origin);

  let generation = 0;

  const pendingWrites =
    new Set<SettingsSection>();

  async function request<
    S extends SettingsSection
  >(
    section: S,
    method: "GET" | "PUT",
    input?: Inputs[S]
  ): Promise<JsonObject> {

    if(
      !dependencies.nativeRequest &&
      getOrigin() !== ORIGIN
    ) {

      throw Error(
        "PAISARULE_CLOUD_ORIGIN_REQUIRED"
      );

    }

    if(
      !Object.prototype.hasOwnProperty.call(
        ROUTES,section
      )
    ) {

      throw Error("INVALID_SETTINGS_SECTION");

    }

    const currentGeneration = generation;

    const writing = method === "PUT";

    if(writing && pendingWrites.has(section)) {

      throw Error("SETTINGS_SAVE_IN_PROGRESS");

    }

    const payload = writing
      ? validateInput(section,input as Inputs[S])
      : undefined;

    if(writing) {

      pendingWrites.add(section);

    }

    try {

      const before = validatedScope(
        await dependencies.readVerifiedScope()
      );

      if(currentGeneration !== generation) {

        throw Error("STALE_SETTINGS_REQUEST");

      }

      const response = dependencies.nativeRequest
        ? await dependencies.nativeRequest(
            section,method,payload,before.binding
          )
        : await fetchImpl(
        ORIGIN+ROUTES[section],
        {

          method,

          credentials:"same-origin",

          cache:"no-store",

          redirect:"error",

          referrerPolicy:"no-referrer",

          signal:AbortSignal.timeout(30000),

          headers:writing
            ? {
                Accept:"application/json",
                "Content-Type":"application/json"
              }
            : {
                Accept:"application/json"
              },

          ...(writing
            ? {body:JSON.stringify(payload)}
            : {})

        }
      );

      const after = validatedScope(
        await dependencies.readVerifiedScope()
      );

      if(
        currentGeneration !== generation ||
        !sameScope(before,after)
      ) {

        throw Error("STALE_SETTINGS_REQUEST");

      }

      const contentType = (
        response.headers.get("content-type") ?? ""
      ).split(";")[0].trim().toLowerCase();

      if(contentType !== "application/json") {

        throw Error(
          "CLOUD_SETTINGS_INVALID_RESPONSE"
        );

      }

      const envelope =
        object(await response.json());

      if(
        currentGeneration !== generation
      ) {

        throw Error("STALE_SETTINGS_REQUEST");

      }

      if(
        !response.ok ||
        envelope.success !== true
      ) {

        const code = envelope.errorCode;

        throw Error(
          typeof code === "string" &&
          /^[A-Z0-9_]{1,100}$/.test(code)
            ? code
            : "CLOUD_SETTINGS_UNAVAILABLE"
        );

      }

      if(envelope.section !== section) {

        throw Error(
          "SETTINGS_SECTION_MISMATCH"
        );

      }

      const result = validateResponse(
        section,
        object(envelope.data),
        before
      );

      if(writing && payload) {

        if(section === "NUMBERING") {

          const configuration =
            object(result.configuration);

          if(
            result.status !== "LOCKED" ||
            configuration.startingCustomerNumber !==
              payload.startingCustomerNumber
          ) {

            throw Error(
              "SERIES_SAVE_CONFIRMATION_MISMATCH"
            );

          }

        } else {

          if(
            validateRevision(result.revision) !==
            validateRevision(payload.revision)+1
          ) {

            throw Error(
              "SETTINGS_SAVE_CONFIRMATION_MISMATCH"
            );

          }

          for(const field of Object.keys(payload)) {

            if(field === "revision") continue;

            if(
              JSON.stringify(result[field]) !==
              JSON.stringify(payload[field])
            ) {

              throw Error(
                "SETTINGS_SAVED_DATA_MISMATCH"
              );

            }

          }

        }

      }

      return result;

    } finally {

      if(writing) {

        pendingWrites.delete(section);

      }

    }

  }

  return Object.freeze({

    read<S extends SettingsSection>(
      section: S
    ) {

      return request(section,"GET");

    },

    save<S extends SettingsSection>(
      section: S,
      input: Inputs[S]
    ) {

      return request(section,"PUT",input);

    },

    invalidate() {

      generation++;

    }

  });

}