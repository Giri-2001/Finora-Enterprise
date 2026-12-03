import {
    createSignedMediaRequest
} from "./paisaruleSignedMediaRequest.D521.mjs";

const PREFIX="/owner/storage/customers/media/";

const ROUTES=new Set([
    PREFIX+"start",
    PREFIX+"status",
    PREFIX+"part",
    PREFIX+"finish",
    PREFIX+"replace"
]);

const SHA=/^[a-f0-9]{64}$/;

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

function response(status,error) {

    return new Response(JSON.stringify({error}),{

        status,

        headers:{

            "Content-Type":"application/json; charset=utf-8",

            "Cache-Control":"no-store",

            "X-Content-Type-Options":"nosniff"

        }
    });
}

function toHex(value) {

    return Array.from(
        new Uint8Array(value),
        byte=>byte.toString(16).padStart(2,"0")
    ).join("");
}

async function digest(cryptoProvider,value) {

    return toHex(

        await cryptoProvider.subtle.digest(
            "SHA-256",value
        )
    );
}

function ownerCookie(headers) {

    const matches=(headers.get("cookie") || "")

        .split(";")

        .map(value=>value.trim())

        .filter(value=>
            value.startsWith("__Host-paisarule_owner=")
        );

    if(matches.length!==1) {

        return null;
    }

    const token=matches[0].slice(
        "__Host-paisarule_owner=".length
    );

    return SHA.test(token) ? token : null;
}

async function receiveBody(request,limit) {

    const declared=request.headers.get(
        "content-length"
    );

    if(

        declared!==null &&

        (

            !/^\d+$/.test(declared) ||

            Number(declared)>limit ||

            Number(declared)<1

        )

    ) {

        throw Error("MEDIA_REQUEST_SIZE_INVALID");
    }

    if(!request.body) {

        throw Error("MEDIA_BODY_REQUIRED");
    }

    const reader=request.body.getReader();

    const chunks=[];

    let total=0;

    try {

        while(true) {

            const item=await reader.read();

            if(item.done) {

                break;
            }

            total+=item.value.byteLength;

            if(total>limit) {

                throw Error("MEDIA_REQUEST_SIZE_INVALID");
            }

            chunks.push(item.value);
        }

        if(

            total===0 ||

            (

                declared!==null &&

                Number(declared)!==total

            )

        ) {

            throw Error("MEDIA_BODY_LENGTH_MISMATCH");
        }

        const body=new Uint8Array(total);

        let offset=0;

        for(const chunk of chunks) {

            body.set(chunk,offset);

            offset+=chunk.byteLength;
        }

        return body;

    } catch(error) {

        try {

            await reader.cancel();

        } catch {}

        throw error;

    } finally {

        reader.releaseLock();
    }
}

