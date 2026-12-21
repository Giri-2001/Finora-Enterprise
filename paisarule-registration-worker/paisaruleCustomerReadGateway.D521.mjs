// PAISARULE D521 TASK6 R10 B
// Dedicated browser Customer read gateway.
// Existing authentication cookie is reused.
// No login/session renewal/logout modifications.

const ORIGIN = "https://paisarule.com";

const API = "https://api.paisarule.com";

const ROUTE =
    "/owner/storage/customers/read";

const DOMAIN =
    "PAISARULE_CUSTOMER_READ_GATEWAY_V1";

const COOKIE =
    "__Host-paisarule_owner";

const encoder = new TextEncoder();

const hex = bytes =>
    Array.from(
        new Uint8Array(bytes),
        x=>x.toString(16).padStart(2,"0")
    ).join("");

function reply(status,data) {

    return new Response(

        JSON.stringify(data),

        {
            status,

            headers:{

                "Content-Type":
                    "application/json; charset=utf-8",

                "Cache-Control":
                    "no-store, private",

                "Pragma":"no-cache",

                "Vary":"Cookie",

                "X-Content-Type-Options":"nosniff",

                "Referrer-Policy":"no-referrer"

            }
        }
    );
}

function deny(status,error) {

    return reply(status,{

        success:false,

        error

    });
}

function cookieToken(request) {

    const raw =
        request.headers.get("cookie") || "";

    const values = raw.split(";")

        .map(value=>value.trim())

        .filter(value=>
            value.startsWith(COOKIE+"=")
        )

        .map(value=>
            value.slice(COOKIE.length+1)
        );

    if (

        values.length!==1 ||

        !/^[a-f0-9]{64}$/.test(values[0])

    ) {

        return null;
    }

    return values[0];
}

async function responseJson(response) {

    if (

        !/^application\/json(?:;|$)/i.test(
            response.headers.get(
                "content-type"
            ) || ""
        )

    ) {

        throw Error("INVALID_UPSTREAM_RESPONSE");
    }

    const reader =
        response.body?.getReader();

    if (!reader) {

        throw Error("EMPTY_UPSTREAM_RESPONSE");
    }

    const chunks = [];

    let total = 0;

    try {

        while (true) {

            const item = await reader.read();

            if (item.done) break;

            total += item.value.byteLength;

            if (total > 8*1024*1024) {

                await reader.cancel();

                throw Error("RESPONSE_TOO_LARGE");
            }

            chunks.push(item.value);
        }

    } finally {

        reader.releaseLock();
    }

    const bytes = new Uint8Array(total);

    let offset = 0;

    for (const chunk of chunks) {

        bytes.set(chunk,offset);

        offset += chunk.byteLength;
    }

    return JSON.parse(

        new TextDecoder(

            "utf-8",

            {fatal:true}

        ).decode(bytes)

    );
}

