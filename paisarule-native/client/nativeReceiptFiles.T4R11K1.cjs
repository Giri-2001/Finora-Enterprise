"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");

const ALBUMS = Object.freeze({
    loan: "PAISARULE Loan Receipts",
    collection: "PAISARULE Collection Receipts"
});

const PNG_SIGNATURE = Buffer.from(
    [137, 80, 78, 71, 13, 10, 26, 10]
);

function decodePng(base64, nativeImage) {
    if (
        typeof base64 !== "string" ||
        base64.length === 0 ||
        base64.length > 12000000 ||
        base64.length % 4 !== 0 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)
    ) {
        throw Error("INVALID_RECEIPT_PNG");
    }

    const bytes = Buffer.from(base64, "base64");

    if (
        bytes.length < 33 ||
        bytes.length > 8388608 ||
        bytes.toString("base64") !== base64 ||
        !bytes.subarray(0, 8).equals(PNG_SIGNATURE) ||
        bytes.readUInt32BE(8) !== 13 ||
        bytes.toString("ascii", 12, 16) !== "IHDR"
    ) {
        throw Error("INVALID_RECEIPT_PNG");
    }

    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);

    if (
        width < 1 || height < 1 ||
        width > 8192 || height > 8192 ||
        width * height > 16000000
    ) {
        throw Error("INVALID_RECEIPT_DIMENSIONS");
    }

    const image = nativeImage.createFromBuffer(bytes);

    if (!image || image.isEmpty()) {
        throw Error("INVALID_RECEIPT_PNG");
    }

    return { bytes, image };
}

async function savePng(request, electron, isCurrent) {
    const fail = errorCode => ({
        success: false,
        errorCode
    });

    if (!isCurrent()) {
        return fail("UNTRUSTED_RENDERER");
    }

    if (
        !request ||
        typeof request !== "object" ||
        Array.isArray(request) ||
        !Object.prototype.hasOwnProperty.call(
            ALBUMS, request.receiptType
        ) ||
        typeof request.fileName !== "string" ||
        !/^[A-Za-z0-9_-]{1,120}\.png$/i.test(request.fileName) ||
        /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])\.png$/i
            .test(request.fileName)
    ) {
        return fail("INVALID_RECEIPT_REQUEST");
    }

    let png;

    try {
        png = decodePng(
            request.dataBase64,
            electron.nativeImage
        );
    } catch {
        return fail("INVALID_RECEIPT_PNG");
    }

    const album = ALBUMS[request.receiptType];

    try {
        const folder = path.join(
            electron.app.getPath("pictures"),
            album
        );

        await fs.mkdir(folder, { recursive: true });

        const stem = request.fileName.slice(0, -4);

        for (let i = 0; i < 100; i++) {
            if (!isCurrent()) {
                return fail("UNTRUSTED_RENDERER");
            }

            const fileName = i === 0
                ? request.fileName
                : `${stem}_${i + 1}.png`;

            const target = path.join(folder, fileName);

            let handle;

            try {
                handle = await fs.open(target, "wx");
            } catch (error) {
                if (error.code === "EEXIST") continue;
                throw error;
            }

            try {
                if (!isCurrent()) {
                    throw Error("UNTRUSTED_RENDERER");
                }

                await handle.writeFile(png.bytes);
                await handle.close();

                return {
                    success: true,
                    saved: true,
                    album,
                    fileName
                };
            } catch {
                try { await handle.close(); } catch {}
                try { await fs.unlink(target); } catch {}
                return fail("PICTURES_SAVE_FAILED");
            }
        }

        return fail("RECEIPT_FILENAME_LIMIT");

    } catch {
        return fail("PICTURES_FOLDER_UNAVAILABLE");
    }
}

function copyPng(dataUrl, electron, isCurrent) {
    if (!isCurrent()) {
        return { ok: false, error: "Untrusted renderer." };
    }

    try {
        const prefix = "data:image/png;base64,";

        if (
            typeof dataUrl !== "string" ||
            !dataUrl.startsWith(prefix)
        ) {
            throw Error("INVALID_RECEIPT_PNG");
        }

        const png = decodePng(
            dataUrl.slice(prefix.length),
            electron.nativeImage
        );

        if (!isCurrent()) {
            return { ok: false, error: "Untrusted renderer." };
        }

        electron.clipboard.writeImage(png.image);

        return { ok: true };

    } catch {
        return {
            ok: false,
            error: "Native clipboard failed."
        };
    }
}

module.exports = { savePng, copyPng };