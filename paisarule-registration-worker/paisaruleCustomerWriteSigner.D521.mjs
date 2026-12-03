const DOMAIN = "PAISARULE_CUSTOMER_WRITE_V1";

const ROUTE = "/owner/storage/customers/save";

const ROUTE_LIMITS = new Map([

    [ROUTE,1024],

    ["/owner/storage/customers/draft/patch",4096],

    ["/owner/storage/customers/draft/recover",1024],

    ["/owner/storage/customers/draft/discover",1024],
    ["/owner/storage/customers/draft/cancel",1024],
    ["/owner/storage/customers/update",1024],
    ["/owner/storage/customers/draft/edit/start",1024],
    ["/owner/storage/customers/draft/edit/recover",1024],
    ["/owner/storage/customers/draft/edit/discover",1024]

]);

const HEX64 = /^[a-f0-9]{64}$/;

const encoder = new TextEncoder();

function hex(bytes) {

    return Array.from(
        new Uint8Array(bytes),
        b => b.toString(16).padStart(2,"0")
    ).join("");
}

function secretBytes(secret) {

    if (
        typeof secret !== "string" ||
        !HEX64.test(secret)
    ) {
        throw Error("WRITE_SIGNING_SECRET_INVALID");
    }

    return Uint8Array.from(
        secret.match(/../g),
        value => parseInt(value,16)
    );
}

export async function signCustomerWrite({
    secretHex,
    authorization,
    rawBody,
    route = ROUTE
}) {

    if (
        typeof authorization !== "string" ||
        !/^Bearer [a-f0-9]{64}$/.test(authorization) ||
        !(rawBody instanceof Uint8Array) ||
        rawBody.byteLength < 1 ||
        (!ROUTE_LIMITS.has(route) || rawBody.byteLength > ROUTE_LIMITS.get(route))
    ) {
        throw Error("WRITE_SIGNING_INPUT_INVALID");
    }

    const timestamp = String(Date.now());

    const nonce = hex(
        crypto.getRandomValues(
            new Uint8Array(32)
        )
    );

    const bodyHash = hex(
        await crypto.subtle.digest(
            "SHA-256",
            rawBody
        )
    );

    const canonical = JSON.stringify([
        DOMAIN,
        "POST",
        route,
        authorization,
        timestamp,
        nonce,
        bodyHash
    ]);

    const key = await crypto.subtle.importKey(
        "raw",
        secretBytes(secretHex),
        {
            name:"HMAC",
            hash:"SHA-256"
        },
        false,
        ["sign"]
    );

    const signature = hex(
        await crypto.subtle.sign(
            "HMAC",
            key,
            encoder.encode(canonical)
        )
    );

    return Object.freeze({

        "authorization":authorization,

        "content-type":"application/json",

        "x-pr-write-timestamp":timestamp,

        "x-pr-write-nonce":nonce,

        "x-pr-write-body-sha256":bodyHash,

        "x-pr-write-signature":signature

    });
}