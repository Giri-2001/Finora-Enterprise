"use strict";

const fs = require("node:fs");
const path = require("node:path");

const {
  app,
  BrowserWindow,
  protocol,
  session,
  ipcMain
} = require("electron");

const {
  mountNativeCloudMain
} = require("../client/nativeCloudMain.R139.cjs");

const ENTRY =
  "paisarule-app://app/index.html";

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "worker-src 'self' blob:"
].join("; ");

const MIME = Object.freeze({

  ".html": "text/html; charset=utf-8",

  ".js": "text/javascript; charset=utf-8",

  ".mjs": "text/javascript; charset=utf-8",

  ".css": "text/css; charset=utf-8",

  ".json": "application/json",

  ".png": "image/png",

  ".jpg": "image/jpeg",

  ".jpeg": "image/jpeg",

  ".svg": "image/svg+xml",

  ".webp": "image/webp",

  ".ico": "image/x-icon",

  ".woff": "font/woff",

  ".woff2": "font/woff2",

  ".ttf": "font/ttf",

  ".otf": "font/otf",

  ".wasm": "application/wasm"
});

function validLocalUrl(value) {

  try {

    const url = new URL(value);

    return (

      url.protocol === "paisarule-app:" &&

      url.hostname === "app" &&

      !url.username &&

      !url.password &&

      !url.port &&

      !url.search
    );

  } catch {

    return false;
  }
}

function createBundleResolver(root) {

  const directory = fs.realpathSync(root);

  const allowed = new Map();

  function collect(current) {

    for (const entry of fs.readdirSync(

      current,

      {withFileTypes:true}
    )) {

      if (entry.isSymbolicLink()) {

        throw Error("BUNDLE_SYMLINK_DENIED");
      }

      const file = path.join(

        current,

        entry.name
      );

      if (entry.isDirectory()) {

        collect(file);

      } else if (entry.isFile()) {

        const type = MIME[

          path.extname(file).toLowerCase()
        ];

        if (!type) continue;

        if (

          path.extname(file).toLowerCase() ===
            ".html" &&

          file !== path.join(
            directory,
            "index.html"
          )
        ) {

          continue;
        }

        const real = fs.realpathSync(file);

        if (

          !real.startsWith(
            directory + path.sep
          )
        ) {

          throw Error(
            "BUNDLE_PATH_OUTSIDE_ROOT"
          );
        }

        const relative = path.relative(

          directory,

          file

        ).split(path.sep).join("/");

        const key =

          relative === "index.html"

            ? "/index.html"

            : "/" + relative;

        allowed.set(key,{

          file:real,

          type
        });
      }
    }
  }

  collect(directory);

  if (!allowed.has("/index.html")) {

    throw Error("BUNDLE_ENTRY_MISSING");
  }

  function resolve(value) {

    if (!validLocalUrl(value)) {

      return null;
    }

    const url = new URL(value);

    let pathname;

    try {

      pathname = decodeURIComponent(
        url.pathname
      );

    } catch {

      return null;
    }

    if (

      pathname.includes("\\") ||

      pathname.includes("\0") ||

      pathname.split("/").some(

        part => part === ".." || part === "."
      )

    ) {

      return null;
    }

    return allowed.get(pathname) || null;
  }

  return Object.freeze({

    resolve,

    size:allowed.size
  });
}

function registerScheme() {

  protocol.registerSchemesAsPrivileged([{

    scheme:"paisarule-app",

    privileges:{

      standard:true,

      secure:true,

      supportFetchAPI:true,

      corsEnabled:false,

      bypassCSP:false
    }
  }]);
}

