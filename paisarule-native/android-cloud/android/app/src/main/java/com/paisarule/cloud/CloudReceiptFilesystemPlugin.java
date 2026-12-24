package com.paisarule.cloud;

import android.net.Uri;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;

@CapacitorPlugin(name = "Filesystem")
public final class CloudReceiptFilesystemPlugin extends Plugin {

    private static final int MAX_ENCODED = 33554432;
    private static final int MAX_BYTES = 25165824;

    static File sessionCache(
        File base,
        String binding
    ) throws IOException {

        if (binding == null ||
            !binding.matches("[a-f0-9]{64}")) {
            throw new IOException(
                "RECEIPT_SESSION_REQUIRED"
            );
        }

        File canonicalBase = base.getCanonicalFile();

        File expected = new File(
            canonicalBase,
            "paisarule-session-output/" + binding
        ).getAbsoluteFile();

        File actual = expected.getCanonicalFile();

        if (!actual.equals(expected) ||
            !actual.getPath().startsWith(
                canonicalBase.getPath() + File.separator
            )) {
            throw new IOException(
                "RECEIPT_SESSION_CACHE_DENIED"
            );
        }

        return actual;
    }

    static boolean allowedPath(String path) {

        if (path == null ||
            path.contains("..") ||
            path.contains("\\") ||
            path.length() > 220) {
            return false;
        }

        return path.equals("finora_receipt_share/.nomedia")
            || path.matches(
                "finora_receipt_share/[A-Za-z0-9_-][A-Za-z0-9_.-]{0,179}[.]png"
            )
            || path.matches(
                "paisarule-reports/[A-Za-z0-9_-][A-Za-z0-9_.-]{0,179}[.]pdf"
            );
    }

    private static boolean validPng(byte[] data) {

        int[] signature = {
            137,80,78,71,13,10,26,10
        };

        if (data.length < 24) {
            return false;
        }

        for (int i = 0; i < signature.length; i++) {
            if ((data[i] & 255) != signature[i]) {
                return false;
            }
        }

        return true;
    }

    private static boolean validPdf(byte[] data) {

        return data.length >= 8
            && data[0] == '%'
            && data[1] == 'P'
            && data[2] == 'D'
            && data[3] == 'F'
            && data[4] == '-';
    }

    @PluginMethod
    public synchronized void writeFile(PluginCall call) {

        if (!(getActivity() instanceof MainActivity) ||
            !((MainActivity)getActivity()).authorizeReceiptOutput(
                call.getString("binding")
            )) {
            call.reject("RECEIPT_SESSION_DENIED");
            return;
        }


        File temporary = null;

        try {
            String directory = call.getString("directory");
            String path = call.getString("path");
            String encoded = call.getString("data");

            if (!"CACHE".equals(directory)
                || !allowedPath(path)
                || encoded == null
                || encoded.length() > MAX_ENCODED
                || call.getString("encoding") != null
                || Boolean.TRUE.equals(
                    call.getBoolean("append", false)
                )) {

                call.reject("RECEIPT_CACHE_REQUEST_DENIED");
                return;
            }

            boolean marker = path.endsWith("/.nomedia");

            if (marker && !encoded.isEmpty()) {
                call.reject("INVALID_NOMEDIA");
                return;
            }

            if (!marker &&
                !encoded.matches("[A-Za-z0-9+/]+={0,2}")) {
                call.reject("INVALID_RECEIPT_ENCODING");
                return;
            }

            byte[] bytes = Base64.decode(
                encoded, Base64.DEFAULT
            );

            if (bytes.length > MAX_BYTES
                || (!marker && path.endsWith(".png")
                    && !validPng(bytes))
                || (!marker && path.endsWith(".pdf")
                    && !validPdf(bytes))) {

                call.reject("INVALID_RECEIPT_CONTENT");
                return;
            }

            File cache = sessionCache(
                getContext().getCacheDir(),
                call.getString("binding")
            );

            File target = new File(cache, path)
                .getCanonicalFile();

            File expected = new File(cache, path)
                .getAbsoluteFile();

            if (!target.equals(expected)
                || !target.getPath().startsWith(
                    cache.getPath() + File.separator
                )) {

                call.reject("RECEIPT_CACHE_PATH_DENIED");
                return;
            }

            File parent = target.getParentFile();

            if (!parent.isDirectory()
                && !parent.mkdirs()) {
                throw new IOException(
                    "CACHE_DIRECTORY_UNAVAILABLE"
                );
            }

            temporary = File.createTempFile(
                "receipt-", ".tmp", parent
            );

            try (
                FileOutputStream output =
                    new FileOutputStream(temporary)
            ) {
                output.write(bytes);
                output.flush();
                output.getFD().sync();
            }

            if (!((MainActivity)getActivity())
                    .authorizeReceiptOutput(
                        call.getString("binding")
                    )) {
                call.reject("RECEIPT_SESSION_CHANGED");
                return;
            }

            if (!temporary.renameTo(target)) {
                throw new IOException(
                    "CACHE_PUBLISH_FAILED"
                );
            }

            temporary = null;

            JSObject response = new JSObject();

            response.put(
                "uri", Uri.fromFile(target).toString()
            );

            call.resolve(response);

        } catch (Exception error) {
            call.reject("PAISARULE_CACHE_WRITE_FAILED");

        } finally {
            if (temporary != null) {
                temporary.delete();
            }
        }
    }
}