export function createCustomerReadGateway({

    existingFetch,

    upstreamFetch = fetch,

    now = Date.now

} = {}) {

    if (typeof existingFetch !== "function") {

        throw Error("EXISTING_GATEWAY_REQUIRED");
    }

    return async function handle(

        request,

        env,

        ctx

    ) {

        const url = new URL(request.url);

        if (url.pathname !== ROUTE) {

            return existingFetch(
                request,env,ctx
            );
        }

        if (

            url.origin !== ORIGIN ||

            url.href.length > 4096

        ) {

            return deny(
                400,"INVALID_REQUEST"
            );
        }

        if (request.method !== "GET") {

            return deny(
                405,"METHOD_NOT_ALLOWED"
            );
        }

        const origin =
            request.headers.get("origin");

        const site =
            request.headers.get("sec-fetch-site");

        if (

            (origin!==null && origin!==ORIGIN) ||

            (site!==null && site!=="same-origin")

        ) {

            return deny(
                403,"REQUEST_NOT_AUTHORIZED"
            );
        }

        if (

            request.headers.has("authorization") ||

            request.headers.has("transfer-encoding") ||

            request.headers.has("content-encoding") ||

            (
                request.headers.has("content-length") &&
                request.headers.get("content-length")!=="0"
            ) ||

            request.body!==null

        ) {

            return deny(
                400,"INVALID_REQUEST"
            );
        }

        const allowed =
            new Set(["id","limit","offset"]);

        const seen = new Set();

        for (const [key,value] of url.searchParams) {

            if (

                !allowed.has(key) ||

                seen.has(key)

            ) {

                return deny(
                    400,"INVALID_CUSTOMER_QUERY"
                );
            }

            seen.add(key);
        }

        const token = cookieToken(request);

        if (!token) {

            return deny(
                401,"SESSION_REQUIRED"
            );
        }

        const controller =
            new AbortController();

        const timer = setTimeout(

            ()=>controller.abort(),

            15000

        );

        try {

            const binding = hex(

                await crypto.subtle.digest(

                    "SHA-256",

                    encoder.encode(

                        "PAISARULE_BROWSER_BINDING_V1:"+
                        token

                    )
                )
            );

            if (

                request.headers.get(

                    "x-paisarule-session-binding"

                ) !== binding

            ) {

                return deny(
                    409,"SESSION_INVALID"
                );
            }

            const secretHex =
                env.PAISARULE_CUSTOMER_GATEWAY_SECRET;

            if (

                typeof secretHex!=="string" ||

                !/^[a-f0-9]{64}$/i.test(secretHex)

            ) {

                throw Error(
                    "CUSTOMER_GATEWAY_SECRET_REQUIRED"
                );
            }

            const keyBytes = Uint8Array.from(

                secretHex.match(/../g),

                value=>parseInt(value,16)

            );

            const key = await crypto.subtle.importKey(

                "raw",

                keyBytes,

                {
                    name:"HMAC",

                    hash:"SHA-256"
                },

                false,

                ["sign"]

            );

            const target =
                ROUTE + url.search;

            const authorization =
                "Bearer " + token;

            const timestamp =
                String(now());

            const nonce = hex(

                crypto.getRandomValues(
                    new Uint8Array(16)
                )

            );

            const canonical =
                JSON.stringify([

                    DOMAIN,

                    "GET",

                    target,

                    authorization,

                    timestamp,

                    nonce

                ]);

            const signature = hex(

                await crypto.subtle.sign(

                    "HMAC",

                    key,

                    encoder.encode(canonical)

                )
            );

            const response =
                await upstreamFetch(

                    API + target,

                    {

                        method:"GET",

                        redirect:"manual",

                        signal:controller.signal,

                        cache:"no-store",

                        headers:{

                            Accept:"application/json",

                            Authorization:authorization,

                            "X-Paisarule-Customer-Time":
                                timestamp,

                            "X-Paisarule-Customer-Nonce":
                                nonce,

                            "X-Paisarule-Customer-Signature":
                                signature

                        }
                    }
                );

            const data =
                await responseJson(response);

            if (response.status!==200) {

                const permitted = new Set([

                    "INVALID_CUSTOMER_QUERY",

                    "SESSION_REQUIRED",

                    "SESSION_INVALID",

                    "INVALID_REQUEST",

                    "REQUEST_NOT_AUTHORIZED",

                    "CUSTOMER_STORAGE_UNAVAILABLE"

                ]);

                if (

                    [400,401,403,503].includes(
                        response.status
                    ) &&

                    data?.success===false &&

                    permitted.has(data.error)

                ) {

                    return deny(

                        response.status,

                        data.error

                    );
                }

                throw Error(
                    "UNEXPECTED_UPSTREAM_STATUS"
                );
            }

            if (

                data?.success!==true ||

                !Array.isArray(data.data) ||

                data.data.length>1000

            ) {

                throw Error(
                    "INVALID_CUSTOMER_RESULT"
                );
            }

            return reply(200,{

                success:true,

                data:data.data,

                ...(Number.isSafeInteger(data.activeCustomerCount) &&
                    data.activeCustomerCount >= 0
                    ? {
                        activeCustomerCount:
                            data.activeCustomerCount
                    }
                    : {})

            });

        } catch {

            return deny(

                503,

                "CUSTOMER_STORAGE_UNAVAILABLE"

            );

        } finally {

            clearTimeout(timer);
        }
    };
}