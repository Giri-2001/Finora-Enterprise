const PREFIX="/internal/customer-media/";

export function createInternalMediaHttps({

    origin,

    fetchImpl=fetch

}) {

    const endpoint=new URL(origin);

    if(

        endpoint.protocol!=="https:" ||

        endpoint.username ||

        endpoint.password ||

        endpoint.pathname!=="/" ||

        endpoint.search ||

        endpoint.hash

    ) {

        throw Error("INVALID_STORAGE_SERVICE_ORIGIN");
    }

    const trustedOrigin=endpoint.origin;

    return async function sendSignedRequest({

        proof,

        body,

        signal

    }) {

        if(!["start","part","finish"].includes(

            proof.operation

        )) {

            throw Error("INVALID_STORAGE_OPERATION");
        }

        const abort=new AbortController();

        const cancel=()=>abort.abort();

        signal?.addEventListener("abort",cancel,{

            once:true

        });

        if(signal?.aborted) abort.abort();

        const timeout=setTimeout(

            cancel,

            proof.operation==="finish"
                ? 150000
                : 60000

        );

        try {

            const response=await fetchImpl(

                trustedOrigin+PREFIX+proof.operation,

                {

                    method:"POST",

                    redirect:"error",

                    credentials:"omit",

                    cache:"no-store",

                    headers:{

                        "Content-Type":
                            "application/octet-stream",

                        "X-PR-Media-Time":
                            String(proof.timestamp),

                        "X-PR-Media-Nonce":
                            proof.nonce,

                        "X-PR-Media-Hash":
                            proof.hash,

                        "X-PR-Media-Signature":
                            proof.signature

                    },

                    body,

                    signal:abort.signal

                }
            );

            if(response.status!==200) {

                throw Error("STORAGE_RECONCILIATION_REQUIRED");
            }

            const reader=response.body?.getReader();

            if(!reader) throw Error("STORAGE_RESPONSE_REQUIRED");

            const decoder=new TextDecoder("utf-8",{

                fatal:true

            });

            let size=0;

            let text="";

            try {

                for(;;) {

                    const chunk=await reader.read();

                    if(chunk.done) break;

                    size+=chunk.value.byteLength;

                    if(size>262144) {

                        await reader.cancel();

                        throw Error("STORAGE_RESPONSE_TOO_LARGE");
                    }

                    text+=decoder.decode(

                        chunk.value,

                        {stream:true}

                    );
                }

                text+=decoder.decode();

            } finally {

                reader.releaseLock();
            }

            const result=JSON.parse(text);

            if(!result?.receipt) {

                throw Error("SIGNED_STORAGE_RECEIPT_REQUIRED");
            }

            return result;

        } finally {

            clearTimeout(timeout);

            signal?.removeEventListener("abort",cancel);
        }
    };
}