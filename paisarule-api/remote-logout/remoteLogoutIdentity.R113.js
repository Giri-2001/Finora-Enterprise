"use strict";

const {
    randomUUID,
    randomBytes,
    createHmac,
    timingSafeEqual
} = require("node:crypto");

const {
    loadRecoveryVerifiedRecipient
} = require("../paisaruleRecoveryVerifiedRecipient.D521.js");

const UUID =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const HEX64 = /^[a-f0-9]{64}$/;

const GMAIL =
    /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/;

const INTENT_MS = 600000;

function safeText(value) {

    if (typeof value !== "string") {
        return null;
    }

    const text=value.normalize("NFC").trim();

    if (
        !text ||
        text.length>128 ||
        /[\u0000-\u001f\u007f<>]/.test(text) ||
        /[\u202a-\u202e\u2066-\u2069]/.test(text)
    ) {
        return null;
    }

    return text;
}

function maskEmail(email){

    if(

        typeof email!=="string" ||

        !/^[a-z0-9][a-z0-9._+-]*@gmail\.com$/
            .test(email) ||

        email.length>254

    ){

        return "xxx@gmail.com";
    }

    const local=email.slice(

        0,

        email.lastIndexOf("@")
    );

    // Never reveal the complete Gmail username.
    // Short usernames receive additional protection.

    if(local.length<=2){

        return "xxx@gmail.com";
    }

    if(local.length<=6){

        return (

            local.slice(0,1)+

            "xxx"+

            local.slice(-1)+

            "@gmail.com"
        );
    }

    return (

        local.slice(0,3)+

        "xxx"+

        local.slice(-3)+

        "@gmail.com"
    );
}

function dateValue(value) {

    if (
        !(value instanceof Date) &&
        typeof value !== "string"
    ) {
        return null;
    }

    const date=new Date(value);

    return Number.isFinite(date.getTime())
        ? date.toISOString()
        : null;
}

function publicDevice(row) {

    const platform=[
        "WEBSITE",
        "WINDOWS_EXE",
        "ANDROID_APK"
    ].includes(row.device_platform)
        ? row.device_platform
        : "UNKNOWN";

    const country =
        typeof row.location_country_code==="string" &&
        /^[A-Z]{2}$/.test(row.location_country_code) &&
        !["XX","ZZ"].includes(row.location_country_code)
            ? row.location_country_code
            : null;

    const hasLocation =
        row.location_source===
        "CLOUDFLARE_IP_APPROXIMATE";

    const city=hasLocation
        ? safeText(row.location_city)
        : null;

    const region=hasLocation
        ? safeText(row.location_region)
        : null;

    const countryCode=hasLocation
        ? country
        : null;

    return Object.freeze({

        deviceName:
            safeText(row.device_name) ||
            "Previous Device",

        platform,

        operatingSystem:
            safeText(row.device_os),

        client:
            safeText(row.device_client),

        location:Object.freeze({

            city,
            region,
            countryCode,

            approximate:Boolean(
                city || region || countryCode
            )
        }),

        loginAt:dateValue(row.created_at),

        lastActivityAt:dateValue(row.updated_at),

        expiresAt:dateValue(row.expires_at)
    });
}

