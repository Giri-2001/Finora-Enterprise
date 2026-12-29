import React from "react";
import { createRoot } from "react-dom/client";

import PaisaruleCloudOwnerEntry from "../app/renderer/v2/pages/auth/PaisaruleCloudOwnerEntry.D521";
import { ThemeProvider } from "../app/renderer/v2/themes/provider";
import FinoraDialogHost from "../app/renderer/v2/components/common/dialog/FinoraDialogHost";

import "../app/renderer/v2/styles/finora.interactions.css";

const root = document.getElementById("root");

if (!root) {
  throw new Error("PAISARULE website root missing");
}

root.setAttribute("spellcheck", "false");

// Best-effort website shortcut handling. Not a browser security boundary.
window.addEventListener("keydown", event => {
  const key = event.key.toLowerCase();
  const modifier = event.ctrlKey || event.metaKey;
  const inspectionShortcut = key === "f12" ||
    (modifier && event.shiftKey && ["i","j","c"].includes(key)) ||
    (modifier && !event.shiftKey && key === "u");
  if (!inspectionShortcut) return;
  event.preventDefault();
  event.stopPropagation();
  window.dispatchEvent(new Event("PAISARULE_WEB_INSPECTION_SHORTCUT"));
}, {capture:true});

createRoot(root).render(
  <React.StrictMode>
    <ThemeProvider>
      <PaisaruleCloudOwnerEntry showReleaseDownloads={true} />
      <FinoraDialogHost />
    </ThemeProvider>
  </React.StrictMode>
);