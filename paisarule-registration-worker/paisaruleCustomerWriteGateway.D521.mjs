import {
    signCustomerWrite
} from "./paisaruleCustomerWriteSigner.D521.mjs";

const ORIGIN = "https://paisarule.com";

const API = "https://api.paisarule.com";

const COOKIE = "__Host-paisarule_owner";

const encoder = new TextEncoder();

const ROUTES = new Map([

    ["/owner/storage/customers/save",1024],

    ["/owner/storage/customers/draft/patch",4096],

    ["/owner/storage/customers/draft/recover",1024],

    ["/owner/storage/customers/draft/discover",1024],
    ["/owner/storage/customers/draft/cancel",1024],
    ["/owner/storage/customers/update",1024],
    ["/owner/storage/customers/draft/edit/start",1024],
    ["/owner/storage/customers/draft/edit/recover",1024],
    ["/owner/storage/customers/draft/edit/discover",1024]

]);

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

    const values = (
        request.headers.get("cookie") || ""
    )

        .split(";")

        .map(value=>value.trim())

        .filter(value=>
            value.startsWith(COOKIE+"=")
        )

        .map(value=>
            value.slice(COOKIE.length+1)
        );

    if (
        values.length !== 1 ||
        !/^[a-f0-9]{64}$/.test(values[0])
    ) {

        return null;
    }

    return values[0];
}

async function bindingFor(token) {

    const hash = await crypto.subtle.digest(

        "SHA-256",

        encoder.encode(

            "PAISARULE_BROWSER_BINDING_V1:" +
            token

        )
    );

    return Array.from(

        new Uint8Array(hash),

        byte=>byte.toString(16).padStart(2,"0")

    ).join("");
}

async function readBounded(body,limit) {

    if (!body) {

        throw Error("BODY_REQUIRED");
    }

    const reader = body.getReader();

    const chunks=[];

    let size=0;

    try {

        while (true) {

            const {done,value} =
                await reader.read();

            if (done) {
                break;
            }

            size += value.byteLength;

            if (size > limit) {

                throw Error("BODY_LIMIT_EXCEEDED");
            }

            chunks.push(value);
        }

    } catch(error) {

        reader.cancel().catch(()=>{});

        throw error;

    } finally {

        reader.releaseLock();
    }

    if (!size) {

        throw Error("EMPTY_BODY");
    }

    const result = new Uint8Array(size);

    let offset=0;

    for (const chunk of chunks) {

        result.set(chunk,offset);

        offset+=chunk.byteLength;
    }

    return result;
}

export function isCustomerWriteRoute(path) {

    return ROUTES.has(path);
}

