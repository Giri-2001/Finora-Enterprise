const DOMAIN="PAISARULE_STORAGE_CALLBACK_V1";

const PREFIX="/internal/storage-authority/";

const OPS=new Set(["nonce","authority"]);

const SHA=/^[a-f0-9]{64}$/;

const UUID=
 /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const encoder=new TextEncoder();

const decoder=new TextDecoder("utf-8",{fatal:true});

const MAX_BODY=4096;

function hex(value) {

    return Array.from(

        new Uint8Array(value),

        n=>n.toString(16).padStart(2,"0")

    ).join("");
}

function fromHex(value) {

    return Uint8Array.from(

        value.match(/../g),

        n=>parseInt(n,16)

    );
}

function response(status,allowed=false) {

    return new Response(

        JSON.stringify({allowed}),

        {

            status,

            headers:{

                "Content-Type":"application/json",

                "Cache-Control":"no-store, private",

                "X-Content-Type-Options":"nosniff"

            }
        }
    );
}

function validNonce(input) {

    return input &&

        Object.keys(input).length===4 &&

        input.domain==="PAISARULE_INTERNAL_MEDIA_V1" &&

        UUID.test(input.nonce || "") &&

        Number.isSafeInteger(input.timestamp) &&

        input.ttlSeconds===90;
}

function validProof(input) {

    return input &&

        Object.keys(input).length===5 &&

        ["start","part","finish"].includes(

            input.operation

        ) &&

        Number.isSafeInteger(input.timestamp) &&

        UUID.test(input.nonce || "") &&

        SHA.test(input.hash || "") &&

        SHA.test(input.signature || "");
}

function validInput(operation,input) {

    return operation==="nonce"

        ? validNonce(input)

        : operation==="authority" && validProof(input);
}

