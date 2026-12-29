import {discardNotificationResponse,checkpointNotificationResponse} from "./paisaruleNotificationResponseCleanup.T7.mjs";
import {withNotificationDeadline,readNotificationBounded} from "./paisaruleNotificationDeadline.T7.mjs";
import {independentNotificationSecret} from "./paisaruleNotificationSecret.T7.mjs";
import { validateNotificationResponse } from "./paisaruleNotificationResponseContract.T7.mjs";
import { signNotificationRequest } from "./paisaruleNotificationGatewaySigner.T7.mjs";

const ORIGIN = "https://paisarule.com";

const API = "https://api.paisarule.com";

const COOKIE = "__Host-paisarule_owner";

const encoder = new TextEncoder();

const ROUTES = new Map([["/owner/notifications/customer",8192]]);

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

export function isNotificationRoute(path) {

    return ROUTES.has(path);
}

export function createNotificationGateway({

    fetchUpstream = (input,init) => globalThis.fetch(input,init)

} = {}) {

    return async function handle(request,env={}) {

        const url = new URL(request.url);

        if (!ROUTES.has(url.pathname)) {

            return deny(404,"ROUTE_NOT_FOUND");
        }

        if (
            env.PAISARULE_NOTIFICATION_RELEASE_APPROVED
                !== "1"
        ) {

            return deny(
                503,"NOTIFICATION_DISABLED"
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

        for (const h of request.headers.keys()) {
            if (h.startsWith("x-paisarule-notification-")) {
                return deny(403,"REQUEST_NOT_AUTHORIZED");
            }
        }

        const token = cookieToken(request);

        if (!token) {

            return deny(401,"SESSION_REQUIRED");
        }

        let runtimeStage = "INITIALIZE";
        let notificationDispatched=false;
try {
    return await withNotificationDeadline(async deadlineContext=>{
        const controller={signal:deadlineContext.signal};
        deadlineContext.checkpoint();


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

            let body, notificationRequest;

            try {

                body = await readNotificationBounded(request.body,limit,deadlineContext);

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
    deadlineContext.checkpoint();

    if(error?.message==="NOTIFICATION_DEADLINE_EXCEEDED"){
        throw error;
    }

    if(error?.message==="BODY_LIMIT_EXCEEDED"){
        return deny(413,"BODY_LIMIT_EXCEEDED");
    }

    return deny(400,"INVALID_BODY");
}

            notificationRequest = JSON.parse(
                new TextDecoder("utf-8",{fatal:true}).decode(body)
            );

            runtimeStage = "REQUEST_SIGNING";
            if(!independentNotificationSecret(env)) throw Error("NOTIFICATION_SECRET_DENIED");
deadlineContext.checkpoint();
const signed = await signNotificationRequest({
                    secretHex:env.PAISARULE_NOTIFICATION_GATEWAY_SECRET,
                    authorization:"Bearer "+token,
                    raw:body
                });
                const signedHeaders = signed.headers;
                body = signed.body;

            runtimeStage = "UPSTREAM_FETCH";
            deadlineContext.checkpoint();
notificationDispatched=true;
const upstream = await fetchUpstream(

                API + url.pathname,

                {

                    method:"POST",

                    headers:signedHeaders,

                    body,

                    redirect:"manual", credentials:"omit", cache:"no-store",

                    signal:controller.signal

                }
            );
            checkpointNotificationResponse(upstream,deadlineContext);

            if(upstream.redirected===true){
                discardNotificationResponse(upstream);
                throw Error("NOTIFICATION_REDIRECT_DENIED");
            }


            if (
                ![200,400,401,403,404,409,413,503]
                    .includes(upstream.status)
            ) {
                console.warn("PR_NOTIFICATION_GATEWAY_FAILURE=" +
                    JSON.stringify({
                        stage:"UPSTREAM_STATUS",
                        status:upstream.status
                    }));

                discardNotificationResponse(upstream);

                return deny(
                    503,"RECONCILIATION_REQUIRED"
                );
            }

            if (
                !upstream.headers.get("content-type")
                    ?.toLowerCase()
                    .split(";").slice(0,1).some(value=>value.trim().toLowerCase()==="application/json")
            ) {
                console.warn("PR_NOTIFICATION_GATEWAY_FAILURE=" +
                    JSON.stringify({
                        stage:"UPSTREAM_CONTENT_TYPE",
                        status:upstream.status
                    }));

                discardNotificationResponse(upstream);

                return deny(
                    503,"RECONCILIATION_REQUIRED"
                );
            }

            runtimeStage = "UPSTREAM_BODY";
            const responseBytes =
                await readNotificationBounded(upstream.body,131072,deadlineContext);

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
                console.warn("PR_NOTIFICATION_GATEWAY_FAILURE=" +
                    JSON.stringify({
                        stage:"UPSTREAM_RESPONSE_SHAPE"
                    }));

                return deny(
                    503,"RECONCILIATION_REQUIRED"
                );
            }

            deadlineContext.checkpoint();
return reply(upstream.status,validateNotificationResponse(notificationRequest,upstream.status,data));


        deadlineContext.checkpoint();
    });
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

            console.warn("PR_NOTIFICATION_GATEWAY_FAILURE=" +
                JSON.stringify({
                    stage:runtimeStage,
                    category
                }));

            return deny(503,notificationDispatched?"RECONCILIATION_REQUIRED":"NOTIFICATION_UNAVAILABLE");

        
}
    };
}