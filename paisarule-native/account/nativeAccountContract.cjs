"use strict";

// PAISARULE permanent native account operation contract.
// Existing server security and OTP authority remain unchanged.
// No HTTP request is issued by this module.

const operations = Object.freeze({

  RECOVERY_REQUEST: Object.freeze({
    method:"POST",
    path:"/owner/auth/recovery/request",
    group:"RECOVERY"
  }),

  RECOVERY_VERIFY: Object.freeze({
    method:"POST",
    path:"/owner/auth/recovery/verify",
    group:"RECOVERY"
  }),

  RECOVERY_RESET: Object.freeze({
    method:"POST",
    path:"/owner/auth/recovery/reset",
    group:"RECOVERY"
  }),

  REGISTRATION_USERNAME: Object.freeze({
    method:"GET",
    path:"/registration/username-availability",
    group:"REGISTRATION"
  }),

  REGISTRATION_INTENT: Object.freeze({
    method:"POST",
    path:"/registration/intents",
    group:"REGISTRATION"
  }),

  REGISTRATION_SEND: Object.freeze({
    method:"POST",
    path:"/registration/otp/send",
    group:"REGISTRATION"
  }),

  REGISTRATION_VERIFY: Object.freeze({
    method:"POST",
    path:"/registration/otp/verify",
    group:"REGISTRATION"
  }),

  REGISTRATION_SUBMIT: Object.freeze({
    method:"POST",
    path:"/registration/applications/submit",
    group:"REGISTRATION"
  })
});

function resolveOperation(name) {

  if (
    typeof name !== "string" ||
    !Object.hasOwn(operations,name)
  ) {

    throw Error("ACCOUNT_OPERATION_DENIED");
  }

  return operations[name];
}

function trustedAccountRoute(value,operation) {

  try {

    const route = resolveOperation(operation);
    const url = new URL(value);

    if (
      url.protocol !== "paisarule-app:" ||
      url.hostname !== "app" ||
      url.port !== "" ||
      url.username !== "" ||
      url.password !== "" ||
      url.search !== "" ||
      url.hash !== ""
    ) {

      return false;
    }

    if (route.group === "REGISTRATION") {

      return url.pathname ===
        "/business-registration/";
    }

    return [

      "/index.html",

      "/"

    ].includes(url.pathname);

  } catch {

    return false;
  }
}

function prepareUsernameLookup(input) {

  if (typeof input !== "string") {

    throw Error("INVALID_USERNAME");
  }

  const username = input.trim().toLowerCase();

  if (!/^[a-z][a-z0-9._]{3,23}$/.test(username)) {

    throw Error("INVALID_USERNAME");
  }

  return Object.freeze({

    method:"GET",

    path:
      operations.REGISTRATION_USERNAME.path +
      "?username=" +
      encodeURIComponent(username)
  });
}

module.exports = Object.freeze({

  operations,

  resolveOperation,

  trustedAccountRoute,

  prepareUsernameLookup
});