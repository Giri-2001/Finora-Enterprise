import { useEffect, useRef, useState } from "react";
import {
  loginCloudOwner,
  type OwnerCloudSession,
} from "./paisaruleOwnerAuthClient.D521";
import PaisaruleBusinessRegistration from "./PaisaruleBusinessRegistration";
import PaisaruleCloudPasswordRecovery from "./PaisaruleCloudPasswordRecovery.D521";
import type { CSSProperties, FormEvent } from "react";
import "./PaisaruleCloudLogin.css";
import { useTheme } from "../../themes/hooks/useTheme";
import { getLoginTheme } from "./Login.styles";
import paisaruleBrandIcon from "../../app/assets/paisarule_official_brand.png";

type CloudTheme =
  | "imperial-gold"
  | "royal-navy"
  | "amethyst"
  | "emerald"
  | "obsidian";

const THEMES: {
  id: CloudTheme;
  label: string;
  color: string;
}[] = [
  { id: "imperial-gold", label: "Imperial Gold", color: "#D49A08" },
  { id: "royal-navy", label: "Royal Navy", color: "#2875E4" },
  { id: "amethyst", label: "Amethyst", color: "#9352E8" },
  { id: "emerald", label: "Emerald", color: "#00A781" },
  { id: "obsidian", label: "Obsidian", color: "#626876" },
];

type CloudLoginProps = {
  enabled?: boolean;
  onAuthenticated?: (
    session: OwnerCloudSession
  ) => void;
};

