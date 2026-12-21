import {
    getPaisaruleVerifiedNumberingScope
} from "../../services/business/businessContextService";

import {
    isNativeCustomerPlatform
} from "./paisaruleCloudCustomerTransport.D521";

import {
    postNativeCustomerWrite
} from "./paisaruleNativeCustomerWriteTransport.T3";

import type {
    NativeCustomerWizardScope,
    openNativeCustomerWizardScope
} from "./paisaruleNativeCustomerWizardScope.T3";

type NativeScopeHandle = Pick<
    Awaited<ReturnType<typeof openNativeCustomerWizardScope>>,
    "getCurrentScope" | "verifyCurrentScope"
>;

const ORIGIN = "https://paisarule.com";

const PREFIX = "/owner/storage/customers/media/";

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const SHA = /^[a-f0-9]{64}$/;

const PART_BYTES = 5 * 1024 * 1024;

export type MediaIdentity = Readonly<{
    mediaId: string;
    draftId: string;
}>;

export type MediaPlan = MediaIdentity & Readonly<{
    originalBytes: number;
    originalSha256: string;
    partBytes: number;
}>;

export type MediaReplacement = MediaIdentity & Readonly<{
    revision: number;
    originalBytes: number;
    originalSha256: string;
}>;

export type MediaTransportResult = Readonly<{
    httpStatus: number;
    data: Record<string, unknown>;
}>;

type Scope = NonNullable<
    ReturnType<typeof getPaisaruleVerifiedNumberingScope>
>;

type Options = {
    expectedScope: Scope | NativeCustomerWizardScope;
    nativeScope?: NativeScopeHandle;
    fetchImpl?: typeof fetch;
    getOrigin?: () => string;
    getCurrentScope?: typeof getPaisaruleVerifiedNumberingScope;
};

function validateIdentity(input: MediaIdentity): void {

    if (
        !UUID.test(input.mediaId) ||
        !UUID.test(input.draftId)
    ) {
        throw Error("INVALID_MEDIA_IDENTITY");
    }
}

function validateOriginal(
    bytes: number,
    hash: string
): void {

    if (
        !Number.isSafeInteger(bytes) ||
        bytes < 1 ||
        !SHA.test(hash)
    ) {
        throw Error("INVALID_ORIGINAL_MEDIA");
    }
}

