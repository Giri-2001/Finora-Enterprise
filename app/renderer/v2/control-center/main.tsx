import React from "react";
import FinoraDialogHost from "../components/common/dialog/FinoraDialogHost";
import {
  createRoot,
} from "react-dom/client";

import PaisaruleCloudAdminBrowserBoundary
  from "./PaisaruleCloudAdminBrowserBoundary";

import FinoraControlCenterShell
  from "./FinoraControlCenterShell";

import {
  installFinoraAndroidDeveloperControlCenterBridge,
} from "./finoraAndroidDeveloperControlCenterBridge";

/* ===========================================================
   FINORA ENTERPRISE OSâ„¢

   CONTROL CENTER
   DEDICATED RENDERER ENTRY

   RESPONSIBILITY:

   - Mount only the privileged Control Center renderer
   - Remain separate from the operational FINORA App tree
   - Remain isolated from the operational application shell
   - Provide the foundation for the Control Center UI shell

   IMPORTANT:

   - IPC authority remains in the dedicated preload.
   - Signing keys remain inside Electron main process.
   - This renderer does not own packageId / sequence / issuedAt.
=========================================================== */

const rootElement =
  document.getElementById(
    "root",
  );

if (!rootElement) {
  throw new Error(
    "FINORA Control Center: Root element #root was not found.",
  );
}

rootElement.setAttribute(
  "spellcheck",
  "false",
);

installFinoraAndroidDeveloperControlCenterBridge();

createRoot(
  rootElement,
).render(
  <React.StrictMode>
    {(
      (
        import.meta.env.DEV &&
        (
          window.location.origin === "http://127.0.0.1:5173" ||
          window.location.origin === "http://localhost:5173"
        )
      ) ||
      (
        window.location.protocol === "file:" ||
        window.location.protocol === "app:"
      )
    ) ? (
      <FinoraControlCenterShell />
    ) : (
      <PaisaruleCloudAdminBrowserBoundary />
    )}
    <FinoraDialogHost />
  </React.StrictMode>,
);
