package com.paisarule.cloud;

import android.net.Uri;

import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.JSArray;
import com.getcapacitor.annotation.CapacitorPlugin;

import com.capacitorjs.plugins.share.SharePlugin;

import java.io.File;
import java.io.FileInputStream;

@CapacitorPlugin(name = "Share")
public final class CloudReceiptSharePlugin
    extends SharePlugin {

    private static final long MAX_BYTES = 25165824L;

    private boolean validAttachment(String value, String binding) {

        try {
            if (value == null ||
                value.length() > 1024) {
                return false;
            }

            Uri uri = Uri.parse(value);

            if (!"file".equals(uri.getScheme())
                || (uri.getAuthority() != null
                    && !uri.getAuthority().isEmpty())
                || uri.getQuery() != null
                || uri.getFragment() != null
                || uri.getPath() == null) {
                return false;
            }

            File cache =
                CloudReceiptFilesystemPlugin.sessionCache(
                    getContext().getCacheDir(),
                    binding
                );

            File requested = new File(uri.getPath())
                .getAbsoluteFile();

            File actual = requested.getCanonicalFile();

            if (!requested.equals(actual)
                || !actual.isFile()
                || !actual.canRead()
                || actual.length() <= 0
                || actual.length() > MAX_BYTES) {
                return false;
            }

            String prefix =
                cache.getPath() + File.separator;

            if (!actual.getPath().startsWith(prefix)) {
                return false;
            }

            String relative = actual.getPath()
                .substring(prefix.length())
                .replace(File.separatorChar, '/');

            if (!CloudReceiptFilesystemPlugin
                    .allowedPath(relative)
                || relative.endsWith("/.nomedia")) {
                return false;
            }

            byte[] header = new byte[8];

            try (
                FileInputStream input =
                    new FileInputStream(actual)
            ) {
                if (input.read(header) != header.length) {
                    return false;
                }
            }

            if (relative.endsWith(".png")) {
                int[] signature = {
                    137,80,78,71,13,10,26,10
                };

                for (int i = 0; i < 8; i++) {
                    if ((header[i] & 255)
                        != signature[i]) {
                        return false;
                    }
                }

                return true;
            }

            return relative.endsWith(".pdf")
                && header[0] == '%'
                && header[1] == 'P'
                && header[2] == 'D'
                && header[3] == 'F'
                && header[4] == '-';

        } catch (Exception error) {
            return false;
        }
    }

    @Override
    @PluginMethod
    public void canShare(PluginCall call) {
        super.canShare(call);
    }

    @Override
    @PluginMethod
    public void share(PluginCall call) {

        if (!(getActivity() instanceof MainActivity) ||
            !((MainActivity)getActivity()).authorizeReceiptOutput(
                call.getString("binding")
            )) {
            call.reject("RECEIPT_SESSION_DENIED");
            return;
        }


        try {
            JSArray files = call.getArray("files");

            if (files == null
                || files.length() != 1
                || !(files.opt(0) instanceof String)
                || call.getData().has("url")
                || call.getData().has("text")) {

                call.reject(
                    "PAISARULE_SHARE_REQUEST_DENIED"
                );

                return;
            }

            String attachment = files.getString(0);

            if (!validAttachment(attachment, call.getString("binding"))) {

                call.reject(
                    "PAISARULE_SHARE_ATTACHMENT_DENIED"
                );

                return;
            }

            String title = call.getString("title", "");
            String dialog = call.getString(
                "dialogTitle", ""
            );

            if (title.length() > 200
                || dialog.length() > 200) {

                call.reject(
                    "PAISARULE_SHARE_TITLE_DENIED"
                );

                return;
            }

            // Reuse original Android Share implementation.
            // User chooses the destination application.
            if (!((MainActivity)getActivity())
                    .authorizeReceiptOutput(
                        call.getString("binding")
                    )) {
                call.reject("RECEIPT_SESSION_CHANGED");
                return;
            }

            super.share(call);

        } catch (Exception error) {

            call.reject(
                "PAISARULE_SHARE_REQUEST_FAILED"
            );
        }
    }
}