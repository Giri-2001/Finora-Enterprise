package com.paisarule.cloud;

import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;

import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebResourceError;
import android.webkit.WebSettings;
import android.webkit.WebView;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends BridgeActivity {

    private volatile CloudBridgeDispatcher receiptDispatcher;

    boolean authorizeReceiptOutput(String binding) {

        if (binding == null ||
            !binding.matches("[a-f0-9]{64}") ||
            android.os.Looper.myLooper() ==
                android.os.Looper.getMainLooper()) {
            return false;
        }

        CloudBridgeDispatcher current = receiptDispatcher;

        if (current == null || isFinishing() || isDestroyed()) {
            return false;
        }

        try {
            org.json.JSONObject response = current.execute(
                "receipt.authorize",
                new org.json.JSONObject().put("binding", binding)
            );

            return current == receiptDispatcher
                && !isFinishing()
                && !isDestroyed()
                && response != null
                && response.optBoolean("success", false)
                && "RECEIPT_AUTHORIZED".equals(
                    response.optString("status")
                );

        } catch (Exception error) {
            return false;
        }
    }


    // PAISARULE_R198V57SKI_E4
    // Appearance only. No authentication or business operations.

    private Integer paisaruleSystemBarColor = null;

    private void applyPaisaruleSystemBarAppearance(int color) {

        android.view.Window window = getWindow();

        android.view.View decor = window.getDecorView();

        android.view.View content =
            findViewById(android.R.id.content);

        double whiteContrast =
            androidx.core.graphics.ColorUtils.calculateContrast(
                android.graphics.Color.WHITE,
                color
            );

        double blackContrast =
            androidx.core.graphics.ColorUtils.calculateContrast(
                android.graphics.Color.BLACK,
                color
            );

        boolean darkIcons =
            blackContrast >= whiteContrast;

        decor.setBackgroundColor(color);

        if (content != null) {
            content.setBackgroundColor(color);
        }

        if (Build.VERSION.SDK_INT < 35) {

            window.setStatusBarColor(color);

            if (Build.VERSION.SDK_INT >= 26) {
                window.setNavigationBarColor(color);
            } else {
                window.setNavigationBarColor(
                    android.graphics.Color.BLACK
                );
            }
        }

        androidx.core.view.WindowInsetsControllerCompat controller =
            androidx.core.view.WindowCompat.getInsetsController(
                window,
                decor
            );

        controller.setAppearanceLightStatusBars(darkIcons);

        controller.setAppearanceLightNavigationBars(
            Build.VERSION.SDK_INT >= 26 && darkIcons
        );

        paisaruleSystemBarColor = color;
    }

    private void installPaisaruleAppearanceBridge() {

        if (
            cloudWebView == null ||
            !androidx.webkit.WebViewFeature.isFeatureSupported(
                androidx.webkit.WebViewFeature.WEB_MESSAGE_LISTENER
            )
        ) {
            return;
        }

        androidx.webkit.WebViewCompat.addWebMessageListener(
            cloudWebView,
            "PaisaruleAppearanceNative",
            java.util.Collections.singleton("https://localhost"),
            (
                view,
                message,
                sourceOrigin,
                isMainFrame,
                replyProxy
            ) -> {

                if (
                    failed ||
                    view != cloudWebView ||
                    !isMainFrame ||
                    !localOrigin(sourceOrigin)
                ) {
                    return;
                }

                String currentUrl = view.getUrl();

                if (
                    currentUrl == null ||
                    !localPage(Uri.parse(currentUrl))
                ) {
                    return;
                }

                String value = message.getData();

                if (
                    value == null ||
                    !value.matches("^#[0-9a-fA-F]{6}$")
                ) {
                    return;
                }

                final int color =
                    android.graphics.Color.parseColor(value);

                runOnUiThread(() -> {

                    if (
                        failed ||
                        cloudWebView == null ||
                        view != cloudWebView
                    ) {
                        return;
                    }

                    String url = cloudWebView.getUrl();

                    if (
                        url == null ||
                        !localPage(Uri.parse(url))
                    ) {
                        return;
                    }

                    applyPaisaruleSystemBarAppearance(color);
                });
            }
        );
    }

    private void restorePaisaruleSystemBarAppearance() {

        if (paisaruleSystemBarColor != null) {

            getWindow().getDecorView().post(() -> {

                if (
                    active &&
                    !failed &&
                    paisaruleSystemBarColor != null
                ) {
                    applyPaisaruleSystemBarAppearance(
                        paisaruleSystemBarColor
                    );
                }
            });
        }
    }



    private CloudWebMessageBridge cloudBridge;

    private WebView cloudWebView;

    private boolean active;

    private boolean failed;

    private static boolean localOrigin(Uri uri) {

        return uri != null &&
            "https".equals(uri.getScheme()) &&
            "localhost".equals(uri.getHost()) &&
            uri.getUserInfo() == null &&
            (
                uri.getPort() == -1 ||
                uri.getPort() == 443
            );
    }

    private static boolean localPage(Uri uri) {

        if (
            !localOrigin(uri) ||
            uri.getQuery() != null ||
            uri.getFragment() != null
        ) {

            return false;
        }

        String path = uri.getPath();

        return "/".equals(path) ||
            "/index.html".equals(path) ||
            "/business-registration/".equals(path) ||
            "/business-registration/index.html"
                .equals(path);
    }

    private static WebResourceResponse denied() {

        return new WebResourceResponse(
            "text/plain",
            "UTF-8",
            403,
            "Forbidden",
            java.util.Collections.singletonMap(
                "Cache-Control","no-store"
            ),
            new ByteArrayInputStream(
                "Request denied".getBytes(
                    StandardCharsets.UTF_8
                )
            )
        );
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {

        registerPlugin(CloudReceiptGalleryPlugin.class);
        registerPlugin(CloudReceiptPrintPlugin.class);
        registerPlugin(CloudReportPdfPlugin.class);
        super.onCreate(savedInstanceState);

        CloudReceiptCacheRetention.startOnce(getCacheDir());

        // Allow standard screenshots and screen previews.
        // User-approved application screenshot policy.

        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);

        installPaisaruleInsets();
        installPaisaruleBackNavigation();

        if (Build.VERSION.SDK_INT >= 26) {

            getWindow().getDecorView()
                .setImportantForAutofill(
                    android.view.View
                        .IMPORTANT_FOR_AUTOFILL_YES
                );
        }
    }

    @Override
    protected void load() {

        super.load();

        Bridge capacitor = getBridge();

        if (
            capacitor == null ||
            capacitor.getWebView() == null
        ) {

            failClosed();

            return;
        }

        cloudWebView = capacitor.getWebView();
        installPaisaruleAppearanceBridge();

        WebView.setWebContentsDebuggingEnabled(false);

        WebSettings settings =
            cloudWebView.getSettings();

        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(false);
        settings.setTextZoom(100);
        settings.setAllowFileAccess(false);

        settings.setAllowContentAccess(false);

        settings.setAllowFileAccessFromFileURLs(false);

        settings.setAllowUniversalAccessFromFileURLs(false);

        settings.setMixedContentMode(
            WebSettings.MIXED_CONTENT_NEVER_ALLOW
        );

        settings.setJavaScriptCanOpenWindowsAutomatically(false);

        settings.setSupportMultipleWindows(false);

        cloudWebView.removeJavascriptInterface(
            "searchBoxJavaBridge_"
        );

        cloudWebView.removeJavascriptInterface(
            "accessibility"
        );

        cloudWebView.removeJavascriptInterface(
            "accessibilityTraversal"
        );

        cloudWebView.stopLoading();

        capacitor.setWebViewClient(
            new BridgeWebViewClient(capacitor) {

                @Override
                public boolean shouldOverrideUrlLoading(
                    WebView view,
                    WebResourceRequest request
                ) {

                    // No external website, file URL,
                    // arbitrary scheme or subframe navigation.

                    if (
                        !request.isForMainFrame() ||
                        !localPage(request.getUrl())
                    ) {

                        return true;
                    }

                    return false;
                }

                @Override
                public boolean shouldOverrideUrlLoading(
                    WebView view,
                    String url
                ) {

                    try {

                        return !localPage(
                            Uri.parse(url)
                        );

                    } catch (Exception ignored) {

                        return true;
                    }
                }

                @Override
                public WebResourceResponse shouldInterceptRequest(
                    WebView view,
                    WebResourceRequest request
                ) {

                    if (!localOrigin(request.getUrl())) {

                        return denied();
                    }

                    if (
                        request.isForMainFrame() &&
                        !localPage(request.getUrl())
                    ) {

                        return denied();
                    }

                    WebResourceResponse response =
                        super.shouldInterceptRequest(
                            view,request
                        );

                    // Never fall through to a real
                    // localhost network connection.

                    return response != null
                        ? response
                        : denied();
                }

                @Override
                public void onPageStarted(
                    WebView view,
                    String url,
                    Bitmap favicon
                ) {

                    if (cloudBridge != null) {

                        cloudBridge.invalidateDocument();
                    }

                    if (!localPage(Uri.parse(url))) {

                        view.stopLoading();

                        failClosed();

                        return;
                    }

                    super.onPageStarted(
                        view,url,favicon
                    );
                }

                @Override
                public void onReceivedError(
                    WebView view,
                    WebResourceRequest request,
                    WebResourceError error
                ) {

                    if (request.isForMainFrame()) {

                        failClosed();

                        return;
                    }

                    super.onReceivedError(
                        view,request,error
                    );
                }
            }
        );

        try {

            CloudBridgeDispatcher dispatcher =
                new CloudBridgeDispatcher(
                    getApplicationContext()
                );

            receiptDispatcher = dispatcher;
            cloudBridge =
                new CloudWebMessageBridge(
                    cloudWebView,dispatcher
                );

            if (!cloudBridge.install()) {

                failClosed();

                return;
            }

        } catch (Exception ignored) {

            failClosed();

            return;
        }

        // Reload the bundled application after the
        // origin-restricted native bridge is installed.

        cloudWebView.loadUrl(
            "https://localhost/"
        );
    }

    private void failClosed() {

        if (failed) {

            return;
        }

        failed = true;

        if (cloudBridge != null) {

            cloudBridge.close();

            cloudBridge = null;
        }

        if (cloudWebView != null) {

            cloudWebView.stopLoading();

            cloudWebView.getSettings()
                .setJavaScriptEnabled(false);

            cloudWebView.setVisibility(
                android.view.View.GONE
            );
        }

        android.widget.TextView message =
            new android.widget.TextView(this);

        message.setText(
            "PAISARULE\n\n" +
            "Secure application unavailable.\n" +
            "Please update Android System WebView " +
            "or restart the application."
        );

        message.setGravity(
            android.view.Gravity.CENTER
        );

        message.setPadding(32,32,32,32);

        setContentView(message);
    }

    @Override
    public void onResume() {

        super.onResume();
        restorePaisaruleSystemBarAppearance();

        active = true;

        if (
            !failed &&
            cloudBridge != null
        ) {

            cloudBridge.resume();
        }
    }

    @Override
    public void onPause() {

        active = false;

        if (cloudBridge != null) {

            cloudBridge.pause();
        }

        super.onPause();
    }

    @Override
    public void onDestroy() {

        active = false;

        if (cloudBridge != null) {

            cloudBridge.close();

            cloudBridge = null;
        }

        cloudWebView = null;

        super.onDestroy();
    }

    // PAISARULE: Keep the native content viewport inside
    // system bars, display cutouts and the software keyboard.
    private void installPaisaruleInsets() {

        // Older Android releases retain their existing
        // decor fitting and adjustResize behavior.
        if (android.os.Build.VERSION.SDK_INT < 35) {
            return;
        }

        final android.view.View root =
            findViewById(android.R.id.content);

        if (root == null) {
            return;
        }

        final int left = root.getPaddingLeft();
        final int top = root.getPaddingTop();
        final int right = root.getPaddingRight();
        final int bottom = root.getPaddingBottom();

        androidx.core.view.WindowCompat
            .setDecorFitsSystemWindows(getWindow(), false);

        androidx.core.view.ViewCompat
            .setOnApplyWindowInsetsListener(
                root,
                (view, insets) -> {

                    int types =
                        androidx.core.view.WindowInsetsCompat.Type.systemBars()
                        | androidx.core.view.WindowInsetsCompat.Type.displayCutout()
                        | androidx.core.view.WindowInsetsCompat.Type.ime();

                    androidx.core.graphics.Insets safe =
                        insets.getInsets(types);

                    view.setPadding(
                        left + safe.left,
                        top + safe.top,
                        right + safe.right,
                        bottom + safe.bottom
                    );

                    // Insets are handled by this content root.
                    // Prevent descendants applying them twice.
                    return androidx.core.view.WindowInsetsCompat.CONSUMED;
                }
            );

        androidx.core.view.ViewCompat
            .requestApplyInsets(root);
    }

    // PAISARULE_R198V57SKG
    // Native Android Back uses the existing GlobalHeader
    // Back action, without duplicating navigation logic.

    private long lastPaisaruleBackAt = -1000L;

    private void installPaisaruleBackNavigation() {

        getOnBackPressedDispatcher().addCallback(
            this,

            new androidx.activity.OnBackPressedCallback(true) {

                @Override
                public void handleOnBackPressed() {

                    if (
                        !active ||
                        failed ||
                        cloudWebView == null ||
                        !hasWindowFocus()
                    ) {
                        return;
                    }

                    // Keep keyboard dismissal separate
                    // from business page navigation.

                    android.view.View decor =
                        getWindow().getDecorView();

                    androidx.core.view.WindowInsetsCompat insets =
                        androidx.core.view.ViewCompat
                            .getRootWindowInsets(decor);

                    if (
                        insets != null &&
                        insets.isVisible(
                            androidx.core.view.WindowInsetsCompat.Type.ime()
                        )
                    ) {

                        androidx.core.view.WindowCompat
                            .getInsetsController(
                                getWindow(),
                                decor
                            )
                            .hide(
                                androidx.core.view.WindowInsetsCompat.Type.ime()
                            );

                        return;
                    }

                    String url = cloudWebView.getUrl();

                    if (
                        url == null ||
                        !localPage(android.net.Uri.parse(url))
                    ) {
                        return;
                    }

                    long now =
                        android.os.SystemClock.elapsedRealtime();

                    if (now - lastPaisaruleBackAt < 350L) {
                        return;
                    }

                    lastPaisaruleBackAt = now;

                    // Fixed local script only.
                    // Never evaluate user supplied input.
                    // Never use browser history as fallback.

                    cloudWebView.evaluateJavascript(

                        "(function(){" +

                        "if(window.top!==window" +
                        "||location.origin!=='https://localhost'" +
                        "||window.isSecureContext!==true" +
                        "||document.visibilityState!=='visible')" +
                        "{return false;}" +

                        "if(document.querySelector(" +
                        "'dialog[open],[aria-modal=\"true\"]'))" +
                        "{return false;}" +

                        "var buttons=document.querySelectorAll(" +
                        "'button[aria-label=\"Go back\"]');" +

                        "if(buttons.length!==1)" +
                        "{return false;}" +

                        "var button=buttons[0];" +

                        "if(button.disabled" +
                        "||button.matches(':disabled')" +
                        "||button.getAttribute('aria-disabled')==='true'" +
                        "||button.title!=='Back')" +
                        "{return false;}" +

                        "var style=getComputedStyle(button);" +

                        "if(button.getClientRects().length===0" +
                        "||style.display==='none'" +
                        "||style.visibility==='hidden'" +
                        "||style.pointerEvents==='none')" +
                        "{return false;}" +

                        "button.click();" +

                        "return true;" +

                        "})();",

                        null
                    );
                }
            }
        );
    }
}