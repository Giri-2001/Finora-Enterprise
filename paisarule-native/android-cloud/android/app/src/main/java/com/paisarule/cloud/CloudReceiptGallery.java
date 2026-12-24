package com.paisarule.cloud;

import android.content.Context;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import java.io.OutputStream;

final class CloudReceiptGallery {

    private CloudReceiptGallery() {}

    static Uri save(
        Context context,
        String kind,
        String name,
        String encoded
    ) throws Exception {

        if (context == null) {
            throw new IllegalArgumentException(
                "INVALID_CONTEXT"
            );
        }

        if (Build.VERSION.SDK_INT < 29) {
            throw new IllegalStateException(
                "GALLERY_SAVE_REQUIRES_ANDROID_10"
            );
        }

        if (!("loan".equals(kind) ||
              "collection".equals(kind))) {
            throw new IllegalArgumentException(
                "INVALID_RECEIPT_TYPE"
            );
        }

        if (name == null ||
            !name.matches("[A-Za-z0-9_-][A-Za-z0-9_.-]{0,119}[.]png") ||
            name.contains("..")) {
            throw new IllegalArgumentException(
                "INVALID_RECEIPT_FILENAME"
            );
        }

        if (encoded == null ||
            encoded.length() < 32 ||
            encoded.length() > 33554432) {
            throw new IllegalArgumentException(
                "INVALID_RECEIPT_PNG_SIZE"
            );
        }

        byte[] bytes = Base64.decode(
            encoded, Base64.DEFAULT
        );

        if (bytes.length < 24 ||
            bytes.length > 25165824) {
            throw new IllegalArgumentException(
                "INVALID_RECEIPT_PNG_SIZE"
            );
        }

        int[] signature = {
            137,80,78,71,13,10,26,10
        };

        for (int i = 0; i < signature.length; i++) {
            if ((bytes[i] & 255) != signature[i]) {
                throw new IllegalArgumentException(
                    "INVALID_PNG_SIGNATURE"
                );
            }
        }

        String album = "loan".equals(kind)
            ? "PAISARULE Loan Receipts"
            : "PAISARULE Collection Receipts";

        ContentResolver resolver =
            context.getContentResolver();

        ContentValues values = new ContentValues();

        values.put(
            MediaStore.Images.Media.DISPLAY_NAME,
            name
        );

        values.put(
            MediaStore.Images.Media.MIME_TYPE,
            "image/png"
        );

        values.put(
            MediaStore.Images.Media.RELATIVE_PATH,
            Environment.DIRECTORY_PICTURES +
                "/" + album
        );

        values.put(
            MediaStore.Images.Media.IS_PENDING,
            1
        );

        Uri created = null;

        try {
            created = resolver.insert(
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                values
            );

            if (created == null) {
                throw new IllegalStateException(
                    "GALLERY_INSERT_FAILED"
                );
            }

            try (
                OutputStream output =
                    resolver.openOutputStream(created, "w")
            ) {
                if (output == null) {
                    throw new IllegalStateException(
                        "GALLERY_OUTPUT_UNAVAILABLE"
                    );
                }

                output.write(bytes);
                output.flush();
            }

            ContentValues complete =
                new ContentValues();

            complete.put(
                MediaStore.Images.Media.IS_PENDING,
                0
            );

            if (resolver.update(
                created, complete, null, null
            ) != 1) {
                throw new IllegalStateException(
                    "GALLERY_PUBLISH_FAILED"
                );
            }

            return created;

        } catch (Exception error) {

            if (created != null) {
                try {
                    resolver.delete(
                        created, null, null
                    );
                } catch (Exception ignored) {}
            }

            throw error;
        }
    }
}