package com.paisarule.cloud;

// PAISARULE_R173_P1_B1_R1
// Android-only PDF Save As + Android Print Manager.
// No USB, Wallet, business-record or database mutation.

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;

import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintManager;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;

import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.InputStream;
import java.io.OutputStream;

import java.security.MessageDigest;

import java.util.Arrays;
import java.util.Base64;
import java.util.Locale;

@CapacitorPlugin(name = "PaisarulePdf")
public final class CloudReportPdfPlugin extends Plugin {

    private static final int MAX_PDF_BYTES =
        16 * 1024 * 1024;

    private boolean authorized(PluginCall call) {
        if (call == null ||
            !(getActivity() instanceof MainActivity)) {
            return false;
        }

        String binding = call.getString("binding");

        return ((MainActivity) getActivity())
            .authorizeReceiptOutput(binding);
    }

    private byte[] pendingPdf;

    private boolean saveBusy = false;

    // ====================================================
    // PDF VALIDATION
    // ====================================================

    private static byte[] decodePdf(
        PluginCall call
    ) throws Exception {

        String encoded = call.getString(
            "dataBase64"
        );

        if (
            encoded == null ||
            encoded.isEmpty() ||
            encoded.length() > 24 * 1024 * 1024
        ) {
            throw new IllegalArgumentException(
                "PDF_SIZE_INVALID"
            );
        }

        byte[] decoded =
            Base64.getDecoder().decode(encoded);

        if (
            decoded.length < 8 ||
            decoded.length > MAX_PDF_BYTES ||
            decoded[0] != '%' ||
            decoded[1] != 'P' ||
            decoded[2] != 'D' ||
            decoded[3] != 'F' ||
            decoded[4] != '-'
        ) {

            Arrays.fill(
                decoded,
                (byte) 0
            );

            throw new IllegalArgumentException(
                "PDF_CONTENT_INVALID"
            );
        }

        return decoded;
    }

    // ====================================================
    // FILE NAME
    // ====================================================

    private static String fileName(
        PluginCall call
    ) {

        String raw = call.getString(
            "fileName"
        );

        if (raw == null) {
            raw = "PAISARULE_Report.pdf";
        }

        String safe = raw.trim()
            .replaceAll(
                "[^A-Za-z0-9._-]",
                "_"
            );

        if (
            safe.isEmpty() ||
            safe.equals(".") ||
            safe.equals("..")
        ) {
            safe = "PAISARULE_Report.pdf";
        }

        if (safe.length() > 120) {
            safe = safe.substring(0, 120);
        }

        if (
            !safe.toLowerCase(Locale.ROOT)
                .endsWith(".pdf")
        ) {
            safe += ".pdf";
        }

        return safe;
    }

    // ====================================================
    // CLEAR PENDING SAVE
    // ====================================================

    private synchronized void clearPending() {

        if (pendingPdf != null) {

            Arrays.fill(
                pendingPdf,
                (byte) 0
            );
        }

        pendingPdf = null;
        saveBusy = false;
    }

    // ====================================================
    // ANDROID SAVE AS
    // ====================================================

    @PluginMethod
    public void savePdfAs(
        PluginCall call
    ) {
        if (!authorized(call)) {
            if (call != null) {
                call.reject("PDF_SESSION_DENIED");
            }
            return;
        }

        if (call == null) {
            return;
        }

        synchronized (this) {

            if (saveBusy) {

                call.reject(
                    "PDF_SAVE_BUSY"
                );

                return;
            }

            saveBusy = true;
        }

        try {

            byte[] bytes = decodePdf(call);

            String name = fileName(call);

            synchronized (this) {
                pendingPdf = bytes;
            }

            Intent intent = new Intent(
                Intent.ACTION_CREATE_DOCUMENT
            );

            intent.addCategory(
                Intent.CATEGORY_OPENABLE
            );

            intent.setType(
                "application/pdf"
            );

            intent.putExtra(
                Intent.EXTRA_TITLE,
                name
            );

            getActivity().runOnUiThread(() -> {

                try {

                    startActivityForResult(
                        call,
                        intent,
                        "completePdfSaveAs"
                    );

                } catch (Exception error) {

                    clearPending();

                    call.reject(
                        "PDF_SAVE_PICKER_FAILED"
                    );
                }
            });

        } catch (Exception error) {

            clearPending();

            call.reject(
                "PDF_PREPARATION_FAILED"
            );
        }
    }

