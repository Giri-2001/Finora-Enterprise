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
