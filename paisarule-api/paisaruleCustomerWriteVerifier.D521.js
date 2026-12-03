"use strict";

const {
    createHash,
    createHmac,
    timingSafeEqual
} = require("node:crypto");

const DOMAIN = "PAISARULE_CUSTOMER_WRITE_V1";

const ROUTE = "/owner/storage/customers/save";

const ROUTE_LIMITS = new Map([

    [ROUTE,1024],

    ["/owner/storage/customers/draft/patch",4096],

    ["/owner/storage/customers/draft/recover",1024],

    ["/owner/storage/customers/draft/discover",1024],
    ["/owner/storage/customers/draft/cancel",1024],
    ["/owner/storage/customers/update",1024],
    ["/owner/storage/customers/draft/edit/start",1024],
    ["/owner/storage/customers/draft/edit/recover",1024],
    ["/owner/storage/customers/draft/edit/discover",1024]

]);

const HEX64 = /^[a-f0-9]{64}$/;

const PROTECTED = new Set([
    "authorization",
    "content-type",
    "content-length",
    "x-pr-write-timestamp",
    "x-pr-write-nonce",
    "x-pr-write-body-sha256",
    "x-pr-write-signature"
]);

function createCustomerWriteVerifier({
    secretHex,
    nonceAdmission
} = {}) {

    if (
        typeof secretHex !== "string" ||
        !HEX64.test(secretHex) ||
        !nonceAdmission ||
        typeof nonceAdmission.admit !== "function"
    ) {
        throw Error("WRITE_VERIFIER_DEPENDENCIES_REQUIRED");
    }

    const secret = Buffer.from(
        secretHex,"hex"
    );

    return async function verify(req,rawBody) {

        try {

            if (
                req?.method !== "POST" ||
                !ROUTE_LIMITS.has(req?.url) ||
                !Buffer.isBuffer(rawBody) ||
                rawBody.length < 1 ||
                rawBody.length > ROUTE_LIMITS.get(req.url) ||
                !Array.isArray(req.rawHeaders) ||
                req.rawHeaders.length % 2 !== 0
            ) {
                return false;
            }

            const seen = new Set();

            for (
                let i=0;
                i<req.rawHeaders.length;
                i+=2
            ) {

                const name = String(
                    req.rawHeaders[i]
                ).toLowerCase();

                if (!PROTECTED.has(name)) {
                    continue;
                }

                if (seen.has(name)) {
                    return false;
                }

                seen.add(name);
            }

            const h = req.headers || {};

            const authorization =
                h.authorization;

            const timestamp =
                h["x-pr-write-timestamp"];

            const nonce =
                h["x-pr-write-nonce"];

            const claimedHash =
                h["x-pr-write-body-sha256"];

            const signature =
                h["x-pr-write-signature"];

            if (
                typeof authorization !== "string" ||
                !/^Bearer [a-f0-9]{64}$/.test(authorization) ||
                typeof timestamp !== "string" ||
                !/^[0-9]{13}$/.test(timestamp) ||
                typeof nonce !== "string" ||
                !HEX64.test(nonce) ||
                typeof claimedHash !== "string" ||
                !HEX64.test(claimedHash) ||
                typeof signature !== "string" ||
                !HEX64.test(signature)
            ) {
                return false;
            }

            if (
                Math.abs(
                    Date.now() - Number(timestamp)
                ) > 30000
            ) {
                return false;
            }

            const bodyHash = createHash("sha256")
                .update(rawBody)
                .digest("hex");

            if (
                !timingSafeEqual(
                    Buffer.from(bodyHash,"hex"),
                    Buffer.from(claimedHash,"hex")
                )
            ) {
                return false;
            }

            const canonical = JSON.stringify([
                DOMAIN,
                "POST",
                req.url,
                authorization,
                timestamp,
                nonce,
                bodyHash
            ]);

            const expected = createHmac(
                "sha256",secret
            ).update(
                canonical,"utf8"
            ).digest();

            if (
                !timingSafeEqual(
                    expected,
                    Buffer.from(signature,"hex")
                )
            ) {
                return false;
            }

            const nonceKey = createHmac(
                "sha256",secret
            ).update(
                DOMAIN + "\0NONCE\0" + nonce,
                "utf8"
            ).digest("hex");

            const admitted =
                await nonceAdmission.admit({

                    nonceKey,

                    signedTimestamp:Math.floor(
                        Number(timestamp)/1000
                    ),

                    maxClockSkewSeconds:30,

                    ttlSeconds:90

                });

            return admitted === true;

        } catch {

            return false;

        }
    };
}

module.exports = Object.freeze({
    createCustomerWriteVerifier
});