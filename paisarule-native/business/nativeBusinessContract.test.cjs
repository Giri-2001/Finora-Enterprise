"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");

const {

  operations,

  resolveOperation,

  validScope,

  sameScope,

  prepareCustomerRead,

  validateCustomerReadResponse

} = require("./nativeBusinessContract.cjs");

const scope = Object.freeze({

  ownerId:randomUUID(),

  businessId:randomUUID(),

  branchId:randomUUID(),

  binding:"a".repeat(64)
});

const query = {limit:100,offset:0};

const response = {

  success:true,

  data:[

    {
      id:"PAISA-CUS-000001",
      entity:"CUSTOMER"
    },

    {
      id:"PAISA-CUS-000002",
      entity:"CUSTOMER"
    }
  ]
};

test("Ten fixed existing operations",() => {

  assert.equal(
    Object.keys(operations).length,10
  );
});

test("Customer route matches existing Website",() => {

  const result =
    prepareCustomerRead(query,scope);

  assert.equal(result.method,"GET");

  assert.equal(

    result.path,

    "/owner/storage/customers/read?limit=100&offset=0"
  );
});

test("Missing session is rejected",() => {

  assert.throws(

    () => prepareCustomerRead(query,null),

    /BUSINESS_SESSION_REQUIRED/
  );
});

test("Invalid binding is rejected",() => {

  assert.equal(

    validScope({...scope,binding:"invalid"}),

    false
  );
});

test("Caller supplied Owner scope is rejected",() => {

  assert.throws(() =>

    prepareCustomerRead({

      ...query,

      ownerId:randomUUID()

    },scope)
  );
});

test("Caller supplied URL is rejected",() => {

  assert.throws(() =>

    prepareCustomerRead({

      ...query,

      url:"https://example.com"

    },scope)
  );
});

test("Arbitrary business operation is denied",() => {

  assert.throws(() =>

    resolveOperation(
      "https://example.com"
    )
  );
});

test("Admin operation is denied",() => {

  assert.throws(() =>

    resolveOperation("ADMIN_REVIEW")
  );
});

test("Prototype operation is denied",() => {

  assert.throws(() =>

    resolveOperation("__proto__")
  );
});

test("Invalid pagination is denied",() => {

  for (const input of [

    {limit:0,offset:0},

    {limit:101,offset:0},

    {limit:100,offset:-1},

    {limit:100,offset:1000001}

  ]) {

    assert.throws(() =>

      prepareCustomerRead(input,scope)
    );
  }
});

test("Individual customer uses exact identity",() => {

  const result = prepareCustomerRead({

    limit:1,

    offset:0,

    id:"PAISA-CUS-000001"

  },scope);

  assert.ok(

    result.path.endsWith(
      "&id=PAISA-CUS-000001"
    )
  );
});

test("Invalid customer identity is denied",() => {

  assert.throws(() =>

    prepareCustomerRead({

      ...query,

      id:"../../admin"

    },scope)
  );
});

test("Two synthetic customers preserve source records",() => {

  const result = validateCustomerReadResponse(

    response,

    query,

    scope,

    scope
  );

  assert.equal(result,response);

  assert.equal(result.data.length,2);
});

test("Changed owner rejects response",() => {

  assert.throws(() =>

    validateCustomerReadResponse(

      response,query,scope,

      {...scope,ownerId:randomUUID()}
    )
  );
});

test("Changed branch rejects response",() => {

  assert.equal(

    sameScope(

      scope,

      {...scope,branchId:randomUUID()}
    ),

    false
  );
});

test("Revoked session rejects response",() => {

  assert.throws(() =>

    validateCustomerReadResponse(

      response,query,scope,null
    )
  );
});

test("Replacement session rejects old response",() => {

  assert.throws(() =>

    validateCustomerReadResponse(

      response,query,scope,

      {...scope,binding:"b".repeat(64)}
    )
  );
});

test("Duplicate customer response is denied",() => {

  assert.throws(() =>

    validateCustomerReadResponse(

      {

        success:true,

        data:[response.data[0],response.data[0]]
      },

      query,scope,scope
    )
  );
});

test("Customer record type mismatch is denied",() => {

  assert.throws(() =>

    validateCustomerReadResponse(

      {

        success:true,

        data:[{

          id:"PAISA-CUS-000001",

          entity:"LOAN"
        }]
      },

      query,scope,scope
    )
  );
});

test("Excess response count is denied",() => {

  assert.throws(() =>

    validateCustomerReadResponse(

      response,

      {limit:1,offset:0},

      scope,scope
    )
  );
});

test("Collection calculations remain server operations",() => {

  assert.equal(

    resolveOperation("COLLECTION_QUOTE").path,

    "/owner/storage/collections/quote"
  );

  assert.equal(

    resolveOperation("COLLECTION_SAVE").mutation,

    true
  );
});

test("Collection recovery conservatively classified",() => {

  assert.equal(

    resolveOperation("COLLECTION_RECOVER").mutation,

    true
  );
});