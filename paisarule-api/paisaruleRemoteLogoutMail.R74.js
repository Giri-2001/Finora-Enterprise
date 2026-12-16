"use strict";

function createRemoteLogoutMail({
    transport
} = {}) {

    if (
        !transport ||
        typeof transport.sendMail !== "function"
    ) {
        throw Error("TRUSTED_MAIL_TRANSPORT_REQUIRED");
    }

    async function sendOtp({
        recipient,
        code
    } = {}) {

        // Recipient must be resolved by the
        // existing verified-recipient server module.
        // Never pass an HTTP-supplied recipient.

        if (
            recipient?.verified !== true ||

            !["APPROVED", "SELF_REGISTERED"]
                .includes(recipient.approvalStatus) ||

            typeof recipient.email !== "string" ||

            recipient.email.length > 254 ||

            !/^[a-z0-9][a-z0-9._+-]*@gmail\.com$/
                .test(recipient.email) ||

            typeof code !== "string" ||

            !/^[0-9]{6}$/.test(code)
        ) {
            throw Error("INVALID_VERIFIED_RECIPIENT");
        }

        const result = await transport.sendMail({

            from:
                "PAISARULE <noreply@paisarule.com>",

            to: recipient.email,

            subject:
                "PAISARULE - Secure Device Logout OTP",

            text:
                "Your PAISARULE device logout OTP is: " +
                code +
                "\n\nThis OTP expires in 5 minutes." +
                "\nIt authorizes logout from your previous session." +
                "\nDo not share this OTP with anyone." +
                "\nIf you did not request this, ignore this email."
        });

        return Object.freeze({
            accepted: result?.accepted === true
        });
    }

    return Object.freeze({
        sendOtp
    });
}

module.exports = Object.freeze({
    createRemoteLogoutMail
});