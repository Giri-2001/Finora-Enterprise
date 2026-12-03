"use strict";

const {createHmac}=require("node:crypto");

const DOMAIN="PAISARULE_INTERNAL_MEDIA_V1";

const UUID=
 /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

function createInternalMediaNonceAdmission({

    secretHex,

    nonceAdmission

}={}) {

    if(

        !/^[a-f0-9]{64}$/.test(secretHex || "") ||

        typeof nonceAdmission?.admit!=="function"

    ) {

        throw Error("DURABLE_STORAGE_NONCE_REQUIRED");
    }

    const key=Buffer.from(secretHex,"hex");

    return async function admitNonce(input) {

        if(

            !input ||

            input.domain!==DOMAIN ||

            !UUID.test(input.nonce || "") ||

            !Number.isSafeInteger(input.timestamp) ||

            input.timestamp<1000000000000 ||

            input.ttlSeconds!==90

        ) {

            return false;
        }

        const nonceKey=createHmac("sha256",key)

            .update(DOMAIN+"\0NONCE\0")

            .update(input.nonce,"utf8")

            .digest("hex");

        try {

            return await nonceAdmission.admit({

                nonceKey,

                signedTimestamp:
                    Math.floor(input.timestamp/1000),

                maxClockSkewSeconds:30,

                ttlSeconds:90

            })===true;

        } catch {

            return false;
        }
    };
}

module.exports=Object.freeze({

    createInternalMediaNonceAdmission

});