    // ====================================================
    // SAVE AS RESULT
    // ====================================================

    @ActivityCallback
    private void completePdfSaveAs(
        PluginCall call,
        ActivityResult result
    ) {

        if (call == null) {

            clearPending();
            return;
        }

        if (
            result == null ||
            result.getResultCode() != Activity.RESULT_OK ||
            result.getData() == null ||
            result.getData().getData() == null
        ) {

            clearPending();

            JSObject response = new JSObject();

            response.put(
                "success",
                false
            );

            response.put(
                "cancelled",
                true
            );

            call.resolve(response);
            return;
        }

        final Uri uri =
            result.getData().getData();

        getBridge().execute(() -> {

            if (!authorized(call)) {
                clearPending();
                call.reject("PDF_SESSION_DENIED");
                return;
            }

            byte[] bytes;

            synchronized (this) {
                bytes = pendingPdf;
            }

            if (bytes == null) {

                clearPending();

                call.reject(
                    "PDF_SAVE_STATE_MISSING"
                );

                return;
            }

            try {

                // Write only to user-selected SAF URI.

                try (
                    OutputStream output =
                        getContext()
                            .getContentResolver()
                            .openOutputStream(
                                uri,
                                "wt"
                            )
                ) {

                    if (output == null) {
                        throw new IllegalStateException(
                            "PDF_OUTPUT_UNAVAILABLE"
                        );
                    }

                    output.write(bytes);
                    output.flush();
                }

                // SHA256 readback verification.

                MessageDigest digest =
                    MessageDigest.getInstance(
                        "SHA-256"
                    );

                byte[] expected =
                    digest.digest(bytes);

                digest.reset();

                int total = 0;

                try (
                    InputStream input =
                        getContext()
                            .getContentResolver()
                            .openInputStream(uri)
                ) {

                    if (input == null) {
                        throw new IllegalStateException(
                            "PDF_READBACK_UNAVAILABLE"
                        );
                    }

                    byte[] buffer =
                        new byte[8192];

                    int count;

                    while (
                        (count = input.read(buffer)) != -1
                    ) {

                        total += count;

                        if (
                            total > MAX_PDF_BYTES
                        ) {
                            throw new IllegalStateException(
                                "PDF_READBACK_TOO_LARGE"
                            );
                        }

                        digest.update(
                            buffer,
                            0,
                            count
                        );
                    }
                }

                if (
                    total != bytes.length ||
                    !MessageDigest.isEqual(
                        expected,
                        digest.digest()
                    )
                ) {

                    throw new IllegalStateException(
                        "PDF_INTEGRITY_FAILED"
                    );
                }

                JSObject response =
                    new JSObject();

                response.put(
                    "success",
                    true
                );

                response.put(
                    "cancelled",
                    false
                );

                clearPending();

                call.resolve(response);

            } catch (Exception error) {

                clearPending();

                call.reject(
                    "PDF_SAVE_OR_VERIFY_FAILED"
                );
            }
        });
    }

    // ====================================================
    // ANDROID PRINT MANAGER
    // ====================================================

