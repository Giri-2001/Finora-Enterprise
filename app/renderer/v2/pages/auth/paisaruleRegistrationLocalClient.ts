/*
 * PAISARULE registration client.
 * Same-origin cloud and loopback client; server release gate remains authoritative.
 * Never persist bearer tokens or OTP codes.
 */

export type RegistrationProfile = {
  businessName: string;
  branchArea: string;
  ownerName: string;
  whatsapp: string;
  username: string;
};

export type RegistrationSession = {
  registrationIntentId: string;
  bearerToken: string;
  email: string;
  expiresAt: number;
  challengeId?: string;
};

type ApiResult = Record<string, unknown>;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const TOKEN = /^[a-f0-9]{64}$/;

function validateBase(base: string): string {
  const url = new URL(base);

  const cloudAllowed =
    typeof window !== "undefined" &&
    window.location.origin === "https://paisarule.com" &&
    url.origin === window.location.origin;

  const localAllowed =
    typeof window !== "undefined" &&
    window.location.protocol === "http:" &&
    /^(localhost|127\.0\.0\.1)$/i.test(
      window.location.hostname
    ) &&
    url.origin === "http://127.0.0.1:55439";

  if (
    !(cloudAllowed || localAllowed) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("REGISTRATION_API_ORIGIN_DENIED");
  }

  return url.origin;
}

async function post(
  base: string,
  path: string,
  body: Record<string, unknown>,
  bearer?: string
): Promise<{ code: number; data: ApiResult }> {
  const origin = validateBase(base);

  const publicRoutes = [
    "/registration/intents",
    "/registration/otp/send",
    "/registration/otp/verify",
    "/registration/applications/submit"
  ];

  const localAutomaticAllowed =
    origin === "http://127.0.0.1:55439" &&
    path === "/registration/automatic/submit";

  if (!publicRoutes.includes(path) && !localAutomaticAllowed) {
    throw new Error("REGISTRATION_ROUTE_DENIED");
  }

  if (bearer !== undefined && !TOKEN.test(bearer)) {
    throw new Error("INVALID_REGISTRATION_CREDENTIAL");
  }

  const response = await fetch(origin + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(bearer ? { Authorization: "Bearer " + bearer } : {})
    },
    body: JSON.stringify(body),
    cache: "no-store",
    credentials: "omit",
    redirect: "error"
  });

  const data: unknown = await response.json();

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("INVALID_REGISTRATION_RESPONSE");
  }

  return {
    code: response.status,
    data: data as ApiResult
  };
}

function requireSession(session: RegistrationSession): void {
  if (
    !UUID.test(session.registrationIntentId) ||
    !TOKEN.test(session.bearerToken) ||
    !/^[a-z0-9._%+-]+@gmail\.com$/.test(session.email) ||
    Date.now() >= session.expiresAt
  ) {
    throw new Error("REGISTRATION_SESSION_EXPIRED");
  }
}

function apiError(data: ApiResult, fallback: string): Error {
  const value = typeof data.error === "string"
    ? data.error
    : typeof data.status === "string"
      ? data.status
      : fallback;

  return new Error(value);
}

export async function createRegistrationIntent(
  base: string,
  emailInput: string
): Promise<RegistrationSession> {
  const email = emailInput.trim().toLowerCase();

  const { code, data } = await post(
    base,
    "/registration/intents",
    { email }
  );

  if (
    code !== 201 ||
    data.success !== true ||
    data.status !== "CREATED" ||
    typeof data.registrationIntentId !== "string" ||
    !UUID.test(data.registrationIntentId) ||
    typeof data.bearerToken !== "string" ||
    !TOKEN.test(data.bearerToken) ||
    data.email !== email ||
    data.expiresInSeconds !== 900
  ) {
    throw apiError(data, "REGISTRATION_INTENT_FAILED");
  }

  return {
    registrationIntentId: data.registrationIntentId,
    bearerToken: data.bearerToken,
    email,
    expiresAt: Date.now() + 900000
  };
}