export function createCustomerWriteGateway({

    fetchUpstream = (input,init) => globalThis.fetch(input,init)

} = {}) {

    return async function handle(request,env={}) {

        const url = new URL(request.url);

        if (!ROUTES.has(url.pathname)) {

            return deny(404,"ROUTE_NOT_FOUND");
        }

        if (
            env.PAISARULE_CUSTOMER_WRITE_GATEWAY_ENABLED
                !== "1"
        ) {

            return deny(
                503,"CUSTOMER_WRITE_DISABLED"
            );
        }

        if (
            url.origin !== ORIGIN ||
            url.search ||
            request.method !== "POST"
        ) {

            return deny(400,"INVALID_REQUEST");
        }

        if (
            request.headers.get("origin") !== ORIGIN ||
            request.headers.get("sec-fetch-site")
                !== "same-origin"
        ) {

            return deny(
                403,"REQUEST_NOT_AUTHORIZED"
            );
        }

        if (
            request.headers.has("authorization") ||
            request.headers.has("content-encoding") ||
            request.headers.has("transfer-encoding") ||
            request.headers.get("content-type")
                ?.split(";")[0].trim().toLowerCase()
                !== "application/json"
        ) {

            return deny(400,"INVALID_REQUEST");
        }

        const token = cookieToken(request);

        if (!token) {

            return deny(401,"SESSION_REQUIRED");
        }

        let runtimeStage = "INITIALIZE";
        const controller =
            new AbortController();

        const timer = setTimeout(

            ()=>controller.abort(),

            15000

        );

        try {

            runtimeStage = "SESSION_BINDING";
            const binding = await bindingFor(token);

            if (
                request.headers.get(
                    "x-paisarule-session-binding"
                ) !== binding
            ) {

                return deny(409,"SESSION_INVALID");
            }

            const limit =
                ROUTES.get(url.pathname);

            const declared =
                request.headers.get("content-length");

            if (
                declared !== null &&
                (
                    !/^[0-9]+$/.test(declared) ||
                    Number(declared)<1 ||
                    Number(declared)>limit
                )
            ) {

                return deny(413,"INVALID_BODY_SIZE");
            }

            let body;

            try {

                body = await readBounded(
                    request.body,
                    limit
                );

                if (
                    declared !== null &&
                    body.byteLength !== Number(declared)
                ) {

                    return deny(
                        400,"BODY_LENGTH_MISMATCH"
                    );
                }

                JSON.parse(

                    new TextDecoder(

                        "utf-8",

                        {fatal:true}

                    ).decode(body)

                );

            } catch(error) {

                return deny(400,"INVALID_BODY");
            }

            runtimeStage = "REQUEST_SIGNING";
            const signedHeaders =
                await signCustomerWrite({

                    secretHex:
                        env.PAISARULE_CUSTOMER_WRITE_GATEWAY_SECRET,

                    authorization:
                        "Bearer "+token,

                    route:url.pathname,

                    rawBody:body

                });

            runtimeStage = "UPSTREAM_FETCH";
            const upstream = await fetchUpstream(

                API + url.pathname,

                {

                    method:"POST",

                    headers:signedHeaders,

                    body,

                    redirect:"manual",

                    signal:controller.signal

                }
            );

            if (
                ![200,400,401,403,404,409,413,503]
                    .includes(upstream.status)
            ) {
                console.warn("PR_CUSTOMER_GATEWAY_FAILURE=" +
                    JSON.stringify({
                        stage:"UPSTREAM_STATUS",
                        status:upstream.status
                    }));

                return deny(
                    503,"RECONCILIATION_REQUIRED"
                );
            }

            if (
                !upstream.headers.get("content-type")
                    ?.toLowerCase()
                    .startsWith("application/json")
            ) {
                console.warn("PR_CUSTOMER_GATEWAY_FAILURE=" +
                    JSON.stringify({
                        stage:"UPSTREAM_CONTENT_TYPE",
                        status:upstream.status
                    }));

                return deny(
                    503,"RECONCILIATION_REQUIRED"
                );
            }

            runtimeStage = "UPSTREAM_BODY";
            const responseBytes =
                await readBounded(

                    upstream.body,

                    131072

                );

            runtimeStage = "UPSTREAM_JSON";
            const data = JSON.parse(

                new TextDecoder(
                    "utf-8",
                    {fatal:true}
                ).decode(responseBytes)

            );

            if (
                !data ||
                typeof data !== "object" ||
                Array.isArray(data)
            ) {
                console.warn("PR_CUSTOMER_GATEWAY_FAILURE=" +
                    JSON.stringify({
                        stage:"UPSTREAM_RESPONSE_SHAPE"
                    }));

                return deny(
                    503,"RECONCILIATION_REQUIRED"
                );
            }

            return reply(upstream.status,data);

        } catch(error) {

            const category =
                error?.message === "WRITE_SIGNING_SECRET_INVALID"
                    ? "SIGNING_SECRET_INVALID"
                    : error?.name === "AbortError"
                        ? "ABORTED"
                        : error?.name === "TypeError"
                            ? "TYPE_ERROR"
                            : error?.name === "SyntaxError"
                                ? "SYNTAX_ERROR"
                                : "OTHER";

            console.warn("PR_CUSTOMER_GATEWAY_FAILURE=" +
                JSON.stringify({
                    stage:runtimeStage,
                    category
                }));

            return deny(

                503,

                "RECONCILIATION_REQUIRED"

            );

        } finally {

            clearTimeout(timer);
        }
    };
}