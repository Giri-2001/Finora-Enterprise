const DOMAIN="PAISARULE_INTERNAL_MEDIA_V1";

const OPS=new Set(["start","part","finish"]);

const SHA=/^[a-f0-9]{64}$/;

const UUID=
 /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const encoder=new TextEncoder();

function hex(input) {

    return Array.from(
        new Uint8Array(input),
        n=>n.toString(16).padStart(2,"0")
    ).join("");
}

function bytes(input) {

    return Uint8Array.from(
        input.match(/../g),
        value=>parseInt(value,16)
    );
}

export function createInternalMediaProtocol({

    secretHex,

    cryptoProvider=globalThis.crypto,

    now=Date.now

}) {

    if(!SHA.test(secretHex || "")) {

        throw Error("INTERNAL_MEDIA_SECRET_REQUIRED");
    }

    const key=cryptoProvider.subtle.importKey(

        "raw",

        bytes(secretHex),

        {name:"HMAC",hash:"SHA-256"},

        false,

        ["sign","verify"]

    );

    async function digest(body) {

        return hex(

            await cryptoProvider.subtle.digest(
                "SHA-256",body
            )

        );
    }

    function canonical(operation,timestamp,nonce,hash) {

        return encoder.encode(JSON.stringify([

            DOMAIN,

            operation,

            timestamp,

            nonce,

            hash

        ]));
    }

    async function sign(operation,body) {

        if(!OPS.has(operation)) {

            throw Error("INVALID_STORAGE_OPERATION");
        }

        const timestamp=now();

        const nonce=cryptoProvider.randomUUID();

        const hash=await digest(body);

        const signature=hex(

            await cryptoProvider.subtle.sign(

                "HMAC",

                await key,

                canonical(
                    operation,timestamp,nonce,hash
                )
            )
        );

        return Object.freeze({

            operation,

            timestamp,

            nonce,

            hash,

            signature

        });
    }

    async function verify(proof,body,admitNonce) {

        if(

            !proof ||

            !OPS.has(proof.operation) ||

            !UUID.test(proof.nonce || "") ||

            !SHA.test(proof.hash || "") ||

            !SHA.test(proof.signature || "") ||

            !Number.isSafeInteger(proof.timestamp) ||

            Math.abs(now()-proof.timestamp)>30000 ||

            typeof admitNonce!=="function"

        ) {

            return false;
        }

        if(await digest(body)!==proof.hash) {

            return false;
        }

        const valid=await cryptoProvider.subtle.verify(

            "HMAC",

            await key,

            bytes(proof.signature),

            canonical(

                proof.operation,

                proof.timestamp,

                proof.nonce,

                proof.hash

            )
        );

        if(!valid) {

            return false;
        }

        if(Math.abs(now()-proof.timestamp)>30000) {

            return false;
        }

        // Durable atomic replay protection is mandatory.
        // Never substitute an in-memory Set in production.

        return await admitNonce({

            domain:DOMAIN,

            nonce:proof.nonce,

            timestamp:proof.timestamp,

            ttlSeconds:90

        })===true;
    }

    return Object.freeze({sign,verify});
}