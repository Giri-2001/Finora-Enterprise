// PAISARULE D521 - CLOUD LOAN DOCUMENT TRANSPORT
// Preserve original bytes. No USB/local persistence.
// Signed request admission remains server-authoritative.

export type CloudDocumentScope = Readonly<{
  ownerId: string;
  businessId: string;
  branchId: string;
}>;

export type CloudDocumentMetadata = Readonly<{
  mediaId: string;
  documentId: string;
  requestId: string;
  draftId: string;
  customerId: string;
  categoryId: string;
  originalName: string;
  name: string;
  mimeType: string;
  size: number;
  sha256: string;
}>;

export type VerifiedCloudDocument = Readonly<{
  metadata: CloudDocumentMetadata;
  revision: number;
}>;

const ROUTE = "/owner/storage/loans/draft/document-upload";
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const MAX_BYTES = 8388608;

const MIME = new Set([
  "application/pdf", "image/jpeg",
  "image/png", "image/webp"
]);

const CATEGORIES = new Set([
  "loan", "bonds", "vehicle", "collateral"
]);

function fail(code: string): never {
  throw new Error(code);
}

async function digest(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes);
  const hash = await crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(hash),
    byte => byte.toString(16).padStart(2, "0")
  ).join("");
}

export async function prepareCloudLoanDocument(input: {
  draftId: string;
  customerId: string;
  categoryId: string;
  originalName: string;
  name: string;
  mimeType: string;
  size: number;
  dataUrl: string;
}): Promise<{metadata: CloudDocumentMetadata; base64: string}> {

  const extensionRules: Record<string, RegExp> = {
    "image/jpeg": /\.jpe?g$/i,
    "image/png": /\.png$/i,
    "image/webp": /\.webp$/i,
    "application/pdf": /\.pdf$/i
  };

  if (
    !Object.prototype.hasOwnProperty.call(
      extensionRules, input.mimeType
    ) ||
    !extensionRules[input.mimeType].test(
      input.originalName
    )
  ) {
    fail("CLOUD_DOCUMENT_EXTENSION_MISMATCH");
  }

  if (!UUID.test(input.draftId) ||
      !/^PAISA-CUS-(?!000000$)[0-9]{6}$/.test(input.customerId)) {
    fail("CLOUD_DOCUMENT_PARENT_REQUIRED");
  }

  if (!CATEGORIES.has(input.categoryId) ||
      !MIME.has(input.mimeType)) {
    fail("UNSUPPORTED_CLOUD_DOCUMENT_TYPE");
  }

  if (!Number.isSafeInteger(input.size) ||
      input.size < 1 || input.size > MAX_BYTES) {
    fail("CLOUD_DOCUMENT_SIZE_LIMIT");
  }

  const prefix = "data:" + input.mimeType + ";base64,";

  if (!input.dataUrl.startsWith(prefix)) {
    fail("INVALID_CLOUD_DOCUMENT_SOURCE");
  }

  const base64 = input.dataUrl.slice(prefix.length);

  if (base64.length !== Math.ceil(input.size / 3) * 4) {
    fail("CLOUD_DOCUMENT_SIZE_MISMATCH");
  }

  const binary = atob(base64);

  if (binary.length !== input.size || btoa(binary) !== base64) {
    fail("INVALID_CLOUD_DOCUMENT_BYTES");
  }

  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));

  const metadata = Object.freeze({
    mediaId: crypto.randomUUID(),
    documentId: crypto.randomUUID(),
    requestId: crypto.randomUUID(),
    draftId: input.draftId,
    customerId: input.customerId,
    categoryId: input.categoryId,
    originalName: input.originalName,
    name: input.originalName,
    mimeType: input.mimeType,
    size: input.size,
    sha256: await digest(bytes)
  });

  return {metadata, base64};
}