export default function PaisaruleCloudLogin({
  enabled = false,
  onAuthenticated,
}: CloudLoginProps = {}) {

  const loginInFlight = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const { setTheme: setGlobalTheme } = useTheme();
  const [theme, setTheme] = useState<CloudTheme>("imperial-gold");
  const [identity, setIdentity] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [remember, setRemember] = useState(false);
  const [message, setMessage] = useState("");
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [registrationOpen, setRegistrationOpen] = useState(
    () => /^\/business-registration\/?$/.test(window.location.pathname)
  );

  const openBusinessRegistration = () => {
    window.history.pushState(null, "", "/business-registration/");
    setRegistrationOpen(true);
  };

  const closeBusinessRegistration = () => {
    window.history.pushState(null, "", "/");
    setRegistrationOpen(false);
  };

  useEffect(() => {
    const syncRegistrationRoute = () => {
      setRegistrationOpen(
        /^\/business-registration\/?$/.test(window.location.pathname)
      );
    };

    window.addEventListener("popstate", syncRegistrationRoute);

    return () => {
      window.removeEventListener("popstate", syncRegistrationRoute);
    };
  }, []);
  const [connectionStatus, setConnectionStatus] = useState<
    "CHECKING" | "LIVE" | "OFFLINE"
  >("CHECKING");

  useEffect(() => {
    let active = true;
    let requestController: AbortController | null = null;
    let requestTimeout: ReturnType<typeof setTimeout> | null = null;

    const checkConnection = async () => {
      if (!active) return;

      if (requestController) {
        requestController.abort();
      }

      if (requestTimeout !== null) {
        clearTimeout(requestTimeout);
      }

      const controller = new AbortController();
      requestController = controller;

      setConnectionStatus("CHECKING");

      requestTimeout = setTimeout(() => {
        controller.abort();
      }, 8000);

      try {
        const response = await fetch(
          "https://api.paisarule.com/db-health",
          {
            method: "GET",
            signal: controller.signal,
            cache: "no-store",
            headers: {
              Accept: "application/json",
            },
          }
        );

        const payload = await response.json();

        if (!active || requestController !== controller) {
          return;
        }

        const healthy =
          response.ok &&
          payload?.success === true &&
          payload?.brand === "PAISARULE" &&
          payload?.service === "paisarule-cloud-api" &&
          payload?.database === "CONNECTED" &&
          payload?.status === "READY";

        setConnectionStatus(healthy ? "LIVE" : "OFFLINE");
      } catch {
        if (active && requestController === controller) {
          setConnectionStatus("OFFLINE");
        }
      } finally {
        if (requestController === controller) {
          requestController = null;
          if (requestTimeout !== null) {
            clearTimeout(requestTimeout);
            requestTimeout = null;
          }
        }
      }
    };

    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") {
        void checkConnection();
      }
    };

    void checkConnection();

    const poll = setInterval(refreshIfVisible, 30000);

    document.addEventListener(
      "visibilitychange",
      refreshIfVisible
    );

    window.addEventListener("focus", refreshIfVisible);

    return () => {
      active = false;
      clearInterval(poll);

      document.removeEventListener(
        "visibilitychange",
        refreshIfVisible
      );

      window.removeEventListener(
        "focus",
        refreshIfVisible
      );

      if (requestTimeout !== null) {
        clearTimeout(requestTimeout);
      }

      requestController?.abort();
    };
  }, []);

  const active = THEMES.find((item) => item.id === theme)!;

  const palette = getLoginTheme(theme);

  const themeStyle = {
    "--cloud-accent": palette.primary,
    "--cloud-page": palette.background,
    "--cloud-surface": palette.surface,
    "--cloud-surface-soft": palette.surfaceSoft,
    "--cloud-foreground": palette.text,
    "--cloud-foreground-soft": palette.textSoft,
    "--cloud-outline": palette.border,
    "--cloud-swatch": active.color,
  } as CSSProperties;

  async function previewAction(
    event: FormEvent<HTMLFormElement>
  ) {

    event.preventDefault();

    if (
      loginInFlight.current ||
      submitting
    ) return;

    if (
      enabled !== true ||
      typeof onAuthenticated !== "function"
    ) {

      setMessage(
        "Secure owner sign-in is not available yet."
      );

      return;
    }

    loginInFlight.current = true;
    setSubmitting(true);
    setMessage("");

    try {

      const result = await loginCloudOwner(
        identity,
        password
      );

      if (result.success === true) {

        // PAISARULE D521-B81
        // Native browser password manager.
        // Never persist credentials inside PAISARULE.

        if (remember && window.isSecureContext) {

          try {

            const PasswordCredentialClass = (
              window as unknown as {
                PasswordCredential?: new (
                  data: {
                    id: string;
                    password: string;
                  }
                ) => Credential;
              }
            ).PasswordCredential;

            if (
              typeof PasswordCredentialClass === "function" &&
              navigator.credentials &&
              typeof navigator.credentials.store === "function"
            ) {

              const credential =
                new PasswordCredentialClass({
                  id: identity.trim().toLowerCase(),
                  password
                });

              // Browser-controlled save or update offer.
              // Do not block successful authentication.

              void navigator.credentials
                .store(credential)
                .catch(() => undefined);

            }

          } catch {

            // Unsupported or declined browser storage
            // must never interrupt successful login.

          }

        }


        setPassword("");

        setMessage(
          "Owner login successful."
        );

        onAuthenticated(result);

        return;
      }

      switch (result.status) {

        case "ALREADY_LOGGED_IN":

          setMessage(
            "Already logged in on another device. Please log out there before signing in."
          );

          break;

        case "INVALID_CREDENTIALS":

          setMessage(
            "Invalid username or password."
          );

          break;

        case "RATE_LIMITED":

          setMessage(
            "Too many attempts. Please try again later."
          );

          break;

        default:

          setMessage(
            "Secure sign-in is temporarily unavailable."
          );
      }

    } catch {

      setMessage(
        "Secure sign-in could not be completed."
      );

    } finally {

      loginInFlight.current = false;
      setSubmitting(false);
    }
  }

  if (registrationOpen) {
    return (
      <main
        className={`pr-cloud pr-cloud--${theme}`}
        style={themeStyle}
      >
        <PaisaruleBusinessRegistration
          theme={theme}
          onThemeChange={(nextTheme) => {
            setTheme(nextTheme);
            setGlobalTheme(nextTheme);
          }}
          onBack={closeBusinessRegistration}
        />
      </main>
    );
  }
  return (
    <main
      className={`pr-cloud pr-cloud--${theme}`}
      style={themeStyle}
    >
      {recoveryOpen && (
        <PaisaruleCloudPasswordRecovery
          username={identity}
          enabled={enabled}
          onClose={() => setRecoveryOpen(false)}
          onComplete={() => {
            setRecoveryOpen(false);
            setPassword("");
            setVisible(false);
            setMessage("Password changed. Sign in with your new password.");
          }}
        />
      )}

      <div className="pr-cloud-container">
        <section className="pr-cloud-brand">
          <div className="pr-cloud-brand-top">
            <img className="pr-cloud-brandmark pr-cloud-logo" src={paisaruleBrandIcon} alt="PAISARULE logo" />
            <span className="pr-cloud-brand-name">PAISARULE</span>
          </div>

          <div className="pr-cloud-brand-content">
            <div className="pr-cloud-eyebrow">
              THE NEXT GENERATION BUSINESS PLATFORM
            </div>

            <h1>
              Your Business.
              <br />
              <span>One Connected Cloud.</span>
            </h1>

            <p>
              Manage your business with confidence.
              A seamless workspace built for your growth.
            </p>

            <div className="pr-cloud-features">
              <span>Secure Access</span>
              <span>Cloud Connected</span>
              <span>Any Device</span>
            </div>
          </div>

          <div className="pr-cloud-brand-footer">
            PAISARULE · Business Management Platform
          </div>
        </section>

        <section className="pr-cloud-login-section"><div className="pr-cloud-auth-wrap">
            <div className="pr-cloud-auth-card">
<div className="pr-cloud-auth-topbar">
            <div className="pr-cloud-theme-picker" aria-label="Theme selection">
              {THEMES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  aria-label={item.label}
                  aria-pressed={theme === item.id}
                  className={
                    "pr-cloud-theme-dot" +
                    (theme === item.id ? " is-active" : "")
                  }
                  style={{ backgroundColor: item.color }}
                  onClick={() => {
                        setTheme(item.id);
                        setGlobalTheme(item.id);
                      }}
                />
              ))}
            </div>

            <div className="pr-cloud-live" data-status={connectionStatus}>
              <span className="pr-cloud-live-dot" />
              {connectionStatus}
            </div>
          </div>
              <img className="pr-cloud-welcome-icon pr-cloud-logo" src={paisaruleBrandIcon} alt="PAISARULE logo" />

              <div className="pr-cloud-heading">
                <h2>Welcome Back</h2>
                <p>Sign in to your business workspace</p>
              </div>

              <form id="paisarule-owner-login" method="post" autoComplete="off" onSubmit={previewAction}>
                <div className="pr-cloud-field">
                  <label htmlFor="pr-cloud-identity">
                    Username
                  </label>
                  <input
                    id="pr-cloud-identity" name="paisarule-owner-username"
                    type="text"
                    autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                    placeholder="Enter your username"
                    value={identity}
                    onChange={(event) => setIdentity(event.target.value)}
                    required
                  />
                </div>

                <div className="pr-cloud-field">
                  <label htmlFor="pr-cloud-password">
                    Password
                  </label>

                  <div className="pr-cloud-password-wrap">
                    <input
                      id="pr-cloud-password" name="password"
                      type={visible ? "text" : "password"}
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      required
                    />

                    <button
                      type="button"
                      className="pr-cloud-eye"
                      onClick={() => setVisible(!visible)}
                      aria-label={visible ? "Hide password" : "Show password"}
                    >
