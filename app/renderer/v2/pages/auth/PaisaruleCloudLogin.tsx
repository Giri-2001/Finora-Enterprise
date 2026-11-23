import { useEffect, useState } from "react";
import PaisaruleBusinessRegistration from "./PaisaruleBusinessRegistration";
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

export default function PaisaruleCloudLogin() {
  const { setTheme: setGlobalTheme } = useTheme();
  const [theme, setTheme] = useState<CloudTheme>("imperial-gold");
  const [identity, setIdentity] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [remember, setRemember] = useState(false);
  const [message, setMessage] = useState("");
  const [registrationOpen, setRegistrationOpen] = useState(false);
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

  function previewAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(
      "Cloud sign-in preview only. Server authentication is not connected."
    );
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
          onBack={() => setRegistrationOpen(false)}
        />
      </main>
    );
  }
  return (
    <main
      className={`pr-cloud pr-cloud--${theme}`}
      style={themeStyle}
    >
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

              <form onSubmit={previewAction}>
                <div className="pr-cloud-field">
                  <label htmlFor="pr-cloud-identity">
                    Mobile / Username / Email
                  </label>
                  <input
                    id="pr-cloud-identity"
                    type="text"
                    autoComplete="username"
                    placeholder="Enter your account ID"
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
                      id="pr-cloud-password"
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
                      {visible ? (
  <svg viewBox="0 0 24 24" width="20" height="20"
       fill="none" stroke="currentColor" strokeWidth="1.8"
       strokeLinecap="round" strokeLinejoin="round"
       aria-hidden="true">
    <path d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8" />
    <path d="M9.9 5.1A11 11 0 0112 4c5 0 9 3 11 8a13 13 0 01-3 4.4M6.1 6.1A13 13 0 001 12c2 5 6 8 11 8 1.8 0 3.5-.4 5-1.2" />
  </svg>
) : (
  <svg viewBox="0 0 24 24" width="20" height="20"
       fill="none" stroke="currentColor" strokeWidth="1.8"
       strokeLinecap="round" strokeLinejoin="round"
       aria-hidden="true">
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
)}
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
                      setMessage("Password recovery UI is coming next.")
                    }
                  >
                    Forgot Password?
                  </button>
                </div>

                <button className="pr-cloud-primary" type="submit">
                  Sign In
                  <span aria-hidden="true">→</span>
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
                onClick={() => { setMessage(""); setRegistrationOpen(true); }}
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