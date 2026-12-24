"use strict";

const path = require("node:path");
const fs = require("node:fs");

const {app, safeStorage} = require("electron");
const {
  createWindowsOwnerResumeStore
} = require("./nativeOwnerResumeStore.T3R37N.cjs");

const {
  registerScheme,
  bootNativeCloudShell
} = require("./cloudShell.cjs");

const {
  createNativeOwnerHttpsClient
} = require("../client/nativeOwnerHttpsClient.R134.cjs");

app.setName("PAISARULE");

if (process.platform === "win32") {
  app.setAppUserModelId("com.paisarule.cloud");
}

registerScheme();

const bundleRoot = path.join(

  __dirname,

  "renderer"
);

if (!fs.existsSync(

  path.join(bundleRoot,"index.html")

)) {

  console.error(
    "PAISARULE_RELEASE_BUNDLE_MISSING"
  );

  app.exit(1);

} else if (!app.requestSingleInstanceLock()) {

  app.exit(0);

} else {

  let primaryWindow = null;
  let pendingActivation = false;

  function activatePrimaryWindow() {
    if (!primaryWindow || primaryWindow.isDestroyed()) {
      pendingActivation = true;
      return;
    }

    pendingActivation = false;

    if (primaryWindow.isMinimized()) {
      primaryWindow.restore();
    }

    primaryWindow.show();
    primaryWindow.focus();
  }

  app.on("second-instance", activatePrimaryWindow);

  app.whenReady().then(async () => {

    const client =
      createNativeOwnerHttpsClient({
        resumeStore:createWindowsOwnerResumeStore({
          userData:app.getPath("userData"),
          safeStorage
        }),

        enabled:true,

        production:true
      });

    const release = await bootNativeCloudShell({

      bundleRoot,

      client,

      icon:path.join(__dirname,"paisarule.ico"),

      show:true
    });

    primaryWindow = release.window;

    if (pendingActivation) {
      activatePrimaryWindow();
    }

  }).catch((error) => {

    console.error(
      "PAISARULE_STARTUP_UNAVAILABLE"
    );

    const detail = String(
      error?.stack || error?.message || error
    ).replace(
      /Bearer\s+[A-Za-z0-9._-]+/gi,
      "Bearer [REDACTED]"
    ).replace(
      /\b[a-f0-9]{64}\b/gi,
      "[REDACTED]"
    );

    console.error(
      "STARTUP_ERROR=" + detail
    );

    app.exit(1);
  });
}

app.on("window-all-closed",() => {

  app.quit();
});