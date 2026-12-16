const ORIGIN = "https://paisarule.com";

const PREFIX = "/owner/auth/remote-logout/";

const HEX = /^[a-f0-9]{64}$/;

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

type Flow = {
  binding: string;
  expiresAt: number;
  challengeId: string | null;
};

let current: Flow | null = null;
let busy = false;

// Memory only. No localStorage or sessionStorage.
export function clearBrowserRecoveryFlow(): void {
  current = null;
}

function browserAllowed(): boolean {
  return (
    typeof window !== "undefined" &&
    window.location.origin === ORIGIN &&
    window.top === window &&
    window.isSecureContext === true
  );
}

export function setBrowserRecoveryFlow(
  binding: unknown,
  expiresAt: unknown
): boolean {

  current = null;

  if (
    !browserAllowed() ||
    busy ||
    typeof binding !== "string" ||
    !HEX.test(binding) ||
    typeof expiresAt !== "string"
  ) return false;

  const expiry = Date.parse(expiresAt);

  if (
    !Number.isFinite(expiry) ||
    expiry <= Date.now() ||
    expiry > Date.now() + 660000
  ) return false;

  current = {
    binding,
    expiresAt: expiry,
    challengeId: null
  };

  return true;
}

function failure(status: string) {
  return {success:false,status};
}

const SAFE_ERRORS = new Set([
  "OTP_INVALID",
  "OTP_EXPIRED",
  "OTP_LOCKED",
  "OTP_UNAVAILABLE",
  "OTP_RATE_LIMITED",
  "OTP_RESEND_COOLDOWN",
  "OTP_DELIVERY_FAILED",
  "REMOTE_LOGOUT_RATE_LIMITED",
  "RECOVERY_INTENT_EXPIRED",
  "RECOVERY_FLOW_CHANGED",
  "BROWSER_SESSION_ACTIVE",
  "SESSION_CHECK_UNAVAILABLE",
  "REMOTE_LOGOUT_INVALID",
  "REMOTE_LOGOUT_UNAVAILABLE",
  "REMOTE_LOGOUT_UNCONFIRMED",
  "REQUEST_NOT_AUTHORIZED",
  "INVALID_REQUEST",
  "NOT_FOUND"
]);

async function call(
  operation: "send" | "verify" | "cancel",
  code?: string
): Promise<unknown> {

  if (!browserAllowed() || busy) {
    return failure("REMOTE_LOGOUT_UNAVAILABLE");
  }

  const flow = current;

  if (!flow || flow.expiresAt <= Date.now()) {
    return failure("RECOVERY_INTENT_EXPIRED");
  }

  const body: Record<string,string> = {
    flowBinding:flow.binding
  };

  if (operation === "verify") {

    if (
      !flow.challengeId ||
      typeof code !== "string" ||
      !/^[0-9]{6}$/.test(code)
    ) {
      return failure("OTP_INVALID");
    }

    body.challengeId = flow.challengeId;
    body.code = code;
  }

  const controller = new AbortController();

  busy = true;

  const timer = window.setTimeout(
    () => controller.abort(),
    30000
  );

  try {

    const response = await fetch(
      PREFIX + operation,
      {
        method:"POST",
        headers:{
          "Content-Type":"application/json",
          Accept:"application/json",
          "X-Paisarule-Browser-Session":"1"
        },
        credentials:"same-origin",
        cache:"no-store",
        redirect:"error",
        referrerPolicy:"no-referrer",
        signal:controller.signal,
        body:JSON.stringify(body)
      }
    );

    const data = await response.json();

    if (current !== flow) {
      return failure("RECOVERY_FLOW_CHANGED");
    }

    if (
      !data ||
      typeof data !== "object" ||
      "sessionToken" in data ||
      "recoveryToken" in data ||
      "intentId" in data
    ) {
      return failure("REMOTE_LOGOUT_UNCONFIRMED");
    }

    if (response.status !== 200) {

      const status = SAFE_ERRORS.has(data.status)
        ? data.status
        : "REMOTE_LOGOUT_UNAVAILABLE";

      return failure(status);
    }

    if (data.success !== true) {
      return failure("REMOTE_LOGOUT_UNCONFIRMED");
    }

    if (operation === "send") {

      if (
        data.status !== "OTP_SENT" ||
        typeof data.challengeId !== "string" ||
        !UUID.test(data.challengeId) ||
        typeof data.expiresAt !== "string" ||
        typeof data.resendAfter !== "string" ||
        !Number.isFinite(Date.parse(data.expiresAt)) ||
        !Number.isFinite(Date.parse(data.resendAfter)) ||
        Date.parse(data.expiresAt) <= Date.now()
      ) {
        return failure("REMOTE_LOGOUT_UNAVAILABLE");
      }

      flow.challengeId = data.challengeId;

      return {
        success:true,
        status:"OTP_SENT",
        expiresAt:data.expiresAt,
        resendAfter:data.resendAfter
      };
    }

    if (operation === "cancel") {

      if (data.status !== "RECOVERY_CANCELLED") {
        return failure("REMOTE_LOGOUT_UNAVAILABLE");
      }

      current = null;

      return {
        success:true,
        status:"RECOVERY_CANCELLED"
      };
    }

    if (
      data.status !== "OWNER_LOGGED_IN" ||
      data.role !== "OWNER" ||
      data.previousSessionRevoked !== true ||
      typeof data.ownerId !== "string" ||
      !UUID.test(data.ownerId) ||
      typeof data.businessId !== "string" ||
      !UUID.test(data.businessId) ||
      typeof data.branchId !== "string" ||
      !UUID.test(data.branchId) ||
      typeof data.binding !== "string" ||
      !HEX.test(data.binding) ||
      typeof data.expiresAt !== "string" ||
      !Number.isFinite(Date.parse(data.expiresAt)) ||
      Date.parse(data.expiresAt) <= Date.now()
    ) {
      return failure("REMOTE_LOGOUT_UNCONFIRMED");
    }

    current = null;

    // Existing shared UI must independently recover
    // and compare the new server-authoritative session.

    return {
      success:true,
      status:"OWNER_LOGGED_IN",
      role:"OWNER",
      previousSessionRevoked:true,
      ownerId:data.ownerId,
      businessId:data.businessId,
      branchId:data.branchId,
      binding:data.binding,
      expiresAt:data.expiresAt
    };

  } catch {

    return failure(
      operation === "verify"
        ? "REMOTE_LOGOUT_UNCONFIRMED"
        : "REMOTE_LOGOUT_UNAVAILABLE"
    );

  } finally {

    window.clearTimeout(timer);
    busy = false;
  }
}

export function getWebsiteRemoteBridge(
  verifySession: () => Promise<unknown>
) {

  if (!browserAllowed()) return null;

  return {
    sendRemoteLogoutOtp: () => call("send"),

    verifyRemoteLogoutOtp:
      (code:string) => call("verify",code),

    cancelRemoteLogout: () => call("cancel"),

    verifySession
  };
}