import {

    signLoanDraft,

    MAX_BODY_BYTES,

    ROUTES

} from "../../paisarule-registration-worker/paisaruleLoanDraftSigner.D521.mjs";

import {
    resolveNativeLoanRoute
} from "./nativeLoanRouteContract.T4R3C.mjs";

const ORIGIN="https://paisarule.com";

const API="https://api.paisarule.com";

const COOKIE="__Host-paisarule_owner";

const encoder=new TextEncoder();

const ALLOWED_STATUS=new Set([

    200,201,400,401,403,404,409,413,503
]);

const MAX_RESPONSE_BYTES=2162688;

function reply(status,data){

    return new Response(
        JSON.stringify(data),

        {
            status,

            headers:{

                "Content-Type":
                    "application/json; charset=utf-8",

                "Cache-Control":"no-store, private",

                "Pragma":"no-cache",

                "Vary":"Cookie",

                "X-Content-Type-Options":"nosniff",

                "Referrer-Policy":"no-referrer"
            }
        }
    );
}

function deny(status,error){

    return reply(status,{
        success:false,
        error
    });
}

function reconciliation(){

    return reply(503,{

        success:false,

        error:"RECONCILIATION_REQUIRED",

        recoveryRequired:true,

        automaticRetry:false
    });
}

function cookieToken(request){

    const values=(
        request.headers.get("cookie")||""
    )

        .split(";")

        .map(value=>value.trim())

        .filter(value=>
            value.startsWith(COOKIE+"=")
        )

        .map(value=>
            value.slice(COOKIE.length+1)
        );

    if(
        values.length!==1 ||
        !/^[a-f0-9]{64}$/.test(values[0])
    ){

        return null;
    }

    return values[0];
}

async function bindingFor(token){

    const hash=await crypto.subtle.digest(

        "SHA-256",

        encoder.encode(
            "PAISARULE_BROWSER_BINDING_V1:"+
            token
        )
    );

    return Array.from(

        new Uint8Array(hash),

        byte=>byte.toString(16).padStart(2,"0")

    ).join("");
}

async function readBounded(body,limit,signal){

    if(!body){

        throw Error("BODY_REQUIRED");
    }

    const reader=body.getReader();

    const chunks=[];

    let size=0;

    const cancel=()=>{

        reader.cancel().catch(()=>{});
    };

    signal?.addEventListener(
        "abort",cancel,{once:true}
    );

    try{

        if(signal?.aborted){

            throw Error("REQUEST_ABORTED");
        }

        while(true){

            const {done,value}=
                await reader.read();

            if(signal?.aborted){

                throw Error("REQUEST_ABORTED");
            }

            if(done)break;

            size+=value.byteLength;

            if(size>limit){

                throw Error("BODY_LIMIT_EXCEEDED");
            }

            chunks.push(
                new Uint8Array(value)
            );
        }

    }catch(error){

        cancel();

        throw error;

    }finally{

        signal?.removeEventListener(
            "abort",cancel
        );

        reader.releaseLock();
    }

    if(size<1){

        throw Error("EMPTY_BODY");
    }

    const output=new Uint8Array(size);

    let offset=0;

    for(const chunk of chunks){

        output.set(chunk,offset);

        offset+=chunk.byteLength;
    }

    return output;
}

export function isLoanDraftRoute(path){

    return ROUTES.includes(path);
}

