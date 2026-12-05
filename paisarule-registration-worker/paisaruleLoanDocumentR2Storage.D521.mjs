// PAISARULE D521 - PRIVATE LOAN DOCUMENT R2 ADAPTER
// Internal Worker-side adapter.
// Never expose this adapter directly to browser requests.
// Trusted gateway authorization must precede every call.
// No automatic object overwrite or deletion.

const UUID = "[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}";
const KEY = new RegExp("^loans/"+UUID+"/"+UUID+"/"+UUID+"/"+UUID+"/original$");
const HASH = /^[a-f0-9]{64}$/;

const MIME = new Set([
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp"
]);

function fail(code) {
    const error = new Error(code);
    error.code = code;
    throw error;
}

async function sha256(bytes) {
    const hash = await crypto.subtle.digest("SHA-256",bytes);
    return Array.from(new Uint8Array(hash),
        n => n.toString(16).padStart(2,"0")).join("");
}

export function createLoanDocumentR2Storage({
    bucket, policy, isReleased
} = {}) {

    if (typeof bucket?.put !== "function" ||
        typeof bucket?.get !== "function" ||
        typeof isReleased !== "function") {
        fail("DOCUMENT_R2_DEPENDENCIES_REQUIRED");
    }

    if (!Number.isSafeInteger(policy?.maxFileBytes) ||
        policy.maxFileBytes < 1) {
        fail("DOCUMENT_SIZE_POLICY_REQUIRED");
    }

    const limit = policy.maxFileBytes;

    async function ensureReleased() {
        if (await isReleased() !== true) {
            fail("DOCUMENT_R2_NOT_RELEASED");
        }
    }

    function checkKey(key) {
        if (typeof key !== "string" || !KEY.test(key)) {
            fail("INVALID_DOCUMENT_R2_KEY");
        }
    }

    async function putIfAbsent({
        key, bytes: input, mimeType, sha256: expected
    } = {}) {

        checkKey(key);

        if (!(input instanceof Uint8Array) ||
            input.byteLength < 1 ||
            input.byteLength > limit) {
            fail("INVALID_DOCUMENT_R2_BYTES");
        }

        if (!MIME.has(mimeType) ||
            typeof expected !== "string" || !HASH.test(expected)) {
            fail("INVALID_DOCUMENT_R2_METADATA");
        }

        const bytes = new Uint8Array(input);

        if (await sha256(bytes) !== expected) {
            fail("DOCUMENT_R2_SHA256_MISMATCH");
        }

        await ensureReleased();

        const object = await bucket.put(key,bytes,{
            onlyIf: new Headers({"If-None-Match":"*"}),
            sha256: expected,
            httpMetadata: {contentType:mimeType},
            customMetadata: {originalSha256:expected}
        });

        if (object === null) {
            fail("DOCUMENT_R2_OBJECT_ALREADY_EXISTS");
        }

        if (!object || object.key !== key ||
            object.size !== bytes.byteLength ||
            typeof object.etag !== "string" || !object.etag) {
            fail("DOCUMENT_R2_PUT_OUTCOME_UNKNOWN");
        }

        return Object.freeze({
            key, size:object.size, etag:object.etag
        });
    }

    async function readOriginal({key,maxBytes} = {}) {

        checkKey(key);

        if (!Number.isSafeInteger(maxBytes) ||
            maxBytes < 1 || maxBytes > limit) {
            fail("INVALID_DOCUMENT_R2_READ_LIMIT");
        }

        await ensureReleased();

        const object = await bucket.get(key);

        if (object === null) return null;

        if (!object || object.key !== key ||
            !Number.isSafeInteger(object.size) ||
            object.size !== maxBytes ||
            !object.body ||
            typeof object.body.getReader !== "function") {
            try { await object?.body?.cancel(); } catch {}
            fail("DOCUMENT_R2_OBJECT_NOT_CONFIRMED");
        }

        const reader = object.body.getReader();
        const bytes = new Uint8Array(maxBytes);
        let offset = 0;

        try {
            while (true) {
                const item = await reader.read();
                if (item.done) break;
                const chunk = item.value;

                if (!(chunk instanceof Uint8Array) ||
                    offset + chunk.byteLength > maxBytes) {
                    fail("DOCUMENT_R2_READ_LIMIT_EXCEEDED");
                }

                bytes.set(chunk,offset);
                offset += chunk.byteLength;
            }
        } catch (error) {
            try { await reader.cancel(); } catch {}
            throw error;
        } finally {
            reader.releaseLock();
        }

        if (offset !== maxBytes) {
            fail("DOCUMENT_R2_READ_LENGTH_MISMATCH");
        }

        await ensureReleased();

        return Object.freeze({key,bytes});
    }

    return Object.freeze({putIfAbsent,readOriginal});
}