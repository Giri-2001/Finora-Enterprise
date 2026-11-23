import React from "react";
import { createRoot } from "react-dom/client";

import PaisaruleCloudLogin from "../app/renderer/v2/pages/auth/PaisaruleCloudLogin";
import { ThemeProvider } from "../app/renderer/v2/themes/provider";

import "../app/renderer/v2/styles/finora.interactions.css";

const root = document.getElementById("root");

if (!root) {
  throw new Error("PAISARULE website root missing");
}

root.setAttribute("spellcheck", "false");

createRoot(root).render(
  <React.StrictMode>
    <ThemeProvider>
      <PaisaruleCloudLogin />
    </ThemeProvider>
  </React.StrictMode>
);