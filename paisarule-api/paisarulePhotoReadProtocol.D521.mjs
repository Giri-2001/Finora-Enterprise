const DOMAIN="PAISARULE_PRIVATE_PHOTO_READ_V1";

export const ROUTE="/internal/customer-photo/authorize";

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const SHA=/^[a-f0-9]{64}$/;

const encoder=new TextEncoder();

function hex(bytes) {

    return Array.from(

        new Uint8Array(bytes),

        byte=>byte.toString(16).padStart(2,"0")

    ).join("");
}

function unhex(value) {

    return Uint8Array.from(

        value.match(/../g),

        item=>parseInt(item,16)

    );
}

export function validInput(input) {

    return (

        input &&

        Object.keys(input).length===3 &&

        UUID.test(input.mediaId || "") &&

        SHA.test(input.binding || "") &&

        input.scope?.role==="OWNER" &&

        Object.keys(input.scope).length===4 &&

        UUID.test(input.scope.ownerId || "") &&

        UUID.test(input.scope.businessId || "") &&

        UUID.test(input.scope.branchId || "")

    );
}

export function createPhotoReadProtocol({

    secretHex,

    cryptoProvider=globalThis.crypto,

    now=Date.now

}={}) {

    if(

        !SHA.test(secretHex || "") ||

        !cryptoProvider?.subtle

    ) {

        throw Error("PHOTO_READ_SECRET_REQUIRED");
    }

    const key=cryptoProvider.subtle.importKey(

        "raw",

        unhex(secretHex),

        {name:"HMAC",hash:"SHA-256"},

        false,

        ["sign","verify"]

    );

    async function canonical({

        authorization,

        timestamp,

        nonce,

        body

    }) {

        const digest=hex(

            await cryptoProvider.subtle.digest(

                "SHA-256",body

            )
        );

        return encoder.encode(

            JSON.stringify([

                DOMAIN,

                "POST",

                ROUTE,

                authorization,

                timestamp,

                nonce,

                digest

            ])
        );
    }

    async function sign(authorization,input) {

        if(

            !/^Bearer [a-f0-9]{64}$/

                .test(authorization || "") ||

            !validInput(input)

        ) {

            throw Error("INVALID_PHOTO_READ_INTENT");
        }

        const body=encoder.encode(

            JSON.stringify(input)

        );

        const proof={

            authorization,

            timestamp:String(now()),

            nonce:cryptoProvider.randomUUID(),

            body

        };

        const signature=hex(

            await cryptoProvider.subtle.sign(

                "HMAC",

                await key,

                await canonical(proof)

            )

        );

        return {

            body,

            headers:{

                "Content-Type":"application/json",

                "Authorization":authorization,

                "X-PR-Photo-Time":proof.timestamp,

                "X-PR-Photo-Nonce":proof.nonce,

                "X-PR-Photo-Signature":signature

            }

        };
    }

    async function verify(proof,signature) {

        if(

            !/^Bearer [a-f0-9]{64}$/

                .test(proof.authorization || "") ||

            !/^[0-9]{13}$/

                .test(proof.timestamp || "") ||

            Math.abs(now()-Number(proof.timestamp))>

                30000 ||

            !UUID.test(proof.nonce || "") ||

            !SHA.test(signature || "") ||

            proof.body.byteLength<1 ||

            proof.body.byteLength>2048

        ) {

            return false;
        }

        return cryptoProvider.subtle.verify(

            "HMAC",

            await key,

            unhex(signature),

            await canonical(proof)

        );
    }

    async function nonceKey(nonce) {

        return hex(

            await cryptoProvider.subtle.sign(

                "HMAC",

                await key,

                encoder.encode(

                    DOMAIN+"\0NONCE\0"+nonce

                )

            )

        );
    }

    return Object.freeze({

        sign,

        verify,

        nonceKey

    });
}

export async function readBounded(body,max=2048) {

    if(!body) {

        throw Error("PHOTO_BODY_REQUIRED");
    }

    const reader=body.getReader();

    const chunks=[];

    let size=0;

    try {

        for(;;) {

            const item=await reader.read();

            if(item.done) break;

            size+=item.value.byteLength;

            if(size>max) {

                void reader.cancel().catch(()=>{});

                throw Error("PHOTO_BODY_TOO_LARGE");
            }

            chunks.push(item.value);
        }

    } finally {

        reader.releaseLock();
    }

    const output=new Uint8Array(size);

    let offset=0;

    for(const chunk of chunks) {

        output.set(chunk,offset);

        offset+=chunk.byteLength;
    }

    return output;
}