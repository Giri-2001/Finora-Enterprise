import {
  clearBrowserRecoveryFlow,
  setBrowserRecoveryFlow
} from "./paisaruleBrowserRemoteLogout.R198V26M";

// PAISARULE_R88H14R19B
export type OwnerCloudSession = Readonly<{
  success: true;
  status: "OWNER_LOGGED_IN";
  role: "OWNER";
  ownerId: string;
  businessId: string;
  branchId: string;
  binding: string;
  expiresAt: string;
  ownerName?: string;
  businessName?: string;
  loginAt?: string;
}>;

import {
  readOwnerAccessRestriction,
  type OwnerAccessRestriction
} from "./paisaruleOwnerAccessNotice.T2";

type FailureStatus =
  | "ALREADY_LOGGED_IN"
  | "INVALID_CREDENTIALS"
  | "RATE_LIMITED"
  | "OWNER_AUTH_UNAVAILABLE";

export type OwnerCloudLoginResult =
  | OwnerCloudSession
  | (OwnerAccessRestriction & Readonly<{
      recoveryAvailable?: never;
      maskedEmail?: never;
      recoveryExpiresAt?: never;
    }>)
  | Readonly<{
      success: false;
      status: FailureStatus;
      recoveryAvailable?: boolean;
      maskedEmail?: string;
      recoveryExpiresAt?: string;
    }>;

export type OwnerRecoveryResult =
  | {
      kind: "ACTIVE";
      session: OwnerCloudSession;
    }
  | {
      kind: "NONE";
    }
  | {
      kind: "UNAVAILABLE";
    };

const ORIGIN = "https://paisarule.com";

function failure(
  status: FailureStatus
): OwnerCloudLoginResult {

  return Object.freeze({
    success:false,
    status
  });
}

function uuid(value: unknown): value is string {

  return typeof value==="string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
}

function validDate(value: unknown): value is string {

  if(typeof value!=="string")return false;

  const date=new Date(value);

  return Number.isFinite(date.getTime()) &&
    date.toISOString()===value;
}

type OwnerDisplayIdentity = Readonly<{
  ownerName?: string;
  businessName?: string;
  loginAt?: string;
}>;

