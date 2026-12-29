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

const NAVIGATION = Object.freeze({
  READ: "paisarule:cloud:navigation-read",
  SAVE: "paisarule:cloud:navigation-save"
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

    getResumeNavigation: () =>
      invoke(NAVIGATION.READ),

    saveResumeNavigation: (navigation) =>
      invoke(NAVIGATION.SAVE, navigation),

    verifySession: () =>
      invoke(CHANNELS.VERIFY),

    recoverSession: async () => {

      const result = await invoke(CHANNELS.VERIFY);

      // Explicit confirmation from the trusted
      // Main Process that no native session exists.

      if (
        result?.success === false &&
        [
          "SESSION_REQUIRED",
          "SESSION_INVALID",
          "OWNER_SESSION_INVALID",
          "SESSION_EXPIRED"
        ].includes(result.status)
      ) {

        return Object.freeze({
          success:true,
          status:"NO_LOCAL_SESSION"
        });
      }

      // PAISARULE_R37N_RESUME_RENEWAL
      // Reopening is recognized activity only after
      // the existing server session is verified.

      if (
        result?.success !== true ||
        result.status !== "OWNER_SESSION_VALID"
      ) {
        return result;
      }

      const renewed = await invoke(CHANNELS.TOUCH);

      if (
        renewed?.success === true &&
        renewed.status === "OWNER_SESSION_RENEWED"
      ) {

        const sameIdentity = [
          "ownerId",
          "businessId",
          "branchId",
          "username",
          "loginAt"
        ].every(key =>
          typeof result[key] === "string" &&
          result[key] === renewed[key]
        );

        const expiry = Date.parse(renewed.expiresAt);
        const databaseNow = Date.parse(renewed.databaseNow);
        const previousExpiry = Date.parse(result.expiresAt);

        if (
          !sameIdentity ||
          !Number.isFinite(expiry) ||
          !Number.isFinite(databaseNow) ||
          !Number.isFinite(previousExpiry) ||
          expiry <= databaseNow ||
          expiry < previousExpiry
        ) {
          return failure("SESSION_SCOPE_MISMATCH");
        }

        return Object.freeze({
          ...renewed,
          status: "OWNER_SESSION_VALID"
        });
      }

      if (
        renewed?.success === false &&
        [
          "SESSION_REQUIRED",
          "SESSION_INVALID",
          "OWNER_SESSION_INVALID",
          "SESSION_EXPIRED"
        ].includes(renewed.status)
      ) {
        return Object.freeze({
          success: true,
          status: "NO_LOCAL_SESSION"
        });
      }

      // Temporary renewal failure must not fabricate
      // a new expiry or erase a verified session.

      if (
        renewed?.success === false &&
        [
          "SESSION_UNAVAILABLE",
          "OWNER_AUTH_UNAVAILABLE",
          "REQUEST_IN_PROGRESS"
        ].includes(renewed.status)
      ) {
        return result;
      }

      return failure("OWNER_AUTH_UNAVAILABLE");
    },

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

contextBridge.exposeInMainWorld(

  "paisaruleNativeHealth",

  Object.freeze({

    check: () => invoke(
      "paisarule:cloud:health"
    )
  })
);


// PAISARULE permanent Reception transport.
// The Main Process remains the session authority.
// No URL, password, owner scope or bearer is accepted.

async function receptionResult(channel, expectedStatus) {

  const result = await invoke(channel);

  if (result?.success === true &&
      result.status === expectedStatus) {

    return Object.freeze({

      ...result,

      httpStatus:200
    });
  }

  const invalid = result?.success === false && [
    "SESSION_REQUIRED",
    "SESSION_INVALID",
    "OWNER_SESSION_INVALID",
    "SESSION_EXPIRED"
  ].includes(result.status);

  return Object.freeze({

    success:false,

    status:invalid
      ? "SESSION_INVALID"
      : "SESSION_UNAVAILABLE",

    httpStatus:invalid ? 401 : 503
  });
}

const receptionValidate = (...args) => {

  if (args.length !== 0) {

    return Promise.resolve({

      success:false,

      status:"INVALID_REQUEST",

      httpStatus:400
    });
  }

  return receptionResult(

    CHANNELS.VERIFY,

    "OWNER_SESSION_VALID"
  );
};

const receptionTouch = (...args) => {

  if (args.length !== 0) {

    return Promise.resolve({

      success:false,

      status:"INVALID_REQUEST",

      httpStatus:400
    });
  }

  return receptionResult(

    CHANNELS.TOUCH,

    "OWNER_SESSION_RENEWED"
  );
};

const receptionLogout = (...args) => {

  if (args.length !== 0) {

    return Promise.resolve({

      success:false,

      status:"INVALID_REQUEST",

      httpStatus:400
    });
  }

  return receptionResult(

    CHANNELS.LOGOUT,

    "OWNER_LOGGED_OUT"
  );
};

contextBridge.exposeInMainWorld(

  "paisaruleNativeReception",

  Object.freeze({

    validate:receptionValidate,

    verifySession:receptionValidate,

    validateSession:receptionValidate,

    touch:receptionTouch,

    touchSession:receptionTouch,

    logout:receptionLogout,

    logoutSession:receptionLogout
  })
);

/* PAISARULE_NATIVE_ACCOUNT_R165_BEGIN */

contextBridge.exposeInMainWorld(

  "paisaruleNativeAccount",

  Object.freeze({

    requestRecovery: input =>

      ipcRenderer.invoke(
        "paisarule:account:recovery-request",
        input
      ),

    verifyRecovery: input =>

      ipcRenderer.invoke(
        "paisarule:account:recovery-verify",
        input
      ),

    resetPassword: input =>

      ipcRenderer.invoke(
        "paisarule:account:recovery-reset",
        input
      ),

    checkUsername: username =>

      ipcRenderer.invoke(
        "paisarule:account:registration-username",
        username
      ),

    createRegistrationIntent: input =>

      ipcRenderer.invoke(
        "paisarule:account:registration-intent",
        input
      ),

    sendRegistrationOtp: (input,reference) =>

      ipcRenderer.invoke(
        "paisarule:account:registration-send",
        input,
        reference
      ),

    verifyRegistrationOtp: (input,reference) =>

      ipcRenderer.invoke(
        "paisarule:account:registration-verify",
        input,
        reference
      )
  })
);

/* PAISARULE_NATIVE_ACCOUNT_R165_END */

// PAISARULE R182: local recovery cancellation only.

contextBridge.exposeInMainWorld(

  "paisaruleNativeRecoveryLifecycle",

  Object.freeze({

    cancelRecovery: (...args) => {

      if (args.length !== 0) {

        return Promise.resolve({

          code:400,

          data:{

            success:false,

            status:"INVALID_ACCOUNT_ARGUMENTS"
          }
        });
      }

      return ipcRenderer.invoke(

        "paisarule:account:recovery-cancel"
      );
    }
  })
);

// PAISARULE_R198T3_SAVED_ACCOUNTS_BRIDGE

contextBridge.exposeInMainWorld(
  "paisaruleNativeSavedAccounts",
  Object.freeze({

    list: (...args) => {

      if (args.length !== 0) {
        return Promise.resolve(
          failure("IPC_INVALID_ARGUMENTS")
        );
      }

      return invoke(
        "paisarule:cloud:saved-list"
      );
    },

    rememberAndLogin: (...args) => {

      const input = args[0];

      if (
        args.length !== 1 ||
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).sort().join(",") !==
          "consent,password,username" ||
        input.consent !== true ||
        typeof input.username !== "string" ||
        typeof input.password !== "string" ||
        input.username.length > 128 ||
        input.password.length > 128
      ) {
        return Promise.resolve(
          failure("IPC_INVALID_ARGUMENTS")
        );
      }

      return invoke(
        "paisarule:cloud:saved-remember-login",
        {
          username:input.username,
          password:input.password,
          consent:true
        }
      );
    },

    loginSaved: (...args) => {

      if (
        args.length !== 1 ||
        typeof args[0] !== "string" ||
        !/^[a-f0-9]{64}$/.test(args[0])
      ) {
        return Promise.resolve(
          failure("IPC_INVALID_ARGUMENTS")
        );
      }

      return invoke(
        "paisarule:cloud:saved-select-login",
        args[0]
      );
    },

    remove: (...args) => {

      if (
        args.length !== 1 ||
        typeof args[0] !== "string" ||
        !/^[a-f0-9]{64}$/.test(args[0])
      ) {
        return Promise.resolve(
          failure("IPC_INVALID_ARGUMENTS")
        );
      }

      return invoke(
        "paisarule:cloud:saved-remove",
        args[0]
      );
    }
  })
);


// PAISARULE R199S8
// Restricted native Settings bridge.

contextBridge.exposeInMainWorld(
  "paisaruleNativeSettings",
  Object.freeze({

    read:(...args) => {

      if (
        args.length !== 2 ||
        typeof args[1] !== "string" ||
        !/^[a-f0-9]{64}$/.test(args[1]) ||
        ![
          "BUSINESS","BRANCH","OWNER","NUMBERING",
          "GOLD_STORAGE","GOLD_CUSTODY"
        ].includes(args[0])
      ) {

        return Promise.resolve({
          httpStatus:400,
          body:{
            success:false,
            errorCode:"IPC_INVALID_ARGUMENTS"
          }
        });
      }

      return ipcRenderer.invoke(
        "paisarule:cloud:settings-read",
        args[0],
        args[1]
      );
    },

    save:(...args) => {

      if (
        args.length !== 3 ||
        typeof args[2] !== "string" ||
        !/^[a-f0-9]{64}$/.test(args[2]) ||
        ![
          "BUSINESS","BRANCH","OWNER","NUMBERING",
          "GOLD_STORAGE"
        ].includes(args[0]) ||
        !args[1] ||
        typeof args[1] !== "object" ||
        Array.isArray(args[1])
      ) {

        return Promise.resolve({
          httpStatus:400,
          body:{
            success:false,
            errorCode:"IPC_INVALID_ARGUMENTS"
          }
        });
      }

      return ipcRenderer.invoke(
        "paisarule:cloud:settings-save",
        args[0],
        args[1],
        args[2]
      );
    }

  })
);

// TASK3 R11 - named, read-only Customer operation. No bearer or generic fetch exposed.
contextBridge.exposeInMainWorld("paisaruleNativeCustomers", Object.freeze({
  // TASK3 R37G - named and allowlisted Customer writes.
  write:(...args) => {
    const denied = () => Promise.resolve({
      httpStatus:400,
      body:{success:false,error:"IPC_INVALID_ARGUMENTS"}
    });

    if (args.length !== 3) return denied();

    const operation = args[0];
    const payload = args[1];
    const binding = args[2];

    const allowed = Object.freeze(["save","update","draft/patch","draft/recover","draft/discover","draft/cancel","draft/edit/start","draft/edit/recover","draft/edit/discover","media/start","media/status","media/part","media/finish","media/replace"]);

    if (!allowed.includes(operation)) return denied();
    if (payload === null) return denied();
    if (typeof payload !== "object") return denied();
    if (Array.isArray(payload)) return denied();
    if (typeof binding !== "string") return denied();
    if (!/^[a-f0-9]{64}$/.test(binding)) return denied();

    return ipcRenderer.invoke(
      "paisarule:cloud:customer-write",
      operation,payload,binding
    );
  },

  requestLoan:(...args) => {

    const denied = () => Promise.resolve({
      httpStatus:400,
      body:{
        success:false,
        error:"IPC_INVALID_ARGUMENTS"
      }
    });

    if (args.length !== 3) return denied();

    const operation = args[0];
    const rawBody = args[1];
    const binding = args[2];

    const allowed = [
      "notification-customer",
      "collection-list",
      "collection-quote",
      "collection-save",
      "collection-recover",
      "commit",
      "confirmations",
      "create",
      "details",
      "document-download",
      "document-preview",
      "document-recovery",
      "document-remove",
      "document-upload",
      "get",
      "history",
      "list",
      "portfolio",
      "recover",
      "reject",
      "rejected",
      "save"
    ];

    if (!allowed.includes(operation)) return denied();

    if (typeof rawBody !== "string") return denied();

    if (rawBody.length === 0) return denied();

    if (rawBody.length >
        (operation === "notification-customer" ? 8192 : operation.startsWith("collection-") ? 32768 : 11206656))
      return denied();

    if (typeof binding !== "string") return denied();

    if (!/^[a-f0-9]{64}$/.test(binding)) return denied();

    return ipcRenderer.invoke(
      "paisarule:cloud:loan-request",
      operation,rawBody,binding
    );
  },

  readPhoto:(...args) => {

    const mediaId=args[0];
    const binding=args[1];

    if(args.length!==2||
       typeof mediaId!=="string"||
       !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(mediaId)||
       typeof binding!=="string"||
       !/^[a-f0-9]{64}$/.test(binding)){

      return Promise.resolve({
        httpStatus:400,
        body:{success:false,error:"IPC_INVALID_ARGUMENTS"}
      });
    }

    return ipcRenderer.invoke(
      "paisarule:cloud:customer-photo",mediaId,binding
    );
  },
  read:(...args) => {
    const query = args[0];
    const binding = args[1];
    if (args.length !== 2 || !query || typeof query !== "object" || Array.isArray(query) ||
        !Object.keys(query).every(key=>["id","limit","offset"].includes(key)) ||
        !Number.isSafeInteger(query.limit) || query.limit < 1 || query.limit > 100 ||
        !Number.isSafeInteger(query.offset) || query.offset < 0 || query.offset > 1000000 ||
        (query.id !== undefined && (typeof query.id !== "string" || !/^PAISA-CUS-(?!000000$)[0-9]{6}$/.test(query.id))) ||
        typeof binding !== "string" || !/^[a-f0-9]{64}$/.test(binding)) {
      return Promise.resolve({httpStatus:400,body:{success:false,error:"IPC_INVALID_ARGUMENTS"}});
    }
    return ipcRenderer.invoke("paisarule:cloud:customer-read",query,binding);
  }
}));

contextBridge.exposeInMainWorld(
    "finoraReceiptPictures",
    Object.freeze({
        savePng: request => ipcRenderer.invoke(
            "finora:receipt:save-pictures-png",
            {
                receiptType: request?.receiptType,
                fileName: request?.fileName,
                dataBase64: request?.dataBase64
            }
        )
    })
);

contextBridge.exposeInMainWorld(
    "finoraReceiptClipboard",
    Object.freeze({
        copyPng: dataUrl => ipcRenderer.invoke(
            "finora:receipt:copy-png",
            dataUrl
        )
    })
);

// PAISARULE F8 - authenticated Report Clipboard only.
contextBridge.exposeInMainWorld(
    "paisaruleNativeReportClipboard",
    Object.freeze({
        copyPng: (...args) => {
            const denied = () => Promise.resolve({
                ok: false,
                errorCode: "IPC_INVALID_ARGUMENTS"
            });

            if (args.length !== 1) return denied();

            const request = args[0];

            if (
                !request ||
                typeof request !== "object" ||
                Array.isArray(request)
            ) {
                return denied();
            }

            const keys = Reflect.ownKeys(request);

            if (
                keys.length !== 2 ||
                !keys.includes("binding") ||
                !keys.includes("dataUrl")
            ) {
                return denied();
            }

            const binding = request.binding;
            const dataUrl = request.dataUrl;
            const prefix = "data:image/png;base64,";

            if (
                typeof binding !== "string" ||
                !/^[a-f0-9]{64}$/.test(binding) ||
                typeof dataUrl !== "string" ||
                !dataUrl.startsWith(prefix) ||
                dataUrl.length <= prefix.length ||
                dataUrl.length > prefix.length + 11184812
            ) {
                return denied();
            }

            return ipcRenderer.invoke(
                "paisarule:cloud:report-copy-png",
                { binding, dataUrl }
            );
        }
    })
);

// PAISARULE TASK5 - restricted Windows report print.
contextBridge.exposeInMainWorld(
    "paisaruleNativeReportPrint",
    Object.freeze({
        printPdf: (...args) => {
            const denied = () => Promise.resolve({
                success: false,
                submitted: false,
                status: "IPC_INVALID_ARGUMENTS"
            });

            if (args.length !== 1) return denied();

            const request = args[0];

            if (!request ||
                typeof request !== "object" ||
                Array.isArray(request)) {
                return denied();
            }

            const keys = Reflect.ownKeys(request);

            if (keys.length !== 3 ||
                !keys.includes("binding") ||
                !keys.includes("fileName") ||
                !keys.includes("dataBase64")) {
                return denied();
            }

            const binding = request.binding;
            const fileName = request.fileName;
            const dataBase64 = request.dataBase64;

            if (typeof binding !== "string" ||
                !/^[a-f0-9]{64}$/.test(binding) ||
                fileName !== "PAISARULE_Report.pdf" ||
                typeof dataBase64 !== "string" ||
                dataBase64.length < 12 ||
                dataBase64.length > 22369624 ||
                dataBase64.length % 4 !== 0 ||
                !dataBase64.startsWith("JVBERi0") ||
                !/^[A-Za-z0-9+/]+={0,2}$/.test(dataBase64)) {
                return denied();
            }

            return ipcRenderer.invoke(
                "paisarule:cloud:report-print",
                { binding, dataBase64 }
            );
        }
    })
);


// PAISARULE F8-D2-E3-B - original document delivery only.
contextBridge.exposeInMainWorld(
    "paisaruleNativeOriginalDocument",
    Object.freeze({
        saveOriginal: (...args) => {
            const denied = () => Promise.resolve({
                success: false,
                cancelled: false,
                errorCode: "IPC_INVALID_ARGUMENTS"
            });

            if (args.length !== 1) return denied();

            const request = args[0];

            if (!request || typeof request !== "object" ||
                Array.isArray(request) ||
                Object.keys(request).sort().join(",") !==
                "binding,dataBase64,fileName,mimeType,sha256,size") {
                return denied();
            }

            const {
                binding, dataBase64, fileName,
                mimeType, sha256, size
            } = request;

            if (typeof binding !== "string" ||
                !/^[a-f0-9]{64}$/.test(binding) ||
                typeof sha256 !== "string" ||
                !/^[a-f0-9]{64}$/.test(sha256) ||
                !Number.isSafeInteger(size) ||
                size < 1 || size > 16777216 ||
                typeof dataBase64 !== "string" ||
                dataBase64.length !== Math.ceil(size / 3) * 4 ||
                typeof fileName !== "string" ||
                fileName.length > 180 ||
                !["image/jpeg", "image/png", "image/webp",
                  "application/pdf"].includes(mimeType)) {
                return denied();
            }

            return ipcRenderer.invoke(
                "paisarule:cloud:original-document-save",
                {
                    binding, dataBase64, fileName,
                    mimeType, sha256, size
                }
            );
        }
    })
);