    @PluginMethod
    public void printPdf(
        PluginCall call
    ) {
        if (!authorized(call)) {
            if (call != null) {
                call.reject("PDF_SESSION_DENIED");
            }
            return;
        }

        if (call == null) {
            return;
        }

        final byte[] bytes;

        try {

            bytes = decodePdf(call);

        } catch (Exception error) {

            call.reject(
                "PDF_PREPARATION_FAILED"
            );

            return;
        }

        final String name =
            fileName(call);

        // F8-H2-B2: Fresh authorization belongs to the worker.
        // The UI thread may launch the dialog but never authorize.
        final Activity printActivity = getActivity();

        if (
            printActivity == null ||
            printActivity.isFinishing() ||
            printActivity.isDestroyed() ||
            !authorized(call)
        ) {
            Arrays.fill(bytes, (byte) 0);
            call.reject("PDF_SESSION_DENIED");
            return;
        }

        final long authorizedAt =
            android.os.SystemClock.elapsedRealtime();

        try {
            printActivity.runOnUiThread(() -> {

            try {

                if (
                    getActivity() != printActivity ||
                    printActivity.isFinishing() ||
                    printActivity.isDestroyed() ||
                    android.os.SystemClock.elapsedRealtime()
                        - authorizedAt > 5000L
                ) {
                    Arrays.fill(bytes, (byte) 0);
                    call.reject("PDF_SESSION_DENIED");
                    return;
                }

                PrintManager manager =
                    (PrintManager)
                    getActivity().getSystemService(
                        Context.PRINT_SERVICE
                    );

                if (manager == null) {

                    throw new IllegalStateException(
                        "PRINT_MANAGER_UNAVAILABLE"
                    );
                }

                PrintDocumentAdapter adapter =
                    new PrintDocumentAdapter() {

                    @Override
                    public void onLayout(
                        PrintAttributes oldAttributes,
                        PrintAttributes newAttributes,
                        CancellationSignal cancellation,
                        LayoutResultCallback callback,
                        Bundle extras
                    ) {
                        if (cancellation.isCanceled()) {
                            callback.onLayoutCancelled();
                            return;
                        }

                        // F8-E4-B: Never perform session
                        // authorization on the print UI thread.
                        try {
                            getBridge().execute(() -> {
                                try {
                                    if (cancellation.isCanceled()) {
                                        callback.onLayoutCancelled();
                                        return;
                                    }

                                    Activity activity = getActivity();

                                    if (
                                        printFinished ||
                                        activity == null ||
                                        activity.isFinishing() ||
                                        activity.isDestroyed() ||
                                        !authorized(call)
                                    ) {
                                        callback.onLayoutFailed(
                                            "PAISARULE session unavailable."
                                        );
                                        return;
                                    }

                                    PrintDocumentInfo info =
                                        new PrintDocumentInfo.Builder(name)
                                            .setContentType(
                                                PrintDocumentInfo
                                                    .CONTENT_TYPE_DOCUMENT
                                            )
                                            .build();

                                    if (cancellation.isCanceled()) {
                                        callback.onLayoutCancelled();
                                        return;
                                    }

                                    if (printFinished) {
                                        callback.onLayoutFailed(
                                            "PAISARULE print session closed."
                                        );
                                        return;
                                    }

                                    callback.onLayoutFinished(
                                        info,
                                        true
                                    );

                                } catch (Exception error) {
                                    if (cancellation.isCanceled()) {
                                        callback.onLayoutCancelled();
                                    } else {
                                        callback.onLayoutFailed(
                                            "Unable to prepare PAISARULE print."
                                        );
                                    }
                                }
                            });
                        } catch (Exception error) {
                            callback.onLayoutFailed(
                                "Unable to prepare PAISARULE print."
                            );
                        }
                    }

                    // F8-E2-C2-B: Coordinate write and cleanup.
                    private final Object printWriteLock =
                        new Object();

                    private volatile boolean printFinished =
                        false;

                    @Override
                    public void onWrite(
                        PageRange[] pages,
                        ParcelFileDescriptor destination,
                        CancellationSignal cancellation,
                        WriteResultCallback callback
                    ) {
                        try {
                            getBridge().execute(() -> {
                                boolean written = false;

                                try {
                                    synchronized (printWriteLock) {
                                        try (
                                            OutputStream output =
                                                new ParcelFileDescriptor
                                                    .AutoCloseOutputStream(
                                                        destination
                                                    )
                                        ) {
                                            if (
                                                !printFinished &&
                                                !cancellation.isCanceled() &&
                                                authorized(call)
                                            ) {
                                                output.write(bytes);
                                                output.flush();
                                                written = true;
                                            }
                                        }
                                    }
                                } catch (Exception error) {
                                    callback.onWriteFailed(
                                        "Unable to prepare PDF for printing."
                                    );
                                    return;
                                }

                                // The descriptor is closed before
                                // reporting any successful write.
                                if (cancellation.isCanceled()) {
                                    callback.onWriteCancelled();
                                    return;
                                }

                                if (
                                    !written ||
                                    printFinished ||
                                    !authorized(call)
                                ) {
                                    callback.onWriteFailed(
                                        "PAISARULE session unavailable."
                                    );
                                    return;
                                }

                                callback.onWriteFinished(
                                    new PageRange[]{
                                        PageRange.ALL_PAGES
                                    }
                                );
                            });
                        } catch (Exception error) {
                            try {
                                destination.close();
                            } catch (Exception ignored) {}

                            callback.onWriteFailed(
                                "Unable to prepare PDF for printing."
                            );
                        }
                    }

                    @Override
                    public void onFinish() {
                        // Prevent any new output immediately.
                        printFinished = true;

                        // Never wait for an active PDF write
                        // while running on the print UI thread.
                        Runnable cleanup = () -> {
                            synchronized (printWriteLock) {
                                Arrays.fill(bytes, (byte) 0);
                            }
                        };

                        try {
                            getBridge().execute(cleanup);
                        } catch (Exception error) {
                            Thread worker = new Thread(
                                cleanup,
                                "PaisarulePrintCleanup"
                            );
                            worker.start();
                        }

                        super.onFinish();
                    }
                };

                PrintAttributes attributes =
                    new PrintAttributes.Builder()
                        .setMediaSize(
                            PrintAttributes.MediaSize.ISO_A4
                        )
                        .build();

                // Authorization was completed off the UI thread.
                // Layout and write retain fresh worker authorization.
                if (
                    getActivity() != printActivity ||
                    printActivity.isFinishing() ||
                    printActivity.isDestroyed() ||
                    android.os.SystemClock.elapsedRealtime()
                        - authorizedAt > 5000L
                ) {
                    Arrays.fill(bytes, (byte) 0);
                    call.reject("PDF_SESSION_DENIED");
                    return;
                }

                final android.print.PrintJob printJob =
                    manager.print(
                        "PAISARULE - " + name,
                        adapter,
                        attributes
                    );

                if (printJob == null) {
                    Arrays.fill(bytes, (byte) 0);
                    call.reject("PDF_PRINT_JOB_UNAVAILABLE");
                    return;
                }

                JSObject response =
                    new JSObject();

                response.put(
                    "success",
                    true
                );

                response.put(
                    "submitted",
                    true
                );

                call.resolve(response);

            } catch (Exception error) {

                Arrays.fill(
                    bytes,
                    (byte) 0
                );

                call.reject(
                    "PDF_PRINT_DIALOG_FAILED"
                );
            }
            });
        } catch (Exception error) {
            Arrays.fill(bytes, (byte) 0);
            call.reject("PDF_PRINT_DIALOG_FAILED");
        }
    }

