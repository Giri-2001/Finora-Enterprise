const DOMAIN="PAISARULE_MEDIA_REQUEST_V1";

const PREFIX="/owner/storage/customers/media/";

const SHA=/^[a-f0-9]{64}$/;

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const ROUTES=new Set([

    PREFIX+"start",

    PREFIX+"status",

    PREFIX+"part",

    PREFIX+"finish",

    PREFIX+"replace"

]);

function hexBytes(value) {

    if(typeof value!=="string" || !SHA.test(value)) {

        throw Error("INVALID_MEDIA_SIGNATURE_HEX");
    }

    return Uint8Array.from(

        value.match(/../g),

        part=>parseInt(part,16)

    );
}

function toHex(value) {

    return Array.from(

        new Uint8Array(value),

        n=>n.toString(16).padStart(2,"0")

    ).join("");
}

function canonical(input) {

    if(

        !input ||

        input.method!=="POST" ||

        !ROUTES.has(input.route) ||

        typeof input.authorization!=="string" ||

        !/^Bearer [a-f0-9]{64}$/.test(
            input.authorization
        ) ||

        !Number.isSafeInteger(input.timestamp) ||

        input.timestamp<1 ||

        !UUID.test(input.nonce || "") ||

        !SHA.test(input.bodySha256 || "")

    ) {

        throw Error("INVALID_SIGNED_MEDIA_REQUEST");
    }

    let part=null;

    if(input.route===PREFIX+"part") {

        const value=input.part;

        if(

            !value ||

            !UUID.test(value.mediaId || "") ||

            !UUID.test(value.draftId || "") ||

            !Number.isSafeInteger(value.partNumber) ||

            value.partNumber<1 ||

            value.partNumber>10000 ||

            !SHA.test(value.sha256 || "") ||

            value.sha256!==input.bodySha256

        ) {

            throw Error("INVALID_SIGNED_MEDIA_PART");
        }

        part=[

            value.mediaId,

            value.draftId,

            value.partNumber,

            value.sha256

        ];

    } else if(input.part!==null && input.part!==undefined) {

        throw Error("UNEXPECTED_MEDIA_PART_METADATA");
    }

    return new TextEncoder().encode(

        JSON.stringify([

            DOMAIN,

            input.method,

            input.route,

            input.authorization,

            input.timestamp,

            input.nonce,

            input.bodySha256,

            part

        ])
    );
}

export function createSignedMediaRequest({

    secretHex,

    now=()=>Date.now(),

    cryptoProvider=globalThis.crypto

}) {

    if(!cryptoProvider?.subtle) {

        throw Error("MEDIA_WEB_CRYPTO_REQUIRED");
    }

    const keyPromise=cryptoProvider.subtle.importKey(

        "raw",

        hexBytes(secretHex),

        {

            name:"HMAC",

            hash:"SHA-256"

        },

        false,

        ["sign","verify"]

    );

    function fresh(timestamp) {

        const age=now()-timestamp;

        return age>=-5000 && age<=30000;
    }

    async function sign(input) {

        if(!fresh(input.timestamp)) {

            throw Error("MEDIA_REQUEST_TIMESTAMP_INVALID");
        }

        return toHex(

            await cryptoProvider.subtle.sign(

                "HMAC",

                await keyPromise,

                canonical(input)

            )
        );
    }

    async function verify(input,signature) {

        try {

            if(!fresh(input.timestamp)) {

                return false;
            }

            return await cryptoProvider.subtle.verify(

                "HMAC",

                await keyPromise,

                hexBytes(signature),

                canonical(input)

            );

        } catch {

            return false;
        }
    }

    return Object.freeze({

        sign,

        verify

    });
}

// API-side authentication adapter.
// Durable nonce admission and Owner authorization
// must be supplied by the existing trusted API runtime.

export function createMediaAuthenticationAdapter({

    verifier,

    admitNonce,

    authenticateOwner

}) {

    if(

        typeof verifier?.verify!=="function" ||

        typeof admitNonce!=="function" ||

        typeof authenticateOwner!=="function"

    ) {

        throw Error("MEDIA_AUTH_BINDINGS_REQUIRED");
    }

    async function authenticate(input,signature) {

        // Capture the signed fields once.

        const signed=Object.freeze({

            method:input.method,

            route:input.route,

            authorization:input.authorization,

            timestamp:input.timestamp,

            nonce:input.nonce,

            bodySha256:input.bodySha256,

            part:input.part ?

                Object.freeze({...input.part}) :

                null

        });

        if(await verifier.verify(signed,signature)!==true) {

            return null;
        }

        const identity=await authenticateOwner(

            signed.authorization,

            signed.route

        );

        if(

            !identity ||

            identity.role!=="OWNER" ||

            !identity.authority

        ) {

            return null;
        }

        // Existing durable nonce service must enforce
        // uniqueness atomically across processes.

        const admitted=await admitNonce({

            domain:DOMAIN,

            nonce:signed.nonce,

            timestamp:signed.timestamp

        });

        if(admitted!==true) {

            return null;
        }

        // Recheck freshness after external dependencies.

        if(await verifier.verify(signed,signature)!==true) {

            return null;
        }

        return Object.freeze({

            role:"OWNER",

            authority:identity.authority

        });
    }

    return Object.freeze({authenticate});
}