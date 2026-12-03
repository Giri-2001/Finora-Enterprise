import {
  useEffect,
  useRef,
  useState,
} from "react";

import type { FormEvent } from "react";

import "./PaisaruleCloudPasswordRecovery.D521.css";

type Props = {
  username: string;
  enabled: boolean;
  onClose: () => void;
  onComplete: () => void;
};

type Phase = "REQUEST" | "VERIFY" | "RESET" | "DONE";

type RecoveryResponse = {
  status?: string;
  challengeId?: string;
  authorizationId?: string;
  authorizationToken?: string;
  resendAfterSeconds?: number;
  notificationAccepted?: boolean;
};

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TOKEN = /^[0-9a-f]{64}$/i;

const USERNAME = /^[a-z][a-z0-9._]{3,23}$/;

const GMAIL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@gmail\.com$/i;

const RECOVERY_BASE = "/owner/auth/recovery/";


function RecoveryEye({ visible }: { visible: boolean }) {
  return (<span aria-hidden="true" style={{fontFamily:"Segoe UI Emoji, Apple Color Emoji, Noto Color Emoji, sans-serif",fontSize:"22px",lineHeight:1,display:"inline-flex",alignItems:"center",justifyContent:"center",width:"26px",height:"26px"}}>{visible ? "\u{1F648}" : "\u{1F441}\uFE0F"}</span>);
}
export default function PaisaruleCloudPasswordRecovery({
  username,
  enabled,
  onClose,
  onComplete,
}: Props) {

  const [phase,setPhase] = useState<Phase>("REQUEST");

  const [identity,setIdentity] = useState(username);
  const [email,setEmail] = useState("");
  const [otp,setOtp] = useState("");
  const [password,setPassword] = useState("");
  const [confirm,setConfirm] = useState("");

  const [showPassword,setShowPassword] = useState(false);
  const [showConfirm,setShowConfirm] = useState(false);

  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [resendAt,setResendAt] = useState(0);
  const [now,setNow] = useState(Date.now());

  const inFlight = useRef(false);
  const alive = useRef(true);
  const completed = useRef(false);
  const pending = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  const context = useRef({
    username: "",
    email: "",
    challengeId: "",
    authorizationId: "",
    authorizationToken: "",
  });

  useEffect(() => {

    alive.current = true;

    const modal = dialog.current;

    if (modal && !modal.open) modal.showModal();

    const timer = window.setInterval(
      () => setNow(Date.now()),
      1000
    );

    return () => {

      alive.current = false;

      pending.current?.abort();

      window.clearInterval(timer);

      context.current = {
        username: "",
        email: "",
        challengeId: "",
        authorizationId: "",
        authorizationToken: "",
      };

      if (modal?.open) modal.close();
    };

  },[]);

  const remaining = Math.max(
    0,
    Math.ceil((resendAt-now)/1000)
  );

  async function call(
    operation: "request" | "verify" | "reset",
    payload: Record<string,string>
  ): Promise<RecoveryResponse> {

    if (
      !enabled ||
      window.location.origin !== "https://paisarule.com"
    ) {
      throw new Error("UNAVAILABLE");
    }

    const body = JSON.stringify(payload);

    if (new TextEncoder().encode(body).length > 1024) {
      throw new Error("PAYLOAD_TOO_LARGE");
    }

    const controller = new AbortController();

    pending.current = controller;

    const timer = window.setTimeout(
      () => controller.abort(),
      25000
    );

    try {

      const response = await fetch(
        RECOVERY_BASE + operation,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "omit",
          cache: "no-store",
          redirect: "error",
          signal: controller.signal,
          body,
        }
      );

      if (!response.ok) {
        throw new Error("RECOVERY_UNAVAILABLE");
      }

      return await response.json() as RecoveryResponse;

    } finally {

      window.clearTimeout(timer);

      pending.current = null;
    }
  }

  async function run(
    action: () => Promise<void>
  ) {

    if (inFlight.current || completed.current) return;

    inFlight.current = true;

    setBusy(true);
    setMessage("");

    try {

      await action();

    } catch {

      if (alive.current) {

        setMessage(
          "Recovery could not be completed. Please try again."
        );
      }

    } finally {

      inFlight.current = false;

      if (alive.current) setBusy(false);
    }
  }

  function requestOtp(resend = false) {

    if (resend && remaining > 0) return;

    void run(async () => {

      const name = resend
        ? context.current.username
        : identity.trim().toLowerCase();

      const gmail = resend
        ? context.current.email
        : email.trim().toLowerCase();

      if (
        !USERNAME.test(name) ||
        gmail.length > 254 ||
        !GMAIL.test(gmail)
      ) {

        setMessage(
          "Enter a valid username and registered Gmail address."
        );

        return;
      }

      const result = await call("request",{
        username: name,
        email: gmail,
      });

      if (!alive.current) return;

      if (
        result.status !== "ACCEPTED" ||
        !UUID.test(result.challengeId || "")
      ) {
        throw new Error("REQUEST_FAILED");
      }

      context.current = {
        username: name,
        email: gmail,
        challengeId: result.challengeId!,
        authorizationId: "",
        authorizationToken: "",
      };

      setOtp("");

      setNow(Date.now());
      setResendAt(Date.now()+60000);

      setPhase("VERIFY");

      setMessage(
        "If your details match an eligible account, a verification code will be sent to your registered Gmail. The code is valid for 10 minutes."
      );

    });
  }

  function verifyOtp() {

    void run(async () => {

      if (!/^\d{6}$/.test(otp)) {

        setMessage("Enter the six-digit verification code.");

        return;
      }

      const result = await call("verify",{
        username: context.current.username,
        email: context.current.email,
        challengeId: context.current.challengeId,
        code: otp,
      });

      if (!alive.current) return;

      if (
        result.status !== "VERIFIED" ||
        !UUID.test(result.authorizationId || "") ||
        !TOKEN.test(result.authorizationToken || "") ||
        result.challengeId !== context.current.challengeId
      ) {

        setOtp("");

        setMessage(
          "The verification code is invalid or expired."
        );

        return;
      }

      context.current.authorizationId =
        result.authorizationId!;

      context.current.authorizationToken =
        result.authorizationToken!;

      setOtp("");
      setPhase("RESET");

    });
  }

  function resetPassword() {

    void run(async () => {

      if (
        password.length < 12 ||
        password.length > 128 ||
        new TextEncoder().encode(password).length > 256 ||
        /[\u0000-\u001f\u007f]/.test(password)
      ) {

        setMessage(
          "Use a strong password of 12 to 128 characters."
        );

        return;
      }

      if (password !== confirm) {

        setMessage("The passwords do not match.");

        return;
      }

      const result = await call("reset",{
        ...context.current,
        newPassword: password,
        confirmPassword: confirm,
      });

      if (!alive.current) return;

      if (result.status === "PASSWORD_REUSED") {

        setMessage(
          "Choose a password different from your existing password."
        );

        return;
      }

      if (result.status !== "RESET") {

        setMessage(
          "Password reset could not be completed. Restart recovery if your verification has expired."
        );

        return;
      }

      completed.current = true;

      context.current = {
        username: "",
        email: "",
        challengeId: "",
        authorizationId: "",
        authorizationToken: "",
      };

      setPassword("");
      setConfirm("");
      setOtp("");
      setEmail("");
      setIdentity("");

      setPhase("DONE");

      setMessage(
        result.notificationAccepted === false
          ? "Password changed. Email notification could not be confirmed."
          : "Password changed successfully."
      );

    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {

    event.preventDefault();

    if (phase === "REQUEST") requestOtp();
    if (phase === "VERIFY") verifyOtp();
    if (phase === "RESET") resetPassword();
  }

  function restart() {

    if (inFlight.current) return;

    context.current = {
      username: "",
      email: "",
      challengeId: "",
      authorizationId: "",
      authorizationToken: "",
    };

    setOtp("");
    setPassword("");
    setConfirm("");
    setShowPassword(false);
    setShowConfirm(false);
    setMessage("");
    setPhase("REQUEST");
  }

  function close() {

    if (inFlight.current) return;

    if (completed.current) onComplete();
    else onClose();
  }

  return (

    <dialog
      ref={dialog}
      className="pr-recovery-dialog"
      aria-labelledby="pr-recovery-title"
      onCancel={event => {
        event.preventDefault();
        close();
      }}
    >

      <div className="pr-recovery-card">

        <button
          type="button"
          className="pr-recovery-close"
          aria-label="Close password recovery"
          disabled={busy}
          onClick={close}
        >
          ×
        </button>

        <header className="pr-recovery-header">

          <h2 id="pr-recovery-title">
            {phase === "DONE"
              ? "Password Changed"
              : "Forgot Password"}
          </h2>

          <p>
            Secure account recovery
          </p>

        </header>

        {phase !== "DONE" && (

          <div className="pr-recovery-steps">

            <span data-active={phase === "REQUEST"}>
              1. Identity
            </span>

            <span data-active={phase === "VERIFY"}>
              2. Verify OTP
            </span>

            <span data-active={phase === "RESET"}>
              3. New Password
            </span>

          </div>

        )}

        <form id="paisarule-password-recovery" method="post" autoComplete="off" onSubmit={submit}>

          {phase === "REQUEST" && (

            <fieldset disabled={busy}>

              <div className="pr-cloud-field">

                <label htmlFor="pr-recovery-username">
                  Username
                </label>

                <input
                  id="pr-recovery-username"
                  name="username"
                  autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                  value={identity}
                  onChange={e => setIdentity(e.target.value)}
                  placeholder="Enter your username"
                  maxLength={24}
                  required
                />

              </div>

              <div className="pr-cloud-field">

                <label htmlFor="pr-recovery-email">
                  Registered Gmail
                </label>

                <input
                  id="pr-recovery-email"
                  type="email"
                  autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                  name="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="Enter your registered Gmail"
                  maxLength={254}
                  required
                />

              </div>

            </fieldset>

          )}

          {phase === "VERIFY" && (

            <fieldset disabled={busy}>

              <div className="pr-cloud-field">

                <label htmlFor="pr-recovery-otp">
                  Gmail Verification Code
                </label>

                <input
                  id="pr-recovery-otp"
                  name="one-time-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={otp}
                  onChange={e =>
                    setOtp(
                      e.target.value.replace(/\D/g,"").slice(0,6)
                    )
                  }
                  placeholder="Enter 6-digit OTP"
                  maxLength={6}
                  required
                />

              </div>

              <button
                type="button"
                className="pr-cloud-text-button"
                disabled={busy || remaining > 0}
                onClick={() => requestOtp(true)}
              >
                {remaining > 0
                  ? `Resend OTP in ${remaining}s`
                  : "Resend OTP"}
              </button>

            </fieldset>

          )}

          {phase === "RESET" && (

            <fieldset disabled={busy}>

              <input
                type="text"
                name="username"
                autoComplete="username"
                value={context.current.username}
                readOnly
                className="pr-recovery-account"
                aria-label="Account username"
              />

              <div className="pr-cloud-field">

                <label htmlFor="pr-recovery-password">
                  New Password
                </label>

                <div className="pr-recovery-password">

                  <input
                    id="pr-recovery-password"
                    name="new-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    minLength={12}
                    maxLength={128}
                    required
                  />

                  <button
                    type="button"
                    aria-label={
                      showPassword ? "Hide password" : "Show password"
                    }
                    onClick={() => setShowPassword(v => !v)}
                  >
                    <RecoveryEye visible={showPassword} />
                  </button>

                </div>

              </div>

              <div className="pr-cloud-field">

                <label htmlFor="pr-recovery-confirm">
                  Confirm New Password
                </label>

                <div className="pr-recovery-password">

                  <input
                    id="pr-recovery-confirm"
                    name="confirm-password"
                    type={showConfirm ? "text" : "password"}
                    autoComplete="new-password"
                    value={confirm}
                    onChange={e => setConfirm(e.target.value)}
                    minLength={12}
                    maxLength={128}
                    required
                  />

                  <button
                    type="button"
                    aria-label={
                      showConfirm ? "Hide password" : "Show password"
                    }
                    onClick={() => setShowConfirm(v => !v)}
                  >
                    <RecoveryEye visible={showConfirm} />
                  </button>

                </div>

              </div>

              <p className="pr-recovery-hint">
                Use a strong, unique password of at least 12 characters.
              </p>

            </fieldset>

          )}

          {message && (

            <p
              className="pr-recovery-message"
              role="status"
            >
              {message}
            </p>

          )}

          {phase !== "DONE" ? (

            <button
              type="submit"
              className="pr-cloud-primary"
              disabled={busy || !enabled}
            >
              {busy
                ? "Please wait..."
                : phase === "REQUEST"
                  ? "Send Verification Code"
                  : phase === "VERIFY"
                    ? "Verify OTP"
                    : "Reset Password"}
            </button>

          ) : (

            <button
              type="button"
              className="pr-cloud-primary"
              onClick={close}
            >
              Back to Login
            </button>

          )}

        </form>

        {(phase === "VERIFY" || phase === "RESET") && (

          <button
            type="button"
            className="pr-cloud-text-button pr-recovery-restart"
            disabled={busy}
            onClick={restart}
          >
            Restart Recovery
          </button>

        )}

        <p className="pr-recovery-hint">
          Secure Cloud Access
        </p>

      </div>

    </dialog>

  );
}