export function createNativeLoanGateway({

    verifyNativeSession,

    fetchUpstream=(input,init)=>
        globalThis.fetch(input,init)

}={}){

    if(typeof verifyNativeSession!=="function"){

        throw Error("NATIVE_SESSION_AUTHORITY_REQUIRED");
    }

    if(typeof fetchUpstream!=="function"){

        throw Error("LOAN_UPSTREAM_REQUIRED");
    }

    return async function handle(request,env={}){

        const originalPath=resolveNativeLoanRoute(
            request.url,
            request.method
        );

        if(!originalPath){
            return deny(404,"NATIVE_LOAN_ROUTE_DENIED");
        }

        if(env.PAISARULE_NATIVE_LOAN_GATEWAY_ENABLED!=="1"){
            return deny(503,"NATIVE_LOAN_NOT_RELEASED");
        }

        const url=new URL(ORIGIN+originalPath);

        if(!isLoanDraftRoute(url.pathname)){

            return deny(404,"ROUTE_NOT_FOUND");
        }

        if(
            env.PAISARULE_LOAN_DRAFT_GATEWAY_ENABLED!=="1"
        ){

            return deny(
                503,"LOAN_CLOUD_NOT_RELEASED"
            );
        }

        if(
            url.origin!==ORIGIN ||
            url.search ||
            url.hash ||
            request.method!=="POST"
        ){

            return deny(400,"INVALID_REQUEST");
        }

        if(
            [
                "cookie",
                "origin",
                "sec-fetch-site",
                "sec-fetch-mode",
                "sec-fetch-dest"
            ].some(name=>request.headers.has(name))
        ){

            return deny(
                403,"REQUEST_NOT_AUTHORIZED"
            );
        }

        if(
            request.headers.has("content-encoding") ||
            request.headers.has("transfer-encoding") ||
            request.headers.get("content-type")
                ?.split(";")[0].trim().toLowerCase()!==
                    "application/json"
        ){

            return deny(400,"INVALID_REQUEST");
        }

        // Browser supplied signing headers
        // must never be forwarded or trusted.

        for(const name of request.headers.keys()){

            if(name.startsWith("x-paisarule-loan-")){

                return deny(
                    400,"UNTRUSTED_SIGNING_HEADER"
                );
            }
        }

        if(
            url.pathname.endsWith("/commit") &&
            env.PAISARULE_LOAN_FINAL_COMMIT_GATEWAY_ENABLED!=="1"
        ){

            return deny(
                503,"FINAL_LOAN_NOT_RELEASED"
            );
        }

        const auth=request.headers.get("authorization")??"";

        const tokenMatch=/^Bearer ([a-f0-9]{64})$/.exec(auth);

        const token=tokenMatch?.[1]??null;

        const nativeBinding=request.headers.get(
            "x-paisarule-session-binding"
        );

        if(!token){

            return deny(401,"SESSION_REQUIRED");
        }

        // Trust this header only at Cloudflare's
        // public ingress. Never trust X-Forwarded-For.

        const trustedIp=
            request.headers.get("cf-connecting-ip");

        if(
            typeof trustedIp!=="string" ||
            trustedIp.length<1 ||
            trustedIp.length>45 ||
            !/^[a-fA-F0-9:.]+$/.test(trustedIp)
        ){

            return deny(
                403,"TRUSTED_INGRESS_REQUIRED"
            );
        }

        const controller=new AbortController();

        const timer=setTimeout(
            ()=>controller.abort(),
            30000
        );

        let forwarded=false;

        try{

            const nativeDigest=await crypto.subtle.digest(
                "SHA-256",
                encoder.encode(
                    "PAISARULE_NATIVE_BINDING_V1:"+token
                )
            );

            const expectedBinding=Array.from(
                new Uint8Array(nativeDigest),
                value=>value.toString(16).padStart(2,"0")
            ).join("");

            if(nativeBinding!==expectedBinding){
                return deny(409,"SESSION_INVALID");
            }

            const session=await verifyNativeSession({
                authorization:auth,
                binding:nativeBinding,
                request,
                env,
                signal:controller.signal
            });

            if(session?.success!==true){
                return deny(401,"SESSION_INVALID");
            }

            if(session.status!=="OWNER_SESSION_VALID"){
                return deny(401,"SESSION_INVALID");
            }

            if(session.role!=="OWNER"){
                return deny(401,"SESSION_INVALID");
            }

            if(session.binding!==nativeBinding){
                return deny(401,"SESSION_INVALID");
            }

            for(const key of [
                "ownerId",
                "businessId",
                "branchId"
            ]){
                if(typeof session[key]!=="string"){
                    return deny(401,"SESSION_INVALID");
                }

                if(session[key].trim().length===0){
                    return deny(401,"SESSION_INVALID");
                }
            }

            const limit=url.pathname.startsWith("/owner/storage/collections/")?32768:url.pathname.endsWith("/get") ||
                url.pathname.endsWith("/list") || url.pathname.endsWith("/rejected") || url.pathname.endsWith("/commit") || url.pathname.endsWith("/recover") || url.pathname.endsWith("/history") || url.pathname.endsWith("/details") || url.pathname.endsWith("/portfolio") || url.pathname.endsWith("/confirmations") || url.pathname.endsWith("/document-download") || url.pathname.endsWith("/document-recovery") || url.pathname.endsWith("/document-preview") || url.pathname.endsWith("/document-remove")
                    ?1024:(url.pathname==="/owner/storage/loans/draft/reject"?8192:(url.pathname==="/owner/storage/loans/draft/document-upload"?11206656:MAX_BODY_BYTES));

            const declared=
                request.headers.get("content-length");

            if(
                declared!==null &&
                (
                    !/^[0-9]+$/.test(declared) ||
                    Number(declared)<1 ||
                    Number(declared)>limit
                )
            ){

                return deny(
                    413,"INVALID_BODY_SIZE"
                );
            }

            let body;

            try{

                body=await readBounded(
                    request.body,
                    limit,
                    controller.signal
                );

                if(
                    declared!==null &&
                    body.byteLength!==Number(declared)
                ){

                    return deny(
                        400,"BODY_LENGTH_MISMATCH"
                    );
                }

                const parsed=JSON.parse(

                    new TextDecoder(
                        "utf-8",
                        {fatal:true}
                    ).decode(body)
                );

                if(
                    !parsed ||
                    typeof parsed!=="object" ||
                    Array.isArray(parsed)
                ){

                    return deny(
                        400,"INVALID_BODY"
                    );
                }

            }catch(error){

                return deny(

                    error.message==="BODY_LIMIT_EXCEEDED"
                        ?413:400,

                    "INVALID_BODY"
                );
            }

            const signedHeaders=
                await signLoanDraft({

                    secretHex:
                        env.PAISARULE_LOAN_DRAFT_GATEWAY_SECRET,

                    authorization:"Bearer "+token,

                    route:url.pathname,

                    rawBody:body,

                    trustedIp
                });

            if(controller.signal.aborted){

                return deny(
                    503,"LOAN_GATEWAY_UNAVAILABLE"
                );
            }

            forwarded=true;

            // No automatic retry.
            // No redirect following.
            // Never forward cookies to Railway.

            const upstream=await fetchUpstream(

                API+url.pathname,

                {
                    method:"POST",

                    headers:signedHeaders,

                    body,

                    redirect:"manual",

                    signal:controller.signal
                }
            );

            if(
                !ALLOWED_STATUS.has(upstream.status) ||
                upstream.headers.get("content-type")
                    ?.split(";")[0]
                    .trim().toLowerCase()!==
                        "application/json"
            ){

                await upstream.body?.cancel()
                    .catch(()=>{});

                return reconciliation();
            }

            const bytes=await readBounded(

                upstream.body, (url.pathname.endsWith("/document-download") || url.pathname.endsWith("/document-preview")) ? 11206656 : MAX_RESPONSE_BYTES,

                controller.signal
            );

            const data=JSON.parse(

                new TextDecoder(
                    "utf-8",
                    {fatal:true}
                ).decode(bytes)
            );

            if(
                !data ||
                typeof data!=="object" ||
                Array.isArray(data) ||
                typeof data.success!=="boolean" ||
                (
                    (upstream.status===200 ||
                     upstream.status===201)
                        !==data.success
                )
            ){

                return reconciliation();
            }

            return reply(
                upstream.status,data
            );

        }catch{

            if(forwarded){

                return reconciliation();
            }

            return deny(
                503,"LOAN_GATEWAY_UNAVAILABLE"
            );

        }finally{

            clearTimeout(timer);
        }
    };
}