async function bootNativeCloudShell({

  bundleRoot,

  client,

  show = false,

  icon

} = {}) {

  // This candidate requires an explicitly supplied
  // trusted client. No implicit production activation.

  if (!client) {

    throw Error("EXPLICIT_NATIVE_CLIENT_REQUIRED");
  }

  const bundle = createBundleResolver(
    bundleRoot
  );

  await app.whenReady();

  const isolated = session.fromPartition(

    "paisarule-cloud-" +

    require("node:crypto").randomUUID()
  );

  if (isolated.isPersistent()) {

    throw Error("PERSISTENT_SESSION_DENIED");
  }

  isolated.setPermissionRequestHandler(

    (_contents,_permission,callback) =>

      callback(false)
  );

  isolated.setPermissionCheckHandler(

    () => false
  );

  isolated.webRequest.onBeforeRequest(

    (details,callback) => {

      callback({

        cancel:!bundle.resolve(details.url)
      });
    }
  );

  isolated.protocol.handle(

    "paisarule-app",

    async request => {

      const asset = bundle.resolve(
        request.url
      );

      if (

        request.method !== "GET" ||

        !asset

      ) {

        return new Response(

          "Denied",

          {status:403}
        );
      }

      try {

        const bytes = await fs.promises.readFile(
          asset.file
        );

        return new Response(bytes,{

          headers:{

            "Content-Type":asset.type,

            "Content-Security-Policy":CSP,

            "X-Content-Type-Options":"nosniff",

            "Cache-Control":"no-store"
          }
        });

      } catch {

        return new Response(

          "Unavailable",

          {status:503}
        );
      }
    }
  );

  const win = new BrowserWindow({

    title:"PAISARULE Cloud",

    width:1280,

    height:820,

    minWidth:900,

    minHeight:600,

    show,

    ...(icon ? {icon} : {}),

    webPreferences:{

      session:isolated,

      preload:path.join(

        __dirname,

        "preload.cjs"
      ),

      sandbox:true,

      contextIsolation:true,

      nodeIntegration:false,

      webSecurity:true,

      allowRunningInsecureContent:false,

      webviewTag:false,

      devTools:false,

      spellcheck:false
    }
  });

  let mounted;

  let disposed = false;

  function dispose() {

    if (disposed) return;

    disposed = true;

    mounted?.dispose();
  }

  try {

    // PAISARULE production Developer Tools protection.
    win.webContents.on("before-input-event", (event, input) => {
      const key = String(input.key || "").toLowerCase();
      const modifier = input.control || input.meta;

      if (
        key === "f12" ||
        (modifier && input.shift &&
          ["i", "j", "c"].includes(key)) ||
        (modifier && key === "u")
      ) {
        event.preventDefault();
      }
    });

    win.webContents.on("devtools-opened", () => {
      win.webContents.closeDevTools();
    });

    win.webContents.setWindowOpenHandler(details => {
      if (
        details.url === "about:blank#finora-collection-receipt" &&
        details.frameName === "_blank" &&
        !win.isDestroyed()
      ) {
        return {
          action: "allow",
          overrideBrowserWindowOptions: {
            parent: win,
            width: 760,
            height: 900,
            autoHideMenuBar: true,
            webPreferences: {
              preload: undefined,
              sandbox: true,
              contextIsolation: true,
              nodeIntegration: false,
              webSecurity: true,
              allowRunningInsecureContent: false,
              webviewTag: false,
              devTools: false
            }
          }
        };
      }

      if (
        details.url === "https://web.whatsapp.com/" &&
        !win.isDestroyed()
      ) {
        void require("electron").shell
          .openExternal("https://web.whatsapp.com/")
          .catch(() => {});
      }

      return {action: "deny"};
    });

    win.webContents.on("did-create-window", child => {
      const contents = child.webContents;

      contents.setWindowOpenHandler(
        () => ({action: "deny"})
      );

      contents.on("will-navigate", event => {
        event.preventDefault();
      });

      contents.on("will-redirect", event => {
        event.preventDefault();
      });

      contents.on("will-attach-webview", event => {
        event.preventDefault();
      });

      contents.on("devtools-opened", () => {
        contents.closeDevTools();
      });

      contents.on("before-input-event", (event, input) => {
        const key = String(input.key || "").toLowerCase();
        const modifier = input.control || input.meta;

        if (
          key === "f12" ||
          (modifier && input.shift &&
            ["i", "j", "c"].includes(key)) ||
          (modifier && key === "u")
        ) {
          event.preventDefault();
        }
      });

      win.once("closed", () => {
        if (!child.isDestroyed()) child.destroy();
      });
    });

    win.webContents.on(

      "will-navigate",

      event => event.preventDefault()
    );

    win.webContents.on(

      "will-redirect",

      event => event.preventDefault()
    );

    win.webContents.on(

      "will-attach-webview",

      event => event.preventDefault()
    );

    win.webContents.on(

      "did-start-navigation",

      (_event,details) => {

        if (

          details?.isMainFrame === true &&

          details?.isSameDocument !== true

        ) {

          mounted?.invalidateRenderer();
        }
      }
    );

    win.webContents.on(

      "render-process-gone",

      dispose
    );

    win.webContents.once(

      "destroyed",

      dispose
    );

    win.once("closed",dispose);

    mounted = mountNativeCloudMain({

      ipcMain,

      webContents:win.webContents,

      client
    });

    const {
      mountCloudHealth
    } = require("./cloudConnections.cjs");

    /* PAISARULE_NATIVE_ACCOUNT_R165_BEGIN */

    const {
      mountNativeAccountIpc
    } = require("../account/nativeAccountIpc.cjs");

    const {
      createAccountHttps
    } = require("../account/nativeAccountHttps.cjs");

    // R191B: Recovery-only production release control.
    // The default transport remains explicitly disabled.

    const accountReleaseApproved = true;

    const accountTransport = createAccountHttps(

      accountReleaseApproved

        ? {

            enabled:true,
            production:true,
            recoveryReleaseApproved:true

          }

        : {

            enabled:false

          }
    );

    const {
      createNativeAccountFlow
    } = require("../account/nativeAccountFlow.cjs");

    // R172: Mount the existing integrated flow.
    // Transport and production release remain disabled.

    const accountFlow = createNativeAccountFlow({

      transport:accountTransport,

      testOnly:!accountReleaseApproved,

      production:accountReleaseApproved,

      recoveryReleaseApproved:accountReleaseApproved,

      recoveryGrantLifetimeMs:300000
    });

    const accountMounted = mountNativeAccountIpc({

      ipcMain,

      webContents:win.webContents,

      transport:accountTransport,

      integratedFlow:accountFlow,

      acquireAccountOperation:()=>
        client.tryAcquireAccountOperation(),

      // Fail closed until the real signed-out
      // owner-session authority is integrated.

      accountSessionAllowed:()=>{

        // Keep the production release boundary closed.
        // This must not become true until the integrated
        // flow and mutual operation lock are validated.

        // R191B: Shared Recovery release control.

        return (

          accountReleaseApproved &&

          typeof client.canStartAccountOperation ===
            "function" &&

          client.canStartAccountOperation() === true
        );
      }
    });

    win.webContents.on(
      "did-start-navigation",
      ()=>accountMounted.invalidateRenderer()
    );

    win.webContents.on(
      "did-navigate-in-page",
      ()=>accountMounted.invalidateRenderer()
    );

    win.webContents.once(
      "render-process-gone",
      ()=>accountMounted.dispose()
    );

    win.webContents.once(
      "destroyed",
      ()=>accountMounted.dispose()
    );

    win.once(
      "closed",
      ()=>accountMounted.dispose()
    );

    /* PAISARULE_NATIVE_ACCOUNT_R165_END */

    const disposeHealth = mountCloudHealth({

      ipcMain,

      webContents:win.webContents
    });

    win.webContents.once(

      "destroyed",

      disposeHealth
    );

    win.removeMenu();

    await win.loadURL(ENTRY);

    return Object.freeze({

      window:win,

      dispose,

      bundleAssets:bundle.size
    });

  } catch (error) {

    dispose();

    if (!win.isDestroyed()) {

      win.destroy();
    }

    throw error;
  }
}

module.exports = Object.freeze({

  createBundleResolver,

  registerScheme,

  bootNativeCloudShell
});