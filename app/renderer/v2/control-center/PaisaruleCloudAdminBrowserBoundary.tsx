import { finoraSuccess, finoraError } from "../components/common/dialog/finoraDialog.service";
import { useCallback, useEffect, useRef, useState } from "react";
import { PaisaruleVerifiedCloudDashboard } from "./PaisaruleVerifiedCloudDashboard";
import {
  resolveAdminApiContext
} from "./paisaruleAdminEndpointPolicy";
import PaisaruleCloudAdminWebLogin
  from "./PaisaruleCloudAdminWebLogin";

/*
 * PAISARULE D518-R119
 *
 * Cloud Admin browser session verification.
 *
 * No local PIN.
 * No bearer token storage.
 * No dashboard unlock.
 * No OTP submission.
 *
 * Production Admin authentication remains disabled.
 */

type SessionState =
  | "CHECKING"
  | "UNAVAILABLE"
  | "UNAUTHENTICATED"
  | "VERIFIED";

const ADMIN_ORIGIN =
  "https://durgiri-admin.paisarule.com";

export default function PaisaruleCloudAdminBrowserBoundary() {
  const origin =
    typeof window === "undefined"
      ? ""
      : window.location.origin;

  const context = resolveAdminApiContext(origin);

  const trusted =
    context.mode === "CLOUD" &&
    origin === ADMIN_ORIGIN &&
    context.apiPrefix === "/admin/cloud/v1";

  const [sessionState, setSessionState] =
    useState<SessionState>("CHECKING");

  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutMessage, setLogoutMessage] = useState("");

  // Invalidate responses from earlier session requests.
  const requestVersionRef = useRef(0);

  // Block session rechecks while logout is in progress.
  const logoutInFlightRef = useRef(false);

  const checkSession = useCallback(async (
    signal?: AbortSignal
  ) => {
    const requestVersion = ++requestVersionRef.current;

    if (logoutInFlightRef.current) {
      setSessionState("UNAUTHENTICATED");
      return;
    }

    if (!trusted) {
      setSessionState("UNAUTHENTICATED");
      return;
    }

    setSessionState("CHECKING");

    try {
      const response = await fetch(
        "/admin/cloud/v1/session",
        {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          redirect: "error",
          signal,
          headers: {
            Accept: "application/json"
          }
        }
      );

      if (signal?.aborted || requestVersion !== requestVersionRef.current || logoutInFlightRef.current) return;

      if (!response.ok) {
        setSessionState(
          response.status === 401 ||
          response.status === 403
            ? "UNAUTHENTICATED"
            : "UNAVAILABLE"
        );
        return;
      }

      const contentType =
        response.headers.get("content-type") || "";

      if (!contentType.toLowerCase().includes(
        "application/json"
      )) {
        setSessionState("UNAVAILABLE");
        return;
      }

      const result: unknown = await response.json();

      if (signal?.aborted || requestVersion !== requestVersionRef.current || logoutInFlightRef.current) return;

      if (
        typeof result === "object" &&
        result !== null &&
        "success" in result &&
        result.success === true &&
        "authenticated" in result &&
        result.authenticated === true
      ) {
        setSessionState("VERIFIED");
      } else {
        setSessionState("UNAUTHENTICATED");
      }
    } catch {
      if (!signal?.aborted && requestVersion === requestVersionRef.current && !logoutInFlightRef.current) {
        setSessionState("UNAVAILABLE");
      }
    }
  }, [trusted]);

  useEffect(() => {
    if (!trusted) {
      setSessionState("UNAUTHENTICATED");
      return;
    }

    const controller = new AbortController();

    void checkSession(controller.signal);

    return () => {
      controller.abort();
    };
  }, [trusted, checkSession]);

  async function logoutAdminSession() {
    if (
      !trusted ||
      loggingOut ||
      sessionState !== "VERIFIED"
    ) {
      return;
    }

    // Lock the UI before the network request begins.
    logoutInFlightRef.current = true;
    requestVersionRef.current += 1;
    setSessionState("UNAUTHENTICATED");

    setLoggingOut(true);
    setLogoutMessage("");

    try {
      const csrfResponse = await fetch(
        "/admin/cloud/v1/csrf",
        {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          redirect: "error",
          headers: {
            Accept: "application/json"
          }
        }
      );

      const csrfType =
        csrfResponse.headers.get("content-type") || "";

      if (
        !csrfResponse.ok ||
        !csrfType.toLowerCase().includes("application/json")
      ) {
        throw new Error("ADMIN_CSRF_UNAVAILABLE");
      }

      const csrf: unknown = await csrfResponse.json();

      if (
        typeof csrf !== "object" ||
        csrf === null ||
        !("success" in csrf) ||
        csrf.success !== true ||
        !("csrfToken" in csrf) ||
        typeof csrf.csrfToken !== "string" ||
        csrf.csrfToken.length < 10
      ) {
        throw new Error("ADMIN_CSRF_INVALID");
      }

      const response = await fetch(
        "/admin/cloud/v1/logout",
        {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          redirect: "error",
          headers: {
            Accept: "application/json",
            "x-pr-admin-csrf": csrf.csrfToken
          }
        }
      );

      const type = response.headers.get("content-type") || "";

      if (
        !response.ok ||
        !type.toLowerCase().includes("application/json")
      ) {
        throw new Error("ADMIN_LOGOUT_NOT_CONFIRMED");
      }

      const result: unknown = await response.json();

      if (
        typeof result !== "object" ||
        result === null ||
        !("success" in result) ||
        result.success !== true ||
        !("authenticated" in result) ||
        result.authenticated !== false
      ) {
        throw new Error("ADMIN_LOGOUT_NOT_CONFIRMED");
      }

      setSessionState("UNAUTHENTICATED");
      setLogoutMessage("");
      void finoraSuccess("Your Admin session has been securely signed out.", {
        heading: "Signed Out Successfully",
        confirmLabel: "OK"
      });
    } catch {
      // Never restore VERIFIED after an unconfirmed logout.
      setSessionState("UNAVAILABLE");
      setLogoutMessage("");
      void finoraError("Server logout was not confirmed. The dashboard remains locked.", {
        heading: "Secure Sign Out",
        confirmLabel: "OK"
      });
    } finally {
      logoutInFlightRef.current = false;
      setLoggingOut(false);
    }
  }

  const lockCloudDashboard = useCallback(() => {
    requestVersionRef.current += 1;
    setSessionState("UNAUTHENTICATED");
  }, []);

  if (
    trusted &&
    sessionState === "VERIFIED" &&
    !loggingOut
  ) {
    return (
      <PaisaruleVerifiedCloudDashboard
        onUnauthorized={lockCloudDashboard}
        onLogout={() => {
          void logoutAdminSession();
        }}
      />
    );
  }

  const status =
    !trusted
      ? "Admin origin not authorized"
      : sessionState === "CHECKING"
        ? "Checking secure Admin session..."
        : sessionState === "VERIFIED"
          ? "Server session verified. Dashboard activation pending."
          : sessionState === "UNAUTHENTICATED"
            ? "Admin authentication required"
            : "Cloud Admin authentication service unavailable";

  return (
    <main
      data-paisarule-cloud-admin="locked"
      data-session-state={sessionState}
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background:
          "linear-gradient(145deg, #071b29, #102c38 65%, #07372e)",
        color: "#f8fafc",
        padding: "clamp(12px, 3vw, 24px)",
        boxSizing: "border-box",
        fontFamily: "Arial, Helvetica, sans-serif"
      }}
    >
      <section
        style={{
          width: "100%",
          maxWidth: 520,
          padding: "clamp(20px, 4vw, 32px)",
          border: "1px solid rgba(255,255,255,0.16)",
          borderRadius: 20,
          background: "rgba(255,255,255,0.055)",
          boxShadow: "0 22px 70px rgba(0,0,0,0.23)"
        }}
      >
        <div
          style={{
            color: "#c6a971",
            fontSize: 17,
            textAlign: "center",
            fontWeight: 800,
            letterSpacing: 3,
            marginBottom: 16
          }}
        >
          PAISARULE
        </div>

        <h1
          style={{
            fontSize: 30,
            margin: "0 0 10px"
          }}
        >
          Control Center
        </h1>

        <p
          style={{
            color: "#cbd5e1",
            lineHeight: 1.6,
            marginBottom: 28
          }}
        >
          Secure Cloud Administration
        </p>

        <div
          role="status"
          aria-live="polite"
          style={{
            padding: 18,
            borderRadius: 12,
            background: "rgba(0,0,0,0.2)",
            border: "1px solid rgba(255,255,255,0.1)"
          }}
        >
          <strong>{status}</strong>

          <p
            style={{
              color: "#cbd5e1",
              fontSize: 14,
              lineHeight: 1.6,
              marginBottom: 0
            }}
          >
            Enter your Admin PIN and Gmail OTP
            to securely access the Control Center.
          </p>
        </div>

        {trusted &&
          sessionState !== "CHECKING" &&
          sessionState !== "VERIFIED" && (
            <PaisaruleCloudAdminWebLogin
              onSessionReady={() => {
                void checkSession();
              }}
            />
          )}

        {trusted && sessionState === "VERIFIED" && (
          <button
            type="button"
            disabled={loggingOut}
            onClick={() => {
              void logoutAdminSession();
            }}
            style={{
              marginTop: 20,
              padding: "12px 20px",
              borderRadius: 10,
              border: "1px solid #c6a971",
              background: "#c6a971",
              color: "#10212b",
              fontWeight: 700,
              cursor: loggingOut ? "not-allowed" : "pointer"
            }}
          >
            {loggingOut ? "Signing out..." : "Sign Out"}
          </button>
        )}

        {logoutMessage && (
          <p role="status" aria-live="polite">
            {logoutMessage}
          </p>
        )}



        <p
          style={{
            color: "#94a3b8",
            fontSize: 12,
            lineHeight: 1.5,
            marginTop: 24,
            marginBottom: 0
          }}
        >
          Admin access is protected.
          Development credentials and local
          PIN sessions are not accepted.
        </p>
      </section>
    </main>
  );
}