import { resolveAdminApiContext } from "./paisaruleAdminEndpointPolicy";
import { useState } from "react";
import { ShieldCheck, Mail, LockKeyhole, Eye, EyeOff } from "lucide-react";
import "./PaisaruleCloudAdminLogin.css";

// PAISARULE R58-G28-UI5
// Visual login stage only.
// No client-side authentication or dashboard unlock.
// Production Cloud Admin remains disabled.

type LoginProps = {
  onAuthenticated?: (token: string) => void;
};

function resolvePaisaruleLocalAdminApi(): string {
  const pageOrigin =
    typeof window === "undefined"
      ? ""
      : window.location.origin;

  const context = resolveAdminApiContext(pageOrigin);

  if (
    context.mode !== "LOCAL_TEST" ||
    context.origin !== "http://127.0.0.1:43187"
  ) {
    throw new Error("CLOUD_ADMIN_BACKEND_NOT_READY");
  }

  return context.origin;
}
const HEX64 = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default function PaisaruleCloudAdminLogin({
  onAuthenticated
}: LoginProps) {
  const [pin, setPin] = useState("");
  const [otp, setOtp] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [challengeId, setChallengeId] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  async function sendOtp() {
    if (busy || !/^[0-9]{10}$/.test(pin)) return;

    setBusy(true);
    setStatus("");
    setChallengeId("");
    setOtp("");

    try {
      const response = await fetch(
        resolvePaisaruleLocalAdminApi() + "/admin/local/v1/login/otp/send",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({ pin })
        }
      );

      const result: {
        success?: boolean;
        challengeId?: string;
      } = await response.json();

      if (!response.ok ||
          result.success !== true ||
          !UUID.test(result.challengeId || "")) {
        throw Error("OTP_SEND_DENIED");
      }

      setChallengeId(result.challengeId!);
      setStatus("PASS: OTP request accepted. Check your Gmail.");
    } catch (error) {
      const failure =
        error instanceof TypeError
          ? "FAIL: Local Admin API is offline or blocked by CORS."
          : "FAIL: OTP request rejected. Check Admin PIN or server response.";

      setStatus(failure);
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp() {
    if (busy ||
        !/^[0-9]{10}$/.test(pin) ||
        !/^[0-9]{6}$/.test(otp) ||
        !UUID.test(challengeId)) {
      return;
    }

    setBusy(true);
    setStatus("");

    try {
      const response = await fetch(
        resolvePaisaruleLocalAdminApi() + "/admin/local/v1/login/otp/verify",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({ pin, otp, challengeId })
        }
      );

      const result: {
        success?: boolean;
        token?: string;
      } = await response.json();

      if (!response.ok ||
          result.success !== true ||
          !HEX64.test(result.token || "")) {
        throw Error("LOGIN_DENIED");
      }

      const token = result.token!;

      const check = await fetch(
        resolvePaisaruleLocalAdminApi() + "/admin/local/v1/session",
        {
          method: "GET",
          headers: {
            Authorization: "Bearer " + token
          },
          cache: "no-store"
        }
      );

      const session: {
        success?: boolean;
        authenticated?: boolean;
      } = await check.json();

      if (!check.ok ||
          session.success !== true ||
          session.authenticated !== true) {
        throw Error("SESSION_NOT_VERIFIED");
      }

      setPin("");
      setOtp("");
      setChallengeId("");
      setShowPin(false);

      if (onAuthenticated) {
        onAuthenticated(token);
      } else {
        setStatus(
          "PASS: Server session verified. Dashboard routing pending."
        );
      }
    } catch {
      setStatus(
        "FAIL: Login not confirmed. Verify OTP and server session."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main
      className="pr-admin-login-page"
      data-paisarule-admin-login="true"
    >
      <section
        className="pr-admin-login-card"
        aria-label="PAISARULE Control Center Secure Login"
      >
        <header className="pr-admin-login-heading">
          <ShieldCheck size={25} strokeWidth={1.8} aria-hidden="true" />
          <div>
            <h1>PAISARULE CONTROL CENTER</h1>
            <p>Master Admin Secure Login</p>
          </div>
        </header>

        <div className="pr-admin-login-fields">
          <label htmlFor="pr-admin-pin">Admin PIN</label>

          <div className="pr-admin-login-input-wrap">
            <input
              id="pr-admin-pin"
              type={showPin ? "text" : "password"}
              inputMode="numeric"
              autoComplete="off"
              maxLength={10}
              value={pin}
              placeholder="Enter your 10-digit PIN"
              onChange={(event) =>
                setPin(event.target.value.replace(/\D/g, "").slice(0, 10))
              }
            />

            <button
              className="pr-admin-login-eye"
              type="button"
              aria-label={showPin ? "Hide Admin PIN" : "Show Admin PIN"}
              aria-pressed={showPin}
              onClick={() => setShowPin(!showPin)}
            >
              {showPin ? <EyeOff size={20} /> : <Eye size={20} />}
            </button>
          </div>

          <label htmlFor="pr-admin-email-display">
            Gmail OTP Verification
          </label>

          <div
            className="pr-admin-login-email"
            id="pr-admin-email-display"
          >
            <span>d.g••••••••71@gmail.com</span>
            <Mail size={20} aria-hidden="true" />
          </div>

          <button
            className="pr-admin-send-otp"
            type="button"
            disabled={busy || pin.length !== 10}
            onClick={() => void sendOtp()}
            title="Send Master Admin Login OTP"
          >
            Send OTP to Gmail
          </button>

          <label htmlFor="pr-admin-otp" className="pr-admin-otp-label">
            Verification Code
          </label>

          <input
            id="pr-admin-otp"
            className="pr-admin-otp-input"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={otp}
            placeholder="Enter 6-digit OTP"
            onChange={(event) =>
              setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))
            }
          />

          <button
            className="pr-admin-login-submit"
            type="button"
            disabled={
              busy ||
              pin.length !== 10 ||
              otp.length !== 6 ||
              !UUID.test(challengeId)
            }
            onClick={() => void verifyOtp()}
            title="Verify OTP and server session"
          >
            <LockKeyhole size={18} aria-hidden="true" />
            <span>Verify OTP → Open Control Center</span>
          </button>
        </div>

        <p
          className="pr-admin-login-security"
          role="status"
          aria-live="polite"
        >
          {busy
            ? "Verifying secure login request..."
            : status ||
              "Local Master Admin authentication. Server session required."}
        </p>
      </section>
    </main>
  );
}