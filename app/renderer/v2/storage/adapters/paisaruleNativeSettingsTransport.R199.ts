import {
  readVerifiedCloudOwnerSession,
} from "./paisaruleCloudCustomerTransport.D521";

import type {
  SettingsSection,
  VerifiedSettingsScope,
} from "./paisaruleCloudSettingsTransport.D521";

// PAISARULE R199S48
type NativeSettingsSection =
  SettingsSection | "GOLD_STORAGE" | "GOLD_CUSTODY";

type NativeSettingsBridge = Readonly<{
  read(section: NativeSettingsSection, expectedBinding: string): Promise<unknown>;
  save(
    section: NativeSettingsSection,
    payload: Record<string,unknown>,
    expectedBinding: string
  ): Promise<unknown>;
}>;

type NativeReceptionBridge = Readonly<{
  validate(): Promise<unknown>;
}>;

type NativeWindow = Window & {
  paisaruleNativeSettings?: NativeSettingsBridge;
  paisaruleNativeReception?: NativeReceptionBridge;
};

const WEBSITE = "https://paisarule.com";

function currentWindow(): NativeWindow | null {
  return typeof window === "undefined"
    ? null
    : window as NativeWindow;
}

export function isNativeSettingsPlatform(): boolean {

  const current = currentWindow();

  if (
    !current ||
    current.top !== current ||
    current.location.origin === WEBSITE
  ) {
    return false;
  }

  const windows =
    current.location.protocol === "paisarule-app:" &&
    current.location.hostname === "app";

  const android =
    current.location.origin === "https://localhost";

  return windows || android;
}

export function isCloudSettingsPlatform(): boolean {

  const current = currentWindow();

  return current !== null &&
    (
      current.location.origin === WEBSITE ||
      isNativeSettingsPlatform()
    );
}

function nativeWindow(): NativeWindow {

  const current = currentWindow();

  if (
    !current ||
    !isNativeSettingsPlatform()
  ) {
    throw Error("NATIVE_SETTINGS_PLATFORM_REQUIRED");
  }

  return current;
}

function object(value: unknown): Record<string,unknown> {

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw Error("INVALID_NATIVE_SETTINGS_RESPONSE");
  }

  return value as Record<string,unknown>;
}

export async function readVerifiedSettingsOwnerSession(
  expected: VerifiedSettingsScope
): Promise<Record<string,unknown>> {

  if (
    currentWindow()?.location.origin === WEBSITE
  ) {
    return readVerifiedCloudOwnerSession(expected);
  }

  const current = nativeWindow();
  const reception = current.paisaruleNativeReception;

  if (
    !reception ||
    typeof reception.validate !== "function"
  ) {
    throw Error("NATIVE_SETTINGS_SESSION_UNAVAILABLE");
  }

  // PAISARULE_R199S78_NATIVE_SESSION_RETRY
  // Retry only explicit transient bridge unavailability.
  // Never retry an invalid or mismatched authenticated scope.
  const retryDelays = [150, 300, 600, 1000] as const;

  let session = object(
    await reception.validate()
  );

  for (const delay of retryDelays) {
    const transient =
      session.success === false &&
      session.httpStatus === 503 &&
      session.status === "SESSION_UNAVAILABLE";

    if (!transient) {
      break;
    }

    await new Promise<void>(
      resolve => setTimeout(resolve, delay)
    );

    if (
      nativeWindow() !== current ||
      current.paisaruleNativeReception !== reception
    ) {
      throw Error("STALE_SETTINGS_CONTEXT");
    }

    session = object(
      await reception.validate()
    );
  }

  if (
    session.success === false &&
    session.httpStatus === 503 &&
    session.status === "SESSION_UNAVAILABLE"
  ) {
    throw Error("NATIVE_SETTINGS_SESSION_UNAVAILABLE");
  }

  if (
    session.success === false &&
    session.httpStatus === 401 &&
    session.status === "SESSION_INVALID"
  ) {
    throw Error("CLOUD_SESSION_INVALID");
  }

  if (
    session.success !== true ||
    session.httpStatus !== 200 ||
    session.role !== "OWNER" ||
    session.status !== "OWNER_SESSION_VALID" ||
    session.ownerId !== expected.ownerId ||
    session.businessId !== expected.businessId ||
    session.branchId !== expected.branchId ||
    session.binding !== expected.binding ||
    !/^[a-f0-9]{64}$/i.test(expected.binding)
  ) {
    throw Error("CLOUD_SESSION_SCOPE_CHANGED");
  }

  if (
    typeof session.databaseNow !== "string" ||
    typeof session.expiresAt !== "string" ||
    !Number.isFinite(Date.parse(session.databaseNow)) ||
    !Number.isFinite(Date.parse(session.expiresAt)) ||
    Date.parse(session.expiresAt) <=
      Date.parse(session.databaseNow)
  ) {
    throw Error("CLOUD_SESSION_INVALID");
  }

  return session;
}

export async function requestNativeSettings(
  section: NativeSettingsSection,
  method: "GET" | "PUT",
  payload: Record<string,unknown> | undefined,
  expectedBinding: string
): Promise<Response> {

  if (
    typeof expectedBinding !== "string" ||
    !/^[a-f0-9]{64}$/.test(expectedBinding)
  ) {
    throw Error("INVALID_SESSION_BINDING");
  }

  const current = nativeWindow();

  const bridge = current.paisaruleNativeSettings;

  if (
    !bridge ||
    typeof bridge.read !== "function" ||
    typeof bridge.save !== "function"
  ) {
    throw Error("NATIVE_SETTINGS_BRIDGE_UNAVAILABLE");
  }

  if (
    ![
      "BUSINESS","BRANCH","OWNER","NUMBERING",
      "GOLD_STORAGE","GOLD_CUSTODY"
    ].includes(section)
  ) {
    throw Error("INVALID_SETTINGS_SECTION");
  }

  if (
    method !== "GET" &&
    method !== "PUT"
  ) {
    throw Error("INVALID_SETTINGS_METHOD");
  }

  if (
    (section === "GOLD_CUSTODY" && method !== "GET") ||
    (method === "GET" && payload !== undefined)
  ) {
    throw Error("INVALID_SETTINGS_METHOD");
  }

  const raw = method === "GET"
    ? await bridge.read(section,expectedBinding)
    : await bridge.save(
        section,object(payload),expectedBinding
      );

  let result = object(raw);

  if (
    result.success === false &&
    typeof result.status === "string" &&
    /^[A-Z0-9_]{1,100}$/.test(result.status)
  ) {

    const status = result.status;

    result = {
      httpStatus:
        status === "REQUEST_IN_PROGRESS" ? 409 :
        status === "IPC_INVALID_ARGUMENTS" ? 400 :
        status === "IPC_SENDER_DENIED" ? 403 :
        status === "SESSION_REQUIRED" ? 401 : 503,
      body:{
        success:false,
        errorCode:status
      }
    };
  }

  const status = result.httpStatus;

  if (
    typeof status !== "number" ||
    !Number.isInteger(status) ||
    status < 200 ||
    status > 599 ||
    [204,205,304].includes(status)
  ) {
    throw Error("INVALID_NATIVE_SETTINGS_STATUS");
  }

  const body = object(result.body);

  return new Response(
    JSON.stringify(body),
    {
      status,
      headers:{
        "Content-Type":"application/json",
        "Cache-Control":"no-store"
      }
    }
  );
}