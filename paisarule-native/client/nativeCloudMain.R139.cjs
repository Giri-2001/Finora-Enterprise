"use strict";

const {

  createNativeRecoveryIpc,

  CHANNELS

} = require("./nativeRecoveryIpc.R136.cjs");

const {

  createNativeOwnerHttpsClient

} = require("./nativeOwnerHttpsClient.R134.cjs");

const AUTH = Object.freeze({

  LOGIN: "paisarule:cloud:login",

  VERIFY: "paisarule:cloud:verify-session",

  TOUCH: "paisarule:cloud:touch-session",

  LOGOUT: "paisarule:cloud:logout"
});

const NAVIGATION = Object.freeze({
  READ: "paisarule:cloud:navigation-read",
  SAVE: "paisarule:cloud:navigation-save"
});

const SETTINGS = Object.freeze({
  READ:"paisarule:cloud:settings-read",
  SAVE:"paisarule:cloud:settings-save"
});

const CUSTOMER_READ = "paisarule:cloud:customer-read";
const CUSTOMER_PHOTO = "paisarule:cloud:customer-photo";
// TASK3 R37G - fixed Customer write operations.
const CUSTOMER_WRITE = "paisarule:cloud:customer-write";

const LOAN_REQUEST = "paisarule:cloud:loan-request";

const LOAN_REQUEST_OPERATIONS = Object.freeze([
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
]);
const CUSTOMER_WRITE_OPERATIONS = Object.freeze(["save","update","draft/patch","draft/recover","draft/discover","draft/cancel","draft/edit/start","draft/edit/recover","draft/edit/discover","media/start","media/status","media/part","media/finish","media/replace"]);

const BINDING = /^[a-f0-9]{64}$/;

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const ERROR_STATUS = new Set([

  "INVALID_CREDENTIALS",

  "ALREADY_LOGGED_IN",

  "SESSION_REQUIRED",

  "SESSION_INVALID",

  "SESSION_EXPIRED",

  "SESSION_VERIFICATION_FAILED",

  "SESSION_CLEANUP_REQUIRED",

  "SESSION_REVALIDATION_REQUIRED",

  "REQUEST_IN_PROGRESS",

  "ACTIVE_SESSION_EXISTS",

  "OWNER_AUTH_UNAVAILABLE",

  "AUTH_UNAVAILABLE",

  "SESSION_UNAVAILABLE",

  "LOGOUT_UNCONFIRMED",

  "INVALID_REQUEST",

  "OWNER_AUTH_DISABLED"
]);

function fail(status) {

  return Object.freeze({

    success: false,

    status
  });
}

function time(value) {

  return typeof value === "string" &&

    Number.isFinite(Date.parse(value)) &&

    new Date(value).toISOString() === value;
}

function safeText(value, limit = 512) {

  return typeof value === "string" &&

    value.trim().length > 0 &&

    value.length <= limit &&

    !/[\u0000-\u001f\u007f<>]/.test(value);
}

function publicDevice(device) {

  if (!device || typeof device !== "object") {

    return Object.freeze({

      deviceName: "Unknown Device",

      platform: "UNKNOWN"
    });
  }

  const output = {

    deviceName: safeText(device.deviceName,128)

      ? device.deviceName

      : "Unknown Device",

    platform: [

      "WINDOWS_EXE",

      "ANDROID_APK",

      "WEBSITE"

    ].includes(device.platform)

      ? device.platform

      : "UNKNOWN"
  };

  for (const key of [

    "loginAt",

    "lastActivityAt",

    "expiresAt"

  ]) {

    if (time(device[key])) {

      output[key] = device[key];
    }
  }

  if (

    device.location &&

    typeof device.location === "object"

  ) {

    const location = {};

    for (const key of ["city","region"]) {

      if (safeText(device.location[key],128)) {

        location[key] = device.location[key];
      }
    }

    if (

      /^[A-Z]{2}$/.test(
        device.location.countryCode || ""
      ) &&

      !["XX","ZZ"].includes(
        device.location.countryCode
      )

    ) {

      location.countryCode =
        device.location.countryCode;
    }

    if (Object.keys(location).length) {

      output.location = Object.freeze(location);
    }
  }

  return Object.freeze(output);
}

function publicResult(result, operation) {

  if (result?.success !== true) {

    if (operation === "LOGIN") {

      const restriction =
        projectTask2OwnerRestriction(result);

      if (restriction) {
        return restriction;
      }
    }

    if (

      operation === "LOGIN" &&

      result?.status === "ALREADY_LOGGED_IN" &&

      result.recoveryAvailable === true &&

      typeof result.maskedEmail === "string" &&

      /^[a-z0-9._%+-]*xxx[a-z0-9._%+-]*@gmail\.com$/i
        .test(result.maskedEmail) &&

      result.maskedEmail.length <= 128 &&

      time(result.recoveryExpiresAt) &&

      Date.parse(result.recoveryExpiresAt) > Date.now() &&

      Date.parse(result.recoveryExpiresAt) <=
        Date.now() + 660000

    ) {

      return Object.freeze({

        success: false,

        status: "ALREADY_LOGGED_IN",

        recoveryAvailable: true,

        maskedEmail: result.maskedEmail,

        recoveryExpiresAt:
          result.recoveryExpiresAt,

        device: publicDevice(result.device)
      });
    }

    return fail(

      ERROR_STATUS.has(result?.status)

        ? result.status

        : "OWNER_AUTH_UNAVAILABLE"
    );
  }

  if (operation === "LOGOUT") {

    return result.status === "OWNER_LOGGED_OUT"

      ? Object.freeze({

          success: true,

          status: "OWNER_LOGGED_OUT"
        })

      : fail("LOGOUT_UNCONFIRMED");
  }

  if (

    ![

      "OWNER_LOGGED_IN",

      "OWNER_SESSION_VALID",

      "OWNER_SESSION_RENEWED"

    ].includes(result.status) ||

    result.role !== "OWNER" ||

    !UUID.test(result.ownerId || "") ||

    !UUID.test(result.businessId || "") ||

    !UUID.test(result.branchId || "") ||

    !BINDING.test(result.binding || "") ||

    !time(result.expiresAt) ||

    Date.parse(result.expiresAt) <= Date.now()

  ) {

    return fail("SESSION_VERIFICATION_FAILED");
  }

  for (const key of [

    "username",

    "ownerName",

    "businessName",

    "branchName"

  ]) {

    if (!safeText(result[key])) {

      return fail("SESSION_VERIFICATION_FAILED");
    }
  }

  const output = {

    success: true,

    status: result.status,

    role: "OWNER",

    ownerId: result.ownerId,

    businessId: result.businessId,

    branchId: result.branchId,

    binding: result.binding,

    username: result.username,

    ownerName: result.ownerName,

    businessName: result.businessName,

    branchName: result.branchName,

    expiresAt: result.expiresAt
  };

  for (const key of ["loginAt","databaseNow"]) {

    if (time(result[key])) {

      output[key] = result[key];
    }
  }

  return Object.freeze(output);
}