export async function sendRegistrationOtp(
  base: string,
  session: RegistrationSession
): Promise<RegistrationSession> {
  requireSession(session);

  const { code, data } = await post(
    base,
    "/registration/otp/send",
    {
      registrationIntentId: session.registrationIntentId,
      email: session.email
    },
    session.bearerToken
  );

  if (
    code !== 200 ||
    data.success !== true ||
    data.status !== "OTP_SENT" ||
    typeof data.challengeId !== "string" ||
    !UUID.test(data.challengeId)
  ) {
    throw apiError(data, "OTP_SEND_FAILED");
  }

  return {
    ...session,
    challengeId: data.challengeId
  };
}

export async function verifyRegistrationOtp(
  base: string,
  session: RegistrationSession,
  otpCode: string
): Promise<void> {
  requireSession(session);

  if (!session.challengeId || !UUID.test(session.challengeId)) {
    throw new Error("OTP_CHALLENGE_MISSING");
  }

  if (!/^[0-9]{6}$/.test(otpCode)) {
    throw new Error("INVALID_OTP_CODE");
  }

  const { code, data } = await post(
    base,
    "/registration/otp/verify",
    {
      registrationIntentId: session.registrationIntentId,
      email: session.email,
      challengeId: session.challengeId,
      otpCode
    },
    session.bearerToken
  );

  if (
    code !== 200 ||
    data.success !== true ||
    data.status !== "OTP_VERIFIED"
  ) {
    throw apiError(data, "OTP_VERIFICATION_FAILED");
  }
}

/*
 * PAISARULE_D518_R186_AUTOMATIC_SUBMIT
 *
 * Separate from legacy PENDING registration.
 * This function does not store credentials.
 * Caller must supply a verified registration session.
 * Production routing remains server-disabled.
 */
export async function submitAutomaticRegistration(
  base: string,
  session: RegistrationSession,
  profile: RegistrationProfile,
  password: string,
  confirmPassword: string
): Promise<ApiResult> {
  requireSession(session);

  if (!session.challengeId || !UUID.test(session.challengeId)) {
    throw new Error("OTP_VERIFICATION_REQUIRED");
  }

  if (
    typeof session.bearerToken !== "string" ||
    !/^[a-f0-9]{64}$/.test(session.bearerToken)
  ) {
    throw new Error("REGISTRATION_AUTH_REQUIRED");
  }

  if (password !== confirmPassword) {
    throw new Error("PASSWORD_CONFIRMATION_MISMATCH");
  }

  const { code, data } = await post(
    base,
    "/registration/automatic/submit",
    {
      registrationIntentId: session.registrationIntentId,
      email: session.email,
      challengeId: session.challengeId,
      bearerToken: session.bearerToken,
      profile,
      password,
      confirmPassword
    },
    session.bearerToken
  );

  if (
    code !== 201 ||
    data.success !== true ||
    data.status !== "SELF_REGISTERED" ||
    data.accessStatus !== "LOCKED" ||
    data.registrationIntentId !== session.registrationIntentId
  ) {
    throw apiError(data, "AUTOMATIC_REGISTRATION_NOT_CONFIRMED");
  }

  return data;
}
export async function submitRegistration(
  base: string,
  session: RegistrationSession,
  profile: RegistrationProfile
): Promise<ApiResult> {
  requireSession(session);

  if (!session.challengeId || !UUID.test(session.challengeId)) {
    throw new Error("OTP_VERIFICATION_REQUIRED");
  }

  const { code, data } = await post(
    base,
    "/registration/applications/submit",
    {
      registrationIntentId: session.registrationIntentId,
      email: session.email,
      challengeId: session.challengeId,
      bearerToken: session.bearerToken,
      profile
    }
  );

  if (
    code !== 201 ||
    data.success !== true ||
    data.status !== "PENDING" ||
    data.registrationIntentId !== session.registrationIntentId ||
    typeof data.businessId !== "string" ||
    !UUID.test(data.businessId) ||
    typeof data.branchId !== "string" ||
    !UUID.test(data.branchId) ||
    data.businessId.toLowerCase() === data.branchId.toLowerCase()
  ) {
    throw apiError(data, "REGISTRATION_SUBMIT_FAILED");
  }

  return data;
}