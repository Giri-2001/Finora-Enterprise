import { useState, type FormEvent } from "react";
import "./PaisaruleOwnerPasswordSetup.css";

type CloudTheme =
  | "imperial-gold"
  | "royal-navy"
  | "amethyst"
  | "emerald"
  | "obsidian";

type Props = {
  token: string;
  theme?: CloudTheme;
  enabled?: boolean;
  onSuccess?: () => void;
  onBackToLogin?: () => void;
};

const SETUP_ENDPOINT = "/registration/owner/setup-password";
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function validPassword(value: string): boolean {
  return (
    value.length >= 12 &&
    value.length <= 128 &&
    new TextEncoder().encode(value).length <= 256 &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

export default function PaisaruleOwnerPasswordSetup({
  token,
  theme = "imperial-gold",
  enabled = false,
  onSuccess,
  onBackToLogin,
}: Props) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [complete, setComplete] = useState(false);
  const [message, setMessage] = useState("");

  const tokenValid = TOKEN_PATTERN.test(token);
  const passwordsValid =
    validPassword(password) &&
    password === confirmPassword;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (saving || complete) return;

    if (!enabled) {
      setMessage("Password setup is not available yet.");
      return;
    }

    if (!tokenValid) {
      setMessage("This setup link is invalid or unavailable.");
      return;
    }

    if (!validPassword(password)) {
      setMessage(
        "Enter a password of 12 to 128 characters without control characters."
      );
      return;
    }

    if (password !== confirmPassword) {
      setMessage("Passwords do not match.");
      return;
    }

    setSaving(true);
    setMessage("");

    try {
      const response = await fetch(SETUP_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        body: JSON.stringify({
          token,
          password,
          confirmPassword,
        }),
      });

      if (!response.ok) {
        throw new Error("PASSWORD_SETUP_UNAVAILABLE");
      }

      const payload: unknown = await response.json();

      if (
        !payload ||
        typeof payload !== "object" ||
        !("success" in payload) ||
        payload.success !== true ||
        !("status" in payload) ||
        payload.status !== "PASSWORD_SETUP_COMPLETE"
      ) {
        throw new Error("PASSWORD_SETUP_UNCONFIRMED");
      }

      setComplete(true);
      setPassword("");
      setConfirmPassword("");
      setMessage("Password created successfully. Please sign in.");
      onSuccess?.();
    } catch {
      setMessage(
        "Password setup could not be completed. " +
        "Please check your link or contact PAISARULE support."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="pr-owner-setup" data-theme={theme}>
      <section
        className="pr-owner-setup-card"
        aria-labelledby="pr-owner-setup-title"
      >
        <div className="pr-owner-setup-brand">
          <div className="pr-owner-setup-symbol" aria-hidden="true">
            P
          </div>
          <div>
            <strong>PAISARULE</strong>
            <small>Secure Business Access</small>
          </div>
        </div>

        <div className="pr-owner-setup-heading">
          <span className="pr-owner-setup-eyebrow">
            OWNER ACCOUNT ACTIVATION
          </span>
          <h1 id="pr-owner-setup-title">
            {complete ? "Password Created" : "Set Your Password"}
          </h1>
          <p>
            {complete
              ? "Your account password is ready. Sign in to continue."
              : "Create your personal password to securely access your business."}
          </p>
        </div>

        {!complete && (
          <form id="paisarule-owner-password-setup" method="post" autoComplete="off" onSubmit={handleSubmit}>
            <label htmlFor="pr-owner-new-password">
              New Password
            </label>
            <div style={{position:"relative",width:"100%",minWidth:0}}>
<input
              id="pr-owner-new-password" name="new-password"
              type={visible ? "text" : "password"}
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={12}
              maxLength={128}
              disabled={saving || !enabled || !tokenValid}
              required
            style={{width:"100%",boxSizing:"border-box",paddingRight:52}} />
<button type="button" aria-label={visible ? "Hide password" : "Show password"} disabled={saving || !enabled || !tokenValid} onClick={() => setVisible(v => !v)} style={{position:"absolute",right:8,top:"50%",transform:"translateY(-50%)",padding:4,width:36,height:36,border:0,background:"transparent",display:"grid",placeItems:"center",cursor:"pointer"}}><span aria-hidden="true" style={{fontFamily:"Segoe UI Emoji, Apple Color Emoji, Noto Color Emoji, sans-serif",fontSize:"22px",lineHeight:1,display:"inline-flex",alignItems:"center",justifyContent:"center",width:"26px",height:"26px"}}>{visible ? "\u{1F648}" : "\u{1F441}\uFE0F"}</span></button>
</div>

            <label htmlFor="pr-owner-confirm-password">
              Confirm Password
            </label>
            <div style={{position:"relative",width:"100%",minWidth:0}}>
<input
              id="pr-owner-confirm-password" name="confirm-password"
              type={confirmVisible ? "text" : "password"}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) =>
                setConfirmPassword(event.target.value)
              }
              minLength={12}
              maxLength={128}
              disabled={saving || !enabled || !tokenValid}
              required
            style={{width:"100%",boxSizing:"border-box",paddingRight:52}} />
<button type="button" aria-label={confirmVisible ? "Hide password" : "Show password"} disabled={saving || !enabled || !tokenValid} onClick={() => setConfirmVisible(v => !v)} style={{position:"absolute",right:8,top:"50%",transform:"translateY(-50%)",padding:4,width:36,height:36,border:0,background:"transparent",display:"grid",placeItems:"center",cursor:"pointer"}}><span aria-hidden="true" style={{fontFamily:"Segoe UI Emoji, Apple Color Emoji, Noto Color Emoji, sans-serif",fontSize:"22px",lineHeight:1,display:"inline-flex",alignItems:"center",justifyContent:"center",width:"26px",height:"26px"}}>{confirmVisible ? "\u{1F648}" : "\u{1F441}\uFE0F"}</span></button>
</div>

            

            <p className="pr-owner-setup-hint">
              Minimum 12 characters. Never share your password
              or password setup link.
            </p>

            <button
              className="pr-owner-setup-primary"
              type="submit"
              disabled={
                saving ||
                !enabled ||
                !tokenValid ||
                !passwordsValid
              }
            >
              {saving ? "Setting Password..." : "Create Password"}
            </button>
          </form>
        )}

        {complete && (
          <button
            className="pr-owner-setup-primary"
            type="button"
            onClick={onBackToLogin}
            disabled={!onBackToLogin}
          >
            Go to Login
          </button>
        )}

        {!enabled && !complete && (
          <p className="pr-owner-setup-notice">
            Secure password activation is not enabled yet.
          </p>
        )}

        {!tokenValid && !complete && (
          <p className="pr-owner-setup-notice">
            Invalid or unavailable setup link.
          </p>
        )}

        {message && (
          <p className="pr-owner-setup-message" role="status">
            {message}
          </p>
        )}

        <footer className="pr-owner-setup-footer">
          PAISARULE · Secure Owner Login
        </footer>
      </section>
    </main>
  );
}