function mountNativeCloudMain({

  ipcMain,

  webContents,

  client = createNativeOwnerHttpsClient({

    enabled: true
  })

} = {}) {

  if (

    typeof ipcMain?.handle !== "function" ||

    typeof ipcMain?.removeHandler !== "function" ||

    typeof webContents?.send !== "function" ||

    typeof webContents?.isDestroyed !== "function"

  ) {

    throw Error("ELECTRON_MAIN_REQUIRED");
  }

  let disposed = false;

  let generation = 0;

  let busy = false;

  let activeChannel = null;

  let logoutQueued = false;

  let operationFinished = Promise.resolve();

  let monitoredBinding = null;

  const installed = [];

  // PAISARULE_R198T3_SAVED_ACCOUNTS

  const SAVED = Object.freeze({
    LIST: "paisarule:cloud:saved-list",
    REMEMBER: "paisarule:cloud:saved-remember-login",
    SELECT: "paisarule:cloud:saved-select-login",
    REMOVE: "paisarule:cloud:saved-remove"
  });

  let savedLoginService = null;

  function getSavedLoginService() {

    if (!savedLoginService) {

      const vault = require(
        "../windows-cloud/nativeSavedOwnerLoginVault.R198Q.cjs"
      );

      const {
        createSavedLoginService
      } = require(
        "../windows-cloud/nativeSavedOwnerLoginService.R198S.cjs"
      );

      savedLoginService =
        createSavedLoginService({vault});
    }

    return savedLoginService;
  }

  function trusted(sender) {

    try {

      if (

        disposed ||

        webContents.isDestroyed() ||

        !sender ||

        sender.sender !== webContents ||

        !sender.senderFrame ||

        sender.senderFrame !== webContents.mainFrame ||

        sender.generation !== generation

      ) {

        return false;
      }

      const url = new URL(sender.senderFrame.url);

      return (

        url.protocol === "paisarule-app:" &&

        url.hostname === "app" &&

        url.port === "" &&

        url.username === "" &&

        url.password === "" &&

        ["/index.html", "/"].includes(url.pathname) &&

        url.search === ""
      );

    } catch {

      return false;
    }
  }

  const recovery = createNativeRecoveryIpc({

    client,

    authorizeSender: trusted,

    publishEvent(sender, channel, value) {

      if (!trusted(sender)) return;

      if (value.status === "SESSION_REVOKED") {

        monitoredBinding = null;
      }

      webContents.send(channel,value);
    }
  });

  function stopEvents() {

    monitoredBinding = null;

    recovery.stopEvents();
  }

  async function cleanupSession() {

    stopEvents();

    const result = await client.logout();

    return result?.success === true;
  }

  // PAISARULE_R199S85
  // Bounded FIFO scheduling for read-only verification.
  let waitingVerifications = 0;
  let verificationTail = Promise.resolve();
  let verificationEpoch = 0;
  let reportPrintPending = false;
  let reportClipboardPending = false;
  let originalDocumentSavePending = false;

  async function run(event, channel, args) {
    // PAISARULE F8 - authenticated Report PNG Clipboard.
    if (channel === "paisarule:cloud:report-copy-png") {
      const sender = {
        sender: event.sender,
        senderFrame: event.senderFrame,
        generation
      };

      const denied = errorCode => ({
        ok: false,
        errorCode
      });

      if (
        process.platform !== "win32" ||
        !trusted(sender) ||
        args.length !== 1
      ) {
        return denied("IPC_SENDER_OR_ARGUMENT_DENIED");
      }

      if (reportClipboardPending) {
        return denied("REQUEST_IN_PROGRESS");
      }

      reportClipboardPending = true;
      const epoch = verificationEpoch;

      try {
        const {
          createReportClipboardAuthority
        } = require("./nativeReportClipboardAuthority.F8.cjs");

        const {
          createPrintSessionVerifier
        } = require("./nativeReportPrintSession.T5.cjs");

        const decoder =
          require("./nativeReportClipboard.F8.cjs");

        const electron = require("electron");

        const isCurrentSender = () =>
          trusted(sender) &&
          verificationEpoch === epoch &&
          !logoutQueued &&
          activeChannel !== AUTH.LOGIN &&
          activeChannel !== AUTH.LOGOUT;

        const getBinding = () => monitoredBinding;
        const getGeneration = () => generation;

        const verifyOwnerSession =
          createPrintSessionVerifier(
            {
              verifySession: () =>
                run(event, AUTH.VERIFY, [])
            },
            getBinding,
            getGeneration
          );

        const authority =
          createReportClipboardAuthority({
            isCurrentSender,
            getCurrentBinding: getBinding,
            getGeneration,
            verifyOwnerSession,

            dispatchClipboard: (dataUrl, isCurrent) =>
              decoder.copyReportPng(
                dataUrl,
                electron,
                isCurrent
              )
          });

        const copied = await authority(args[0]);

        if (copied?.ok !== true) {
          return copied;
        }

        if (!isCurrentSender() ||
            getBinding() !== args[0].binding) {
          return denied("REPORT_CLIPBOARD_SCOPE_CHANGED");
        }

        try {
          await electron.shell.openExternal(
            "https://web.whatsapp.com/"
          );
        } catch {
          return {
            ok: false,
            errorCode: "REPORT_WHATSAPP_OPEN_FAILED",
            copied: true
          };
        }

        if (!isCurrentSender() ||
            getBinding() !== args[0].binding) {
          return denied("REPORT_CLIPBOARD_SCOPE_CHANGED");
        }

        return { ok: true, copied: true, opened: true };

      } catch {
        return denied("REPORT_CLIPBOARD_FAILED");
      } finally {
        reportClipboardPending = false;
      }
    }



    // PAISARULE F8-D2-E3-B
    if (channel === "paisarule:cloud:original-document-save") {
      const sender = {
        sender: event.sender,
        senderFrame: event.senderFrame,
        generation
      };

      const denied = errorCode => ({
        success: false,
        cancelled: false,
        errorCode
      });

      if (process.platform !== "win32" ||
          !trusted(sender) || args.length !== 1) {
        return denied("SAVE_SENDER_OR_ARGUMENT_DENIED");
      }

      if (originalDocumentSavePending) {
        return denied("SAVE_REQUEST_IN_PROGRESS");
      }

      originalDocumentSavePending = true;
      const epoch = verificationEpoch;

      try {
        const {
          createOriginalDocumentSaveAuthority
        } = require("./nativeOriginalDocumentSave.F8.cjs");

        const {
          createPrintSessionVerifier
        } = require("./nativeReportPrintSession.T5.cjs");

        const isCurrentSender = () =>
          trusted(sender) &&
          verificationEpoch === epoch &&
          !logoutQueued &&
          activeChannel !== AUTH.LOGIN &&
          activeChannel !== AUTH.LOGOUT;

        const getBinding = () => monitoredBinding;
        const getGeneration = () => generation;

        const verifyOwnerSession =
          createPrintSessionVerifier(
            {
              verifySession: () =>
                run(event, AUTH.VERIFY, [])
            },
            getBinding,
            getGeneration
          );

        const authority =
          createOriginalDocumentSaveAuthority({
            isCurrentSender,
            getCurrentBinding: getBinding,
            getGeneration,
            verifyOwnerSession,

            chooseFile: async ({fileName, extension}) => {
              const {dialog, BrowserWindow} =
                require("electron");

              const parent =
                BrowserWindow.fromWebContents(webContents);

              if (!parent || parent.isDestroyed() ||
                  !isCurrentSender()) {
                throw Error("SAVE_WINDOW_UNAVAILABLE");
              }

              return dialog.showSaveDialog(parent, {
                title: "Save Original Document",
                defaultPath: fileName,
                filters: [{
                  name: "Original Document",
                  extensions: [extension.slice(1)]
                }]
              });
            },

            writeNewFile: (destination, bytes, isCurrent) => {
              const fs = require("node:fs");

              if (!isCurrent()) {
                throw Error("SAVE_SESSION_CHANGED");
              }

              // Exclusive creation: never overwrite a file.
              let descriptor;
              let created = false;

              try {
                descriptor = fs.openSync(destination, "wx");
                created = true;

                fs.writeFileSync(descriptor, bytes);
                fs.fsyncSync(descriptor);

                const size = fs.fstatSync(descriptor).size;

                if (size !== bytes.length) {
                  throw Error("SAVE_SIZE_MISMATCH");
                }

                fs.closeSync(descriptor);
                descriptor = undefined;

                return size;
              } catch (error) {
                if (descriptor !== undefined) {
                  try { fs.closeSync(descriptor); } catch {}
                }

                if (created) {
                  try { fs.unlinkSync(destination); } catch {}
                }

                throw error;
              }
            }
          });

        return await authority.execute(args[0]);

      } catch {
        return denied("ORIGINAL_DOCUMENT_SAVE_FAILED");
      } finally {
        originalDocumentSavePending = false;
      }
    }

    // PAISARULE T5-R7E8C5B-3A
    if (channel === "paisarule:cloud:report-print") {
      const sender = {
        sender: event.sender,
        senderFrame: event.senderFrame,
        generation
      };

      if (!trusted(sender) || args.length !== 1) {
        return {
          success: false,
          submitted: false,
          errorCode: "PRINT_SENDER_OR_ARGUMENT_DENIED"
        };
      }

      const epoch = verificationEpoch;

      const {
        validateReportPdf
      } = require("./nativeReportPdf.T5.cjs");

      const {
        createReportPrintAuthority
      } = require("./nativeReportPrintAuthority.T5.cjs");

      const {
        createPrintSessionVerifier
      } = require("./nativeReportPrintSession.T5.cjs");

      if (reportPrintPending) {
        return {
          success: false,
          submitted: false,
          errorCode: "PRINT_REQUEST_IN_PROGRESS"
        };
      }

      reportPrintPending = true;

      try {
        const isCurrentSender = () =>
          trusted(sender) &&
          verificationEpoch === epoch &&
          !logoutQueued &&
          activeChannel !== AUTH.LOGIN &&
          activeChannel !== AUTH.LOGOUT;

        const getBinding = () => monitoredBinding;
        const getGeneration = () => generation;

        const verifyOwnerSession =
          createPrintSessionVerifier(
            {
              verifySession: () =>
                run(event, AUTH.VERIFY, [])
            },
            getBinding,
            getGeneration
          );

        const authority = createReportPrintAuthority({
          validateReportPdf,
          isCurrentSender,
          getCurrentBinding: getBinding,
          getGeneration,
          verifyOwnerSession,

          dispatchPrint: async ({
            bytes,
            sha256,
            authorize,
            isCurrent
          }) => {
            const {
              BrowserWindow,
              session
            } = require("electron");

            const crypto = require("node:crypto");

            if (
              !Buffer.isBuffer(bytes) ||
              crypto.createHash("sha256")
                .update(bytes).digest("hex") !== sha256 ||
              !await authorize() ||
              !isCurrent()
            ) {
              return {
                success: false,
                submitted: false
              };
            }

            const partition =
              "paisarule-print-" +
              crypto.randomUUID();

            const isolatedSession =
              session.fromPartition(partition, {
                cache: false
              });

            let viewer;
            let monitor;
            let timeout;
            let checking = false;

            const denied = () => ({
              success: false,
              submitted: false
            });

            try {
              isolatedSession.setPermissionRequestHandler(
                (_contents, _permission, callback) =>
                  callback(false)
              );

              isolatedSession.setPermissionCheckHandler(
                () => false
              );

              isolatedSession.webRequest.onBeforeRequest(
                (details, callback) => {
                  callback({
                    cancel: !/^(data:|blob:|chrome-extension:|chrome:)/i
                      .test(details.url)
                  });
                }
              );

              viewer = new BrowserWindow({
                width: 1000,
                height: 780,
                show: false,
                autoHideMenuBar: true,
                title: "PAISARULE Report Print",
                webPreferences: {
                  session: isolatedSession,
                  sandbox: true,
                  contextIsolation: true,
                  nodeIntegration: false,
                  webSecurity: true,
                  plugins: true,
                  devTools: false
                }
              });

              viewer.removeMenu();

              viewer.webContents.setWindowOpenHandler(
                () => ({ action: "deny" })
              );

              viewer.webContents.on(
                "will-navigate",
                event => event.preventDefault()
              );

              viewer.webContents.on(
                "will-redirect",
                event => event.preventDefault()
              );

              viewer.webContents.on(
                "before-input-event",
                (event, input) => {
                  const key =
                    String(input.key).toLowerCase();

                  if (
                    key === "f12" ||
                    (input.control &&
                     input.shift &&
                     ["i", "j", "c"].includes(key)) ||
                    (input.control && key === "u")
                  ) {
                    event.preventDefault();
                  }
                }
              );

              const destroy = () => {
                if (viewer && !viewer.isDestroyed()) {
                  viewer.destroy();
                }
              };

              monitor = setInterval(async () => {
                if (!isCurrent()) {
                  destroy();
                  return;
                }

                if (checking) return;

                checking = true;

                try {
                  if (!await authorize()) destroy();
                } catch {
                  destroy();
                } finally {
                  checking = false;
                }
              }, 15000);

              const pdfUrl =
                "data:application/pdf;base64," +
                bytes.toString("base64");

              await Promise.race([
                viewer.loadURL(pdfUrl),
                new Promise((_, reject) => {
                  timeout = setTimeout(
                    () => reject(
                      Error("PRINT_VIEWER_LOAD_TIMEOUT")
                    ),
                    20000
                  );
                })
              ]);

              clearTimeout(timeout);

              if (
                viewer.isDestroyed() ||
                !await authorize() ||
                !isCurrent()
              ) {
                return denied();
              }

              viewer.show();

              // F8-E2-B2: Verify the live viewer before dispatch.
              const contents = viewer.webContents;

              if (
                viewer.isDestroyed() ||
                contents.isDestroyed() ||
                contents.isLoading() ||
                !isCurrent()
              ) {
                return denied();
              }

              if (!await authorize()) {
                return denied();
              }

              if (
                viewer.isDestroyed() ||
                contents.isDestroyed() ||
                contents.isLoading() ||
                !isCurrent()
              ) {
                return denied();
              }

              return await new Promise(resolve => {
                let settled = false;

                const finish = value => {
                  if (settled) return;
                  settled = true;

                  viewer.removeListener("closed", onClosed);
                  contents.removeListener(
                    "render-process-gone", onGone
                  );
                  contents.removeListener(
                    "destroyed", onGone
                  );

                  resolve(value);
                };

                const onClosed = () => {
                  finish({
                    success: false,
                    submitted: false,
                    cancelled: isCurrent() === true
                  });
                };

                const onGone = () => {
                  finish({
                    success: false,
                    submitted: false,
                    cancelled: false
                  });
                };

                viewer.once("closed", onClosed);
                contents.once("render-process-gone", onGone);
                contents.once("destroyed", onGone);

                try {
                  if (
                    viewer.isDestroyed() ||
                    contents.isDestroyed() ||
                    !isCurrent()
                  ) {
                    finish(denied());
                    return;
                  }

                  contents.print(
                    {
                      silent: false,
                      printBackground: true
                    },
                    (success, failureReason) => {
                      const submitted = success === true;

                      const cancelled =
                        !submitted &&
                        typeof failureReason === "string" &&
                        /^(print job canceled|print job cancelled|cancelled|canceled)$/i
                          .test(failureReason.trim());

                      if (!submitted && !cancelled) {
                        console.warn(
                          "PAISARULE_PRINT_SUBMISSION_FAILED"
                        );
                      }

                      finish({
                        success: submitted,
                        submitted,
                        cancelled
                      });
                    }
                  );
                } catch {
                  finish(denied());
                }
              });

            } finally {
              clearInterval(monitor);
              clearTimeout(timeout);

              if (viewer && !viewer.isDestroyed()) {
                viewer.destroy();
              }

              isolatedSession.webRequest
                .onBeforeRequest(null);

              await isolatedSession.clearStorageData()
                .catch(() => {});

              await isolatedSession.clearCache()
                .catch(() => {});
            }
          }
        });

        return await authority.execute(args[0]);

      } finally {
        reportPrintPending = false;
      }
    }


    if (
      channel === NAVIGATION.READ ||
      channel === NAVIGATION.SAVE
    ) {

      const sender = {
        sender: event.sender,
        senderFrame: event.senderFrame,
        generation
      };

      if (!trusted(sender)) {
        return fail("IPC_SENDER_DENIED");
      }

      if (
        activeChannel === AUTH.LOGIN ||
        activeChannel === AUTH.LOGOUT
      ) {
        return fail("REQUEST_IN_PROGRESS");
      }

      try {

        if (channel === NAVIGATION.READ) {

          if (args.length !== 0) {
            return fail("IPC_INVALID_ARGUMENTS");
          }

          const result = client.getResumeNavigation();

          if (result?.success !== true) {
            return fail("NAVIGATION_UNAVAILABLE");
          }

          return Object.freeze({
            success: true,
            status: "NATIVE_NAVIGATION_AVAILABLE",
            navigation: Object.freeze({
              page: result.navigation.page,
              collectionStudioOpen:
                result.navigation.collectionStudioOpen === true
            })
          });
        }

        if (args.length !== 1) {
          return fail("IPC_INVALID_ARGUMENTS");
        }

        const result = client.saveResumeNavigation(
          args[0]
        );

        if (result?.success !== true) {
          return fail("NAVIGATION_UNAVAILABLE");
        }

        return Object.freeze({
          success: true,
          status: "NATIVE_NAVIGATION_SAVED"
        });

      } catch {
        return fail("NAVIGATION_UNAVAILABLE");
      }
    }

    const isSettingsRead = channel === SETTINGS.READ;

    if (channel !== AUTH.VERIFY && !isSettingsRead) {

      // Never deliver queued verification across
      // a login or logout boundary.
      if (
        channel === AUTH.LOGIN ||
        channel === AUTH.LOGOUT
      ) {

        const boundarySender = {
          sender: event.sender,
          senderFrame: event.senderFrame,
          generation
        };

        if (!trusted(boundarySender)) {
          return fail("IPC_SENDER_DENIED");
        }

        if (
          channel === AUTH.LOGOUT &&
          args.length !== 0
        ) {
          return fail("IPC_INVALID_ARGUMENTS");
        }

        verificationEpoch++;
      }

      return runExclusive(event, channel, args);
    }

    const sender = {
      sender: event.sender,
      senderFrame: event.senderFrame,
      generation
    };

    if (!trusted(sender)) {
      return fail("IPC_SENDER_DENIED");
    }

    if (
      (!isSettingsRead && args.length !== 0) ||
      (
        isSettingsRead &&
        (
          args.length !== 2 ||
          typeof args[1] !== "string" ||
          !/^[a-f0-9]{64}$/.test(args[1]) ||
          ![
            "BUSINESS",
            "BRANCH",
            "OWNER",
            "NUMBERING",
            "GOLD_STORAGE",
            "GOLD_CUSTODY"
          ].includes(args[0])
        )
      )
    ) {
      if (isSettingsRead) {
        return {
          httpStatus:400,
          body:{
            success:false,
            errorCode:"IPC_INVALID_ARGUMENTS"
          }
        };
      }

      return fail("IPC_INVALID_ARGUMENTS");
    }

    if (
      logoutQueued ||
      waitingVerifications >= 32
    ) {
      return fail("REQUEST_IN_PROGRESS");
    }

    const requestedEpoch = verificationEpoch;
    const requestedBinding = monitoredBinding;

    if (
      isSettingsRead &&
      (
        !requestedBinding ||
        args[1] !== requestedBinding
      )
    ) {
      return fail("SESSION_INVALID");
    }

    if (!requestedBinding) {
      return runExclusive(event, channel, args);
    }

    const deadline = Date.now() + 15000;

    let releaseSlot;

    const previous = verificationTail;

    verificationTail = new Promise(resolve => {
      releaseSlot = resolve;
    });

    waitingVerifications++;

    let timer;

    function sameContext() {

      return (
        trusted(sender) &&
        verificationEpoch === requestedEpoch &&
        monitoredBinding === requestedBinding &&
        !logoutQueued
      );
    }

    async function waitForOperation(promise) {

      const remaining = deadline - Date.now();

      if (remaining <= 0) {
        return false;
      }

      try {

        return await Promise.race([
          promise.then(() => true),
          new Promise(resolve => {
            timer = setTimeout(
              () => resolve(false),
              remaining
            );
          })
        ]);

      } finally {

        clearTimeout(timer);
      }
    }

    let acquired = false;

    try {

      acquired = await waitForOperation(previous);

      if (!acquired) {
        return fail("REQUEST_IN_PROGRESS");
      }

      if (!sameContext()) {
        return fail("SESSION_INVALID");
      }

      while (busy) {

        if (!sameContext()) {
          return fail("SESSION_INVALID");
        }

        if (!await waitForOperation(operationFinished)) {
          return fail("REQUEST_IN_PROGRESS");
        }
      }

      if (!sameContext()) {
        return fail("SESSION_INVALID");
      }

      if (Date.now() >= deadline) {
        return fail("REQUEST_IN_PROGRESS");
      }

      const result =
        await runExclusive(event, channel, args);

      if (!sameContext()) {
        return fail("SESSION_INVALID");
      }

      return result;

    } finally {

      if (acquired) {

        waitingVerifications--;
        releaseSlot();

      } else {

        // A timed-out waiter cannot release the slot
        // before its predecessor has finished.
        previous.then(() => {
          waitingVerifications--;
          releaseSlot();
        });
      }
    }
  }

  async function runExclusive(event, channel, args) {

    const sender = {

      sender: event.sender,

      senderFrame: event.senderFrame,

      generation
    };

    if (!trusted(sender)) {

      return fail("IPC_SENDER_DENIED");
    }

    const isLogout = channel === AUTH.LOGOUT;

    // A queued Logout owns the next available slot.
    // Never execute concurrent authenticated operations.

    if (logoutQueued) {

      return channel === LOAN_REQUEST
          ? {
              httpStatus: 409,
              body: {
                success: false,
                error: "REQUEST_IN_PROGRESS"
              }
            }
          : fail("REQUEST_IN_PROGRESS");
    }

    if (isLogout && args.length !== 0) {

      return fail("IPC_INVALID_ARGUMENTS");
    }

    if (busy) {

      if (

        !isLogout ||

        ![AUTH.VERIFY, AUTH.TOUCH]
          .includes(activeChannel)

      ) {

        return channel === LOAN_REQUEST
          ? {
              httpStatus: 409,
              body: {
                success: false,
                error: "REQUEST_IN_PROGRESS"
              }
            }
          : fail("REQUEST_IN_PROGRESS");
      }

      logoutQueued = true;

      console.log(
        "[PAISARULE_AUTH] LOGOUT_PRIORITY=QUEUED"
      );

      let timer;

      try {

        const finished = await Promise.race([

          operationFinished.then(() => true),

          new Promise(resolve => {

            timer = setTimeout(
              () => resolve(false),
              8000
            );
          })
        ]);

        if (!trusted(sender)) {

          return fail("IPC_SENDER_DENIED");
        }

        if (!finished || busy) {

          console.log(
            "[PAISARULE_AUTH] LOGOUT_PRIORITY=TIMEOUT"
          );

          return channel === LOAN_REQUEST
          ? {
              httpStatus: 409,
              body: {
                success: false,
                error: "REQUEST_IN_PROGRESS"
              }
            }
          : fail("REQUEST_IN_PROGRESS");
        }

        console.log(
          "[PAISARULE_AUTH] LOGOUT_PRIORITY=ACQUIRED"
        );

      } finally {

        clearTimeout(timer);

        logoutQueued = false;
      }
    }

    busy = true;

    activeChannel = channel;

    let finishOperation;

    operationFinished = new Promise(resolve => {

      finishOperation = resolve;
    });

    let issued = false;

    try {

      let result;
      let rememberInput = null;
      let selectedIdentity = null;

      // TASK3 R37G - trusted native Customer writes.
      if (channel === CUSTOMER_WRITE) {
        const denied = (error,httpStatus=503) =>
          ({httpStatus,body:{success:false,error}});

        if (args.length !== 3)
          return denied("IPC_INVALID_ARGUMENTS",400);

        const operation = args[0];
        const payload = args[1];
        const binding = args[2];

        if (!CUSTOMER_WRITE_OPERATIONS.includes(operation))
          return denied("IPC_INVALID_ARGUMENTS",400);

        if (payload === null)
          return denied("IPC_INVALID_ARGUMENTS",400);

        if (typeof payload !== "object")
          return denied("IPC_INVALID_ARGUMENTS",400);

        if (Array.isArray(payload))
          return denied("IPC_INVALID_ARGUMENTS",400);

        if (typeof binding !== "string")
          return denied("IPC_INVALID_ARGUMENTS",400);

        if (!BINDING.test(binding))
          return denied("IPC_INVALID_ARGUMENTS",400);

        if (!trusted(sender))
          return denied("IPC_SENDER_DENIED",403);

        if (typeof client.executeCustomerWrite !== "function")
          return denied("IPC_SENDER_DENIED",403);

        if (!monitoredBinding)
          return denied("SESSION_INVALID",401);

        if (binding !== monitoredBinding)
          return denied("SESSION_INVALID",401);

        try {
          const result = await client.executeCustomerWrite(
            operation,payload,binding
          );

          if (!trusted(sender))
            return denied("SESSION_INVALID",401);

          if (binding !== monitoredBinding)
            return denied("SESSION_INVALID",401);

          return result;
        } catch {
          return denied("CUSTOMER_WRITE_RECONCILIATION_REQUIRED",503);
        }
      }

      if (
        channel === "finora:receipt:save-pictures-png" ||
        channel === "finora:receipt:copy-png"
      ) {
        const receiptGeneration = generation;

        const isCurrentReceiptSender = () => {
          try {
            if (
              process.platform !== "win32" ||
              generation !== receiptGeneration ||
              webContents.isDestroyed() ||
              event.sender !== webContents ||
              !event.senderFrame ||
              event.senderFrame !== webContents.mainFrame
            ) return false;

            const url = new URL(event.senderFrame.url);

            return (
              url.protocol === "paisarule-app:" &&
              url.hostname === "app" &&
              url.port === "" &&
              url.username === "" &&
              url.password === ""
            );
          } catch {
            return false;
          }
        };

        const receipt = require("./nativeReceiptFiles.T4R11K1.cjs");
        const electron = require("electron");

        if (channel === "finora:receipt:save-pictures-png") {
          if (args.length !== 1) {
            return {
              success: false,
              errorCode: "INVALID_RECEIPT_REQUEST"
            };
          }

          return receipt.savePng(
            args[0],
            electron,
            isCurrentReceiptSender
          );
        }

        if (args.length !== 1) {
          return { ok: false, error: "Invalid receipt request." };
        }

        return receipt.copyPng(
          args[0],
          electron,
          isCurrentReceiptSender
        );
      }
      if (channel === LOAN_REQUEST) {
        const denied = (error,httpStatus=503) =>
          ({httpStatus,body:{success:false,error}});

        if (args.length !== 3)
          return denied("IPC_INVALID_ARGUMENTS",400);

        const operation = args[0];
        const rawBody = args[1];
        const binding = args[2];

        if (!LOAN_REQUEST_OPERATIONS.includes(operation))
          return denied("IPC_INVALID_ARGUMENTS",400);

        if (typeof rawBody !== "string")
          return denied("IPC_INVALID_ARGUMENTS",400);

        if (rawBody.length === 0)
          return denied("IPC_INVALID_ARGUMENTS",400);

        if (Buffer.byteLength(rawBody,"utf8") >
            (operation === "notification-customer" ? 8192 : operation.startsWith("collection-") ? 32768 : 11206656))
          return denied("IPC_INVALID_ARGUMENTS",413);

        if (typeof binding !== "string")
          return denied("IPC_INVALID_ARGUMENTS",400);

        if (!BINDING.test(binding))
          return denied("IPC_INVALID_ARGUMENTS",400);

        if (!trusted(sender))
          return denied("IPC_SENDER_DENIED",403);

        if (typeof client.executeLoanRequest !== "function")
          return denied("IPC_SENDER_DENIED",403);

        if (!monitoredBinding)
          return denied("SESSION_INVALID",401);

        if (binding !== monitoredBinding)
          return denied("SESSION_INVALID",401);

        try {
          const result = await client.executeLoanRequest(
            operation,rawBody,binding
          );

          if (!trusted(sender))
            return denied("SESSION_INVALID",401);

          if (binding !== monitoredBinding)
            return denied("SESSION_INVALID",401);

          return result;
        } catch {
          return denied("LOAN_DRAFT_RECONCILIATION_REQUIRED",503);
        }
      }

      if (channel === CUSTOMER_PHOTO) {

        const denied = (error,httpStatus=503) =>
          ({httpStatus,body:{success:false,error}});

        if (args.length !== 2 ||
            typeof args[0] !== "string" ||
            !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(args[0]) ||
            typeof args[1] !== "string" ||
            !BINDING.test(args[1])) {
          return denied("IPC_INVALID_ARGUMENTS",400);
        }

        if (!trusted(sender) ||
            typeof client.executeCustomerPhoto !== "function")
          return denied("IPC_SENDER_DENIED",403);

        if (!monitoredBinding || args[1] !== monitoredBinding)
          return denied("SESSION_INVALID",401);

        const result = await client.executeCustomerPhoto(args[0],args[1]);

        if (!trusted(sender) || args[1] !== monitoredBinding)
          return denied("SESSION_INVALID",401);

        return result;
      }

      if (channel === CUSTOMER_READ) {
        const denied = (error,httpStatus=503) => ({httpStatus,body:{success:false,error}});
        if (args.length !== 2 || !args[0] || typeof args[0] !== "object" || Array.isArray(args[0]) ||
            typeof args[1] !== "string" || !BINDING.test(args[1])) {
          return denied("IPC_INVALID_ARGUMENTS",400);
        }
        if (!trusted(sender) || typeof client.executeCustomerRead !== "function") return denied("IPC_SENDER_DENIED",403);
        if (!monitoredBinding || args[1] !== monitoredBinding) return denied("SESSION_INVALID",401);
        const result = await client.executeCustomerRead(args[0],args[1]);
        if (!trusted(sender) || args[1] !== monitoredBinding) return denied("SESSION_INVALID",401);
        return result;
      }

      if (
        channel === SETTINGS.READ ||
        channel === SETTINGS.SAVE
      ) {

        const denied = (errorCode,httpStatus=503) => ({
          httpStatus,
          body:{success:false,errorCode}
        });

        const save = channel === SETTINGS.SAVE;

        if (
          args.length !== (save ? 3 : 2) ||
          typeof args[save ? 2 : 1] !== "string" ||
          !/^[a-f0-9]{64}$/.test(args[save ? 2 : 1]) ||
          ![
            "BUSINESS","BRANCH","OWNER","NUMBERING",
            "GOLD_STORAGE","GOLD_CUSTODY"
          ].includes(args[0]) ||
          (save && args[0] === "GOLD_CUSTODY") ||
          (
            save &&
            (
              !args[1] ||
              typeof args[1] !== "object" ||
              Array.isArray(args[1])
            )
          )
        ) {

          return denied("IPC_INVALID_ARGUMENTS",400);
        }

        if (
          !trusted(sender) ||
          typeof client.executeSettings !== "function"
        ) {

          return denied("SETTINGS_OPERATION_DENIED",403);
        }

        const settingsResult =
          await client.executeSettings(
            args[0],
            save ? "PUT" : "GET",
            save ? args[1] : undefined,
            args[save ? 2 : 1]
          );

        if (!trusted(sender)) {

          return denied("IPC_SENDER_DENIED",403);
        }

        return settingsResult;
      }


      if (
        channel === SAVED.LIST ||
        channel === SAVED.REMOVE
      ) {

        try {

          if (!trusted(sender)) {
            return fail("IPC_SENDER_DENIED");
          }

          if (channel === SAVED.LIST) {

            if (args.length !== 0) {
              return fail("IPC_INVALID_ARGUMENTS");
            }

            result = await getSavedLoginService()
              .list();

          } else {

            if (
              args.length !== 1 ||
              typeof args[0] !== "string" ||
              !/^[a-f0-9]{64}$/.test(args[0])
            ) {
              return fail("IPC_INVALID_ARGUMENTS");
            }

            result = await getSavedLoginService()
              .remove(args[0]);
          }

          if (!trusted(sender)) {
            return fail("IPC_SENDER_DENIED");
          }

          return result;

        } catch {

          return fail("SAVED_ACCOUNTS_UNAVAILABLE");
        }
      }

      if (channel === SAVED.REMEMBER) {

        if (
          args.length !== 1 ||
          !args[0] ||
          typeof args[0] !== "object" ||
          Array.isArray(args[0]) ||
          Object.keys(args[0]).sort().join(",") !==
            "consent,password,username" ||
          args[0].consent !== true ||
          typeof args[0].username !== "string" ||
          typeof args[0].password !== "string"
        ) {
          return fail("IPC_INVALID_ARGUMENTS");
        }

        const username =
          args[0].username.trim().toLowerCase();

        const password = args[0].password;

        if (
          !/^[a-z0-9._]{3,64}$/.test(username) ||
          password.length < 1 ||
          password.length > 128
        ) {
          return fail("INVALID_CREDENTIALS");
        }

        rememberInput = {
          consent:true,
          username,
          password
        };

        args = [{username,password}];
      }

      if (channel === SAVED.SELECT) {

        if (
          args.length !== 1 ||
          typeof args[0] !== "string" ||
          !/^[a-f0-9]{64}$/.test(args[0])
        ) {
          return fail("IPC_INVALID_ARGUMENTS");
        }

        try {

          const selected =
            await getSavedLoginService()
              .credentialsForMain(args[0]);

          if (!selected) {
            return fail("SAVED_ACCOUNT_NOT_FOUND");
          }

          if (!trusted(sender)) {
            return fail("IPC_SENDER_DENIED");
          }

          selectedIdentity = selected.identity;

          args = [{
            username:selected.username,
            password:selected.password
          }];

        } catch {

          return fail("SAVED_ACCOUNTS_UNAVAILABLE");
        }
      }

      if ([

        CHANNELS.SEND,

        CHANNELS.VERIFY,

        CHANNELS.CANCEL

      ].includes(channel)) {

        result = await recovery.handle(

          sender,

          channel,

          ...args
        );

        if (channel === CHANNELS.VERIFY) {

          if (

            result?.success === true

          ) {

            issued = true;

            monitoredBinding = result.binding;

          } else if (

            [

              "IPC_SENDER_DENIED",

              "SESSION_REVALIDATION_REQUIRED",

              "SESSION_VERIFICATION_FAILED"

            ].includes(result?.status)

          ) {

            const cleaned = await cleanupSession();

            if (!cleaned) {

              return fail("SESSION_CLEANUP_REQUIRED");
            }
          }
        }

      } else {

        const operation = (
          channel === SAVED.REMEMBER ||
          channel === SAVED.SELECT
        )
          ? "LOGIN"
          : Object.keys(AUTH).find(
              key => AUTH[key] === channel
            );

        if (!operation) {

          return fail("IPC_OPERATION_DENIED");
        }

        let raw;

        if (operation === "LOGIN") {

          if (

            args.length !== 1 ||

            !args[0] ||

            typeof args[0] !== "object" ||

            Array.isArray(args[0]) ||

            Object.keys(args[0]).sort().join(",") !==
              "password,username" ||

            typeof args[0].username !== "string" ||

            typeof args[0].password !== "string" ||

            args[0].username.length < 1 ||

            args[0].username.length > 128 ||

            args[0].password.length < 1 ||

            args[0].password.length > 128

          ) {

            return fail("INVALID_CREDENTIALS");
          }

          raw = await client.login({

            username: args[0].username,

            password: args[0].password
          });

          issued = raw?.success === true;

        } else {

          if (args.length !== 0) {

            return fail("IPC_INVALID_ARGUMENTS");
          }

          if (operation === "VERIFY") {

            raw = await client.verifySession();

          } else if (operation === "TOUCH") {

            raw = await client.touchSession();

          } else {

            raw = await client.logout();

            if (raw?.success === true) {

              stopEvents();
            }
          }
        }

        result = publicResult(raw,operation);

        // A saved-account conflict has no verified
        // replacement identity yet. Require manual
        // credentials before starting remote recovery.

        if (
          selectedIdentity &&
          result.status === "ALREADY_LOGGED_IN"
        ) {

          client.cancelRemoteLogout();

          return fail("ALREADY_LOGGED_IN");
        }

        if (
          selectedIdentity &&
          result.success === true
        ) {

          let matches = false;

          try {

            matches = getSavedLoginService()
              .matchesVerifiedAccount(
                selectedIdentity,
                result
              );

          } catch {}

          if (!matches) {

            const cleaned =
              await cleanupSession();

            return fail(
              cleaned
                ? "SAVED_ACCOUNT_SCOPE_MISMATCH"
                : "SESSION_CLEANUP_REQUIRED"
            );
          }
        }

        if (operation === "LOGIN") {

          const safe = value =>
            typeof value === "string" &&
            /^[A-Z0-9_]{1,80}$/.test(value)
              ? value
              : "UNRECOGNIZED";

          console.log(

            "[PAISARULE_AUTH] IPC_RAW=" +

            safe(raw?.status) +

            " IPC_PUBLIC=" +

            safe(result?.status)
          );
        }

        if (

          issued &&

          !result.success

        ) {

          const cleaned = await cleanupSession();

          return fail(

            cleaned

              ? "SESSION_VERIFICATION_FAILED"

              : "SESSION_CLEANUP_REQUIRED"
          );
        }

        if (

          result.success &&

          ["LOGIN","VERIFY"].includes(operation) &&

          monitoredBinding !== result.binding

        ) {

          if (!trusted(sender)) {

            const cleaned = await cleanupSession();

            return fail(

              cleaned

                ? "IPC_SENDER_DENIED"

                : "SESSION_CLEANUP_REQUIRED"
            );
          }

          const started = recovery.startEvents(

            sender,

            result.binding
          );

          console.log(

            "[PAISARULE_AUTH] SESSION_EVENTS=" +

            (started.success ? "STARTED" : "FAILED")
          );

          if (!started.success) {

            const cleaned = await cleanupSession();

            return fail(

              cleaned

                ? "SESSION_REVALIDATION_REQUIRED"

                : "SESSION_CLEANUP_REQUIRED"
            );
          }

          monitoredBinding = result.binding;
        }

        if (

          !result.success &&

          [

            "SESSION_REQUIRED",

            "SESSION_INVALID",

            "SESSION_EXPIRED"

          ].includes(result.status)

        ) {

          stopEvents();
        }
      }

      if (!trusted(sender)) {

        if (issued) {

          const cleaned = await cleanupSession();

          if (!cleaned) {

            return fail("SESSION_CLEANUP_REQUIRED");
          }
        }

        return fail("IPC_SENDER_DENIED");
      }

      if (
        rememberInput &&
        result?.success === true &&
        [
          "OWNER_LOGGED_IN",
          "OWNER_SESSION_VALID"
        ].includes(result.status)
      ) {

        let savedStatus =
          "SAVED_ACCOUNTS_UNAVAILABLE";

        try {

          if (trusted(sender)) {

            const saved =
              await getSavedLoginService()
                .rememberAfterVerifiedLogin({
                  ...rememberInput,
                  verifiedSession:result
                });

            savedStatus = saved?.success === true
              ? "SAVED_ACCOUNT_UPDATED"
              : "SAVED_ACCOUNTS_UNAVAILABLE";
          }

        } catch {}

        result = Object.freeze({
          ...result,
          savedAccountStatus:savedStatus
        });
      }

      if (!trusted(sender)) {

        if (issued) {

          const cleaned =
            await cleanupSession();

          if (!cleaned) {
            return fail("SESSION_CLEANUP_REQUIRED");
          }
        }

        return fail("IPC_SENDER_DENIED");
      }

      return result;

    } catch {

      if (issued) {

        try {

          const cleaned = await cleanupSession();

          if (!cleaned) {

            return fail("SESSION_CLEANUP_REQUIRED");
          }

        } catch {

          return fail("SESSION_CLEANUP_REQUIRED");
        }
      }

      return fail("OWNER_AUTH_UNAVAILABLE");

    } finally {

      busy = false;

      activeChannel = null;

      finishOperation();
    }
  }

  try {

    for (const channel of [

      ...Object.values(AUTH),
      ...Object.values(NAVIGATION),
      ...Object.values(SETTINGS),
      CUSTOMER_READ,
      CUSTOMER_PHOTO,
      CUSTOMER_WRITE,
      LOAN_REQUEST,
      "finora:receipt:save-pictures-png",
      "finora:receipt:copy-png",
      "paisarule:cloud:report-print",
      "paisarule:cloud:report-copy-png",
      "paisarule:cloud:original-document-save",
      ...Object.values(SAVED),

      CHANNELS.SEND,

      CHANNELS.VERIFY,

      CHANNELS.CANCEL

    ]) {

      ipcMain.handle(

        channel,

        async (event,...args) => {

          const result = await run(
            event,
            channel,
            args
          );

          // Preserve the original request lock and authorization.
          // A flat busy response must use the Loan IPC envelope.

          if (
            channel === LOAN_REQUEST &&
            result &&
            result.success === false &&
            result.status === "REQUEST_IN_PROGRESS"
          ) {
            return {
              httpStatus:409,
              body:{
                success:false,
                error:"REQUEST_IN_PROGRESS"
              }
            };
          }

          return result;
        }
      );

      installed.push(channel);
    }

  } catch (error) {

    for (const channel of installed) {

      ipcMain.removeHandler(channel);
    }

    throw error;
  }

  function invalidateRenderer() {

    generation++;

    stopEvents();
  }

  function dispose() {

    if (disposed) return;

    disposed = true;

    invalidateRenderer();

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

  AUTH,

  mountNativeCloudMain
});
// TASK2_RESTRICTION_PROJECTION_BEGIN

function projectTask2OwnerRestriction(data) {

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    data.success !== false ||
    ![
      "OWNER_ACCESS_BLOCKED",
      "OWNER_ACCESS_MAINTENANCE"
    ].includes(data.status)
  ) {
    return null;
  }

  for (const key of ["startsAt","endsAt"]) {

    const value=data[key];

    if (
      typeof value !== "string" ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString() !== value
    ) {
      return null;
    }
  }

  if (
    Date.parse(data.endsAt) <=
    Date.parse(data.startsAt)
  ) {
    return null;
  }

  for (const key of [
    "sessionToken",
    "bearerToken",
    "recoveryToken",
    "authorization",
    "binding",
    "flowBinding",
    "intentId",
    "challengeId"
  ]) {

    if (key in data) {
      return null;
    }
  }

  return Object.freeze({
    success:false,
    status:data.status,
    startsAt:data.startsAt,
    endsAt:data.endsAt
  });
}

// TASK2_RESTRICTION_PROJECTION_END
