import GlobalLoadingOverlay from "./components/common/feedback/GlobalLoadingOverlay";
import React from "react";
import { createRoot } from "react-dom/client";

const App = React.lazy(() => import("./app/App"));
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

class PaisaruleStartupBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {

    // PAISARULE_CUSTOMER_RUNTIME
    // Only standard runtime classifications and
    // application source locations are logged.

    try {

      const message = error instanceof Error
        ? error.message
        : "";

      const name = error instanceof Error
        ? error.name
        : "UnknownError";

      let category = "UNCLASSIFIED_RUNTIME_ERROR";

      if (/cannot access .* before initialization/i.test(message)) {
        category = "MODULE_INITIALIZATION_ERROR";
      } else if (/is not defined/i.test(message)) {
        category = "UNDEFINED_REFERENCE";
      } else if (/cannot read properties of/i.test(message)) {
        category = "INVALID_PROPERTY_ACCESS";
      } else if (/is not a function/i.test(message)) {
        category = "INVALID_FUNCTION_REFERENCE";
      } else if (/failed to fetch dynamically imported module/i.test(message)) {
        category = "DYNAMIC_IMPORT_FAILURE";
      } else if (/minified react error/i.test(message)) {
        category = "REACT_RUNTIME_ERROR";
      }

      const safeName = /^[A-Za-z]+Error$/.test(name)
        ? name
        : "RuntimeError";

      const symbolMatch = message.match(
        /(?:reading |Cannot access )['"]([A-Za-z_$][A-Za-z0-9_$]{0,63})['"]/
      );

      const symbol = symbolMatch
        ? symbolMatch[1]
        : undefined;

      const frames = error instanceof Error
        ? (error.stack || "").match(
            /assets\/[A-Za-z0-9_.-]+:\d+:\d+/g
          )
        : null;

      console.error(
        "[PAISARULE_CUSTOMER_RUNTIME] " +
        JSON.stringify({
          category,
          name:safeName,
          symbol,
          frames:(frames || []).slice(0,8)
        })
      );

    } catch {
      // Diagnostic failure must not affect error containment.
    }
  }

  render() {
    if (this.state.failed) {
      return (
        <main style={{
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          background: "#101827",
          color: "#ffffff",
          padding: 24
        }}>
          <section style={{ textAlign: "center" }}>
            <h2>PAISARULE</h2>
            <p>Application loading is unavailable.</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
            >
              Retry Loading
            </button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

function PaisaruleStartupLoading() {
  return <GlobalLoadingOverlay message="Loading PAISARULE..." />;
}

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
<PaisaruleStartupBoundary>
<React.Suspense fallback={import.meta.env.VITE_PAISARULE_WEB_ONLY === "1" ? null : <PaisaruleStartupLoading />}>

      {(
        import.meta.env.VITE_PAISARULE_WEB_ONLY === "1" ||
        import.meta.env.DEV ||
        (
          window.location.protocol === "https:" &&
          (
            window.location.hostname.toLowerCase() === "paisarule.com" ||
            window.location.hostname.toLowerCase() === "www.paisarule.com"
          )
        )
      ) ? <PaisaruleCloudOwnerEntry /> : <App />}

    </React.Suspense>
</PaisaruleStartupBoundary>
</ThemeProvider>

  </React.StrictMode>,

);
