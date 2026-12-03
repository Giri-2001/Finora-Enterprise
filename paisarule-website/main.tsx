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

createRoot(root).render(
  <React.StrictMode>
    <ThemeProvider>
      <PaisaruleCloudOwnerEntry />
      <FinoraDialogHost />
    </ThemeProvider>
  </React.StrictMode>
);