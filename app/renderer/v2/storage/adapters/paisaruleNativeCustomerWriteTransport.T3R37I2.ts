import {
    isNativeCustomerPlatform
} from "./paisaruleCloudCustomerTransport.D521";

const PREFIX =
    "https://paisarule.com/owner/storage/customers/";

const OPERATIONS = new Set([
    "save",
    "update",
    "draft/patch",
    "draft/recover",
    "draft/discover",
    "draft/cancel",
    "draft/edit/start",
    "draft/edit/recover",
    "draft/edit/discover",
    "media/start",
    "media/status",
    "media/part",
    "media/finish",
    "media/replace"
]);

const PART_BYTES = 5242880;

type NativeWriteBridge = {
    write(
        operation: string,
        payload: Record<string,unknown>,
        binding: string
    ): Promise<unknown>;
};

function bridge(): NativeWriteBridge {

    if (!isNativeCustomerPlatform())
        throw Error("NATIVE_CUSTOMER_PLATFORM_REQUIRED");

    const current = window as unknown as {
        paisaruleNativeCustomers?: NativeWriteBridge;
    };

    const value = current.paisaruleNativeCustomers;

    if (!value)
        throw Error("NATIVE_CUSTOMER_WRITE_UNAVAILABLE");

    if (typeof value.write !== "function")
        throw Error("NATIVE_CUSTOMER_WRITE_UNAVAILABLE");

    return value;
}

export function nativeCustomerWritePlatform(): boolean {

    try {
        bridge();
        return true;
    } catch {
        return false;
    }
}

function record(
    value: unknown
): Record<string,unknown> {

    if (!value) throw Error("INVALID_CUSTOMER_PAYLOAD");

    if (typeof value !== "object")
        throw Error("INVALID_CUSTOMER_PAYLOAD");

    if (Array.isArray(value))
        throw Error("INVALID_CUSTOMER_PAYLOAD");

    return value as Record<string,unknown>;
}

function privateField(value: unknown): boolean {

    const forbidden = new Set([
        "authorization","bearer","token","sessiontoken",
        "accesstoken","refreshtoken","cookie","password",
        "secret","secrethex","signingsecret","apikey",
        "__proto__","constructor","prototype"
    ]);

    const stack: unknown[] = [value];

    while (stack.length) {

        const item = stack.pop();

        if (!item) continue;

        if (typeof item !== "object") continue;

        for (const [key,child] of Object.entries(item)) {

            const lower = key.toLowerCase();

            const normalized =
                lower.replace(/[-_]/g,"");

            if (forbidden.has(lower)) return true;

            if (forbidden.has(normalized)) return true;

            stack.push(child);
        }
    }

    return false;
}

function uncertain(operation:string): Response {

    return new Response(
        JSON.stringify({
            success:false,
            error:operation.startsWith("media/")
                ? "MEDIA_RECONCILIATION_REQUIRED"
                : "RECONCILIATION_REQUIRED"
        }),
        {
            status:503,
            headers:{
                "Content-Type":"application/json",
                "Cache-Control":"no-store"
            }
        }
    );
}

async function originalBytes(
    body: BodyInit | null | undefined
): Promise<Uint8Array> {

    let bytes: Uint8Array;

    if (body instanceof ArrayBuffer) {

        bytes = new Uint8Array(body);

    } else if (ArrayBuffer.isView(body)) {

        bytes = new Uint8Array(
            body.buffer,
            body.byteOffset,
            body.byteLength
        );

    } else if (
        typeof Blob !== "undefined" &&
        body instanceof Blob
    ) {

        bytes = new Uint8Array(
            await body.arrayBuffer()
        );

    } else {

        throw Error("ORIGINAL_BINARY_REQUIRED");
    }

    if (bytes.byteLength < 1)
        throw Error("INVALID_ORIGINAL_BINARY");

    if (bytes.byteLength > PART_BYTES)
        throw Error("INVALID_ORIGINAL_BINARY");

    return Uint8Array.from(bytes);
}

/*
 * Native-only compatibility adapter for the three existing
 * Website Customer transports.
 *
 * No browser fetch call, cookie or bearer access.
 * No generic URL forwarding.
 */
