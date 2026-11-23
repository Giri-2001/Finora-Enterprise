"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  ROUTE,
  createUsernameHttpHandler
} = require("./registrationUsernameHttpHandler");

function createHandler(repository) {
  return createUsernameHttpHandler({
    existsByUsername: repository
  });
}

async function call(handler, url, method = "GET") {
  let status = null;
  let headers = null;
  let body = null;

  const res = {
    writeHead(code, values) {
      status = code;
      headers = values;
    },
    end(value) {
      body = JSON.parse(value);
    }
  };

  await handler({ url, method }, res);

  return { status, headers, body };
}

const goodUrl = ROUTE + "?username=owner_01";

test("01 route path is exact", () => {
  assert.equal(
    ROUTE,
    "/registration/username-availability"
  );
});

test("02 available username", async () => {
  const response = await call(
    createHandler(async () => false),
    goodUrl
  );

  assert.equal(response.status, 200);
  assert.equal(response.body.success, true);
  assert.equal(response.body.verified, true);
  assert.equal(response.body.available, true);
});

test("03 taken username", async () => {
  const response = await call(
    createHandler(async () => true),
    goodUrl
  );

  assert.equal(response.status, 200);
  assert.equal(response.body.verified, true);
  assert.equal(response.body.available, false);
});

test("04 invalid username rejected", async () => {
  const response = await call(
    createHandler(async () => false),
    ROUTE + "?username=bad%20name"
  );

  assert.equal(response.status, 400);
  assert.equal(response.body.verified, false);
});

test("05 reserved username rejected", async () => {
  const response = await call(
    createHandler(async () => false),
    ROUTE + "?username=admin"
  );

  assert.equal(response.status, 400);
  assert.equal(
    response.body.error,
    "RESERVED_USERNAME"
  );
});

test("06 missing username rejected", async () => {
  const response = await call(
    createHandler(async () => false),
    ROUTE
  );

  assert.equal(response.status, 400);
});

test("07 duplicate parameter rejected", async () => {
  const response = await call(
    createHandler(async () => false),
    goodUrl + "&username=other"
  );

  assert.equal(response.status, 400);
});

test("08 unexpected parameter rejected", async () => {
  const response = await call(
    createHandler(async () => false),
    goodUrl + "&role=admin"
  );

  assert.equal(response.status, 400);
});

test("09 POST rejected", async () => {
  const response = await call(
    createHandler(async () => false),
    goodUrl,
    "POST"
  );

  assert.equal(response.status, 405);
});

test("10 wrong route rejected", async () => {
  const response = await call(
    createHandler(async () => false),
    "/other?username=owner_01"
  );

  assert.equal(response.status, 404);
});

test("11 database error fails closed", async () => {
  const response = await call(
    createHandler(async () => {
      throw new Error("PRIVATE_SQL_ERROR");
    }),
    goodUrl
  );

  assert.equal(response.status, 503);
  assert.equal(response.body.available, false);
  assert.equal(response.body.verified, false);
  assert.equal(
    JSON.stringify(response.body).includes("PRIVATE_SQL"),
    false
  );
});

test("12 no cache and normalized username", async () => {
  let received = null;

  const response = await call(
    createHandler(async username => {
      received = username;
      return false;
    }),
    ROUTE + "?username=OWNER_01"
  );

  assert.equal(received, "owner_01");
  assert.equal(response.body.username, "owner_01");
  assert.equal(
    response.headers["Cache-Control"],
    "no-store"
  );
});