"use strict";

const CHANNELS = Object.freeze({

  SEND: "paisarule:cloud:remote-logout-send",

  VERIFY: "paisarule:cloud:remote-logout-verify",

  CANCEL: "paisarule:cloud:remote-logout-cancel",

  EVENT: "paisarule:cloud:session-event"
});

const ERROR_STATUS = new Set([

  "REQUEST_IN_PROGRESS",

  "RECOVERY_INTENT_EXPIRED",

  "OTP_INVALID",

  "OTP_EXPIRED",

  "OTP_LOCKED",

  "OTP_UNAVAILABLE",

  "OTP_DELIVERY_FAILED",

  "OTP_RESEND_COOLDOWN",

  "RESEND_COOLDOWN",

  "RATE_LIMITED",

  "OTP_RATE_LIMITED",

  "REMOTE_LOGOUT_RATE_LIMITED",

  "INVALID_OTP_FORMAT",

  "REMOTE_LOGOUT_UNCONFIRMED",

  "SESSION_VERIFICATION_FAILED",

  "SESSION_CLEANUP_REQUIRED",

  "SESSION_REQUIRED"
]);

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const BINDING = /^[a-f0-9]{64}$/;

function denied(status) {

  return Object.freeze({

    success: false,

    status
  });
}

function validTime(value) {

  return typeof value === "string" &&

    Number.isFinite(Date.parse(value)) &&

    new Date(value).toISOString() === value;
}

function validText(value) {

  return typeof value === "string" &&

    value.trim().length > 0 &&

    value.length <= 512 &&

    !/[\u0000-\u001f\u007f]/.test(value);
}

function publicFailure(result) {

  return denied(

    ERROR_STATUS.has(result?.status)

      ? result.status

      : "IPC_OPERATION_FAILED"
  );
}

function publicReplacement(result) {

  if (

    result?.success !== true ||

    ![
      "OWNER_LOGGED_IN",
      "OWNER_SESSION_VALID"
    ].includes(result.status) ||

    result.role !== "OWNER" ||

    result.previousSessionRevoked !== true ||

    !UUID.test(result.ownerId || "") ||

    !UUID.test(result.businessId || "") ||

    !UUID.test(result.branchId || "") ||

    !BINDING.test(result.binding || "") ||

    !validTime(result.expiresAt) ||

    Date.parse(result.expiresAt) <= Date.now()

  ) {

    return denied(
      "SESSION_VERIFICATION_FAILED"
    );
  }

  for (const field of [

    "username",

    "ownerName",

    "businessName",

    "branchName"

  ]) {

    if (!validText(result[field])) {

      return denied(
        "SESSION_VERIFICATION_FAILED"
      );
    }
  }

  return Object.freeze({

    success: true,

    status: "OWNER_LOGGED_IN",

    role: "OWNER",

    previousSessionRevoked: true,

    ownerId: result.ownerId,

    businessId: result.businessId,

    branchId: result.branchId,

    binding: result.binding,

    username: result.username,

    ownerName: result.ownerName,

    businessName: result.businessName,

    branchName: result.branchName,

    expiresAt: result.expiresAt
  });
}