export async function nativeCustomerWriteFetch(
    input: RequestInfo | URL,
    init?: RequestInit
): Promise<Response> {

    const current = bridge();

    if (typeof input !== "string")
        throw Error("NATIVE_CUSTOMER_ROUTE_DENIED");

    if (!input.startsWith(PREFIX))
        throw Error("NATIVE_CUSTOMER_ROUTE_DENIED");

    const operation = input.slice(PREFIX.length);

    if (!OPERATIONS.has(operation))
        throw Error("NATIVE_CUSTOMER_ROUTE_DENIED");

    if (!init)
        throw Error("INVALID_CUSTOMER_REQUEST");

    if (init.method !== "POST")
        throw Error("INVALID_CUSTOMER_METHOD");

    if (init.signal?.aborted)
        throw Error("NATIVE_CUSTOMER_REQUEST_ABORTED");

    const headers = new Headers(init.headers);

    const binding =
        headers.get("X-Paisarule-Session-Binding");

    if (!binding)
        throw Error("CUSTOMER_SESSION_REQUIRED");

    if (!/^[a-f0-9]{64}$/.test(binding))
        throw Error("CUSTOMER_SESSION_REQUIRED");

    const part = operation === "media/part";

    const allowedHeaders = new Set([
        "content-type",
        "x-paisarule-session-binding",
        ...(part ? [
            "x-paisarule-media-id",
            "x-paisarule-draft-id",
            "x-paisarule-media-part-number",
            "x-paisarule-part-sha256"
        ] : [])
    ]);

    headers.forEach((_value,key)=>{

        if (!allowedHeaders.has(key))
            throw Error("CUSTOMER_HEADER_DENIED");
    });

    let payload: Record<string,unknown>;

    if (part) {

        if (headers.get("Content-Type") !==
                "application/octet-stream")
            throw Error("INVALID_MEDIA_CONTENT_TYPE");

        const rawPart =
            headers.get("X-Paisarule-Media-Part-Number");

        if (!rawPart)
            throw Error("INVALID_MEDIA_PART");

        if (!/^[1-9][0-9]{0,4}$/.test(rawPart))
            throw Error("INVALID_MEDIA_PART");

        const partNumber = Number(rawPart);

        if (partNumber > 10000)
            throw Error("INVALID_MEDIA_PART");

        payload = {
            mediaId:headers.get("X-Paisarule-Media-Id"),
            draftId:headers.get("X-Paisarule-Draft-Id"),
            partNumber,
            sha256:headers.get("X-Paisarule-Part-Sha256"),
            bytes:await originalBytes(init.body)
        };

    } else {

        if (headers.get("Content-Type") !==
                "application/json")
            throw Error("INVALID_CUSTOMER_CONTENT_TYPE");

        if (typeof init.body !== "string")
            throw Error("INVALID_CUSTOMER_PAYLOAD");

        const limit =
            operation.startsWith("media/") ||
            operation === "draft/patch"
                ? 4096
                : 1024;

        if (new TextEncoder().encode(init.body).length > limit)
            throw Error("CUSTOMER_REQUEST_TOO_LARGE");

        payload = record(JSON.parse(init.body));

        if (privateField(payload))
            throw Error("INVALID_PRIVATE_FIELD");
    }

    if (init.signal?.aborted)
        throw Error("NATIVE_CUSTOMER_REQUEST_ABORTED");

    if (bridge() !== current)
        throw Error("NATIVE_CUSTOMER_CONTEXT_CHANGED");

    try {

        const result = record(
            await current.write(
                operation,
                payload,
                binding
            )
        );

        if (init.signal?.aborted)
            return uncertain(operation);

        if (bridge() !== current)
            return uncertain(operation);

        const status = result.httpStatus;

        if (typeof status !== "number")
            return uncertain(operation);

        if (!Number.isInteger(status))
            return uncertain(operation);

        if (status < 200)
            return uncertain(operation);

        if (status > 599)
            return uncertain(operation);

        if (status === 204 || status === 205)
            return uncertain(operation);

        if (status >= 300 && status < 400)
            return uncertain(operation);

        const body = record(result.body);

        if (privateField(body))
            return uncertain(operation);

        return new Response(JSON.stringify(body),{
            status,
            headers:{
                "Content-Type":"application/json",
                "Cache-Control":"no-store"
            }
        });

    } catch {

        return uncertain(operation);
    }
}