async function readBounded(request) {

    const reader=request.body?.getReader();

    if(!reader) throw Error("BODY_REQUIRED");

    const chunks=[];

    let size=0;

    try {

        for(;;) {

            const chunk=await reader.read();

            if(chunk.done) break;

            size+=chunk.value.byteLength;

            if(size>MAX_BODY) {

                await reader.cancel();

                throw Error("BODY_LIMIT_EXCEEDED");
            }

            chunks.push(chunk.value);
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

export function createStorageCallbackProtocol({

    secretHex,

    cryptoProvider=globalThis.crypto,

    now=Date.now

}={}) {

    if(

        !SHA.test(secretHex || "") ||

        !cryptoProvider?.subtle

    ) {

        throw Error("CALLBACK_SECRET_REQUIRED");
    }

    const key=cryptoProvider.subtle.importKey(

        "raw",

        fromHex(secretHex),

        {name:"HMAC",hash:"SHA-256"},

        false,

        ["sign","verify"]

    );

    async function canonical(operation,time,body) {

        const digest=hex(

            await cryptoProvider.subtle.digest(

                "SHA-256",body

            )
        );

        return encoder.encode(

            JSON.stringify([

                DOMAIN,

                "POST",

                PREFIX+operation,

                time,

                digest

            ])
        );
    }

    async function sign(operation,input) {

        if(

            !OPS.has(operation) ||

            !validInput(operation,input)

        ) {

            throw Error("CALLBACK_INPUT_INVALID");
        }

        const body=encoder.encode(

            JSON.stringify(input)

        );

        if(body.byteLength>MAX_BODY) {

            throw Error("CALLBACK_BODY_TOO_LARGE");
        }

        const time=now();

        const signature=hex(

            await cryptoProvider.subtle.sign(

                "HMAC",

                await key,

                await canonical(

                    operation,time,body

                )
            )
        );

        return {body,time,signature};
    }

    async function verify(operation,time,signature,body) {

        if(

            !OPS.has(operation) ||

            !Number.isSafeInteger(time) ||

            Math.abs(now()-time)>30000 ||

            !SHA.test(signature || "") ||

            body.byteLength>MAX_BODY

        ) {

            return false;
        }

        return await cryptoProvider.subtle.verify(

            "HMAC",

            await key,

            fromHex(signature),

            await canonical(operation,time,body)

        );
    }

    return Object.freeze({sign,verify});
}

export function createStorageAuthorityCallback({

    releaseApproved=false,

    secretHex,

    admitNonce,

    authorizeRemoteProof,

    cryptoProvider=globalThis.crypto,

    now=Date.now

}={}) {

    if(releaseApproved!==true) {

        return Object.freeze({

            handle:async()=>response(403)

        });
    }

    if(

        typeof admitNonce!=="function" ||

        typeof authorizeRemoteProof!=="function"

    ) {

        throw Error("CALLBACK_BINDINGS_REQUIRED");
    }

    const protocol=createStorageCallbackProtocol({

        secretHex,

        cryptoProvider,

        now

    });

    async function handle(request) {

        try {

            const url=new URL(request.url);

            const operation=url.pathname.slice(

                PREFIX.length

            );

            if(

                !url.pathname.startsWith(PREFIX) ||

                !OPS.has(operation) ||

                url.search

            ) {

                return response(404);
            }

            if(request.method!=="POST") {

                return response(405);
            }

            const headers=request.headers;

            if(

                headers.has("cookie") ||

                headers.has("origin") ||

                headers.has("content-encoding") ||

                headers.get("content-type")!==
                    "application/json"

            ) {

                return response(403);
            }

            const timestamp=headers.get(

                "x-pr-callback-time"

            );

            const signature=headers.get(

                "x-pr-callback-signature"

            );

            if(

                !/^[0-9]{13}$/.test(timestamp || "") ||

                !SHA.test(signature || "") ||

                Math.abs(now()-Number(timestamp))>30000

            ) {

                return response(401);
            }

            const body=await readBounded(request);

            if(!await protocol.verify(

                operation,

                Number(timestamp),

                signature,

                body

            )) {

                return response(403);
            }

            const input=JSON.parse(

                decoder.decode(body)

            );

            if(!validInput(operation,input)) {

                return response(400);
            }

            // Nonce admission is atomic in PostgreSQL.
            // Authority lookup must check the live
            // operation context on every callback.

            const allowed=operation==="nonce"

                ? await admitNonce(input)

                : await authorizeRemoteProof(input);

            return response(

                allowed===true ? 200 : 403,

                allowed===true

            );

        } catch {

            return response(503);
        }
    }

    return Object.freeze({handle});
}

export function createRemoteStorageAuthority({

    origin,

    secretHex,

    cryptoProvider=globalThis.crypto,

    fetchImpl=(input,init)=>globalThis.fetch(input,init)

}={}) {

    const endpoint=new URL(origin);

    if(

        endpoint.protocol!=="https:" ||

        endpoint.username ||

        endpoint.password ||

        endpoint.pathname!=="/" ||

        endpoint.search ||

        endpoint.hash

    ) {

        throw Error("INVALID_CALLBACK_ORIGIN");
    }

    const protocol=createStorageCallbackProtocol({

        secretHex,

        cryptoProvider

    });

    async function invoke(operation,input) {

        try {

            const signed=await protocol.sign(

                operation,input

            );

            const abort=new AbortController();

            const timer=setTimeout(

                ()=>abort.abort(),

                10000

            );

            try {

                const result=await fetchImpl(

                    endpoint.origin+PREFIX+operation,

                    {

                        method:"POST",

                        redirect:"manual",

                        credentials:"omit",

                        cache:"no-store",

                        headers:{

                            "Content-Type":"application/json",

                            "X-PR-Callback-Time":
                                String(signed.time),

                            "X-PR-Callback-Signature":
                                signed.signature

                        },

                        body:signed.body,

                        signal:abort.signal

                    }
                );

                if(result.status!==200) {

                    console.warn(
                        "PAISARULE_STORAGE_CALLBACK_DENIED",
                        operation,
                        result.status
                    );

                    return false;
                }

                const data=JSON.parse(

                    decoder.decode(

                        await readBounded(result)

                    )
                );

                if(data.allowed!==true) {

                    console.warn(
                        "PAISARULE_STORAGE_CALLBACK_NOT_ALLOWED",
                        operation
                    );

                    return false;
                }

                return true;

            } finally {

                clearTimeout(timer);
            }

        } catch {

            console.warn(
                "PAISARULE_STORAGE_CALLBACK_TRANSPORT_FAILURE",
                operation
            );

            return false;
        }
    }

    return Object.freeze({

        admitNonce:

            input=>invoke("nonce",input),

        assertRemoteOperation:

            context=>invoke(

                "authority",

                context.proof

            )

    });
}