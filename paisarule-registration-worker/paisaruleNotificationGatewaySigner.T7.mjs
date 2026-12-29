export const ROUTE = "/owner/notifications/customer";
export const DOMAIN = "PAISARULE_NOTIFICATION_GATEWAY_V1";
export const MAX_BODY = 8192;

const encoder = new TextEncoder();

function hex(bytes) {
    return Array.from(
        new Uint8Array(bytes),
        value => value.toString(16).padStart(2,"0")
    ).join("");
}

export async function signNotificationRequest({
    authorization,
    raw,
    secretHex,
    now = Date.now,
    cryptoImpl = globalThis.crypto
} = {}) {
    if (
        typeof authorization !== "string" ||
        !/^Bearer [a-f0-9]{64}$/.test(authorization)
    ) {
        throw Error("NOTIFICATION_SESSION_REQUIRED");
    }

    if (
        typeof secretHex !== "string" ||
        !/^[a-f0-9]{64}$/i.test(secretHex)
    ) {
        throw Error("NOTIFICATION_GATEWAY_SECRET_REQUIRED");
    }

    if (
        !(raw instanceof Uint8Array) ||
        raw.byteLength === 0 ||
        raw.byteLength > MAX_BODY
    ) {
        throw Error("INVALID_NOTIFICATION_BODY");
    }

    if (
        !cryptoImpl?.subtle ||
        typeof cryptoImpl.getRandomValues !== "function"
    ) {
        throw Error("NOTIFICATION_CRYPTO_REQUIRED");
    }

    const timestamp = String(now());

    if (!/^\d{13}$/.test(timestamp)) {
        throw Error("INVALID_NOTIFICATION_TIMESTAMP");
    }

    // Snapshot the exact bytes before any asynchronous work.
    const body = Uint8Array.from(raw);

    const nonce = hex(
        cryptoImpl.getRandomValues(new Uint8Array(16))
    );

    const bodyHash = hex(
        await cryptoImpl.subtle.digest("SHA-256",body)
    );

    const canonical = JSON.stringify([
        DOMAIN,
        "POST",
        ROUTE,
        authorization,
        timestamp,
        nonce,
        bodyHash
    ]);

    const key = await cryptoImpl.subtle.importKey(
        "raw",
        Uint8Array.from(
            secretHex.match(/../g),
            value => parseInt(value,16)
        ),
        {name:"HMAC",hash:"SHA-256"},
        false,
        ["sign"]
    );

    const signature = hex(
        await cryptoImpl.subtle.sign(
            "HMAC",
            key,
            encoder.encode(canonical)
        )
    );

    return {
        body,
        headers: Object.freeze({
            "Accept":"application/json",
            "Content-Type":"application/json; charset=utf-8",
            "Authorization":authorization,
            "X-Paisarule-Notification-Time":timestamp,
            "X-Paisarule-Notification-Nonce":nonce,
            "X-Paisarule-Notification-Signature":signature
        })
    };
}