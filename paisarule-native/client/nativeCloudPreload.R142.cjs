"use strict";

const {
  contextBridge,
  ipcRenderer
} = require("electron");

// Dedicated PAISARULE Cloud Owner preload.
// No USB, LOCAL, filesystem, admin or generic IPC APIs.

const CHANNELS = Object.freeze({

  LOGIN:
    "paisarule:cloud:login",

  VERIFY:
    "paisarule:cloud:verify-session",

  TOUCH:
    "paisarule:cloud:touch-session",

  LOGOUT:
    "paisarule:cloud:logout",

  RECOVERY_SEND:
    "paisarule:cloud:remote-logout-send",

  RECOVERY_VERIFY:
    "paisarule:cloud:remote-logout-verify",

  RECOVERY_CANCEL:
    "paisarule:cloud:remote-logout-cancel",

  SESSION_EVENT:
    "paisarule:cloud:session-event"
});

function failure(status) {

  return Object.freeze({

    success: false,

    status
  });
}

async function invoke(channel, ...args) {

  try {

    return await ipcRenderer.invoke(
      channel,
      ...args
    );

  } catch {

    return failure("OWNER_AUTH_UNAVAILABLE");
  }
}

function login(credentials) {

  if (

    !credentials ||

    typeof credentials !== "object" ||

    Array.isArray(credentials) ||

    Object.keys(credentials).sort().join(",") !==
      "password,username" ||

    typeof credentials.username !== "string" ||

    typeof credentials.password !== "string" ||

    credentials.username.length < 1 ||

    credentials.username.length > 128 ||

    credentials.password.length < 1 ||

    credentials.password.length > 128

  ) {

    return Promise.resolve(

      failure("INVALID_CREDENTIALS")
    );
  }

  return invoke(

    CHANNELS.LOGIN,

    {

      username: credentials.username,

      password: credentials.password
    }
  );
}

function verifyRemoteLogoutOtp(code) {

  if (

    typeof code !== "string" ||

    !/^[0-9]{6}$/.test(code)

  ) {

    return Promise.resolve(

      failure("INVALID_OTP_FORMAT")
    );
  }

  return invoke(

    CHANNELS.RECOVERY_VERIFY,

    code
  );
}

function onSessionEvent(callback) {

  if (typeof callback !== "function") {

    throw Error("INVALID_EVENT_CALLBACK");
  }

  let active = true;

  const listener = (_electronEvent, value) => {

    if (

      !active ||

      !value ||

      ![

        "SESSION_REVOKED",

        "SESSION_REVALIDATION_REQUIRED"

      ].includes(value.status) ||

      typeof value.binding !== "string" ||

      !/^[a-f0-9]{64}$/.test(value.binding)

    ) {

      return;
    }

    // Never forward Electron's event object.

    callback(Object.freeze({

      status: value.status,

      binding: value.binding
    }));
  };

  ipcRenderer.on(

    CHANNELS.SESSION_EVENT,

    listener
  );

  return () => {

    if (!active) return;

    active = false;

    ipcRenderer.removeListener(

      CHANNELS.SESSION_EVENT,

      listener
    );
  };
}

contextBridge.exposeInMainWorld(

  "paisaruleNativeAuth",

  Object.freeze({

    login,

    verifySession: () =>
      invoke(CHANNELS.VERIFY),

    recoverSession: () =>
      invoke(CHANNELS.VERIFY),

    touchSession: () =>
      invoke(CHANNELS.TOUCH),

    logout: () =>
      invoke(CHANNELS.LOGOUT),

    sendRemoteLogoutOtp: () =>
      invoke(CHANNELS.RECOVERY_SEND),

    verifyRemoteLogoutOtp,

    cancelRemoteLogout: () =>
      invoke(CHANNELS.RECOVERY_CANCEL),

    onSessionEvent
  })
);