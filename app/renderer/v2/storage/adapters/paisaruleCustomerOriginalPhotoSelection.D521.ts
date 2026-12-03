export type OriginalPhotoSelection = Readonly<{

    selectionId: string;

    original: File;

    originalBytes: number;

    previewUrl: string;

}>;

type Options = {

    createId?: () => string;

    createPreview?: (file: File) => string;

    releasePreview?: (url: string) => void;

};

export function createOriginalPhotoSelection({

    createId = () => crypto.randomUUID(),

    createPreview = (file: File) =>
        URL.createObjectURL(file),

    releasePreview = (url: string) =>
        URL.revokeObjectURL(url),

}: Options = {}) {

    let selected: OriginalPhotoSelection | null = null;

    let disposed = false;

    function clear(): void {

        const previous = selected;

        selected = null;

        if (previous) {

            releasePreview(previous.previewUrl);
        }
    }

    function select(file: File): OriginalPhotoSelection {

        if (disposed) {

            throw Error("PHOTO_SELECTION_DISPOSED");
        }

        if (

            !(file instanceof File) ||

            !Number.isSafeInteger(file.size) ||

            file.size <= 0 ||

            !file.type.toLowerCase().startsWith("image/")

        ) {

            throw Error("INVALID_ORIGINAL_IMAGE");
        }

        // Preserve the native original File object.
        // Preview does not modify original bytes.

        const next = Object.freeze({

            selectionId: createId(),

            original: file,

            originalBytes: file.size,

            previewUrl: createPreview(file),

        });

        clear();

        selected = next;

        return next;
    }

    function current(): OriginalPhotoSelection | null {

        return selected;
    }

    function isCurrent(selectionId: string): boolean {

        return !disposed &&
            selected?.selectionId === selectionId;
    }

    function dispose(): void {

        disposed = true;

        clear();
    }

    return Object.freeze({

        select,

        current,

        isCurrent,

        clear,

        dispose,

    });
}