export function createCustomerMediaGateway({

    releaseApproved=false,

    secretHex,

    maxPartBytes=5242880,

    cryptoProvider=globalThis.crypto,

    now=()=>Date.now(),

    fetchUpstream=(input,init)=>globalThis.fetch(input,init),

    verifyBrowserSession

}) {

    if(

        typeof verifyBrowserSession!=="function" ||

        typeof fetchUpstream!=="function" ||

        !Number.isSafeInteger(maxPartBytes) ||

        maxPartBytes<5242880 ||

        maxPartBytes>5368709120

    ) {

        throw Error("MEDIA_GATEWAY_BINDINGS_REQUIRED");
    }

    const signer=createSignedMediaRequest({

        secretHex,

        cryptoProvider,

        now

    });

    async function handle(request) {

        const url=new URL(request.url);

        if(

            url.origin!=="https://paisarule.com" ||

            !ROUTES.has(url.pathname) ||

            url.search

        ) {

            return response(404,"NOT_FOUND");
        }

        if(releaseApproved!==true) {

            return response(
                403,"MEDIA_RELEASE_DISABLED"
            );
        }

        if(request.method!=="POST") {

            return response(
                405,"METHOD_NOT_ALLOWED"
            );
        }

        if(

            request.headers.get("origin")!==
                "https://paisarule.com" ||

            request.headers.get("sec-fetch-site")!==
                "same-origin" ||

            request.headers.has("authorization") ||

            request.headers.has("content-encoding")

        ) {

            return response(
                403,"MEDIA_BROWSER_REQUEST_DENIED"
            );
        }

        for(const name of request.headers.keys()) {

            if(name.startsWith("x-paisarule-signed-")) {

                return response(
                    403,"BROWSER_SIGNATURE_DENIED"
                );
            }
        }

        try {

            const token=ownerCookie(request.headers);

            if(!token) {

                return response(
                    401,"MEDIA_AUTH_REQUIRED"
                );
            }

            const authorization="Bearer "+token;

            const binding=await digest(

                cryptoProvider,

                new TextEncoder().encode(

                    "PAISARULE_BROWSER_BINDING_V1:"+token

                )
            );

            if(

                binding!==request.headers.get(
                    "x-paisarule-session-binding"
                )

            ) {

                return response(
                    401,"MEDIA_SESSION_BINDING_REQUIRED"
                );
            }

            if(

                await verifyBrowserSession({

                    authorization,

                    binding

                })!==true

            ) {

                return response(
                    401,"MEDIA_AUTH_REQUIRED"
                );
            }

            const isPart=url.pathname===PREFIX+"part";

            const contentType=(

                request.headers.get("content-type") || ""

            ).split(";")[0].trim().toLowerCase();

            if(

                contentType!==(

                    isPart ?

                        "application/octet-stream" :

                        "application/json"

                )

            ) {

                return response(
                    415,"INVALID_MEDIA_CONTENT_TYPE"
                );
            }

            let part=null;

            if(isPart) {

                const raw=request.headers.get(
                    "x-paisarule-media-part-number"
                );

                part={

                    mediaId:request.headers.get(
                        "x-paisarule-media-id"
                    ),

                    draftId:request.headers.get(
                        "x-paisarule-draft-id"
                    ),

                    partNumber:Number(raw),

                    sha256:request.headers.get(
                        "x-paisarule-part-sha256"
                    )

                };

                if(

                    !UUID.test(part.mediaId || "") ||

                    !UUID.test(part.draftId || "") ||

                    !/^[1-9][0-9]{0,4}$/.test(raw || "") ||

                    part.partNumber>10000 ||

                    !SHA.test(part.sha256 || "")

                ) {

                    return response(
                        400,"INVALID_MEDIA_PART_METADATA"
                    );
                }
            }

            // Receive only one transport part.
            // Do not generate signature before receiving it.

            const body=await receiveBody(

                request,

                isPart ? maxPartBytes : 4096
            );

            const bodySha256=await digest(

                cryptoProvider,body

            );

            if(isPart && bodySha256!==part.sha256) {

                return response(
                    400,"ORIGINAL_PART_SHA256_MISMATCH"
                );
            }

            // Session could expire during a slow upload.

            if(

                await verifyBrowserSession({

                    authorization,

                    binding

                })!==true

            ) {

                return response(
                    401,"MEDIA_AUTH_REQUIRED"
                );
            }

            const signed={

                method:"POST",

                route:url.pathname,

                authorization,

                timestamp:now(),

                nonce:cryptoProvider.randomUUID(),

                bodySha256,

                part

            };

            const signature=await signer.sign(signed);

            const headers=new Headers({

                "content-type":contentType,

                "authorization":authorization,

                "x-paisarule-signed-timestamp":
                    String(signed.timestamp),

                "x-paisarule-signed-nonce":
                    signed.nonce,

                "x-paisarule-signed-body-sha256":
                    signed.bodySha256,

                "x-paisarule-signed-signature":
                    signature

            });

            if(part) {

                headers.set(
                    "x-paisarule-media-id",
                    part.mediaId
                );

                headers.set(
                    "x-paisarule-draft-id",
                    part.draftId
                );

                headers.set(
                    "x-paisarule-media-part-number",
                    String(part.partNumber)
                );

                headers.set(
                    "x-paisarule-part-sha256",
                    part.sha256
                );
            }

            const upstream=await fetchUpstream(

                "https://api.paisarule.com"+url.pathname,

                {

                    method:"POST",

                    headers,

                    body,

                    redirect:"manual",

                    cache:"no-store",

                    signal:AbortSignal.timeout(120000)

                }
            );

            if (upstream.status >= 300 && upstream.status < 400) {
                return response(
                    503,"MEDIA_RECONCILIATION_REQUIRED"
                );
            }

            const type=upstream.headers.get(
                "content-type"
            ) || "";

            if(!type.startsWith("application/json")) {

                return response(
                    503,"MEDIA_RECONCILIATION_REQUIRED"
                );
            }

            return new Response(upstream.body,{

                status:upstream.status,

                headers:{

                    "Content-Type":
                        "application/json; charset=utf-8",

                    "Cache-Control":"no-store",

                    "X-Content-Type-Options":"nosniff"

                }
            });

        } catch(error) {

            if(error.message==="MEDIA_REQUEST_SIZE_INVALID") {

                return response(
                    413,"MEDIA_REQUEST_SIZE_INVALID"
                );
            }

            return response(
                503,"MEDIA_RECONCILIATION_REQUIRED"
            );
        }
    }

    return Object.freeze({handle});
}