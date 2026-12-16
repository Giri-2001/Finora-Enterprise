"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {

  operations,
  resolveOperation,
  trustedAccountRoute,
  prepareUsernameLookup

} = require("./nativeAccountContract.cjs");

const login = "paisarule-app://app/index.html";

const registration =
  "paisarule-app://app/business-registration/";

test("Eight fixed existing operations",() => {

  assert.equal(
    Object.keys(operations).length,8
  );
});

test("Recovery request route preserved",() => {

  assert.equal(

    resolveOperation("RECOVERY_REQUEST").path,

    "/owner/auth/recovery/request"
  );
});

test("Recovery verify route preserved",() => {

  assert.equal(

    resolveOperation("RECOVERY_VERIFY").path,

    "/owner/auth/recovery/verify"
  );
});

test("Recovery reset route preserved",() => {

  assert.equal(

    resolveOperation("RECOVERY_RESET").path,

    "/owner/auth/recovery/reset"
  );
});

test("Registration submit route preserved",() => {

  assert.equal(

    resolveOperation("REGISTRATION_SUBMIT").path,

    "/registration/applications/submit"
  );
});

test("Existing Login route accepted",() => {

  assert.equal(

    trustedAccountRoute(
      login,"RECOVERY_REQUEST"
    ),

    true
  );
});

test("Back to Login route accepted",() => {

  assert.equal(

    trustedAccountRoute(
      "paisarule-app://app/",
      "RECOVERY_REQUEST"
    ),

    true
  );
});

test("Registration route accepted",() => {

  assert.equal(

    trustedAccountRoute(
      registration,"REGISTRATION_INTENT"
    ),

    true
  );
});

test("Registration cannot reset password",() => {

  assert.equal(

    trustedAccountRoute(
      registration,"RECOVERY_RESET"
    ),

    false
  );
});

test("Login route cannot submit registration",() => {

  assert.equal(

    trustedAccountRoute(
      login,"REGISTRATION_SUBMIT"
    ),

    false
  );
});

test("External origins denied",() => {

  assert.equal(

    trustedAccountRoute(
      "https://paisarule.com/",
      "RECOVERY_REQUEST"
    ),

    false
  );
});

test("Untrusted local hosts denied",() => {

  assert.equal(

    trustedAccountRoute(
      "paisarule-app://other/",
      "RECOVERY_REQUEST"
    ),

    false
  );
});

test("Query and fragment injection denied",() => {

  for (const url of [

    login+"?token=test",

    login+"#unexpected"

  ]) {

    assert.equal(

      trustedAccountRoute(
        url,"RECOVERY_REQUEST"
      ),

      false
    );
  }
});

test("Port and userinfo injection denied",() => {

  for (const url of [

    "paisarule-app://app:99/",

    "paisarule-app://user@app/"

  ]) {

    assert.equal(

      trustedAccountRoute(
        url,"RECOVERY_REQUEST"
      ),

      false
    );
  }
});

test("Admin operations denied",() => {

  assert.throws(() =>

    resolveOperation("ADMIN_REVIEW")
  );
});

test("Arbitrary URLs denied",() => {

  assert.throws(() =>

    resolveOperation("https://example.com")
  );
});

test("Prototype operations denied",() => {

  assert.throws(() =>

    resolveOperation("__proto__")
  );
});

test("Username lookup matches Website format",() => {

  const result = prepareUsernameLookup(
    " ExampleUser01 "
  );

  assert.equal(result.method,"GET");

  assert.equal(

    result.path,

    "/registration/username-availability?username=exampleuser01"
  );
});

test("Invalid username and query injection denied",() => {

  for (const username of [

    "abc",

    "123456",

    "user&admin=true",

    "../admin",

    "a".repeat(25),

    null

  ]) {

    assert.throws(() =>

      prepareUsernameLookup(username)
    );
  }
});

test("Contract definitions cannot be modified",() => {

  assert.ok(Object.isFrozen(operations));

  for (const operation of Object.values(operations)) {

    assert.ok(Object.isFrozen(operation));
  }
});