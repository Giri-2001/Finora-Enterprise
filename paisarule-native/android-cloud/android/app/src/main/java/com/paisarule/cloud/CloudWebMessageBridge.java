package com.paisarule.cloud;

import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;

import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONObject;
import org.json.JSONArray;
import org.json.JSONTokener;

import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Iterator;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class CloudWebMessageBridge {

    private static final String ORIGIN =
        "https://localhost";

    private static final String OBJECT_NAME =
        "PaisaruleAndroidNative";

    private static final int MAX_MESSAGE = 8192;

    private final WebView webView;

    private final CloudBridgeDispatcher dispatcher;

    private final Handler main =
        new Handler(Looper.getMainLooper());

    private final ExecutorService worker =
        Executors.newSingleThreadExecutor();

    private volatile boolean closed;

    private volatile boolean foreground;

    private volatile long generation;

    // Main thread state only.

    private boolean installed;
    private boolean pending;

    private String binding;

    private JavaScriptReplyProxy eventProxy;

    CloudWebMessageBridge(
        WebView webView,
        CloudBridgeDispatcher dispatcher
    ) {

        if (
            webView == null ||
            dispatcher == null
        ) {

            throw new IllegalArgumentException(
                "BRIDGE_DEPENDENCIES_REQUIRED"
            );
        }

        this.webView = webView;
        this.dispatcher = dispatcher;
    }

    private static void requireMainThread() {

        if (
            Looper.myLooper() !=
                Looper.getMainLooper()
        ) {

            throw new IllegalStateException(
                "MAIN_THREAD_REQUIRED"
            );
        }
    }

    private static boolean trustedOrigin(Uri uri) {

        return uri != null &&
            "https".equals(uri.getScheme()) &&
            "localhost".equals(uri.getHost()) &&
            uri.getUserInfo() == null &&
            (
                uri.getPort() == -1 ||
                uri.getPort() == 443
            );
    }

    private boolean trustedPage() {

        try {

            String current = webView.getUrl();

            if (current == null) {

                return false;
            }

            Uri uri = Uri.parse(current);

            if (
                !trustedOrigin(uri) ||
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

        } catch (Exception ignored) {

            return false;
        }
    }

    private static JSONObject fail(String status) {

        try {

            return new JSONObject()
                .put("success",false)
                .put("status",status);

        } catch (Exception ignored) {

            throw new IllegalStateException(
                "BRIDGE_RESULT_FAILED"
            );
        }
    }

    private static String text(
        JSONObject value,
        String name
    ) {

        Object raw = value.opt(name);

        return raw instanceof String
            ? (String)raw
            : "";
    }

    private static boolean allowedOperation(
        String operation
    ) {

        switch (operation) {

            case "auth.login":
            case "auth.verify":
            case "auth.recover":
            case "auth.touch":
            case "auth.logout":
            case "auth.otp.send":
            case "auth.otp.verify":
            case "auth.otp.cancel":
            case "reception.validate":
            case "reception.touch":
            case "reception.logout":
            case "saved.list":
            case "saved.rememberLogin":
            case "saved.login":
            case "saved.remove":
            case "account.recovery.request":
            case "account.recovery.verify":
            case "account.recovery.reset":
            case "account.recovery.cancel":
            case "registration.username":
            case "registration.intent":
            case "registration.send":
            case "registration.verify":
            case "health.check":

                return true;

            default:

                return false;
        }
    }

    private static boolean containsPrivateFields(
        Object value,
        boolean recoveryGrant,
        int depth
    ) {

        if (depth > 12) {

            return true;
        }

        if (value instanceof JSONObject) {

            JSONObject object =
                (JSONObject)value;

            Iterator<String> keys =
                object.keys();

            while (keys.hasNext()) {

                String key = keys.next();

                String lower =
                    key.toLowerCase(Locale.US);

                if (
                    "password".equals(lower) ||
                    "newpassword".equals(lower) ||
                    "confirmpassword".equals(lower) ||
                    "sessiontoken".equals(lower) ||
                    "bearertoken".equals(lower) ||
                    "recoverytoken".equals(lower) ||
                    "authorization".equals(lower) ||
                    "sessionid".equals(lower) ||
                    "intentid".equals(lower)
                ) {

                    return true;
                }

                // Forgot Password uses a random
                // opaque handle under this field name.
                // The actual grant remains native-only.

                if ("authorizationtoken".equals(lower)) {

                    if (
                        !recoveryGrant ||
                        depth != 1 ||
                        !text(object,key)
                            .matches("[a-f0-9]{64}")
                    ) {

                        return true;
                    }
                }

                if (
                    containsPrivateFields(
                        object.opt(key),
                        recoveryGrant,
                        depth+1
                    )
                ) {

                    return true;
                }
            }

        } else if (value instanceof JSONArray) {

            JSONArray array = (JSONArray)value;

            if (array.length() > 100) {

                return true;
            }

            for (int i=0; i<array.length(); i++) {

                if (
                    containsPrivateFields(
                        array.opt(i),
                        recoveryGrant,
                        depth+1
                    )
                ) {

                    return true;
                }
            }
        }

        return false;
    }

    private static JSONObject protectResult(
        String operation,
        JSONObject result
    ) {

        if (result == null) {

            return fail("NATIVE_OPERATION_UNAVAILABLE");
        }

        boolean grant = false;

        if (
            "account.recovery.verify"
                .equals(operation)
        ) {

            JSONObject data =
                result.optJSONObject("data");

            grant =
                result.optInt("code",0) == 200 &&
                data != null &&
                "VERIFIED".equals(
                    text(data,"status")
                );
        }

        if (
            containsPrivateFields(
                result,grant,0
            )
        ) {

            return fail("NATIVE_RESPONSE_DENIED");
        }

        return result;
    }

    boolean install() {

        requireMainThread();

        if (closed || installed) {

            return false;
        }

        if (
            !WebViewFeature.isFeatureSupported(
                WebViewFeature.WEB_MESSAGE_LISTENER
            )
        ) {

            return false;
        }

        WebViewCompat.addWebMessageListener(
            webView,
            OBJECT_NAME,
            Collections.singleton(ORIGIN),
            (
                view,
                message,
                sourceOrigin,
                isMainFrame,
                replyProxy
            ) -> {

                if (
                    closed ||
                    !foreground ||
                    view != webView ||
                    !isMainFrame ||
                    !trustedOrigin(sourceOrigin) ||
                    !trustedPage()
                ) {

                    return;
                }

                receive(
                    message,
                    replyProxy
                );
            }
        );

        installed = true;

        return true;
    }

    private void reply(
        JavaScriptReplyProxy proxy,
        String id,
        JSONObject result,
        long expectedGeneration
    ) {

        requireMainThread();

        if (
            closed ||
            !foreground ||
            generation != expectedGeneration ||
            !trustedPage()
        ) {

            return;
        }

        try {

            proxy.postMessage(
                new JSONObject()
                    .put("type","response")
                    .put("id",id)
                    .put("result",result)
                    .toString()
            );

        } catch (Exception ignored) {

            // Do not log response bodies.
        }
    }

    private void receive(
        WebMessageCompat message,
        JavaScriptReplyProxy proxy
    ) {

        requireMainThread();

        final long current = generation;

        try {

            if (
                message.getType() !=
                    WebMessageCompat.TYPE_STRING
            ) {

                return;
            }

            String raw = message.getData();

            if (
                raw == null ||
                raw.length() > MAX_MESSAGE ||
                raw.getBytes(
                    StandardCharsets.UTF_8
                ).length > MAX_MESSAGE
            ) {

                return;
            }

            JSONTokener parser =
                new JSONTokener(raw);

            Object parsed =
                parser.nextValue();

            if (
                !(parsed instanceof JSONObject) ||
                parser.nextClean() != 0
            ) {

                return;
            }

            JSONObject envelope =
                (JSONObject)parsed;

            String id =
                text(envelope,"id");

            String operation =
                text(envelope,"operation");

            JSONObject input =
                envelope.optJSONObject("input");

            if (
                !id.matches("[a-f0-9]{32}") ||
                envelope.length() != 3 ||
                input == null ||
                !allowedOperation(operation)
            ) {

                return;
            }

            if (pending) {

                reply(
                    proxy,id,
                    fail("REQUEST_IN_PROGRESS"),
                    current
                );

                return;
            }

            pending = true;

            worker.execute(() -> {

                JSONObject result;

                try {

                    if (
                        closed ||
                        !foreground ||
                        generation != current
                    ) {

                        result =
                            fail(
                                "ACCOUNT_CONTEXT_CHANGED"
                            );

                    } else {

                        result = protectResult(
                            operation,
                            dispatcher.execute(
                                operation,input
                            )
                        );
                    }

                } catch (Exception ignored) {

                    result =
                        fail(
                            "NATIVE_OPERATION_UNAVAILABLE"
                        );
                }

                final JSONObject output =
                    result;

                main.post(() -> {

                    pending = false;

                    if (
                        closed ||
                        !foreground ||
                        generation != current ||
                        !trustedPage()
                    ) {

                        return;
                    }

                    updateSession(
                        output,proxy
                    );

                    reply(
                        proxy,id,
                        output,current
                    );
                });
            });

        } catch (Exception ignored) {

            // No malformed message details
            // or credential values are logged.
        }
    }

    private void updateSession(
        JSONObject result,
        JavaScriptReplyProxy proxy
    ) {

        String status =
            text(result,"status");

        if (
            Boolean.TRUE.equals(
                result.opt("success")
            ) &&
            (
                "OWNER_SESSION_VALID".equals(status) ||
                "OWNER_SESSION_RENEWED".equals(status)
            )
        ) {

            String verifiedBinding =
                text(result,"binding");

            if (
                verifiedBinding.matches(
                    "[a-f0-9]{64}"
                )
            ) {

                eventProxy = proxy;

                if (
                    !verifiedBinding.equals(binding)
                ) {

                    binding = verifiedBinding;

                    startMonitor();
                }
            }

        } else if (
            "OWNER_LOGGED_OUT".equals(status) ||
            "NO_LOCAL_SESSION".equals(status) ||
            "SESSION_INVALID".equals(status)
        ) {

            binding = null;
            eventProxy = null;

            worker.execute(
                dispatcher::stopMonitor
            );
        }
    }

    private void startMonitor() {

        final String expected = binding;
        final long current = generation;

        if (
            closed ||
            !foreground ||
            expected == null
        ) {

            return;
        }

        worker.execute(() -> {

            if (
                closed ||
                !foreground ||
                generation != current
            ) {

                return;
            }

            dispatcher.startMonitor(
                expected,
                (status,monitorGeneration) -> {

                    if (
                        closed ||
                        !foreground ||
                        generation != current ||
                        !expected.equals(binding) ||
                        !trustedPage()
                    ) {

                        return;
                    }

                    String publicStatus;

                    if (
                        "SESSION_REVOKED".equals(status)
                    ) {

                        publicStatus =
                            "SESSION_REVOKED";

                    } else if (
                        "SESSION_UNAVAILABLE".equals(status) ||
                        "SESSION_SCOPE_MISMATCH".equals(status) ||
                        "SESSION_CLEANUP_REQUIRED".equals(status) ||
                        "SESSION_REQUIRED".equals(status)
                    ) {

                        publicStatus =
                            "SESSION_REVALIDATION_REQUIRED";

                    } else {

                        return;
                    }

                    JavaScriptReplyProxy proxy =
                        eventProxy;

                    if (proxy != null) {

                        try {

                            proxy.postMessage(
                                new JSONObject()
                                    .put("type","event")
                                    .put(
                                        "event",
                                        new JSONObject()
                                            .put(
                                                "status",
                                                publicStatus
                                            )
                                            .put(
                                                "binding",
                                                expected
                                            )
                                    )
                                    .toString()
                            );

                        } catch (Exception ignored) {}
                    }

                    if (
                        "SESSION_REVOKED"
                            .equals(publicStatus)
                    ) {

                        binding = null;
                        eventProxy = null;
                    }
                }
            );
        });
    }

    void resume() {

        requireMainThread();

        if (closed || foreground) {

            return;
        }

        foreground = true;

        generation++;

        startMonitor();
    }

    void pause() {

        requireMainThread();

        if (closed) {

            return;
        }

        foreground = false;

        generation++;

        worker.execute(
            dispatcher::stopMonitor
        );
    }

    void invalidateDocument() {

        requireMainThread();

        if (closed) {

            return;
        }

        generation++;

        binding = null;
        eventProxy = null;

        worker.execute(() -> {

            dispatcher.stopMonitor();
            dispatcher.invalidateRecovery();
        });
    }

    void close() {

        requireMainThread();

        if (closed) {

            return;
        }

        closed = true;
        foreground = false;

        generation++;

        binding = null;
        eventProxy = null;

        if (installed) {

            WebViewCompat.removeWebMessageListener(
                webView,OBJECT_NAME
            );

            installed = false;
        }

        worker.execute(
            dispatcher::close
        );

        worker.shutdown();
    }
}