<span aria-hidden="true" style={{fontFamily:"Segoe UI Emoji, Apple Color Emoji, Noto Color Emoji, sans-serif",fontSize:"22px",lineHeight:1,display:"inline-flex",alignItems:"center",justifyContent:"center",width:"26px",height:"26px"}}>{visible ? "\u{1F648}" : "\u{1F441}\uFE0F"}</span>
</button>
                  </div>
                </div>

                <div className="pr-cloud-options">
                  <label className="pr-cloud-remember">
                    <input
                      type="checkbox"
                      checked={remember}
                      onChange={(event) =>
                        setRemember(event.target.checked)
                      }
                    />
                    Remember me
                  </label>

                  <button
                    type="button"
                    className="pr-cloud-text-button"
                    onClick={() =>
                      setRecoveryOpen(true)
                    }
                  >
                    Forgot Password?
                  </button>
                </div>

                <button
                  className="pr-cloud-primary"
                  type="submit"
                  disabled={submitting}
                  aria-busy={submitting}
                  style={{
                    cursor: submitting ? "wait" : undefined
                  }}
                >
                  {submitting ? "Signing In..." : "Sign In"}

                  {submitting ? (
                    <span
                      aria-hidden="true"
                      className="pr-cloud-login-spinner"
                      style={{
                        display: "inline-block",
                        width: "19px",
                        height: "19px",
                        minWidth: "19px",
                        flexShrink: 0,
                        boxSizing: "border-box",
                        border: "2.5px solid rgba(255,255,255,0.30)",
                        borderTopColor: "#ffffff",
                        borderRightColor: "#ffffff",
                        borderRadius: "50%",
                        verticalAlign: "middle",
                        animation: "paisaruleLoginCircleSpin 0.8s linear infinite"
                      }}
                    />
                  ) : (
                    <span aria-hidden="true">
                      &#8594;
                    </span>
                  )}

                  <style>{`
                    @keyframes paisaruleLoginCircleSpin {
                      from { transform: rotate(0deg); }
                      to { transform: rotate(360deg); }
                    }

                    @media (prefers-reduced-motion: reduce) {
                      .pr-cloud-login-spinner {
                        animation: none !important;
                      }
                    }
                  `}</style>
                </button>
              </form>

              <div className="pr-cloud-divider">
                <span>OR</span>
              </div>

              <button
                className="pr-cloud-demo"
                type="button"
                onClick={() =>
                  setMessage("Seven-day demo setup is not connected yet.")
                }
              >
                <span aria-hidden="true">▶</span>
                Try Demo — 7 Days
              </button>

              <button
                className="pr-cloud-register"
                type="button"
                onClick={openBusinessRegistration}
              >
                Create Business Account
              </button>

              {message && (
                <p className="pr-cloud-message" role="status">
                  {message}
                </p>
              )}
            </div>

            <p className="pr-cloud-secure-note">
              Secure Cloud Access · PAISARULE
            </p>
          </div>

          <footer className="pr-cloud-footer">
            © PAISARULE · All rights reserved
          </footer>
        </section>
      </div>
    </main>
  );
}