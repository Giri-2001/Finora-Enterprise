"use strict";

// Shared permanent business operation contract.
// Existing PAISARULE server routes remain authoritative.
// This module does not issue HTTP requests.

const operations = Object.freeze({

  CUSTOMER_READ: Object.freeze({

    method:"GET",

    path:"/owner/storage/customers/read",

    mutation:false,

    maxBodyBytes:0
  }),

  CUSTOMER_SAVE: Object.freeze({

    method:"POST",

    path:"/owner/storage/customers/save",

    mutation:true,

    maxBodyBytes:1024
  }),

  CUSTOMER_DRAFT_PATCH: Object.freeze({

    method:"POST",

    path:"/owner/storage/customers/draft/patch",

    mutation:true,

    maxBodyBytes:4096
  }),

  CUSTOMER_DRAFT_RECOVER: Object.freeze({

    method:"POST",

    path:"/owner/storage/customers/draft/recover",

    mutation:false,

    maxBodyBytes:1024
  }),

  CUSTOMER_DRAFT_DISCOVER: Object.freeze({

    method:"POST",

    path:"/owner/storage/customers/draft/discover",

    mutation:false,

    maxBodyBytes:1024
  }),

  CUSTOMER_DRAFT_CANCEL: Object.freeze({

    method:"POST",

    path:"/owner/storage/customers/draft/cancel",

    mutation:true,

    maxBodyBytes:4096
  }),

  COLLECTION_LIST: Object.freeze({

    method:"POST",

    path:"/owner/storage/collections/list",

    mutation:false,

    maxBodyBytes:32768
  }),

  COLLECTION_QUOTE: Object.freeze({

    method:"POST",

    path:"/owner/storage/collections/quote",

    mutation:false,

    maxBodyBytes:32768
  }),

  COLLECTION_SAVE: Object.freeze({

    method:"POST",

    path:"/owner/storage/collections/save",

    mutation:true,

    maxBodyBytes:32768
  }),

  COLLECTION_RECOVER: Object.freeze({

    method:"POST",

    path:"/owner/storage/collections/recover",

    // Recovery supports both reads and mutations.
    // Treat all commands conservatively.

    mutation:true,

    maxBodyBytes:32768
  })
});

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BINDING = /^[a-f0-9]{64}$/;

function validScope(scope) {

  return Boolean(

    scope &&

    UUID.test(scope.ownerId ?? "") &&

    UUID.test(scope.businessId ?? "") &&

    UUID.test(scope.branchId ?? "") &&

    BINDING.test(scope.binding ?? "")
  );
}

function sameScope(before,after) {

  return Boolean(

    validScope(before) &&

    validScope(after) &&

    before.ownerId === after.ownerId &&

    before.businessId === after.businessId &&

    before.branchId === after.branchId &&

    before.binding === after.binding
  );
}

function resolveOperation(name) {

  if (

    typeof name !== "string" ||

    !Object.prototype.hasOwnProperty.call(
      operations,name
    )

  ) {

    throw Error("BUSINESS_OPERATION_DENIED");
  }

  return operations[name];
}

function customerQuery(input) {

  if (

    !input ||

    typeof input !== "object" ||

    Array.isArray(input) ||

    !Object.keys(input).every(

      key => ["limit","offset","id"].includes(key)
    )

  ) {

    throw Error("CUSTOMER_QUERY_INVALID");
  }

  if (

    !Number.isSafeInteger(input.limit) ||

    input.limit < 1 ||

    input.limit > 100 ||

    !Number.isSafeInteger(input.offset) ||

    input.offset < 0 ||

    input.offset > 1000000

  ) {

    throw Error("CUSTOMER_PAGINATION_INVALID");
  }

  const params = new URLSearchParams({

    limit:String(input.limit),

    offset:String(input.offset)
  });

  if (input.id !== undefined) {

    if (

      typeof input.id !== "string" ||

      !/^PAISA-CUS-(?!000000$)[0-9]{6}$/.test(
        input.id
      )

    ) {

      throw Error("CUSTOMER_ID_INVALID");
    }

    params.set("id",input.id);
  }

  return params.toString();
}

function prepareCustomerRead(input,scope) {

  if (!validScope(scope)) {

    throw Error("BUSINESS_SESSION_REQUIRED");
  }

  const operation =
    resolveOperation("CUSTOMER_READ");

  return Object.freeze({

    method:operation.method,

    path:operation.path+"?"+customerQuery(input),

    binding:scope.binding
  });
}

function validateCustomerReadResponse(

  response,

  query,

  before,

  after

) {

  if (!sameScope(before,after)) {

    throw Error("BUSINESS_SESSION_CHANGED");
  }

  if (

    !response ||

    response.success !== true ||

    !Array.isArray(response.data) ||

    response.data.length > query.limit

  ) {

    throw Error("CUSTOMER_RESPONSE_INVALID");
  }

  const seen = new Set();

  for (const row of response.data) {

    if (

      !row ||

      typeof row !== "object" ||

      Array.isArray(row) ||

      typeof row.id !== "string" ||

      row.id.length === 0 ||

      row.entity !== "CUSTOMER" ||

      seen.has(row.id) ||

      (

        query.id !== undefined &&

        row.id !== query.id
      )

    ) {

      throw Error("CUSTOMER_RECORD_INVALID");
    }

    seen.add(row.id);
  }

  return response;
}

module.exports = Object.freeze({

  operations,

  resolveOperation,

  validScope,

  sameScope,

  prepareCustomerRead,

  validateCustomerReadResponse
});