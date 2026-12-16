const UUID =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const TOKEN=/^[a-f0-9]{64}$/;

const MASK=
    /^(?:[a-z0-9][a-z0-9._+-]{2}xxx[a-z0-9._+-]{3}|[a-z0-9]xxx[a-z0-9._+-]|xxx)@gmail\.com$/;

function valid(value,pattern){

    return typeof value==="string" &&
        pattern.test(value);
}

function safeText(value,fallback=null){

    if(
        typeof value!=="string" ||
        !value.trim() ||
        value.length>128 ||
        /[\u0000-\u001f\u007f<>\u202a-\u202e\u2066-\u2069]/.test(value)
    ){
        return fallback;
    }

    return value.trim();
}

function safeTime(value){

    if(
        typeof value!=="string" ||
        !Number.isFinite(Date.parse(value))
    ){
        return null;
    }

    return new Date(value).toISOString();
}

export function recoveryConflict(data){

    const fallback={
        success:false,
        status:"ALREADY_LOGGED_IN",
        recoveryAvailable:false
    };

    if(
        data?.success!==false ||
        data.status!=="ALREADY_LOGGED_IN" ||
        data.recoveryAvailable!==true ||
        !valid(data.intentId,UUID) ||
        !valid(data.recoveryToken,TOKEN) ||
        !valid(data.maskedEmail,MASK) ||
        !safeTime(data.recoveryExpiresAt)
    ){
        return fallback;
    }

    const device=data.device || {};

    const location=device.location || {};

    const platform=[
        "WEBSITE",
        "WINDOWS_EXE",
        "ANDROID_APK"
    ].includes(device.platform)
        ?device.platform
        :"UNKNOWN";

    return {

        success:false,

        status:"ALREADY_LOGGED_IN",

        recoveryAvailable:true,

        intentId:data.intentId,

        recoveryToken:data.recoveryToken,

        maskedEmail:data.maskedEmail,

        recoveryExpiresAt:
            safeTime(data.recoveryExpiresAt),

        device:{

            deviceName:
                safeText(
                    device.deviceName,
                    "Unknown Device"
                ),

            platform,

            operatingSystem:
                safeText(device.operatingSystem),

            client:
                safeText(device.client),

            loginAt:
                safeTime(device.loginAt),

            lastActivityAt:
                safeTime(device.lastActivityAt),

            expiresAt:
                safeTime(device.expiresAt),

            location:
                location.approximate===true
                ?{
                    city:safeText(location.city),
                    region:safeText(location.region),
                    countryCode:
                        valid(
                            location.countryCode,
                            /^[A-Z]{2}$/
                        ) &&
                        !["XX","ZZ","T1"].includes(
                            location.countryCode
                        )
                        ?location.countryCode
                        :null,
                    approximate:true
                }
                :null
        }
    };
}

export function validateRecoveryRequest(
    operation,data
){

    if(
        !data ||
        typeof data!=="object" ||
        Array.isArray(data)
    ){
        return null;
    }

    const keys=Object.keys(data)
        .sort()
        .join(",");

    if(
        !valid(data.intentId,UUID) ||
        !valid(data.recoveryToken,TOKEN)
    ){
        return null;
    }

    if(operation==="SEND"){

        if(keys!=="intentId,recoveryToken"){
            return null;
        }

        return {
            intentId:data.intentId,
            recoveryToken:data.recoveryToken
        };
    }

    if(operation==="VERIFY"){

        if(
            keys!==
            "challengeId,code,intentId,recoveryToken" ||

            !valid(data.challengeId,UUID) ||

            !valid(data.code,/^[0-9]{6}$/)
        ){
            return null;
        }

        return {
            intentId:data.intentId,
            recoveryToken:data.recoveryToken,
            challengeId:data.challengeId,
            code:data.code
        };
    }

    return null;
}

// Privileged gateway/vault use only.
// Never send this complete object to renderer.

export function validateReplacement(data){

    if(
        data?.success!==true ||
        data.status!=="OWNER_LOGGED_IN" ||
        data.role!=="OWNER" ||
        data.previousSessionRevoked!==true ||
        !valid(data.ownerId,UUID) ||
        !valid(data.businessId,UUID) ||
        !valid(data.branchId,UUID) ||
        !valid(data.sessionId,UUID) ||
        !valid(data.sessionToken,TOKEN) ||
        !valid(data.username,/^[a-z0-9._]{3,64}$/) ||
        !safeTime(data.expiresAt)
    ){
        return null;
    }

    return {

        success:true,

        status:"OWNER_LOGGED_IN",

        role:"OWNER",

        previousSessionRevoked:true,

        ownerId:data.ownerId,

        businessId:data.businessId,

        branchId:data.branchId,

        sessionId:data.sessionId,

        sessionToken:data.sessionToken,

        username:data.username,

        expiresAt:safeTime(data.expiresAt)
    };
}

export function publicReplacement(
    data,binding
){

    const checked=validateReplacement(data);

    if(
        !checked ||
        !valid(binding,TOKEN)
    ){
        return null;
    }

    return {

        success:true,

        status:"OWNER_LOGGED_IN",

        role:"OWNER",

        previousSessionRevoked:true,

        ownerId:checked.ownerId,

        businessId:checked.businessId,

        branchId:checked.branchId,

        username:checked.username,

        expiresAt:checked.expiresAt,

        binding
    };
}