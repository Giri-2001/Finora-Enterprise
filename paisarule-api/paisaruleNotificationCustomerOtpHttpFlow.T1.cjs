"use strict";

const {createHash} = require("node:crypto");

const {
    createPremiumOtpEmail
} = require("./paisaruleNotificationCustomerOtpEmail.T1.cjs");

const {
    createCustomerBrandedResendTransport
} = require("./paisaruleNotificationCustomerOtpTransport.T1.cjs");

const issueStatuses = new Set([
    "ALREADY_VERIFIED",
    "CUSTOMER_EMAIL_MISSING",
    "CONSENT_CONFIRMATION_REQUIRED",
    "DELIVERY_INACTIVE",
    "STALE_CHALLENGE"
]);

const verifyStatuses = new Set([
    "OTP_NOT_FOUND",
    "OTP_NOT_ACTIVE",
    "OTP_EXPIRED",
    "OTP_INCORRECT",
    "RATE_LIMITED",
    "EMAIL_CHANGED",
    "STALE_CHALLENGE",
    "CUSTOMER_EMAIL_MISSING"
]);

function isOtpAction(action) {
    return action==="otpIssue" ||
           action==="otpVerify";
}

function publicIssue(result) {
    if (!result) throw Error("CUSTOMER_OTP_RESULT_INVALID");

    if (result.status==="DELIVERY_ACCEPTED") {

        if (
            !/^[a-f0-9]{32}$/.test(result.challengeId || "") ||
            !Number.isSafeInteger(result.expiresAt) ||
            result.expiresAt <= 0
        ) {
            throw Error("CUSTOMER_OTP_RESULT_INVALID");
        }

        return {
            status:result.status,
            challengeId:result.challengeId,
            expiresAt:result.expiresAt
        };
    }

    if (
        result.status==="RESEND_COOLDOWN" ||
        result.status==="RATE_LIMITED"
    ) {
        if (
            !Number.isSafeInteger(result.retryAfterMs) ||
            result.retryAfterMs < 1 ||
            result.retryAfterMs > 3600000
        ) {
            throw Error("CUSTOMER_OTP_RESULT_INVALID");
        }

        return {
            status:result.status,
            retryAfterMs:result.retryAfterMs
        };
    }

    if (!issueStatuses.has(result.status)) {
        throw Error("CUSTOMER_OTP_RESULT_INVALID");
    }

    return {status:result.status};
}

function publicVerify(result,customerId) {

    if (!result) throw Error("CUSTOMER_OTP_RESULT_INVALID");

    if (result.status==="VERIFIED") {

        if (
            result.customerId!==customerId ||
            result.enabled!==false
        ) {
            throw Error("CUSTOMER_OTP_RESULT_INVALID");
        }

        return {
            status:"VERIFIED",
            customerId,
            enabled:false
        };
    }

    if (!verifyStatuses.has(result.status)) {
        throw Error("CUSTOMER_OTP_RESULT_INVALID");
    }

    return {status:result.status};
}

function createOtpMail({apiKey,fetchImpl}={}) {

    const transport =
        createCustomerBrandedResendTransport({
            apiKey,
            ...(fetchImpl ? {fetchImpl} : {}),
            timeoutMs:8000
        });

    return async function deliver({
        email,
        challengeId,
        code,
        businessName,
        customerId
    }) {

        const message={
            ...createPremiumOtpEmail({
                type:"CUSTOMER_NOTIFICATION_CONSENT",
                code,
                businessName,
                customerId,
                expiresInMinutes:10
            }),
            to:email
        };

        const attemptKey=createHash("sha256")
            .update(JSON.stringify([
                "PAISARULE_CUSTOMER_NOTIFICATION_OTP_V1",
                challengeId
            ]))
            .digest("hex");

        const response=await transport.sendMail(
            message,attemptKey
        );

        return (
            response.accepted===true &&
            response.status==="PROVIDER_ACCEPTED"
        );
    };
}

async function executeOtpHttpAction({
    input,
    execute,
    deliver
}) {

    if (
        !isOtpAction(input?.action) ||
        typeof execute!=="function" ||
        typeof deliver!=="function"
    ) {
        throw Error("NOTIFICATION_UNAVAILABLE");
    }

    if (input.action==="otpVerify") {

        return publicVerify(
            await execute(input),
            input.customerId
        );
    }

    // execute() must commit and release its database
    // transaction before returning delivery data.
    const issued=await execute(input);

    if (issued.status!=="ISSUED") {
        return publicIssue(issued);
    }

    const internal=issued.delivery;

    if (
        !internal ||
        !/^[a-f0-9]{32}$/.test(internal.challengeId||"") ||
        !/^\d{6}$/.test(internal.code||"") ||
        typeof internal.email!=="string" ||
        typeof issued.businessName!=="string"
    ) {
        throw Error("CUSTOMER_OTP_RESULT_INVALID");
    }

    let accepted=false;

    try {
        accepted=await deliver({
            ...internal,
            businessName:issued.businessName,
            customerId:input.customerId
        })===true;
    } catch {
        accepted=false;
    }

    // A second authenticated transaction confirms delivery.
    // This internal action is never accepted from the browser.
    const confirmed=await execute({
        action:"otpDeliveryInternal",
        customerId:input.customerId,
        challengeId:internal.challengeId,
        accepted
    });

    // Only explicitly allowed public fields can leave the API.
    return publicIssue(confirmed);
}

module.exports=Object.freeze({
    isOtpAction,
    createOtpMail,
    executeOtpHttpAction
});