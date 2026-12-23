import {
    nativeLoanRendererFetch
} from "./paisaruleNativeLoanRenderer.T4R6C";

const UPLOAD =
    "https://paisarule.com/owner/storage/loans/draft/document-upload";

type Handler =
    ((event: unknown) => void) | null;

export function createNativeLoanUploadXHR():
    XMLHttpRequest {

    let opened = false;
    let sent = false;
    let finished = false;

    let controller: AbortController | undefined;

    let timer:
        ReturnType<typeof setTimeout> | undefined;

    const headers = new Headers();

    function finish(
        handler: Handler,
        type: string
    ): void {

        if (finished) return;

        finished = true;

        if (timer !== undefined) {
            clearTimeout(timer);
            timer = undefined;
        }

        handler?.({ type });
    }

    const xhr = {

        timeout: 45000,
        status: 0,
        responseText: "",
        responseURL: "",

        onload: null as Handler,
        onerror: null as Handler,
        ontimeout: null as Handler,
        onabort: null as Handler,

        upload: {
            onprogress: null as Handler,
            onload: null as Handler
        },

        open(
            method: string,
            url: string,
            async: boolean
        ): void {

            if (
                opened ||
                method !== "POST" ||
                url !== UPLOAD ||
                async !== true
            ) {
                throw Error(
                    "INVALID_NATIVE_DOCUMENT_UPLOAD_ROUTE"
                );
            }

            opened = true;
        },

        setRequestHeader(
            key: string,
            value: string
        ): void {

            if (!opened || sent || finished) {
                throw Error("INVALID_UPLOAD_STATE");
            }

            const name = key.toLowerCase();

            if (
                name !== "content-type" &&
                name !== "x-paisarule-session-binding"
            ) {
                throw Error("NATIVE_DOCUMENT_HEADER_DENIED");
            }

            if (headers.has(name)) {
                throw Error("DUPLICATE_DOCUMENT_HEADER");
            }

            headers.set(name, value);
        },

        abort(): void {

            if (finished) return;

            controller?.abort();

            finish(xhr.onabort, "abort");
        },

        send(rawBody: string): void {

            if (
                !opened ||
                sent ||
                finished ||
                typeof rawBody !== "string"
            ) {
                throw Error("INVALID_UPLOAD_STATE");
            }

            if (
                headers.get("content-type") !==
                    "application/json" ||
                !/^[a-f0-9]{64}$/.test(
                    headers.get(
                        "x-paisarule-session-binding"
                    ) ?? ""
                )
            ) {
                throw Error("DOCUMENT_SESSION_REQUIRED");
            }

            if (
                !Number.isSafeInteger(xhr.timeout) ||
                xhr.timeout <= 0 ||
                xhr.timeout > 45000
            ) {
                throw Error("INVALID_UPLOAD_TIMEOUT");
            }

            sent = true;

            controller = new AbortController();

            const signal = controller.signal;

            timer = setTimeout(() => {

                controller?.abort();

                finish(xhr.ontimeout, "timeout");

            }, xhr.timeout);

            void (async () => {

                let response: Response;
                let text: string;

                try {

                    response =
                        await nativeLoanRendererFetch(
                            UPLOAD,
                            {
                                method: "POST",
                                credentials: "same-origin",
                                headers,
                                body: rawBody,
                                cache: "no-store",
                                redirect: "error",
                                referrerPolicy: "no-referrer",
                                signal
                            }
                        );

                    text = await response.text();

                } catch {

                    if (!finished) {
                        finish(xhr.onerror, "error");
                    }

                    return;
                }

                if (finished || signal.aborted) {
                    return;
                }

                xhr.status = response.status;
                xhr.responseText = text;
                xhr.responseURL = UPLOAD;

                if (
                    response.ok &&
                    text.length <= 65536
                ) {

                    const total =
                        new TextEncoder()
                            .encode(rawBody)
                            .byteLength;

                    xhr.upload.onprogress?.({
                        type: "progress",
                        lengthComputable: true,
                        loaded: total,
                        total
                    });

                    if (finished) return;

                    xhr.upload.onload?.({
                        type: "load"
                    });
                }

                if (!finished) {
                    finish(xhr.onload, "load");
                }

            })();
        }
    };

    return xhr as unknown as XMLHttpRequest;
}