function createNativeRecoveryIpc({

  client,

  authorizeSender,

  publishEvent

} = {}) {

  for (const method of [

    "sendRemoteLogoutOtp",

    "verifyRemoteLogoutOtp",

    "cancelRemoteLogout",

    "startSessionEvents",

    "stopSessionEvents"

  ]) {

    if (typeof client?.[method] !== "function") {

      throw Error(
        "TRUSTED_NATIVE_CLIENT_REQUIRED"
      );
    }
  }

  if (

    typeof authorizeSender !== "function" ||

    typeof publishEvent !== "function"

  ) {

    throw Error(
      "TRUSTED_IPC_DEPENDENCIES_REQUIRED"
    );
  }

  let generation = 0;

  let pending = false;

  function authorized(sender) {

    try {

      return authorizeSender(sender) === true;

    } catch {

      return false;
    }
  }

  function stopEvents() {

    generation++;

    client.stopSessionEvents();
  }

  function startEvents(sender, binding) {

    if (

      !authorized(sender) ||

      !BINDING.test(binding || "")

    ) {

      return denied("IPC_SENDER_DENIED");
    }

    stopEvents();

    const current = generation;

    function emit(event, status) {

      if (

        current !== generation ||

        !authorized(sender) ||

        event?.binding !== binding

      ) {

        return;
      }

      const output = Object.freeze({

        status,

        binding
      });

      try {

        publishEvent(

          sender,

          CHANNELS.EVENT,

          output
        );

      } catch {

        // Renderer delivery cannot restore
        // a revoked private session.
      }
    }

    const started = client.startSessionEvents({

      onRevoked(event) {

        emit(event, "SESSION_REVOKED");

        generation++;
      },

      onUnavailable(event) {

        emit(
          event,
          "SESSION_REVALIDATION_REQUIRED"
        );
      }
    });

    return started?.success === true

      ? Object.freeze({

          success: true,

          status: "SESSION_EVENTS_STARTED"
        })

      : denied("SESSION_REQUIRED");
  }

  async function handle(sender, channel, ...args) {

    if (!authorized(sender)) {

      return denied("IPC_SENDER_DENIED");
    }

    if (![

      CHANNELS.SEND,

      CHANNELS.VERIFY,

      CHANNELS.CANCEL

    ].includes(channel)) {

      return denied("IPC_OPERATION_DENIED");
    }

    if (channel === CHANNELS.VERIFY) {

      if (

        args.length !== 1 ||

        typeof args[0] !== "string" ||

        !/^[0-9]{6}$/.test(args[0])

      ) {

        return denied(
          "IPC_INVALID_ARGUMENTS"
        );
      }

    } else if (args.length !== 0) {

      return denied(
        "IPC_INVALID_ARGUMENTS"
      );
    }

    if (pending) {

      return denied("REQUEST_IN_PROGRESS");
    }

    pending = true;

    try {

      if (channel === CHANNELS.SEND) {

        const result =
          await client.sendRemoteLogoutOtp();

        if (!authorized(sender)) {

          return denied("IPC_SENDER_DENIED");
        }

        if (result?.success !== true) {

          return publicFailure(result);
        }

        if (

          result.status !== "OTP_SENT" ||

          !validTime(result.expiresAt) ||

          !validTime(result.resendAfter) ||

          Date.parse(result.expiresAt) <=
            Date.now() ||

          Date.parse(result.resendAfter) >=
            Date.parse(result.expiresAt)

        ) {

          return denied("OTP_UNAVAILABLE");
        }

        return Object.freeze({

          success: true,

          status: "OTP_SENT",

          expiresAt: result.expiresAt,

          resendAfter: result.resendAfter
        });
      }

      if (channel === CHANNELS.CANCEL) {

        const result =
          await client.cancelRemoteLogout();

        if (!authorized(sender)) {

          return denied("IPC_SENDER_DENIED");
        }

        if (result?.success !== true) {

          return publicFailure(result);
        }

        if (result.status !== "RECOVERY_CANCELLED") {

          return denied("IPC_OPERATION_FAILED");
        }

        return Object.freeze({

          success: true,

          status: "RECOVERY_CANCELLED"
        });
      }

      const result =
        await client.verifyRemoteLogoutOtp(
          args[0]
        );

      if (!authorized(sender)) {

        return denied("IPC_SENDER_DENIED");
      }

      if (result?.success !== true) {

        return publicFailure(result);
      }

      const output = publicReplacement(result);

      if (!output.success) {

        return output;
      }

      const started = startEvents(

        sender,

        output.binding
      );

      if (!started.success) {

        return denied(
          "SESSION_REVALIDATION_REQUIRED"
        );
      }

      return output;

    } catch {

      return denied("IPC_OPERATION_FAILED");

    } finally {

      pending = false;
    }
  }

  return Object.freeze({

    handle,

    startEvents,

    stopEvents
  });
}

module.exports = Object.freeze({

  CHANNELS,

  createNativeRecoveryIpc
});