    // PAISARULE F8-D2-E1
    // Original document export only.
    // No document conversion or business-record mutation.

    private static final int MAX_ORIGINAL_BYTES =
        8 * 1024 * 1024;

    private byte[] pendingOriginal;
    private String pendingOriginalCallId;

    private static boolean originalSignature(
        byte[] b, String mime
    ) {
        if (b == null || b.length < 12) {
            return false;
        }

        switch (mime) {
            case "image/jpeg":
                return (b[0] & 255) == 255
                    && (b[1] & 255) == 216
                    && (b[2] & 255) == 255;

            case "image/png":
                int[] png = {
                    137, 80, 78, 71, 13, 10, 26, 10
                };

                for (int i = 0; i < png.length; i++) {
                    if ((b[i] & 255) != png[i]) {
                        return false;
                    }
                }

                return true;

            case "image/webp":
                return b[0] == 'R'
                    && b[1] == 'I'
                    && b[2] == 'F'
                    && b[3] == 'F'
                    && b[8] == 'W'
                    && b[9] == 'E'
                    && b[10] == 'B'
                    && b[11] == 'P';

            case "application/pdf":
                return b[0] == '%'
                    && b[1] == 'P'
                    && b[2] == 'D'
                    && b[3] == 'F'
                    && b[4] == '-';

            default:
                return false;
        }
    }

