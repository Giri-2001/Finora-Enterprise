const DOMAIN="PAISARULE_LOAN_DRAFT_GATEWAY_V1";
const HOST="api.paisarule.com";
const ORIGIN="https://paisarule.com";

export const MAX_BODY_BYTES=2101248;

export const ROUTES=Object.freeze([
    "/owner/storage/collections/save",
    "/owner/storage/collections/list",
    "/owner/storage/collections/recover",
    "/owner/storage/collections/quote",

    "/owner/storage/loans/draft/create",

    "/owner/storage/loans/draft/save",

    "/owner/storage/loans/draft/get",

    "/owner/storage/loans/draft/list", "/owner/storage/loans/draft/commit", "/owner/storage/loans/draft/recover", "/owner/storage/loans/draft/history", "/owner/storage/loans/draft/details", "/owner/storage/loans/draft/portfolio", "/owner/storage/loans/draft/confirmations", "/owner/storage/loans/draft/document-upload", "/owner/storage/loans/draft/document-download", "/owner/storage/loans/draft/document-recovery", "/owner/storage/loans/draft/document-preview", "/owner/storage/loans/draft/document-remove", "/owner/storage/loans/draft/rejected",
    "/owner/storage/loans/draft/reject"
]);

const encoder=new TextEncoder();

function hex(value){

    return Array.from(

        new Uint8Array(value),

        byte=>byte.toString(16).padStart(2,"0")

    ).join("");
}

async function sha256(value){

    return hex(
        await crypto.subtle.digest(
            "SHA-256",value
        )
    );
}

export async function signLoanDraft({

    secretHex,

    authorization,

    route,

    rawBody,

    trustedIp

}={}){

    if(
        typeof secretHex!=="string" ||
        !/^[a-f0-9]{64}$/.test(secretHex)
    ){

        throw Error("LOAN_SIGNING_SECRET_INVALID");
    }

    if(
        typeof authorization!=="string" ||
        !/^Bearer [a-f0-9]{64}$/.test(authorization) ||
        !ROUTES.includes(route) ||
        !(rawBody instanceof Uint8Array) ||
        rawBody.byteLength<1 ||
        rawBody.byteLength>(route.startsWith("/owner/storage/collections/")?32768:(route.endsWith("/rejected") || route.endsWith("/commit") || route.endsWith("/recover") || route.endsWith("/history") || route.endsWith("/details") || route.endsWith("/portfolio") || route.endsWith("/confirmations") || route.endsWith("/document-download") || route.endsWith("/document-recovery") || route.endsWith("/document-preview") || route.endsWith("/document-remove"))?1024:(route==="/owner/storage/loans/draft/reject"?8192:(route==="/owner/storage/loans/draft/document-upload"?11206656:MAX_BODY_BYTES))) ||
        typeof trustedIp!=="string" ||
        trustedIp.length<1 ||
        trustedIp.length>45 ||
        trustedIp!==trustedIp.trim() ||
        !/^[a-fA-F0-9:.]+$/.test(trustedIp)
    ){

        throw Error("INVALID_LOAN_SIGNING_INPUT");
    }

    const body=new Uint8Array(rawBody);

    const timestamp=String(
        Math.floor(Date.now()/1000)
    );

    if(!/^[0-9]{10}$/.test(timestamp)){

        throw Error("INVALID_GATEWAY_CLOCK");
    }

    const nonce=hex(
        crypto.getRandomValues(
            new Uint8Array(16)
        )
    );

    const keyBytes=Uint8Array.from(

        secretHex.match(/../g),

        item=>Number.parseInt(item,16)
    );

    let key;

    try{

        key=await crypto.subtle.importKey(

            "raw",

            keyBytes,

            {
                name:"HMAC",
                hash:"SHA-256"
            },

            false,

            ["sign"]
        );

    }finally{

        keyBytes.fill(0);
    }

    // Exact Railway canonical array.
    // Do not reorder or rename these fields.

    const canonical=JSON.stringify([

        DOMAIN,

        "POST",

        route,

        HOST,

        ORIGIN,

        "application/json",

        trustedIp,

        timestamp,

        nonce,

        await sha256(body),

        await sha256(
            encoder.encode(authorization)
        )
    ]);

    const signature=hex(
        await crypto.subtle.sign(

            "HMAC",

            key,

            encoder.encode(canonical)
        )
    );

    // Dedicated Loan transport header contract.
    // API router must extract these exact headers.

    return Object.freeze({

        "Content-Type":"application/json",

        "Authorization":authorization,

        "Origin":ORIGIN,

        "X-Paisarule-Loan-IP":trustedIp,

        "X-Paisarule-Loan-Timestamp":timestamp,

        "X-Paisarule-Loan-Nonce":nonce,

        "X-Paisarule-Loan-Signature":signature
    });
}