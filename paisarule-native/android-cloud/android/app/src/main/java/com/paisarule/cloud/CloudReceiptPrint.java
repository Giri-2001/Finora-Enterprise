package com.paisarule.cloud;

import android.app.Activity;
import android.app.Dialog;
import android.content.Context;
import android.graphics.Color;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.print.PrintJob;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;

final class CloudReceiptPrint {

    private static final int MAX_HTML_BYTES = 2097152;

    private CloudReceiptPrint() {}

    static boolean validHtml(String html) {

        if (html == null
            || html.length() > MAX_HTML_BYTES
            || html.getBytes(StandardCharsets.UTF_8)
                .length > MAX_HTML_BYTES) {
            return false;
        }

        return html.contains(
            "PAISARULE Collection Receipt"
        ) && html.contains("<html")
          && html.contains("</html>");
    }

    static void show(MainActivity activity, String html, String binding) {

        if (activity == null
            || activity.isFinishing()
            || activity.isDestroyed()
            || binding == null || !binding.matches("[a-f0-9]{64}") || !validHtml(html)) {

            throw new IllegalArgumentException(
                "RECEIPT_PREVIEW_DENIED"
            );
        }

        if (android.os.Looper.myLooper()
            != android.os.Looper.getMainLooper()) {

            throw new IllegalStateException(
                "RECEIPT_UI_THREAD_REQUIRED"
            );
        }

        PrintManager manager = (PrintManager)
            activity.getSystemService(
                Context.PRINT_SERVICE
            );

        if (manager == null) {
            throw new IllegalStateException(
                "PRINT_SERVICE_UNAVAILABLE"
            );
        }

        Dialog dialog = new Dialog(activity);

        dialog.requestWindowFeature(
            Window.FEATURE_NO_TITLE
        );

        LinearLayout layout =
            new LinearLayout(activity);

        layout.setOrientation(
            LinearLayout.VERTICAL
        );

        layout.setBackgroundColor(Color.WHITE);

        LinearLayout actions =
            new LinearLayout(activity);

        actions.setOrientation(
            LinearLayout.HORIZONTAL
        );

        Button close = new Button(activity);
        close.setText("Close");

        Button print = new Button(activity);
        print.setText("Print");
        print.setEnabled(false);

        actions.addView(
            close,
            new LinearLayout.LayoutParams(
                0, -2, 1
            )
        );

        actions.addView(
            print,
            new LinearLayout.LayoutParams(
                0, -2, 1
            )
        );

        WebView preview = new WebView(activity);

        WebSettings settings =
            preview.getSettings();

        settings.setJavaScriptEnabled(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setDomStorageEnabled(false);
        settings.setDatabaseEnabled(false);
        settings.setBlockNetworkLoads(true);
        settings.setBlockNetworkImage(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setMixedContentMode(
            WebSettings.MIXED_CONTENT_NEVER_ALLOW
        );

        preview.setWebViewClient(
            new WebViewClient() {

                @Override
                public boolean shouldOverrideUrlLoading(
                    WebView view,
                    WebResourceRequest request
                ) {
                    return true;
                }

                @Override
                public WebResourceResponse shouldInterceptRequest(
                    WebView view,
                    WebResourceRequest request
                ) {
                    return new WebResourceResponse(
                        "text/plain",
                        "UTF-8",
                        new ByteArrayInputStream(
                            new byte[0]
                        )
                    );
                }

                @Override
                public void onPageFinished(
                    WebView view,
                    String url
                ) {
                    if (dialog.isShowing()) {
                        print.setEnabled(true);
                    }
                }
            }
        );

        layout.addView(actions);

        layout.addView(
            preview,
            new LinearLayout.LayoutParams(
                -1, 0, 1
            )
        );

        final PrintJob[] job = new PrintJob[1];

        close.setOnClickListener(view -> {
            dialog.dismiss();
        });

        print.setOnClickListener(view -> {

            if (job[0] != null
                && !job[0].isCompleted()
                && !job[0].isCancelled()
                && !job[0].isFailed()) {

                return;
            }

            print.setEnabled(false);

            new Thread(() -> {

                final boolean authorized =
                    activity.authorizeReceiptOutput(binding);

                activity.runOnUiThread(() -> {

                    if (!dialog.isShowing()) {
                        return;
                    }

                    if (!authorized ||
                        activity.isFinishing() ||
                        activity.isDestroyed()) {

                        dialog.dismiss();
                        return;
                    }

                    try {
                        job[0] = manager.print(
                    "PAISARULE Collection Receipt",
                    preview.createPrintDocumentAdapter(
                        "PAISARULE Collection Receipt"
                    ),
                    new PrintAttributes.Builder()
                        .setMediaSize(
                            PrintAttributes.MediaSize.ISO_A4
                        )
                        .setColorMode(
                            PrintAttributes.COLOR_MODE_COLOR
                        )
                        .build()
                );

            } catch (Exception error) {

                Toast.makeText(
                    activity,
                    "Unable to open receipt printing.",
                    Toast.LENGTH_SHORT
                ).show();
                    } finally {
                        if (dialog.isShowing()) {
                            print.setEnabled(true);
                        }
                    }
                });
            }, "paisarule-receipt-print-auth").start();
        });

        final android.os.Handler receiptMonitor =
            new android.os.Handler(
                android.os.Looper.getMainLooper()
            );

        final java.util.concurrent.atomic.AtomicBoolean
            previewClosed =
                new java.util.concurrent.atomic.AtomicBoolean(false);

        final Runnable verifyPreviewSession = new Runnable() {

            @Override
            public void run() {

                if (previewClosed.get() || !dialog.isShowing()) {
                    return;
                }

                if (activity.isFinishing() ||
                    activity.isDestroyed()) {

                    dialog.dismiss();
                    return;
                }

                new Thread(() -> {

                    boolean valid = false;

                    try {
                        valid = activity.authorizeReceiptOutput(
                            binding
                        );
                    } catch (Exception ignored) {}

                    final boolean authorized = valid;

                    receiptMonitor.post(() -> {

                        if (previewClosed.get() ||
                            !dialog.isShowing()) {
                            return;
                        }

                        if (!authorized ||
                            activity.isFinishing() ||
                            activity.isDestroyed()) {

                            dialog.dismiss();
                            return;
                        }

                        receiptMonitor.postDelayed(
                            this, 15000L
                        );
                    });

                }, "paisarule-preview-session-monitor").start();
            }
        };

        dialog.setOnDismissListener(ignored -> {

            previewClosed.set(true);

            receiptMonitor.removeCallbacksAndMessages(null);

            if (job[0] != null
                && !job[0].isCompleted()
                && !job[0].isCancelled()
                && !job[0].isFailed()) {

                job[0].cancel();
            }

            preview.stopLoading();
            layout.removeView(preview);
            preview.destroy();
        });

        dialog.setContentView(layout);
        dialog.show();

        receiptMonitor.post(verifyPreviewSession);

        if (dialog.getWindow() != null) {

            dialog.getWindow().setLayout(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            );

            dialog.getWindow().addFlags(
                android.view.WindowManager
                    .LayoutParams.FLAG_SECURE
            );
        }

        String policy =
            "<meta http-equiv=\"Content-Security-Policy\" "
            + "content=\"default-src 'none'; "
            + "style-src 'unsafe-inline'; "
            + "img-src data:; "
            + "base-uri 'none'; "
            + "form-action 'none'\">"
            + "<style>.receipt-actions{display:none!important}</style>";

        String document = html.replaceFirst(
            "(?i)<head>",
            java.util.regex.Matcher.quoteReplacement(
                "<head>" + policy
            )
        );

        preview.loadDataWithBaseURL(
            null,
            document,
            "text/html",
            "UTF-8",
            null
        );
    }
}