export async function uploadPreparedCloudLoanDocument(input: {
  metadata: CloudDocumentMetadata;
  base64: string;
  scope: CloudDocumentScope;
  browserBinding: string;
  send: (route: string, body: string, binding: string) => Promise<unknown>;
}): Promise<VerifiedCloudDocument> {

  const metadata = Object.freeze({...input.metadata});
  const scope = Object.freeze({...input.scope});

  if (![scope.ownerId, scope.businessId, scope.branchId].every(id => UUID.test(id))) {
    fail("VERIFIED_DOCUMENT_SCOPE_REQUIRED");
  }

  if (!/^[a-f0-9]{64}$/.test(input.browserBinding)) {
    fail("DOCUMENT_BROWSER_BINDING_REQUIRED");
  }

  const response = await input.send(
    ROUTE,
    JSON.stringify({
      metadata,
      base64: input.base64,
      expectedScope: scope
    }),
    input.browserBinding
  ) as {
    success?: boolean;
    status?: string;
    document?: {
      mediaId?: string;
      documentId?: string;
      requestId?: string;
      draftId?: string;
      customerId?: string;
      revision?: number;
      size?: number;
      sha256?: string;
    };
  };

  const row = response?.document;

  if (response?.success !== true ||
      response.status !== "VERIFIED" || !row ||
      row.mediaId !== metadata.mediaId ||
      row.documentId !== metadata.documentId ||
      row.requestId !== metadata.requestId ||
      row.draftId !== metadata.draftId ||
      row.customerId !== metadata.customerId ||
      row.size !== metadata.size ||
      row.sha256 !== metadata.sha256 ||
      typeof row.revision !== "number" ||
      !Number.isSafeInteger(row.revision) ||
      row.revision < 1) {
    fail("DOCUMENT_UPLOAD_NOT_VERIFIED");
  }

  return Object.freeze({metadata, revision: row.revision});
}


// PAISARULE D521 - Private original download.
// Website only. No public storage URL.

export interface CloudLoanOriginalDownloadInput {

    loanId: string;

    customerId: string;

    mediaId: string;

    expectedSha256: string;

    expectedSize: number;

    browserBinding: string;
}

export interface CloudLoanOriginalDownloadResult {

    blob: Blob;

    originalName: string;

    mimeType: string;

    size: number;

    sha256: string;
}