    private static boolean originalFileNameValid(
        String name, String mime
    ) {
        if (name == null
            || name.length() > 180
            || name.contains("..")
            || !name.matches(
                "[A-Za-z0-9_][A-Za-z0-9_. -]*"
            )) {
            return false;
        }

        String lower = name.toLowerCase(Locale.ROOT);

        String stem = lower.split("[.]", 2)[0].trim();

        if (stem.matches(
            "con|prn|aux|nul|com[1-9]|lpt[1-9]"
        )) {
            return false;
        }

        switch (mime) {
            case "image/jpeg":
                return lower.endsWith(".jpg")
                    || lower.endsWith(".jpeg");

            case "image/png":
                return lower.endsWith(".png");

            case "image/webp":
                return lower.endsWith(".webp");

            case "application/pdf":
                return lower.endsWith(".pdf");

            default:
                return false;
        }
    }

    private static String originalSha256(
        byte[] bytes
    ) throws Exception {
        byte[] digest = MessageDigest
            .getInstance("SHA-256")
            .digest(bytes);

        StringBuilder hex = new StringBuilder(64);

        for (byte value : digest) {
            hex.append(
                String.format(
                    Locale.ROOT,
                    "%02x",
                    value & 255
                )
            );
        }

        return hex.toString();
    }

    private static byte[] decodeOriginal(
        PluginCall call
    ) throws Exception {

        String mime = call.getString("mimeType");
        String name = call.getString("fileName");
        String encoded = call.getString("dataBase64");
        String expectedHash = call.getString("sha256");

        Integer expectedSize = call.getInt("size");

        if (mime == null
            || !originalFileNameValid(name, mime)
            || expectedHash == null
            || !expectedHash.matches("[a-fA-F0-9]{64}")
            || expectedSize == null
            || expectedSize < 12
            || expectedSize > MAX_ORIGINAL_BYTES
            || encoded == null
            || encoded.length() !=
                4 * ((expectedSize + 2) / 3)) {

            throw new IllegalArgumentException(
                "ORIGINAL_METADATA_INVALID"
            );
        }

        byte[] bytes = Base64.getDecoder().decode(encoded);

        try {
            if (bytes.length != expectedSize
                || !originalSignature(bytes, mime)
                || !originalSha256(bytes)
                    .equalsIgnoreCase(expectedHash)) {

                throw new IllegalArgumentException(
                    "ORIGINAL_CONTENT_INVALID"
                );
            }

            return bytes;

        } catch (Exception error) {
            Arrays.fill(bytes, (byte) 0);
            throw error;
        }
    }

    private synchronized boolean originalCallMatches(
        PluginCall call
    ) {
        return call != null
            && pendingOriginalCallId != null
            && pendingOriginalCallId.equals(
                call.getCallbackId()
            );
    }

    private synchronized void clearOriginal(
        PluginCall call
    ) {
        if (!originalCallMatches(call)) {
            return;
        }

        if (pendingOriginal != null) {
            Arrays.fill(pendingOriginal, (byte) 0);
        }

        pendingOriginal = null;
        pendingOriginalCallId = null;
    }

