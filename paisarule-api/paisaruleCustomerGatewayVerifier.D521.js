"use strict";

// PAISARULE D521 TASK6 R10 B
// Dedicated Customer read signature contract.
// No browser-controlled authorization scope.

const {
    createHmac,
    timingSafeEqual
} = require("node:crypto");

const DOMAIN =
    "PAISARULE_CUSTOMER_READ_GATEWAY_V1";

const ROUTE =
    "/owner/storage/customers/read";

function createCustomerGatewayVerifier({

    secretHex,

    now = Date.now,
    nonceAdmission

} = {}) {

    if (
        typeof secretHex !== "string" ||
        !/^[a-f0-9]{64}$/i.test(secretHex)
    ) {

        throw Error(
            "CUSTOMER_GATEWAY_SECRET_REQUIRED"
        );
    }

    if (
        !nonceAdmission ||
        typeof nonceAdmission.admit !== "function"
    ) {
        throw Error(
            "ATOMIC_DATABASE_NONCE_ADMISSION_REQUIRED"
        );
    }

    const secret =
        Buffer.from(secretHex,"hex");

    return async function verify(req) {

        if (
            req.method !== "GET" ||
            typeof req.url !== "string" ||
            req.url.length > 4096 ||
            req.url.split("?")[0] !== ROUTE
        ) {

            return false;
        }

        const h = req.headers || {};

        const authorization =
            h.authorization;

        const timestamp =
            h["x-paisarule-customer-time"];

        const nonce =
            h["x-paisarule-customer-nonce"];

        const signature =
            h["x-paisarule-customer-signature"];

        if (

            typeof authorization !== "string" ||

            !/^Bearer [a-f0-9]{64}$/.test(
                authorization
            ) ||

            typeof timestamp !== "string" ||

            !/^\d{13}$/.test(timestamp) ||

            typeof nonce !== "string" ||

            !/^[a-f0-9]{32}$/.test(nonce) ||

            typeof signature !== "string" ||

            !/^[a-f0-9]{64}$/.test(signature)

        ) {

            return false;
        }

        if (Array.isArray(req.rawHeaders)) {

            const protectedHeaders = new Set([

                "authorization",

                "x-paisarule-customer-time",

                "x-paisarule-customer-nonce",

                "x-paisarule-customer-signature"

            ]);

            const seen = new Set();

            for (
                let i=0;
                i<req.rawHeaders.length;
                i+=2
            ) {

                const name =
                    req.rawHeaders[i].toLowerCase();

                if (!protectedHeaders.has(name)) {
                    continue;
                }

                if (seen.has(name)) {
                    return false;
                }

                seen.add(name);
            }
        }

        const current = now();

        if (

            !Number.isFinite(current) ||

            Math.abs(
                current - Number(timestamp)
            ) > 30000

        ) {

            return false;
        }

        const canonical = JSON.stringify([

            DOMAIN,

            "GET",

            req.url,

            authorization,

            timestamp,

            nonce

        ]);

        const expected = createHmac(

            "sha256",

            secret

        ).update(

            canonical,

            "utf8"

        ).digest();

        if (!timingSafeEqual(
            expected,
            Buffer.from(signature,"hex")
        )) {
            return false;
        }

        // Independent namespace from Owner login.
        // No token or raw nonce stored.

        const nonceKey = createHmac(
            "sha256",
            secret
        )
            .update(DOMAIN+"\0NONCE\0")
            .update(nonce,"utf8")
            .digest("hex");

        const signedTimestamp =
            Math.floor(Number(timestamp)/1000);

        try {

            const admitted =
                await nonceAdmission.admit({

                    nonceKey,

                    signedTimestamp,

                    maxClockSkewSeconds:30,

                    ttlSeconds:90

                });

            return admitted === true;

        } catch {

            // Database failure must never admit
            // an otherwise signed request.

            return false;
        }
    };
}

module.exports = Object.freeze({

    createCustomerGatewayVerifier

});