function createRemoteLogoutIdentity({

    secretHex,

    verifiedRecipient =
        loadRecoveryVerifiedRecipient

}={}) {

    if (
        typeof secretHex!=="string" ||
        !/^[a-f0-9]{64}$/i.test(secretHex) ||
        typeof verifiedRecipient!=="function"
    ) {
        throw Error("RECOVERY_SECURITY_REQUIRED");
    }

    const key=Buffer.from(secretHex,"hex");

    function digest(purpose,values) {

        return createHmac("sha256",key)
            .update(JSON.stringify([
                "PAISARULE_REMOTE_LOGOUT_R83",
                purpose,
                ...values
            ]))
            .digest("hex");
    }

    function tokenDigest(token) {

        if (
            typeof token!=="string" ||
            !HEX64.test(token)
        ) {
            return null;
        }

        return digest("INTENT_TOKEN",[token]);
    }

    function equalDigest(a,b) {

        return (
            typeof a==="string" &&
            typeof b==="string" &&
            HEX64.test(a) &&
            HEX64.test(b) &&
            timingSafeEqual(
                Buffer.from(a,"hex"),
                Buffer.from(b,"hex")
            )
        );
    }

    async function resolveIdentity({

        client,

        owner,

        registrationIntentId,

        session

    }={}) {

        // Internal server input only.
        //
        // The caller must already hold the owner lock
        // and have verified the current password.
        // Never bind this function directly to HTTP.

        if (
            !client ||
            typeof client.query!=="function" ||

            !owner ||
            !session ||

            !UUID.test(owner.owner_id || "") ||
            !UUID.test(owner.business_id || "") ||
            !UUID.test(owner.branch_id || "") ||

            !UUID.test(registrationIntentId || "") ||
            !UUID.test(session.session_id || "") ||

            session.owner_id!==owner.owner_id ||
            session.branch_id!==owner.branch_id ||

            session.revoked_at!==null ||

            typeof owner.password_hash!=="string" ||
            !owner.password_hash ||
            owner.password_hash.length>4096 ||

            typeof owner.username!=="string"
        ) {
            return null;
        }

        const recipient=await verifiedRecipient(
            client,
            registrationIntentId
        );

        if (
            recipient?.verified!==true ||

            recipient.registrationIntentId!==
                registrationIntentId ||

            !["APPROVED","SELF_REGISTERED"]
                .includes(recipient.approvalStatus) ||

            recipient.username!==owner.username ||

            typeof recipient.email!=="string" ||
            recipient.email.length>254 ||
            !GMAIL.test(recipient.email)
        ) {
            return null;
        }

        const identity={

            verified:true,

            ownerId:owner.owner_id,

            businessId:owner.business_id,

            branchId:owner.branch_id,

            sessionId:session.session_id,

            email:recipient.email,

            approvalStatus:
                recipient.approvalStatus
        };

        identity.recipientDigest=digest(
            "REGISTERED_RECIPIENT",
            [
                identity.ownerId,
                identity.businessId,
                identity.branchId,
                registrationIntentId,
                identity.email
            ]
        );

        identity.credentialBindingDigest=digest(
            "CURRENT_CREDENTIAL",
            [
                identity.ownerId,
                identity.businessId,
                identity.branchId,
                owner.username,
                owner.password_hash
            ]
        );

        return Object.freeze(identity);
    }

    async function createIntent({

        client,

        owner,

        registrationIntentId,

        session

    }={}) {

        const identity=await resolveIdentity({
            client,
            owner,
            registrationIntentId,
            session
        });

        if (!identity) {
            return null;
        }

        const clock=await client.query(`
            SELECT floor(
                extract(epoch FROM clock_timestamp())
                *1000
            )::bigint::text AS now_ms
        `);

        const now=Number(clock.rows?.[0]?.now_ms);

        const expiry=new Date(
            session.expires_at
        ).getTime();

        if (
            !Number.isSafeInteger(now) ||
            now<=0 ||
            !Number.isFinite(expiry) ||
            expiry<=now
        ) {
            return null;
        }

        const intentId=randomUUID();

        const token=randomBytes(32)
            .toString("hex");

        const record=Object.freeze({

            intentId,

            intentDigest:tokenDigest(token),

            ownerId:identity.ownerId,

            businessId:identity.businessId,

            branchId:identity.branchId,

            targetSessionId:identity.sessionId,

            recipientDigest:
                identity.recipientDigest,

            credentialBindingDigest:
                identity.credentialBindingDigest,

            createdAt:now,

            expiresAt:now+INTENT_MS
        });

        // Persist record before returning public data.
        // Identity is private server-only information.

        const publicData=Object.freeze({

            success:false,

            status:"ALREADY_LOGGED_IN",

            recoveryAvailable:true,

            intentId,

            recoveryToken:token,

            maskedEmail:maskEmail(identity.email),

            recoveryExpiresAt:
                new Date(now+INTENT_MS)
                    .toISOString(),

            device:publicDevice(session)
        });

        return Object.freeze({

            record,

            identity,

            publicData
        });
    }

    return Object.freeze({

        resolveIdentity,

        createIntent,

        tokenDigest,

        equalDigest
    });
}

module.exports=Object.freeze({

    createRemoteLogoutIdentity,

    publicDevice,

    maskEmail,

    INTENT_MS
});