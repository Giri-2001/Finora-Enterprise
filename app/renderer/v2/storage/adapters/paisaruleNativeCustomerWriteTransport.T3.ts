import {
    isNativeCustomerPlatform,
    readNativeCustomerOwnerSession
} from "./paisaruleCloudCustomerTransport.D521";

const OPERATIONS = Object.freeze({
    "/owner/storage/customers/save": "save",
    "/owner/storage/customers/update": "update",
    "/owner/storage/customers/draft/patch": "draft/patch",
    "/owner/storage/customers/draft/recover": "draft/recover",
    "/owner/storage/customers/draft/discover": "draft/discover",
    "/owner/storage/customers/draft/cancel": "draft/cancel",
    "/owner/storage/customers/draft/edit/start": "draft/edit/start",
    "/owner/storage/customers/draft/edit/recover": "draft/edit/recover",
    "/owner/storage/customers/draft/edit/discover": "draft/edit/discover",
    "/owner/storage/customers/media/start": "media/start",
    "/owner/storage/customers/media/status": "media/status",
    "/owner/storage/customers/media/part": "media/part",
    "/owner/storage/customers/media/finish": "media/finish",
    "/owner/storage/customers/media/replace": "media/replace"
} as const);

type NativeWriteBridge = Readonly<{
    write: (
        operation: string,
        payload: object,
        binding: string
    ) => Promise<unknown>;
}>;

type NativeResult = {
    httpStatus: number;
    data: Record<string, unknown>;
};

function hasSafeNativeWriteResponse(value: unknown): boolean {
    const forbidden = new Set([
        "sessiontoken",
        "bearertoken",
        "authorizationtoken",
        "authorization",
        "password",
        "cookie"
    ]);

    const pending: unknown[] = [value];
    const visited = new WeakSet<object>();

    while (pending.length > 0) {
        const current = pending.pop();

        if (
            current === null ||
            typeof current === "string" ||
            typeof current === "boolean"
        ) {
            continue;
        }

        if (typeof current === "number") {
            if (!Number.isFinite(current)) return false;
            continue;
        }

        if (typeof current !== "object") {
            return false;
        }

        if (visited.has(current)) {
            return false;
        }

        visited.add(current);

        for (const key of Reflect.ownKeys(current)) {
            if (
                typeof key !== "string" ||
                forbidden.has(key.toLowerCase())
            ) {
                return false;
            }

            const descriptor =
                Object.getOwnPropertyDescriptor(current, key);

            if (!descriptor || !("value" in descriptor)) {
                return false;
            }

            pending.push(descriptor.value);
        }
    }

    return true;
}

function reconciliation(): NativeResult {
    return {
        httpStatus: 503,
        data: {
            success: false,
            error: "RECONCILIATION_REQUIRED"
        }
    };
}

function getBridge(): NativeWriteBridge | undefined {
    return (
        window as unknown as {
            paisaruleNativeCustomers?: NativeWriteBridge
        }
    ).paisaruleNativeCustomers;
}

export async function postNativeCustomerWrite(
    route: string,
    payload: object,
    binding: string,
    isCurrent?: (
        session: Awaited<
            ReturnType<typeof readNativeCustomerOwnerSession>
        >
    ) => boolean
): Promise<NativeResult> {

    if (!isNativeCustomerPlatform()) {
        throw Error("NATIVE_CUSTOMER_PLATFORM_REQUIRED");
    }

    if (
        !Object.prototype.hasOwnProperty.call(OPERATIONS, route) ||
        !/^[a-f0-9]{64}$/.test(binding) ||
        !payload ||
        typeof payload !== "object" ||
        Array.isArray(payload)
    ) {
        throw Error("INVALID_NATIVE_CUSTOMER_WRITE");
    }

    const operation =
        OPERATIONS[route as keyof typeof OPERATIONS];

    const bridge = getBridge();

    if (!bridge || typeof bridge.write !== "function") {
        throw Error("NATIVE_CUSTOMER_WRITE_UNAVAILABLE");
    }

    let safePayload: object;

    if (operation === "media/part") {
        const part = payload as Record<string, unknown>;

        const keys = Object.keys(part).sort().join(",");

        if (
            keys !== "bytes,draftId,mediaId,partNumber,sha256" ||
            typeof part.mediaId !== "string" ||
            typeof part.draftId !== "string" ||
            !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(part.mediaId) ||
            !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(part.draftId) ||
            typeof part.partNumber !== "number" ||
            !Number.isSafeInteger(part.partNumber) ||
            part.partNumber < 1 ||
            part.partNumber > 10000 ||
            typeof part.sha256 !== "string" ||
            !/^[a-f0-9]{64}$/.test(part.sha256) ||
            !(part.bytes instanceof ArrayBuffer) ||
            part.bytes.byteLength < 1 ||
            part.bytes.byteLength > 5 * 1024 * 1024
        ) {
            throw Error("INVALID_ORIGINAL_MEDIA_PART");
        }

        const bytes = part.bytes.slice(0);

        const digest = await crypto.subtle.digest(
            "SHA-256",
            bytes
        );

        const actualSha256 = Array.from(
            new Uint8Array(digest),
            byte => byte.toString(16).padStart(2, "0")
        ).join("");

        if (actualSha256 !== part.sha256) {
            throw Error("ORIGINAL_MEDIA_HASH_MISMATCH");
        }

        safePayload = {
            mediaId: part.mediaId,
            draftId: part.draftId,
            partNumber: part.partNumber,
            sha256: part.sha256,
            bytes
        };
    } else {
        if (
            Object.prototype.hasOwnProperty.call(
                payload,
                "bytes"
            )
        ) {
            throw Error("UNEXPECTED_BINARY_PAYLOAD");
        }

        safePayload = JSON.parse(JSON.stringify(payload));
    }

    try {

        const before = await readNativeCustomerOwnerSession();

        if (
            before.binding !== binding ||
            getBridge() !== bridge
        ) {
            return {
                httpStatus: 401,
                data: {
                    success: false,
                    error: "SESSION_INVALID"
                }
            };
        }

        if (isCurrent && !isCurrent(before)) {
            return reconciliation();
        }

        // Never automatically retry a mutation.
        const raw = await bridge.write(
            operation,
            safePayload,
            binding
        );

        const after = await readNativeCustomerOwnerSession();

        if (isCurrent && !isCurrent(after)) {
            return reconciliation();
        }

        if (
            getBridge() !== bridge ||
            after.binding !== before.binding ||
            after.ownerId !== before.ownerId ||
            after.businessId !== before.businessId ||
            after.branchId !== before.branchId
        ) {
            return reconciliation();
        }

        if (
            !raw ||
            typeof raw !== "object" ||
            Array.isArray(raw)
        ) {
            return reconciliation();
        }

        if (!hasSafeNativeWriteResponse(raw)) {
            return reconciliation();
        }

        const result = raw as Record<string, unknown>;

        const status = result.httpStatus;
        const body = result.body;

        if (
            typeof status !== "number" ||
            !Number.isInteger(status) ||
            status < 200 ||
            status > 599 ||
            !body ||
            typeof body !== "object" ||
            Array.isArray(body)
        ) {
            return reconciliation();
        }

        if (status >= 300 && status < 400) {
            return reconciliation();
        }

        return {
            httpStatus: status,
            data: body as Record<string, unknown>
        };

    } catch {
        return reconciliation();
    }
}