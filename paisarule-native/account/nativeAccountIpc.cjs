"use strict";

const {
  trustedAccountRoute,
  resolveOperation
} = require("./nativeAccountContract.cjs");

const {
  createAccountHttps
} = require("./nativeAccountHttps.cjs");

const CHANNELS = Object.freeze({

  RECOVERY_REQUEST:
    "paisarule:account:recovery-request",

  RECOVERY_VERIFY:
    "paisarule:account:recovery-verify",

  RECOVERY_RESET:
    "paisarule:account:recovery-reset",

  REGISTRATION_USERNAME:
    "paisarule:account:registration-username",

  REGISTRATION_INTENT:
    "paisarule:account:registration-intent",

  REGISTRATION_SEND:
    "paisarule:account:registration-send",

  REGISTRATION_VERIFY:
    "paisarule:account:registration-verify",

  REGISTRATION_SUBMIT:
    "paisarule:account:registration-submit"
});

function fail(code,status) {

  return Object.freeze({

    code,

    data:Object.freeze({

      success:false,

      status
    })
  });
}

function mountNativeAccountIpc({

  ipcMain,

  webContents,

  transport = createAccountHttps(),

  accountSessionAllowed = () => false,

  integratedFlow = null,

  acquireAccountOperation = null

}) {

  if (

    typeof ipcMain?.handle !== "function" ||

    typeof ipcMain?.removeHandler !== "function" ||

    !webContents ||

    typeof transport?.execute !== "function" ||

    typeof accountSessionAllowed !== "function"

  ) {

    throw Error("ACCOUNT_IPC_CONFIGURATION_INVALID");
  }

  let disposed = false;

  let generation = 0;

  let pending = false;

  const installed = [];

  const cancelChannel =
    "paisarule:account:recovery-cancel";

  function trusted(event,operation) {

    try {

      return (

        !disposed &&

        !webContents.isDestroyed() &&

        event.sender === webContents &&

        event.senderFrame ===
          webContents.mainFrame &&

        trustedAccountRoute(

          event.senderFrame.url,

          operation
        )
      );

    } catch {

      return false;
    }
  }

  function allowedSession() {

    try {

      return accountSessionAllowed() === true;

    } catch {

      return false;
    }
  }

  async function invoke(
    operation,event,args
  ) {

    if (!trusted(event,operation)) {

      return fail(
        403,"ACCOUNT_IPC_SENDER_DENIED"
      );
    }

    if (!allowedSession()) {

      return fail(
        403,"ACCOUNT_SESSION_NOT_ALLOWED"
      );
    }

    const requiresBearer = [

      "REGISTRATION_SEND",

      "REGISTRATION_VERIFY"

    ].includes(operation);

    const expectedArgs =
      requiresBearer ? 2 : 1;

    if (args.length !== expectedArgs) {

      return fail(
        400,"INVALID_ACCOUNT_ARGUMENTS"
      );
    }

    if (pending) {

      return fail(
        409,"REQUEST_IN_PROGRESS"
      );
    }

    const initialGeneration = generation;

    const initialFrame = event.senderFrame;

    const initialUrl = initialFrame.url;

    let releaseAccountOperation = null;

    if (acquireAccountOperation !== null) {

      try {

        releaseAccountOperation =
          acquireAccountOperation();

      } catch {

        return fail(
          503,"ACCOUNT_LOCK_UNAVAILABLE"
        );
      }

      if (
        typeof releaseAccountOperation !== "function"
      ) {

        return fail(
          409,"REQUEST_IN_PROGRESS"
        );
      }
    }

    pending = true;

    try {

      resolveOperation(operation);

      const selectedTransport =
        integratedFlow || transport;

      const result = await selectedTransport.execute(

        operation,

        args[0],

        requiresBearer
          ? args[1]
          : undefined
      );

      if (

        generation !== initialGeneration ||

        !trusted(event,operation) ||

        event.senderFrame !== initialFrame ||

        event.senderFrame.url !== initialUrl ||

        !allowedSession()

      ) {

        integratedFlow?.clear();

        return fail(
          403,"ACCOUNT_CONTEXT_CHANGED"
        );
      }

      if (

        !result ||

        !Number.isInteger(result.code) ||

        result.code < 100 ||

        result.code > 599 ||

        !result.data ||

        typeof result.data !== "object" ||

        Array.isArray(result.data)

      ) {

        return fail(
          503,"ACCOUNT_RESPONSE_INVALID"
        );
      }

      // Raw successful responses remain blocked
      // until operation-specific response projection
      // and private flow credential storage exist.

      if (integratedFlow) {

        return result;
      }

      return fail(
        503,"ACCOUNT_RESPONSE_PROJECTION_PENDING"
      );

    } catch {

      return fail(
        503,"ACCOUNT_CONNECTION_UNAVAILABLE"
      );

    } finally {

      try {

        releaseAccountOperation?.();

      } finally {

        pending = false;
      }
    }
  }

  function cancelRecovery(event,args) {

    if (!trusted(event,"RECOVERY_REQUEST")) {

      return fail(
        403,"ACCOUNT_IPC_SENDER_DENIED"
      );
    }

    if (args.length !== 0) {

      return fail(
        400,"INVALID_ACCOUNT_ARGUMENTS"
      );
    }

    try {

      invalidateRenderer();

      return Object.freeze({

        code:200,

        data:Object.freeze({

          success:true,

          status:"RECOVERY_CANCELLED"
        })
      });

    } catch {

      return fail(
        503,"ACCOUNT_CANCEL_UNAVAILABLE"
      );
    }
  }

  try {

    for (const [operation,channel]
      of Object.entries(CHANNELS)) {

      ipcMain.handle(

        channel,

        (event,...args) =>
          invoke(operation,event,args)
      );

      installed.push(channel);
    }

    if (integratedFlow) {

      ipcMain.handle(

        cancelChannel,

        (event,...args)=>
          cancelRecovery(event,args)
      );

      installed.push(cancelChannel);
    }

  } catch(error) {

    for (const channel of installed) {

      ipcMain.removeHandler(channel);
    }

    disposed = true;

    throw error;
  }

  function invalidateRenderer() {

    generation++;

    integratedFlow?.clear();
  }

  function dispose() {

    if (disposed) return;

    disposed = true;

    generation++;

    integratedFlow?.clear();

    for (const channel of installed) {

      ipcMain.removeHandler(channel);
    }
  }

  return Object.freeze({

    invalidateRenderer,

    dispose
  });
}

module.exports = Object.freeze({

  CHANNELS,

  mountNativeAccountIpc
});