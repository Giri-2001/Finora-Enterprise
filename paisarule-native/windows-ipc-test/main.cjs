"use strict";

// PAISARULE R50E-R11
// Actual Electron IPC diagnostic host.
// Not the final PAISARULE application.

const {
  app,
  BrowserWindow,
  ipcMain,
  protocol,
  session
} = require("electron");

const path = require("node:path");
const fs = require("node:fs");

const {
  createNativeHttpsTransport
} = require("../nativeHttpsTransport.cjs");

const {
  createNativePrivateSessionVault
} = require("../client/nativePrivateSessionVault.cjs");

const {
  CHANNELS,
  createNativeIpcContract
} = require("../client/nativeIpcContract.cjs");

const PAGE = "paisarule-test://app/index.html";

protocol.registerSchemesAsPrivileged([
  {
    scheme: "paisarule-test",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true
    }
  }
]);

app.setName("PAISARULE Native IPC Test");

app.setPath(
  "userData",
  path.join(
    app.getPath("temp"),
    "PAISARULE-R50E-R11-" + process.pid
  )
);

let win = null;

app.whenReady().then(async () => {

  const ses = session.fromPartition(
    "paisarule-native-ipc-test"
  );

  ses.setPermissionRequestHandler(
    (_wc, _permission, callback) =>
      callback(false)
  );

  ses.setPermissionCheckHandler(
    () => false
  );

  const assets = Object.freeze({
    "paisarule-test://app/index.html": {
      file: "index.html",
      type: "text/html; charset=utf-8"
    },

    "paisarule-test://app/renderer.js": {
      file: "renderer.js",
      type: "text/javascript; charset=utf-8"
    }
  });

  ses.protocol.handle(
    "paisarule-test",
    request => {

      const asset = assets[request.url];

      if (
        !Object.hasOwn(assets, request.url) ||
        !asset ||
        request.method !== "GET"
      ) {
        return new Response(null, {
          status: 404
        });
      }

      return new Response(
        fs.readFileSync(
          path.join(__dirname, asset.file)
        ),
        {
          headers: {
            "Content-Type": asset.type,
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy":
              "default-src 'none'; script-src 'self'; connect-src 'none'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
          }
        }
      );
    }
  );

  const vault =
    createNativePrivateSessionVault();

  const transport =
    createNativeHttpsTransport({
      timeoutMs: 20000
    });

  const contract =
    createNativeIpcContract({

      vault,
      transport,

      authorizeSender: event => {

        if (
          !win ||
          win.isDestroyed() ||
          !event ||
          event.sender !== win.webContents ||
          !event.senderFrame
        ) {
          return false;
        }

        return (
          event.senderFrame ===
            win.webContents.mainFrame &&
          event.senderFrame.url === PAGE &&
          win.webContents.getURL() === PAGE
        );
      }
    });

  for (const channel of Object.values(CHANNELS)) {

    ipcMain.handle(
      channel,
      async (event, ...args) => {

        const result = await contract.handle(
          event,
          channel,
          ...args
        );

        console.log(
          "[IPC]",
          channel,
          result.status
        );

        return result;
      }
    );
  }

  console.log("PASS: Actual IPC handlers registered");

  win = new BrowserWindow({
    width: 760,
    height: 480,
    title: "PAISARULE Native IPC Test",
    autoHideMenuBar: true,
    show: false,

    webPreferences: {
      session: ses,

      preload: path.join(
        __dirname,
        "preload.cjs"
      ),

      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false
    }
  });

  win.webContents.on(
    "will-navigate",
    event => event.preventDefault()
  );

  win.webContents.on(
    "will-redirect",
    event => event.preventDefault()
  );

  win.webContents.setWindowOpenHandler(
    () => ({ action: "deny" })
  );

  win.webContents.on(
    "preload-error",
    (_event, _path, error) => {
      console.error(
        "PRELOAD_ERROR=" + error.name
      );
    }
  );

  win.webContents.on(
    "render-process-gone",
    (_event, details) => {
      console.error(
        "RENDERER_EXIT=" + details.reason
      );
    }
  );

  const started = Date.now();

  win.webContents.once(
    "did-finish-load",
    () => {
      console.log(
        "LOCAL_LOAD_MS=" +
        (Date.now() - started)
      );
    }
  );

  win.once("ready-to-show", () => {
    win.show();
  });

  await win.loadURL(PAGE);

}).catch(error => {

  console.error(
    "STARTUP_FAIL=" + error.name
  );

  app.quit();
});

app.on("window-all-closed", () => {
  app.quit();
});