export function createCloudCustomerMediaTransport({

    expectedScope,
    nativeScope,
    fetchImpl = (input, init) => globalThis.fetch(input, init),
    getOrigin = () => window.location.origin,
    getCurrentScope = getPaisaruleVerifiedNumberingScope

}: Options) {

    const expected = Object.freeze({
        ownerId: expectedScope.ownerId,
        businessId: expectedScope.businessId,
        branchId: expectedScope.branchId,
        binding: expectedScope.binding,
        revision: "revision" in expectedScope
            ? expectedScope.revision
            : undefined
    });

    function assertScope(): void {

        const native = isNativeCustomerPlatform();

        if (
            (native && !nativeScope) ||
            (!native && nativeScope)
        ) {
            throw Error("MEDIA_PLATFORM_SCOPE_REQUIRED");
        }

        const current = nativeScope
            ? nativeScope.getCurrentScope()
            : getCurrentScope();

        if (
            (!native && getOrigin() !== ORIGIN) ||
            !current ||
            (native && (
                !("revision" in current) ||
                !Number.isSafeInteger(expected.revision) ||
                current.revision !== expected.revision
            )) ||
            current.ownerId !== expected.ownerId ||
            current.businessId !== expected.businessId ||
            current.branchId !== expected.branchId ||
            current.binding !== expected.binding ||
            !SHA.test(expected.binding)
        ) {
            throw Error("MEDIA_SESSION_CONTEXT_CHANGED");
        }
    }

    async function post(
        operation: string,
        body: BodyInit,
        headers: Record<string, string>,
        timeoutMs: number,
        signal?: AbortSignal
    ): Promise<MediaTransportResult> {

        assertScope();

        if (nativeScope) {

            const uncertain = (): MediaTransportResult =>
                Object.freeze({
                    httpStatus: 503,
                    data: {
                        error: "MEDIA_RECONCILIATION_REQUIRED",
                        reconcileRequired: true
                    }
                });

            const isCurrent = (session: {
                ownerId: string;
                businessId: string;
                branchId: string;
                binding: string;
            }): boolean => {

                assertScope();

                return !signal?.aborted &&
                    session.ownerId === expected.ownerId &&
                    session.businessId === expected.businessId &&
                    session.branchId === expected.branchId &&
                    session.binding === expected.binding;
            };

            try {

                if (signal?.aborted) {
                    return uncertain();
                }

                // The privileged write transport performs fresh
                // server verification before and after dispatch.
                const before =
                    nativeScope.getCurrentScope();

                if (!isCurrent(before)) {
                    return uncertain();
                }

                let payload: object;

                if (operation === "part") {

                    if (!(body instanceof ArrayBuffer)) {
                        throw Error("INVALID_ORIGINAL_PART");
                    }

                    payload = {
                        mediaId: headers["X-Paisarule-Media-Id"],
                        draftId: headers["X-Paisarule-Draft-Id"],
                        partNumber: Number(
                            headers["X-Paisarule-Media-Part-Number"]
                        ),
                        sha256: headers["X-Paisarule-Part-Sha256"],
                        bytes: body
                    };

                } else {

                    if (typeof body !== "string") {
                        throw Error("MEDIA_REQUEST_INVALID");
                    }

                    payload = JSON.parse(body);
                }

                // Existing privileged transport owns native timeouts.
                // Do not race an in-flight mutation or retry it.
                const result = await postNativeCustomerWrite(
                    PREFIX + operation,
                    payload,
                    expected.binding,
                    isCurrent
                );

                // Recheck the active lease after the verified
                // privileged operation has returned.
                const after =
                    nativeScope.getCurrentScope();

                if (
                    !isCurrent(after) ||
                    result.httpStatus === 503 ||
                    result.data.error === "RECONCILIATION_REQUIRED" ||
                    result.data.error === "MEDIA_RECONCILIATION_REQUIRED"
                ) {
                    return uncertain();
                }

                return Object.freeze(result);

            } catch {
                return uncertain();
            }
        }

        const controller = new AbortController();

        const abort = () => controller.abort();

        signal?.addEventListener("abort", abort, {
            once: true
        });

        if (signal?.aborted) {
            controller.abort();
        }

        const timeout = setTimeout(abort, timeoutMs);

        try {

            const response = await fetchImpl(
                ORIGIN + PREFIX + operation,
                {
                    method: "POST",
                    credentials: "same-origin",
                    cache: "no-store",
                    redirect: "error",
                    referrerPolicy: "no-referrer",
                    headers: {
                        ...headers,
                        "X-Paisarule-Session-Binding":
                            expected.binding
                    },
                    body,
                    signal: controller.signal
                }
            );

            assertScope();

            if (
                !response.headers.get("content-type")
                    ?.toLowerCase()
                    .startsWith("application/json")
            ) {
                throw Error("MEDIA_RESPONSE_INVALID");
            }

            const data = await response.json();

            assertScope();

            if (
                !data ||
                typeof data !== "object" ||
                Array.isArray(data)
            ) {
                throw Error("MEDIA_RESPONSE_INVALID");
            }

            return Object.freeze({
                httpStatus: response.status,
                data
            });

        } catch {

            // Timeout or connection loss does not
            // prove that the remote operation failed.

            return Object.freeze({
                httpStatus: 503,
                data: {
                    error: "MEDIA_RECONCILIATION_REQUIRED",
                    reconcileRequired: true
                }
            });

        } finally {

            clearTimeout(timeout);

            signal?.removeEventListener("abort", abort);
        }
    }

    function json(
        operation: string,
        input: object,
        signal?: AbortSignal
    ) {

        const body = JSON.stringify(input);

        if (
            new TextEncoder().encode(body).byteLength > 4096
        ) {
            throw Error("MEDIA_REQUEST_TOO_LARGE");
        }

        return post(
            operation,
            body,
            {
                "Content-Type": "application/json"
            },
            operation === "finish" ? 180000 : 45000,
            signal
        );
    }

    function start(
        plan: MediaPlan,
        signal?: AbortSignal
    ) {

        validateIdentity(plan);

        validateOriginal(
            plan.originalBytes,
            plan.originalSha256
        );

        if (
            plan.partBytes !== PART_BYTES ||
            Math.ceil(
                plan.originalBytes / plan.partBytes
            ) > 10000
        ) {
            throw Error("MEDIA_PART_PLAN_UNSUPPORTED");
        }

        return json("start", {
            mediaId: plan.mediaId,
            draftId: plan.draftId,
            originalBytes: plan.originalBytes,
            originalSha256: plan.originalSha256,
            partBytes: plan.partBytes
        }, signal);
    }

    function status(
        identity: MediaIdentity,
        signal?: AbortSignal
    ) {

        validateIdentity(identity);

        return json("status", {
            mediaId: identity.mediaId,
            draftId: identity.draftId
        }, signal);
    }

    async function uploadPart(
        identity: MediaIdentity,
        partNumber: number,
        originalPart: Blob,
        signal?: AbortSignal
    ) {

        assertScope();

        validateIdentity(identity);

        if (
            !Number.isInteger(partNumber) ||
            partNumber < 1 ||
            partNumber > 10000 ||
            !(originalPart instanceof Blob) ||
            originalPart.size < 1 ||
            originalPart.size > PART_BYTES
        ) {
            throw Error("INVALID_ORIGINAL_PART");
        }

        const bytes = await originalPart.arrayBuffer();

        const digest = await crypto.subtle.digest(
            "SHA-256",
            bytes
        );

        const sha256 = Array.from(
            new Uint8Array(digest),
            byte => byte.toString(16).padStart(2, "0")
        ).join("");

        assertScope();

        // Preserve the exact original bytes.
        // No image decoding, canvas, compression or resize.

        return post(
            "part",
            bytes,
            {
                "Content-Type": "application/octet-stream",

                "X-Paisarule-Media-Id":
                    identity.mediaId,

                "X-Paisarule-Draft-Id":
                    identity.draftId,

                "X-Paisarule-Media-Part-Number":
                    String(partNumber),

                "X-Paisarule-Part-Sha256":
                    sha256
            },

            // Allow a slow connection to transfer
            // one original 5 MiB part.
            20 * 60 * 1000,

            signal
        );
    }

    function finish(
        identity: MediaIdentity,
        signal?: AbortSignal
    ) {

        validateIdentity(identity);

        return json("finish", {
            mediaId: identity.mediaId,
            draftId: identity.draftId
        }, signal);
    }

    function replace(
        input: MediaReplacement,
        signal?: AbortSignal
    ) {

        validateIdentity(input);

        validateOriginal(
            input.originalBytes,
            input.originalSha256
        );

        if (
            !Number.isSafeInteger(input.revision) ||
            input.revision < 1 ||
            input.revision >= Number.MAX_SAFE_INTEGER
        ) {
            throw Error("INVALID_DRAFT_REVISION");
        }

        return json("replace", {
            mediaId: input.mediaId,
            draftId: input.draftId,
            revision: input.revision,
            originalBytes: input.originalBytes,
            originalSha256: input.originalSha256
        }, signal);
    }

    return Object.freeze({
        start,
        status,
        uploadPart,
        finish,
        replace
    });
}