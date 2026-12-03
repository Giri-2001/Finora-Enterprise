import React from "react";
import { createRoot } from "react-dom/client";

import App from "./app/App";
import PaisaruleCloudOwnerEntry from "./pages/auth/PaisaruleCloudOwnerEntry.D521";

import "./styles/finora.interactions.css";

import {
  ThemeProvider,
} from "./themes/provider";


/* ===========================================================
   FINORA ENTERPRISE V2 ROOT
   -----------------------------------------------------------
   RESPONSIBILITY:
   - Mount the renderer application.
   - Provide the global FINORA Theme Engine.
   - Keep ThemeProvider above the complete application tree.
   =========================================================== */

const rootElement =
  document.getElementById("root");


if (!rootElement) {

  throw new Error(
    "FINORA Enterprise: Root element #root was not found.",
  );

}


/* ===========================================================
   FINORA GLOBAL TEXT INPUT POLICY
   -----------------------------------------------------------
   Browser spelling diagnostics are disabled globally.
   FINORA business validation remains authoritative.
=========================================================== */

rootElement.setAttribute("spellcheck", "false");


createRoot(
  rootElement,
).render(

  <React.StrictMode>

    <ThemeProvider>

      {(
        import.meta.env.DEV ||
        (
          window.location.protocol === "https:" &&
          (
            window.location.hostname.toLowerCase() === "paisarule.com" ||
            window.location.hostname.toLowerCase() === "www.paisarule.com"
          )
        )
      ) ? <PaisaruleCloudOwnerEntry /> : <App />}

    </ThemeProvider>

  </React.StrictMode>,

);