export async function downloadCloudLoanOriginal(
    input: CloudLoanOriginalDownloadInput,
    options: {
        origin?: string;
        fetchRequest?: typeof fetch;
        signal?: AbortSignal;
    } = {},
): Promise<CloudLoanOriginalDownloadResult> {

    const uuid =
        /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

    const hashPattern = /^[a-f0-9]{64}$/;

    const maxFileBytes = 8388608;

    const maxResponseBytes = 11206656;

    const allowedMime = [
        "application/pdf",
        "image/jpeg",
        "image/png",
        "image/webp",
    ];

    if (
        !input ||
        typeof input.loanId !== "string" ||
        !uuid.test(input.loanId) ||
        typeof input.mediaId !== "string" ||
        !uuid.test(input.mediaId) ||
        typeof input.customerId !== "string" ||
        !/^PAISA-CUS-(?!000000$)\d{6}$/.test(
            input.customerId,
        ) ||
        !hashPattern.test(input.browserBinding) ||
        !hashPattern.test(input.expectedSha256) ||
        !Number.isSafeInteger(input.expectedSize) ||
        input.expectedSize < 1 ||
        input.expectedSize > maxFileBytes
    ) {

        throw new Error("INVALID_PRIVATE_DOWNLOAD_INPUT");
    }

    const origin =
        options.origin ?? window.location.origin;

    if (origin !== "https://paisarule.com") {

        throw new Error("INVALID_PRIVATE_DOWNLOAD_ORIGIN");
    }

    const request =
        options.fetchRequest ?? globalThis.fetch.bind(globalThis);

    const controller = new AbortController();

    const abort = () => controller.abort();

    if (options.signal?.aborted) {

        throw new Error("PRIVATE_DOWNLOAD_ABORTED");
    }

    options.signal?.addEventListener(
        "abort",
        abort,
        { once: true },
    );

    const timer = setTimeout(
        abort,
        45000,
    );

    try {

        const response = await request(
            origin +
                "/owner/storage/loans/draft/document-download",
            {
                method: "POST",

                credentials: "same-origin",

                cache: "no-store",

                redirect: "error",

                headers: {
                    "Content-Type": "application/json",
                    "X-Paisarule-Session-Binding":
                        input.browserBinding,
                },

                body: JSON.stringify({
                    loanId: input.loanId,
                    customerId: input.customerId,
                    mediaId: input.mediaId,
                }),

                signal: controller.signal,
            },
        );

        if (
            response.status !== 200 ||
            response.headers.get("content-type")
                ?.split(";")[0]
                .trim()
                .toLowerCase() !== "application/json" ||
            !response.body
        ) {

            await response.body?.cancel().catch(() => {});

            throw new Error("PRIVATE_DOWNLOAD_UNAVAILABLE");
        }

        const declared =
            response.headers.get("content-length");

        if (
            declared !== null &&
            (
                !/^\d+$/.test(declared) ||
                Number(declared) < 1 ||
                Number(declared) > maxResponseBytes
            )
        ) {

            await response.body.cancel().catch(() => {});

            throw new Error("PRIVATE_DOWNLOAD_RESPONSE_LIMIT");
        }

        const reader = response.body.getReader();

        const chunks: Uint8Array[] = [];

        let received = 0;

        const cancelRead = () => {
            reader.cancel().catch(() => {});
        };

        controller.signal.addEventListener(
            "abort",
            cancelRead,
            { once: true },
        );

        try {

            if (controller.signal.aborted) {

                throw new Error("PRIVATE_DOWNLOAD_ABORTED");
            }

            while (true) {

                const {done,value} = await reader.read();

                if (controller.signal.aborted) {

                    throw new Error("PRIVATE_DOWNLOAD_ABORTED");
                }

                if (done) break;

                received += value.byteLength;

                if (received > maxResponseBytes) {

                    throw new Error(
                        "PRIVATE_DOWNLOAD_RESPONSE_LIMIT",
                    );
                }

                chunks.push(new Uint8Array(value));
            }

        } catch (error) {

            await reader.cancel().catch(() => {});

            throw error;

        } finally {

            controller.signal.removeEventListener(
                "abort",
                cancelRead,
            );

            reader.releaseLock();
        }

        const responseBytes = new Uint8Array(received);

        let offset = 0;

        for (const chunk of chunks) {

            responseBytes.set(chunk,offset);

            offset += chunk.byteLength;
        }

        const decoded = JSON.parse(
            new TextDecoder(
                "utf-8",
                {fatal:true},
            ).decode(responseBytes),
        );

        const doc = decoded?.document;

        if (
            decoded?.success !== true ||
            !doc ||
            doc.loanId !== input.loanId ||
            doc.customerId !== input.customerId ||
            doc.mediaId !== input.mediaId ||
            doc.size !== input.expectedSize ||
            doc.sha256 !== input.expectedSha256 ||
            typeof doc.originalName !== "string" ||
            doc.originalName.length < 1 ||
            doc.originalName.length > 255 ||
            /[\\/:*?"<>|\u0000-\u001f\u007f]/.test(
                doc.originalName,
            ) ||
            !allowedMime.includes(doc.mimeType) ||
            typeof doc.base64 !== "string" ||
            doc.base64.length !==
                Math.ceil(input.expectedSize / 3) * 4 ||
            !/^[A-Za-z0-9+/]+={0,2}$/.test(
                doc.base64,
            )
        ) {

            throw new Error(
                "PRIVATE_DOWNLOAD_IDENTITY_MISMATCH",
            );
        }

        const extensions: Record<string, RegExp> = {

            "application/pdf": /\.pdf$/i,

            "image/jpeg": /\.jpe?g$/i,

            "image/png": /\.png$/i,

            "image/webp": /\.webp$/i,
        };

        if (
            !extensions[doc.mimeType].test(
                doc.originalName,
            )
        ) {

            throw new Error("PRIVATE_DOWNLOAD_FILE_TYPE");
        }

        const binary = atob(doc.base64);

        if (
            binary.length !== input.expectedSize ||
            btoa(binary) !== doc.base64
        ) {

            throw new Error("PRIVATE_DOWNLOAD_BYTES_MISMATCH");
        }

        const bytes = new Uint8Array(binary.length);

        for (let i = 0; i < binary.length; i++) {

            bytes[i] = binary.charCodeAt(i);
        }

        const digest = await globalThis.crypto.subtle.digest(
            "SHA-256",
            bytes,
        );

        const sha256 = Array.from(
            new Uint8Array(digest),
            byte => byte.toString(16).padStart(2,"0"),
        ).join("");

        if (sha256 !== input.expectedSha256) {

            throw new Error("PRIVATE_DOWNLOAD_SHA256_MISMATCH");
        }

        if (controller.signal.aborted) {

            throw new Error("PRIVATE_DOWNLOAD_ABORTED");
        }

        return Object.freeze({

            blob: new Blob(
                [bytes],
                {type:doc.mimeType},
            ),

            originalName: doc.originalName,

            mimeType: doc.mimeType,

            size: bytes.byteLength,

            sha256,
        });

    } finally {

        clearTimeout(timer);

        options.signal?.removeEventListener(
            "abort",
            abort,
        );
    }
}