function validDisplayName(
  value: unknown
): value is string {

  return (
    typeof value==="string" &&
    value.length>0 &&
    value.length<=256 &&
    value===value.trim() &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

function normalizeDisplayIdentity(
  value: Record<string,unknown>
): OwnerDisplayIdentity | null {

  const keys=[
    "ownerName",
    "businessName",
    "loginAt"
  ];

  const present=keys.filter(
    key=>Object.prototype.hasOwnProperty.call(
      value,key
    )
  );

  if(present.length===0){

    return {};
  }

  if(
    present.length!==keys.length ||
    !validDisplayName(value.ownerName) ||
    !validDisplayName(value.businessName) ||
    !validDate(value.loginAt) ||
    !validDate(value.databaseNow) ||
    Date.parse(value.loginAt)>
      Date.parse(value.databaseNow)
  ){

    return null;
  }

  return Object.freeze({
    ownerName:value.ownerName,
    businessName:value.businessName,
    loginAt:value.loginAt
  });
}

function normalizeSession(
  data: unknown,
  expected: string
): OwnerCloudSession | null {

  if(!data || typeof data!=="object")return null;

  const value=data as Record<string,unknown>;

  if(
    value.success!==true ||
    value.status!==expected ||
    value.role!=="OWNER" ||
    !uuid(value.ownerId) || !uuid(value.businessId) ||
    !uuid(value.branchId) ||
    typeof value.binding!=="string" ||
    !/^[a-f0-9]{64}$/.test(value.binding) ||
    !validDate(value.expiresAt) ||
    "sessionToken" in value
  ){
    return null;
  }

  const identity=normalizeDisplayIdentity(value);

  if(identity===null){

    return null;
  }

  return Object.freeze({
    ...identity,
    success:true,
    status:"OWNER_LOGGED_IN",
    role:"OWNER",
    ownerId:value.ownerId,
    businessId:value.businessId,
    branchId:value.branchId,
    binding:value.binding,
    expiresAt:value.expiresAt
  });
}

export async function recoverCloudOwner(
  signal?: AbortSignal
): Promise<OwnerRecoveryResult> {

  if(window.location.origin!==ORIGIN){

    return {kind:"UNAVAILABLE"};
  }

  try{

    const response=await fetch(
      "/owner/auth/session",
      {
        method:"GET",
        headers:{
          Accept:"application/json",
          "X-Paisarule-Browser-Session":"1",
          "X-Paisarule-Session-Status-Only":"1"
        },
        credentials:"same-origin",
        cache:"no-store",
        redirect:"error",
        referrerPolicy:"no-referrer",
        signal
      }
    );

    const data=await response.json();

    if(
      response.status===200 &&
      data?.success===true &&
      data?.authenticated===false &&
      data?.status==="NOT_AUTHENTICATED"
    ){
      return {kind:"NONE"};
    }

    if(
      response.status===401 &&
      data?.success===false &&
      ["SESSION_REQUIRED","SESSION_INVALID"]
        .includes(data.error)
    ){

      return {kind:"NONE"};
    }

    if(
      response.status!==200 ||
      !validDate(data?.databaseNow) ||
      !validDate(data?.expiresAt) ||
      Date.parse(data.expiresAt)<=Date.parse(data.databaseNow)
    ){

      return {kind:"UNAVAILABLE"};
    }

    const session=normalizeSession(
      data,
      "OWNER_SESSION_VALID"
    );

    if (!session) {
      return {kind:"UNAVAILABLE"};
    }

    // PAISARULE_R37N_WEBSITE_RESUME_RENEWAL
    // Status-only recovery must precede activity renewal.

    try {

      const renewedResponse = await fetch(
        "/owner/auth/session/touch",
        {
          method:"POST",
          headers:{
            Accept:"application/json",
            "Content-Type":"application/json",
            "X-Paisarule-Browser-Session":"1",
            "X-Paisarule-Session-Binding":session.binding
          },
          credentials:"same-origin",
          cache:"no-store",
          redirect:"error",
          referrerPolicy:"no-referrer",
          body:"{}",
          signal
        }
      );

      const renewedData = await renewedResponse.json();

      if (
        renewedResponse.status === 401 &&
        renewedData?.success === false &&
        [
          "SESSION_REQUIRED",
          "SESSION_INVALID",
          "OWNER_SESSION_INVALID",
          "SESSION_EXPIRED"
        ].includes(
          renewedData.error ?? renewedData.status
        )
      ) {
        return {kind:"NONE"};
      }

      if (renewedResponse.status >= 500) {

        // Preserve the verified original expiry.
        // Never fabricate a renewal.

        return {kind:"ACTIVE",session};
      }

      if (
        renewedResponse.status !== 200 ||
        renewedData?.success !== true ||
        renewedData.status !== "OWNER_SESSION_RENEWED"
      ) {
        return {kind:"UNAVAILABLE"};
      }

      const sameIdentity = [
        "ownerId",
        "businessId",
        "branchId",
        "username",
        "loginAt",
        "binding"
      ].every(key =>
        typeof data[key] === "string" &&
        data[key] === renewedData[key]
      );

      if (
        !sameIdentity ||
        !validDate(renewedData.databaseNow) ||
        !validDate(renewedData.expiresAt) ||
        Date.parse(renewedData.expiresAt) <=
          Date.parse(renewedData.databaseNow) ||
        Date.parse(renewedData.expiresAt) <
          Date.parse(data.expiresAt)
      ) {
        return {kind:"UNAVAILABLE"};
      }

      const renewed = normalizeSession(
        {
          ...renewedData,
          status:"OWNER_SESSION_VALID"
        },
        "OWNER_SESSION_VALID"
      );

      return renewed
        ? {kind:"ACTIVE",session:renewed}
        : {kind:"UNAVAILABLE"};

    } catch {

      if (signal?.aborted) {
        return {kind:"UNAVAILABLE"};
      }

      return {kind:"ACTIVE",session};
    }

  }catch{

    return {kind:"UNAVAILABLE"};
  }
}

export async function loginCloudOwner(
  identity:string,
  password:string
):Promise<OwnerCloudLoginResult>{

  if(window.location.origin!==ORIGIN){

    return failure("OWNER_AUTH_UNAVAILABLE");
  }

  clearBrowserRecoveryFlow();

  const username=identity.trim().toLowerCase();

  if(
    !/^[a-z0-9._]{3,64}$/.test(username) ||
    password.length<12 ||
    password.length>128 ||
    new TextEncoder().encode(password).length>256 ||
    /[\u0000-\u001f\u007f]/.test(password)
  ){

    return failure("INVALID_CREDENTIALS");
  }

  const controller=new AbortController();

  const timer=window.setTimeout(
    ()=>controller.abort(),
    30000
  );

  try{

    const response=await fetch(
      "/owner/auth/login",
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
        body:JSON.stringify({
          username,
          password
        })
      }
    );

    const data=await response.json();

    if(response.status===403){

      const restriction =
        readOwnerAccessRestriction(data);

      if(restriction) {
        return restriction;
      }
    }

    if(response.status===429){

      return failure("RATE_LIMITED");
    }

    if(
      response.status===409 &&
      data?.status==="ALREADY_LOGGED_IN"
    ){

      /* PAISARULE_R198V26F_BROWSER_RECOVERY */

      if (
        data?.success === false &&
        data.recoveryAvailable === true &&
        typeof data.maskedEmail === "string" &&
        /^[a-z0-9._%+-]*xxx[a-z0-9._%+-]*@gmail\.com$/i
          .test(data.maskedEmail) &&
        validDate(data.recoveryExpiresAt) &&
        Date.parse(data.recoveryExpiresAt) > Date.now() &&
        Date.parse(data.recoveryExpiresAt) <= Date.now() + 660000 &&
        !("recoveryToken" in data) &&
        !("intentId" in data) &&
        !("sessionToken" in data) &&
        !("challengeId" in data) &&
        setBrowserRecoveryFlow(
          data.flowBinding,
          data.recoveryExpiresAt
        )
      ) {
        return Object.freeze({
          success: false as const,
          status: "ALREADY_LOGGED_IN" as const,
          recoveryAvailable: true as const,
          maskedEmail: data.maskedEmail,
          recoveryExpiresAt: data.recoveryExpiresAt
        });
      }

      return failure("ALREADY_LOGGED_IN");
    }

    if(
      response.status===400 ||
      response.status===401
    ){

      return failure("INVALID_CREDENTIALS");
    }

    if(
      response.status!==200 ||
      data?.username!==username
    ){

      return failure("OWNER_AUTH_UNAVAILABLE");
    }

    const session=normalizeSession(
      data,
      "OWNER_LOGGED_IN"
    );

    if(!session){

      return failure("OWNER_AUTH_UNAVAILABLE");
    }

    const recovered=await recoverCloudOwner(
      controller.signal
    );

    if(
      recovered.kind!=="ACTIVE" ||
      recovered.session.ownerId!==session.ownerId ||
      recovered.session.businessId!==session.businessId ||
      recovered.session.branchId!==session.branchId ||
      recovered.session.binding!==session.binding
    ){

      return failure("OWNER_AUTH_UNAVAILABLE");
    }

    return recovered.session;

  }catch{

    return failure("OWNER_AUTH_UNAVAILABLE");

  }finally{

    window.clearTimeout(timer);
  }
}