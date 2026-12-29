export type OtpIssueResult =
    | {
        status:"DELIVERY_ACCEPTED";
        challengeId:string;
        expiresAt:number;
      }
    | {
        status:"RESEND_COOLDOWN"|"RATE_LIMITED";
        retryAfterMs:number;
      }
    | {
        status:
            "ALREADY_VERIFIED" |
            "CUSTOMER_EMAIL_MISSING" |
            "CONSENT_CONFIRMATION_REQUIRED" |
            "DELIVERY_INACTIVE" |
            "STALE_CHALLENGE";
      };

export type OtpVerifyResult =
    | {
        status:"VERIFIED";
        customerId:string;
        enabled:false;
      }
    | {
        status:
            "OTP_NOT_FOUND" |
            "OTP_NOT_ACTIVE" |
            "OTP_EXPIRED" |
            "OTP_INCORRECT" |
            "RATE_LIMITED" |
            "EMAIL_CHANGED" |
            "STALE_CHALLENGE" |
            "CUSTOMER_EMAIL_MISSING";
      };

export interface CustomerConsentOtpApi {
    issueConsentOtp(
        customerId:string,
        consentConfirmed:boolean,
        signal?:AbortSignal
    ):Promise<OtpIssueResult>;

    verifyConsentOtp(
        customerId:string,
        challengeId:string,
        code:string,
        signal?:AbortSignal
    ):Promise<OtpVerifyResult>;
}

function record(value:unknown):Record<string,unknown> {
    if (
        !value ||
        typeof value!=="object" ||
        Array.isArray(value)
    ) throw Error("CUSTOMER_OTP_RESPONSE_INVALID");

    return value as Record<string,unknown>;
}

function exact(
    data:Record<string,unknown>,
    keys:string[]
) {
    if (
        Object.keys(data).length!==keys.length ||
        !keys.every(key=>Object.hasOwn(data,key))
    ) throw Error("CUSTOMER_OTP_RESPONSE_INVALID");
}

export function parseOtpIssue(
    value:unknown
):OtpIssueResult {

    const data=record(value);

    if(data.status==="DELIVERY_ACCEPTED") {
        exact(data,["status","challengeId","expiresAt"]);

        if (
            typeof data.challengeId!=="string" ||
            !/^[a-f0-9]{32}$/.test(data.challengeId) ||
            typeof data.expiresAt!=="number" ||
            !Number.isSafeInteger(data.expiresAt) ||
            data.expiresAt<=0
        ) throw Error("CUSTOMER_OTP_RESPONSE_INVALID");

        return {
            status:data.status,
            challengeId:data.challengeId,
            expiresAt:data.expiresAt
        };
    }

    if (
        data.status==="RESEND_COOLDOWN" ||
        data.status==="RATE_LIMITED"
    ) {
        exact(data,["status","retryAfterMs"]);

        if (
            typeof data.retryAfterMs!=="number" ||
            !Number.isSafeInteger(data.retryAfterMs) ||
            data.retryAfterMs<1 ||
            data.retryAfterMs>3600000
        ) throw Error("CUSTOMER_OTP_RESPONSE_INVALID");

        return {
            status:data.status,
            retryAfterMs:data.retryAfterMs
        };
    }

    exact(data,["status"]);

    if (
        data.status==="ALREADY_VERIFIED" ||
        data.status==="CUSTOMER_EMAIL_MISSING" ||
        data.status==="CONSENT_CONFIRMATION_REQUIRED" ||
        data.status==="DELIVERY_INACTIVE" ||
        data.status==="STALE_CHALLENGE"
    ) return {status:data.status};

    throw Error("CUSTOMER_OTP_RESPONSE_INVALID");
}

export function parseOtpVerify(
    value:unknown,
    customerId:string
):OtpVerifyResult {

    const data=record(value);

    if(data.status==="VERIFIED") {
        exact(data,["status","customerId","enabled"]);

        if (
            data.customerId!==customerId ||
            data.enabled!==false
        ) throw Error("CUSTOMER_OTP_RESPONSE_INVALID");

        return {
            status:"VERIFIED",
            customerId,
            enabled:false
        };
    }

    exact(data,["status"]);

    if (
        data.status==="OTP_NOT_FOUND" ||
        data.status==="OTP_NOT_ACTIVE" ||
        data.status==="OTP_EXPIRED" ||
        data.status==="OTP_INCORRECT" ||
        data.status==="RATE_LIMITED" ||
        data.status==="EMAIL_CHANGED" ||
        data.status==="STALE_CHALLENGE" ||
        data.status==="CUSTOMER_EMAIL_MISSING"
    ) return {status:data.status};

    throw Error("CUSTOMER_OTP_RESPONSE_INVALID");
}

export function remainingSeconds(
    expiresAt:number,
    now:number
):number {
    return Math.max(
        0,
        Math.ceil((expiresAt-now)/1000)
    );
}

export function clockLabel(seconds:number):string {
    const value=Math.max(0,Math.floor(seconds));

    return (
        String(Math.floor(value/60)).padStart(2,"0")+
        ":"+
        String(value%60).padStart(2,"0")
    );
}