// PAISARULE D521 - Verified unfinished Loan document recovery.
// Metadata only. No original bytes or public storage URL.

export interface RecoveredCloudLoanDocument {

    id: string;

    mediaId: string;

    customerId: string;

    categoryId: "loan" | "bonds" | "vehicle" | "collateral";

    originalName: string;

    name: string;

    mimeType: string;

    type: "pdf" | "image";

    size: number;

    sha256: string;

    createdAt: string;

    persistenceMode: "cloud";

    persisted: true;

    url: "";
}

export interface CloudLoanDocumentRecoveryResult {

    draftId: string;

    customerId: string;

    revision: number;

    manifestSyncRequired: boolean;

    documents: RecoveredCloudLoanDocument[];
}

export async function recoverCloudLoanDocuments(
    input: {
        draftId: string;
        customerId: string;
        browserBinding: string;
    },
    options: {
        origin?: string;
        fetchRequest?: typeof fetch;
        signal?: AbortSignal;
    } = {},
): Promise<CloudLoanDocumentRecoveryResult> {

    const uuid =
        /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

    const hashPattern = /^[a-f0-9]{64}$/;

    const maxResponseBytes = 2162688;

    if (
        !input ||
        typeof input.draftId !== "string" ||
        !uuid.test(input.draftId) ||
        typeof input.customerId !== "string" ||
        !/^PAISA-CUS-(?!000000$)\d{6}$/.test(
            input.customerId,
        ) ||
        typeof input.browserBinding !== "string" ||
        !hashPattern.test(input.browserBinding)
    ) {

        throw new Error("INVALID_DOCUMENT_RECOVERY_INPUT");
    }

    const origin =
        options.origin ?? window.location.origin;

    if (origin !== "https://paisarule.com") {

        throw new Error("INVALID_DOCUMENT_RECOVERY_ORIGIN");
    }

    const expectedDraftId = input.draftId;

    const expectedCustomerId = input.customerId;

    const request =
        options.fetchRequest ??
        globalThis.fetch.bind(globalThis);

    const controller = new AbortController();

    const abort = () => controller.abort();

    if (options.signal?.aborted) {

        throw new Error("DOCUMENT_RECOVERY_ABORTED");
    }

    options.signal?.addEventListener(
        "abort",
        abort,
        {once:true},
    );

    const timer = setTimeout(abort,45000);

    try {

        const response = await request(
            origin +
                "/owner/storage/loans/draft/document-recovery",
            {

                method: "POST",

                credentials: "same-origin",

                cache: "no-store",

                redirect: "error",

                headers: {
                    "Content-Type": "application/json",
                    "X-Paisarule-Session-Binding":
                        input.browserBinding,
                },

                body: JSON.stringify({

                    draftId: expectedDraftId,

                    customerId: expectedCustomerId,
                }),

                signal: controller.signal,
            },
        );

        if (
            response.status !== 200 ||
            response.headers.get("content-type")
                ?.split(";")[0]
                .trim()
                .toLowerCase() !== "application/json" ||
            !response.body
        ) {

            await response.body?.cancel().catch(() => {});

            throw new Error("DOCUMENT_RECOVERY_UNAVAILABLE");
        }

        const declared =
            response.headers.get("content-length");

        if (
            declared !== null &&
            (
                !/^\d+$/.test(declared) ||
                Number(declared) < 1 ||
                Number(declared) > maxResponseBytes
            )
        ) {

            await response.body.cancel().catch(() => {});

            throw new Error("DOCUMENT_RECOVERY_RESPONSE_LIMIT");
        }

        const reader = response.body.getReader();

        const decoder = new TextDecoder(
            "utf-8",
            {fatal:true},
        );

        let received = 0;

        let text = "";

        const cancelRead = () => {

            reader.cancel().catch(() => {});
        };

        controller.signal.addEventListener(
            "abort",
            cancelRead,
            {once:true},
        );

        try {

            while (true) {

                if (controller.signal.aborted) {

                    throw new Error("DOCUMENT_RECOVERY_ABORTED");
                }

                const {done,value} =
                    await reader.read();

                if (controller.signal.aborted) {

                    throw new Error("DOCUMENT_RECOVERY_ABORTED");
                }

                if (done) break;

                received += value.byteLength;

                if (received > maxResponseBytes) {

                    throw new Error(
                        "DOCUMENT_RECOVERY_RESPONSE_LIMIT",
                    );
                }

                text += decoder.decode(
                    value,
                    {stream:true},
                );
            }

            text += decoder.decode();

        } catch (error) {

            await reader.cancel().catch(() => {});

            throw error;

        } finally {

            controller.signal.removeEventListener(
                "abort",
                cancelRead,
            );

            reader.releaseLock();
        }

        const decoded = JSON.parse(text);

        function exactKeys(
            value: unknown,
            keys: string[],
        ): boolean {

            if (
                !value ||
                typeof value !== "object" ||
                Array.isArray(value)
            ) {

                return false;
            }

            const actual = Object.keys(value);

            return (
                actual.length === keys.length &&
                keys.every(key => actual.includes(key))
            );
        }

        const recovery = decoded?.recovery;

        if (
            !exactKeys(decoded,[
                "success",
                "recovery",
            ]) ||
            decoded.success !== true ||
            !exactKeys(recovery,[
                "draftId",
                "customerId",
                "revision",
                "manifestSyncRequired",
                "documents",
            ]) ||
            recovery.draftId !== expectedDraftId ||
            recovery.customerId !== expectedCustomerId ||
            !Number.isSafeInteger(recovery.revision) ||
            recovery.revision < 1 ||
            typeof recovery.manifestSyncRequired !== "boolean" ||
            !Array.isArray(recovery.documents) ||
            recovery.documents.length > 1000
        ) {

            throw new Error("DOCUMENT_RECOVERY_IDENTITY_MISMATCH");
        }

        const seenMedia = new Set<string>();

        const seenDocuments = new Set<string>();

        const allowedMime = [

            "application/pdf",

            "image/jpeg",

            "image/png",

            "image/webp",
        ];

        const fields = [

            "id",

            "mediaId",

            "customerId",

            "categoryId",

            "originalName",

            "name",

            "mimeType",

            "type",

            "size",

            "sha256",

            "createdAt",

            "persistenceMode",

            "persisted",

            "url",
        ];

        const documents: RecoveredCloudLoanDocument[] = [];

        for (const item of recovery.documents) {

            if (
                !exactKeys(item,fields) ||
                typeof item.id !== "string" ||
                !item.id ||
                item.id.length > 255 ||
                seenDocuments.has(item.id) ||
                typeof item.mediaId !== "string" ||
                !uuid.test(item.mediaId) ||
                seenMedia.has(item.mediaId) ||
                item.customerId !== expectedCustomerId ||
                !["loan","bonds","vehicle","collateral"].includes(
                    item.categoryId,
                ) ||
                !allowedMime.includes(item.mimeType) ||
                item.type !== (
                    item.mimeType === "application/pdf"
                        ? "pdf"
                        : "image"
                ) ||
                typeof item.originalName !== "string" ||
                item.originalName.length < 1 ||
                item.originalName.length > 255 ||
                /[\\/:*?"<>|\u0000-\u001f\u007f]/.test(
                    item.originalName,
                ) ||
                typeof item.name !== "string" ||
                item.name.length < 1 ||
                item.name.length > 255 ||
                !Number.isSafeInteger(item.size) ||
                item.size < 1 ||
                item.size > 8388608 ||
                typeof item.sha256 !== "string" ||
                !hashPattern.test(item.sha256) ||
                typeof item.createdAt !== "string" ||
                !Number.isFinite(Date.parse(item.createdAt)) ||
                item.persistenceMode !== "cloud" ||
                item.persisted !== true ||
                item.url !== ""
            ) {

                throw new Error(
                    "INVALID_RECOVERED_DOCUMENT_METADATA",
                );
            }

            seenMedia.add(item.mediaId);

            seenDocuments.add(item.id);

            documents.push({

                id:item.id,

                mediaId:item.mediaId,

                customerId:item.customerId,

                categoryId:item.categoryId,

                originalName:item.originalName,

                name:item.name,

                mimeType:item.mimeType,

                type:item.type,

                size:item.size,

                sha256:item.sha256,

                createdAt:item.createdAt,

                persistenceMode:"cloud",

                persisted:true,

                url:"",
            });
        }

        if (controller.signal.aborted) {

            throw new Error("DOCUMENT_RECOVERY_ABORTED");
        }

        return {

            draftId:expectedDraftId,

            customerId:expectedCustomerId,

            revision:recovery.revision,

            manifestSyncRequired:
                recovery.manifestSyncRequired,

            documents,
        };

    } finally {

        clearTimeout(timer);

        options.signal?.removeEventListener(
            "abort",
            abort,
        );
    }
}
