import {
  recoveryConflict
} from "../paisarule-api/remote-logout/remoteLogoutClientContract.R122.mjs";

// PAISARULE_R198V26I_BROWSER_RECOVERY_COOKIE

export const RECOVERY_COOKIE =
  "__Host-paisarule_recovery";

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const TOKEN = /^[a-f0-9]{64}$/;

const MASK =
  /^[a-z0-9._%+-]*xxx[a-z0-9._%+-]*@gmail\.com$/i;

const MAX_AGE_MS = 660000;

function validDate(value) {
  if (typeof value !== "string") return false;

  const parsed = new Date(value);

  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString() === value
  );
}

function validExpiry(value, now) {
  if (!validDate(value)) return false;

  const remaining = Date.parse(value) - now;

  return remaining > 0 &&
    remaining <= MAX_AGE_MS;
}

function cookieHeader(value, maxAge) {
  return (
    RECOVERY_COOKIE + "=" + value +
    "; Path=/" +
    "; Max-Age=" + maxAge +
    "; Secure" +
    "; HttpOnly" +
    "; SameSite=Strict"
  );
}

export function clearRecoveryCookie() {
  return cookieHeader("", 0);
}

export function projectBrowserRecovery(
  input,
  now = Date.now()
) {
  if (!Number.isFinite(now)) return null;

  const checked = recoveryConflict(input);

  if (
    checked?.recoveryAvailable !== true ||
    typeof checked.intentId !== "string" ||
    !UUID.test(checked.intentId) ||
    typeof checked.recoveryToken !== "string" ||
    !TOKEN.test(checked.recoveryToken) ||
    typeof checked.maskedEmail !== "string" ||
    checked.maskedEmail.length > 128 ||
    !MASK.test(checked.maskedEmail) ||
    !validExpiry(checked.recoveryExpiresAt, now)
  ) {
    return null;
  }

  const expires = Date.parse(
    checked.recoveryExpiresAt
  );

  const age = Math.floor((expires-now)/1000);

  if (age < 1 || age > 660) return null;

  const privateValue = [
    checked.intentId,
    checked.recoveryToken,
    String(expires)
  ].join(".");

  return Object.freeze({
    setCookie:cookieHeader(privateValue,age),

    publicData:Object.freeze({
      success:false,
      status:"ALREADY_LOGGED_IN",
      recoveryAvailable:true,
      maskedEmail:checked.maskedEmail,
      recoveryExpiresAt:
        checked.recoveryExpiresAt
    })
  });
}

// Untrusted credential carrier.
// Only the Backend can authorize session replacement.

export function readRecoveryCookie(
  request,
  now = Date.now()
) {
  if (!Number.isFinite(now)) {
    return {kind:"INVALID"};
  }

  const raw=request.headers.get("cookie")||"";

  if (raw.length>16384) {
    return {kind:"INVALID"};
  }

  const prefix=RECOVERY_COOKIE+"=";

  const values=raw.split(";")
    .map(value=>value.trim())
    .filter(value=>value.startsWith(prefix))
    .map(value=>value.slice(prefix.length));

  if(values.length===0){
    return {kind:"MISSING"};
  }

  if(values.length!==1){
    return {kind:"INVALID"};
  }

  const parts=values[0].split(".");

  if(
    parts.length!==3 ||
    !UUID.test(parts[0]) ||
    !TOKEN.test(parts[1]) ||
    !/^[0-9]{13}$/.test(parts[2])
  ){
    return {kind:"INVALID"};
  }

  const expires=Number(parts[2]);

  if(
    !Number.isSafeInteger(expires) ||
    expires<=now ||
    expires>now+MAX_AGE_MS
  ){
    return {kind:"INVALID"};
  }

  return Object.freeze({
    kind:"VALID",
    intentId:parts[0],
    recoveryToken:parts[1],
    recoveryExpiresAt:
      new Date(expires).toISOString()
  });
}