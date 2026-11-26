import { useState } from "react";

/*
 * PAISARULE D518-R122
 * Cloud Browser Admin Login.
 *
 * All requests are same-origin.
 * Server must enforce Cloudflare Access, CSRF,
 * OTP, session authorization and rate limiting.
 *
 * No browser token storage.
 * No dashboard authorization from client state.
 */

type LoginProps = {
  onSessionReady: () => void;
};

type JsonReply = Record<string, unknown>;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function readReply(
  response: Response
): Promise<JsonReply | null> {
  const type = response.headers.get("content-type") || "";

  if (!type.toLowerCase().includes("application/json")) {
    return null;
  }

  try {
    const data: unknown = await response.json();

    if (
      data === null ||
      typeof data !== "object" ||
      Array.isArray(data)
    ) {
      return null;
    }

    return data as JsonReply;
  } catch {
    return null;
  }
}

async function getCsrf(): Promise<string> {
  const response = await fetch(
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

  const data = await readReply(response);

  if (
    !response.ok ||
    data?.success !== true ||
    typeof data.csrfToken !== "string" ||
    data.csrfToken.length < 10
  ) {
    throw new Error("CSRF_NOT_AVAILABLE");
  }

  return data.csrfToken;
}

async function adminPost(
  path: string,
  body: JsonReply
): Promise<{
  response: Response;
  data: JsonReply | null;
}> {
  const csrf = await getCsrf();

  const response = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "x-pr-admin-csrf": csrf
    },
    body: JSON.stringify(body)
  });

  return {
    response,
    data: await readReply(response)
  };
}

export default function PaisaruleCloudAdminWebLogin({
  onSessionReady
}: LoginProps) {
  const [pin, setPin] = useState("");
  const [otp, setOtp] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function sendOtp() {
    if (busy || !/^[0-9]{10}$/.test(pin)) {
      setMessage("Enter your 10-digit Admin PIN.");
      return;
    }

    setBusy(true);
    setMessage("");
    setChallengeId("");
    setOtp("");

    try {
      const { response, data } = await adminPost(
        "/admin/cloud/v1/login/otp/send",
        { pin }
      );

      if (
        !response.ok ||
        data?.success !== true ||
        typeof data.challengeId !== "string" ||
        !UUID.test(data.challengeId)
      ) {
        throw new Error("OTP_SEND_FAILED");
      }

      setChallengeId(data.challengeId);
      setMessage("OTP request accepted. Check Admin Gmail.");
    } catch {
      setMessage(
        "Admin OTP service unavailable or request denied."
      );
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp() {
    if (
      busy ||
      !/^[0-9]{10}$/.test(pin) ||
      !/^[0-9]{6}$/.test(otp) ||
      !UUID.test(challengeId)
    ) {
      setMessage("Enter a valid Admin PIN and 6-digit OTP.");
      return;
    }

    setBusy(true);
    setMessage("");

    try {
      const { response, data } = await adminPost(
        "/admin/cloud/v1/login/otp/verify",
        { pin, otp, challengeId }
      );

      if (
        !response.ok ||
        data?.success !== true ||
        data.authenticated !== true
      ) {
        throw new Error("OTP_VERIFY_FAILED");
      }

      setPin("");
      setOtp("");
      setChallengeId("");

      // Parent independently checks the server session.
      // This callback does not unlock the dashboard.
      onSessionReady();

      setMessage("OTP verified. Checking secure session.");
    } catch {
      setOtp("");
      setMessage(
        "OTP verification failed or Admin service unavailable."
      );
    } finally {
      setBusy(false);
    }
  }

  const inputStyle = {
    display: "block",
    width: "100%",
    marginTop: 8,
    marginBottom: 14,
    padding: "12px 14px",
    borderRadius: 10,
    border: "1px solid #64748b",
    background: "#132b37",
    color: "#ffffff",
    fontSize: 15
  };

  const buttonStyle = {
    width: "100%",
    padding: "12px 18px",
    borderRadius: 10,
    border: "1px solid #c6a971",
    background: "#c6a971",
    color: "#10212b",
    fontWeight: 700,
    cursor: busy ? "not-allowed" : "pointer"
  };

  return (
    <section
      aria-label="PAISARULE Cloud Admin Login"
      style={{ marginTop: 22 }}
    >
      <h2 style={{ fontSize: 18, marginBottom: 16 }}>
        Secure Admin Login
      </h2>

      <label htmlFor="pr-cloud-admin-pin">
        Admin PIN
      </label>

      <input
        id="pr-cloud-admin-pin"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={10}
        value={pin}
        disabled={busy}
        onChange={(event) => {
          setPin(event.target.value.replace(/\D/g, ""));
          setChallengeId("");
          setOtp("");
          setMessage("");
        }}
        style={inputStyle}
      />

      <button
        type="button"
        disabled={busy || pin.length !== 10}
        onClick={() => { void sendOtp(); }}
        style={buttonStyle}
      >
        {busy ? "Processing..." : "Send Gmail OTP"}
      </button>

      {challengeId && (
        <div style={{ marginTop: 18 }}>
          <label htmlFor="pr-cloud-admin-otp">
            Gmail OTP
          </label>

          <input
            id="pr-cloud-admin-otp"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={otp}
            disabled={busy}
            onChange={(event) => {
              setOtp(event.target.value.replace(/\D/g, ""));
              setMessage("");
            }}
            style={inputStyle}
          />

          <button
            type="button"
            disabled={busy || otp.length !== 6}
            onClick={() => { void verifyOtp(); }}
            style={buttonStyle}
          >
            Verify OTP & Secure Session
          </button>
        </div>
      )}

      {message && (
        <p
          role="status"
          aria-live="polite"
          style={{
            marginTop: 14,
            fontSize: 13,
            lineHeight: 1.6,
            color: "#e2e8f0"
          }}
        >
          {message}
        </p>
      )}
    </section>
  );
}