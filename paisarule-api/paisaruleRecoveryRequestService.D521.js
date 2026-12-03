"use strict";

const {randomUUID} = require("node:crypto");
const {isIP} = require("node:net");
const {performance} = require("node:perf_hooks");
const {setTimeout: sleep} = require("node:timers/promises");

const RECOVERY_REQUEST_MINIMUM_MS = 10000;

const {
    normalizeIdentity
} = require("./paisaruleRecoveryIdentity.D521.js");

const USERNAME =
    /^[a-z][a-z0-9._]{3,23}$/;

const UUID =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const HEX64 = /^[a-f0-9]{64}$/;

function createRecoveryRequestService({

    transactions,

    identityService,

    repository,

    mailTransport

} = {}) {

    if (

        !transactions ||

        typeof transactions.runTransaction
            !== "function" ||

        typeof transactions.consumeRateLimit
            !== "function"

    ) {

        throw Error(
            "RECOVERY_TRANSACTION_SERVICE_REQUIRED"
        );

    }

    if (

        !identityService ||

        typeof identityService.lookupLocked
            !== "function"

    ) {

        throw Error(
            "LOCKED_IDENTITY_SERVICE_REQUIRED"
        );

    }

    if (

        !repository ||

        typeof repository.issueChallenge
            !== "function" ||

        typeof repository.markDelivery
            !== "function" ||

        typeof repository.verifyChallenge
            !== "function"

    ) {

        throw Error(
            "RECOVERY_CRYPTO_REPOSITORY_REQUIRED"
        );

    }

    if (

        !mailTransport ||

        typeof mailTransport.sendOtp
            !== "function"

    ) {

        throw Error(
            "TRUSTED_MAIL_TRANSPORT_REQUIRED"
        );

    }

    function requireTrustedIp(context) {

        // Context must be constructed by the
        // authenticated gateway, not HTTP JSON.

        const value = context?.trustedIp;

        if (

            typeof value !== "string" ||

            isIP(value) === 0

        ) {

            throw Error(
                "TRUSTED_INGRESS_IP_REQUIRED"
            );

        }

        return value;

    }

    function normalizedInput(input) {

        const normalized = normalizeIdentity(

            input?.username,

            input?.email

        );

        if (

            !normalized ||

            !USERNAME.test(normalized.username)

        ) {

            return null;

        }

        return normalized;

    }

    function rateScope(input) {

        // Username-only scope prevents bypass
        // by rotating the supplied Gmail address.

        const username =

            typeof input?.username === "string"

                ? input.username.trim().toLowerCase()

                : "";

        if (!USERNAME.test(username)) {

            return "INVALID_USERNAME";

        }

        return "USERNAME:" + username;

    }

    function genericRequest(challengeId) {

        return Object.freeze({

            status: "ACCEPTED",

            challengeId,

            message:

                "If the supplied details match an eligible account, a verification code will be sent.",

            resendAfterSeconds: 60

        });

    }

    function genericVerificationFailure() {

        return Object.freeze({

            status: "INVALID",

            message:

                "The verification code is invalid or unavailable."

        });

    }

    async function consume(operation,input,context) {

        return transactions.consumeRateLimit({

            operation,

            accountScope: rateScope(input),

            trustedIp: requireTrustedIp(context)

        });

    }

    async function requestOtpInternal(input,context) {

        // Random decoy challenge maintains the
        // same public response shape for denials.

        const decoy = randomUUID();

        const allowed = await consume(

            "REQUEST",

            input,

            context

        );

        if (!allowed) {

            return genericRequest(decoy);

        }

        const normalized =
            normalizedInput(input);

        if (!normalized) {

            return genericRequest(decoy);

        }

        const issued =
            await transactions.runTransaction(

                async client => {

                    const identity =
                        await identityService.lookupLocked(

                            client,

                            normalized

                        );

                    if (!identity) {

                        return null;

                    }

                    return repository.issueChallenge(

                        client,

                        identity

                    );

                }

            );

        if (

            !issued ||

            issued.status !== "ISSUED"

        ) {

            return genericRequest(decoy);

        }

        // The issuance transaction is committed.
        // Never send mail inside a DB transaction.
        // No OTP or recipient is returned publicly.

        let deliveryStatus = "FAILED";

        try {

            const result =
                await mailTransport.sendOtp({

                    ownerId: issued.ownerId,

                    challengeId: issued.challengeId,

                    recipientEmail:
                        issued.recipientEmail,

                    code: issued.code,

                    validitySeconds: 600

                });

            if (result?.accepted === true) {

                deliveryStatus = "SENT";

            }

        } catch {

            deliveryStatus = "FAILED";

        }

        const marked =
            await transactions.runTransaction(

                client => repository.markDelivery(

                    client,

                    {

                        ownerId: issued.ownerId,

                        challengeId:
                            issued.challengeId,

                        status: deliveryStatus

                    }

                )

            );

        if (

            deliveryStatus !== "SENT" ||

            marked !== true

        ) {

            return genericRequest(decoy);

        }

        return genericRequest(
            issued.challengeId
        );

    }



    async function requestOtp(input,context) {

        const started=performance.now();

        try {

            return await requestOtpInternal(
                input,context
            );

        } finally {

            const remaining=
                RECOVERY_REQUEST_MINIMUM_MS -
                (performance.now()-started);

            if(remaining>0){

                await sleep(Math.ceil(remaining));

            }

        }

    }

    async function verifyOtp(input,context) {

        const allowed = await consume(

            "VERIFY",

            input,

            context

        );

        if (!allowed) {

            return genericVerificationFailure();

        }

        const normalized =
            normalizedInput(input);

        if (

            !normalized ||

            typeof input?.challengeId !== "string" ||

            !UUID.test(input.challengeId)

        ) {

            return genericVerificationFailure();

        }

        // The repository alone performs the
        // actual cryptographic comparison.

        const code =

            typeof input.code === "string" &&

            /^[0-9]{6}$/.test(input.code)

                ? input.code

                : "";

        const outcome =
            await transactions.runTransaction(

                async client => {

                    const identity =
                        await identityService.lookupLocked(

                            client,

                            normalized

                        );

                    if (!identity) {

                        return null;

                    }

                    return repository.verifyChallenge(

                        client,

                        {

                            identity,

                            challengeId:
                                input.challengeId,

                            code

                        }

                    );

                }

            );

        if (

            !outcome ||

            outcome.status !== "VERIFIED" ||

            !UUID.test(
                outcome.authorizationId || ""
            ) ||

            typeof outcome.authorizationToken
                !== "string" ||

            !HEX64.test(
                outcome.authorizationToken
            )

        ) {

            return genericVerificationFailure();

        }

        // Only the committed reset authorization
        // is returned to the recovery UI.

        return Object.freeze({

            status: "VERIFIED",

            challengeId: input.challengeId,

            authorizationId:
                outcome.authorizationId,

            authorizationToken:
                outcome.authorizationToken

        });

    }

    return Object.freeze({

        requestOtp,

        verifyOtp

    });

}

module.exports = Object.freeze({

    createRecoveryRequestService

});