    @PluginMethod
    public void saveOriginalAs(PluginCall call) {

        if (call == null) {
            return;
        }

        if (!authorized(call)) {
            call.reject("ORIGINAL_SESSION_DENIED");
            return;
        }

        synchronized (this) {
            if (pendingOriginalCallId != null) {
                call.reject("ORIGINAL_SAVE_BUSY");
                return;
            }

            pendingOriginalCallId = call.getCallbackId();
        }

        try {
            byte[] bytes = decodeOriginal(call);

            synchronized (this) {
                pendingOriginal = bytes;
            }

            Intent intent = new Intent(
                Intent.ACTION_CREATE_DOCUMENT
            );

            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType(call.getString("mimeType"));
            intent.putExtra(
                Intent.EXTRA_TITLE,
                call.getString("fileName")
            );

            getActivity().runOnUiThread(() -> {
                try {
                    if (!originalCallMatches(call)) {
                        call.reject("ORIGINAL_STATE_INVALID");
                        return;
                    }

                    startActivityForResult(
                        call,
                        intent,
                        "completeOriginalSaveAs"
                    );

                } catch (Exception error) {
                    clearOriginal(call);
                    call.reject("ORIGINAL_PICKER_FAILED");
                }
            });

        } catch (Exception error) {
            clearOriginal(call);
            call.reject("ORIGINAL_PREPARATION_FAILED");
        }
    }

    @ActivityCallback
    private void completeOriginalSaveAs(
        PluginCall call,
        ActivityResult result
    ) {
        if (!originalCallMatches(call)) {
            if (call != null) {
                call.reject("ORIGINAL_STATE_INVALID");
            }
            return;
        }

        if (result == null
            || result.getResultCode() != Activity.RESULT_OK
            || result.getData() == null
            || result.getData().getData() == null) {

            clearOriginal(call);

            JSObject response = new JSObject();
            response.put("success", false);
            response.put("cancelled", true);

            call.resolve(response);
            return;
        }

        final Uri uri = result.getData().getData();

        getBridge().execute(() -> {

            try {
                if (!originalCallMatches(call)
                    || !authorized(call)
                    || !"content".equals(uri.getScheme())) {

                    throw new IllegalStateException(
                        "ORIGINAL_SESSION_DENIED"
                    );
                }

                byte[] bytes;

                synchronized (this) {
                    bytes = pendingOriginal;
                }

                if (bytes == null) {
                    throw new IllegalStateException(
                        "ORIGINAL_STATE_MISSING"
                    );
                }

                byte[] expected = MessageDigest
                    .getInstance("SHA-256")
                    .digest(bytes);

                try (
                    OutputStream output = getContext()
                        .getContentResolver()
                        .openOutputStream(uri, "wt")
                ) {
                    if (output == null) {
                        throw new IllegalStateException(
                            "ORIGINAL_OUTPUT_UNAVAILABLE"
                        );
                    }

                    output.write(bytes);
                    output.flush();
                }

                MessageDigest digest =
                    MessageDigest.getInstance("SHA-256");

                int total = 0;

                try (
                    InputStream input = getContext()
                        .getContentResolver()
                        .openInputStream(uri)
                ) {
                    if (input == null) {
                        throw new IllegalStateException(
                            "ORIGINAL_READBACK_UNAVAILABLE"
                        );
                    }

                    byte[] buffer = new byte[8192];
                    int count;

                    while ((count = input.read(buffer)) != -1) {
                        total += count;

                        if (total > bytes.length) {
                            throw new IllegalStateException(
                                "ORIGINAL_READBACK_TOO_LARGE"
                            );
                        }

                        digest.update(buffer, 0, count);
                    }
                }

                if (total != bytes.length
                    || !MessageDigest.isEqual(
                        expected, digest.digest()
                    )) {

                    throw new IllegalStateException(
                        "ORIGINAL_READBACK_MISMATCH"
                    );
                }

                if (!authorized(call)) {
                    throw new IllegalStateException(
                        "ORIGINAL_SESSION_CHANGED"
                    );
                }

                JSObject response = new JSObject();
                response.put("success", true);
                response.put("cancelled", false);
                response.put("size", total);

                call.resolve(response);

            } catch (Exception error) {
                call.reject("ORIGINAL_SAVE_FAILED");

            } finally {
                clearOriginal(call);
            }
        });
    }
}