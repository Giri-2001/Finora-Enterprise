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

    // PAISARULE R199S11B - Settings envelope limits.
    private static final int SETTINGS_SMALL_MESSAGE =
        36 * 1024;

    private static final int SETTINGS_PHOTO_MESSAGE =
        22 * 1024 * 1024 + 4096;

    private static final int SETTINGS_PHOTO_RESPONSE =
        24 * 1024 * 1024 + 4096;

    private static boolean settingsOperation(
        String operation
    ) {
        return "settings.read".equals(operation) ||
            "settings.save".equals(operation);
    }

    private static boolean photoSection(
        JSONObject input
    ) {
        String section = text(input,"section");

        return "BRANCH".equals(section) ||
            "OWNER".equals(section);
    }

    // TASK3 R37H4C - Customer write envelope protection.
    private static final int CUSTOMER_PART_MESSAGE =
        ((CloudCustomerWriteRequest.PART_BYTES+2)/3)*4+8192;

    private static int customerWriteResponseLimit(
        JSONObject input
    ) {

        if (text(input,"operation").startsWith("media/"))
            return 8*1024*1024+4096;

        return 131072+4096;
    }

    private static JSONObject customerWriteFailure(
        JSONObject input,
        int status,
        String error
    ) {

        try {
            return new JSONObject()
                .put("httpStatus",status)
                .put("body",new JSONObject()
                    .put("success",false)
                    .put("error",error));
        } catch (Exception ignored) {
            throw new IllegalStateException(
                "CUSTOMER_RESULT_FAILED"
            );
        }
    }

    private static JSONObject customerWriteUncertain(
        JSONObject input
    ) {

        String error = "RECONCILIATION_REQUIRED";

        if (text(input,"operation").startsWith("media/"))
            error = "MEDIA_RECONCILIATION_REQUIRED";

        return customerWriteFailure(
            input,503,error
        );
    }

    private static JSONObject protectCustomerWriteResult(
        JSONObject input,
        JSONObject result
    ) {

        try {

            if (result == null)
                return customerWriteUncertain(input);

            if (result.length() != 2)
                return customerWriteUncertain(input);

            Object status = result.opt("httpStatus");

            if (!(status instanceof Number))
                return customerWriteUncertain(input);

            int code = result.optInt("httpStatus",0);

            if (code < 200)
                return customerWriteUncertain(input);

            if (code > 599)
                return customerWriteUncertain(input);

            if (code >= 300) {
                if (code < 400)
                    return customerWriteUncertain(input);
            }

            if (result.optJSONObject("body") == null)
                return customerWriteUncertain(input);

            if (CloudCustomerWriteRequest.hiddenField(
                result,null
            ))
                return customerWriteUncertain(input);

            return result;

        } catch (Exception ignored) {

            return customerWriteUncertain(input);
        }
    }

    // TASK4 - Loan envelope limits preserve original HTTPS limits.
    private static int loanRequestLimit(String operation) {

        if ("notification-customer".equals(operation)) return 8192;

        if ("document-upload".equals(operation))
            return 11206656;

        if ("create".equals(operation))
            return 2101248;

        if ("save".equals(operation))
            return 2101248;

        if ("reject".equals(operation))
            return 8192;

        return 1024;
    }

    private static int loanResponseLimit(JSONObject input) {

        String operation = text(input,"operation");

        if ("document-download".equals(operation))
            return 11206656 * 2 + 8192;

        if ("document-preview".equals(operation))
            return 11206656 * 2 + 8192;

        return 2162688 * 2 + 8192;
    }

    private static JSONObject loanFailure(
        int status,String error
    ) {
        try {
            return new JSONObject()
                .put("httpStatus",status)
                .put("body",new JSONObject()
                    .put("success",false)
                    .put("error",error));
        } catch (Exception ignored) {
            throw new IllegalStateException(
                "LOAN_RESULT_FAILED"
            );
        }
    }

    private static JSONObject loanUncertain() {

        return loanFailure(
            503,"LOAN_DRAFT_RECONCILIATION_REQUIRED"
        );
    }

    private static JSONObject protectLoanResult(
        JSONObject input,JSONObject result
    ) {
        try {

            if (result == null)
                return loanUncertain();

            if (result.length() != 2)
                return loanUncertain();

            if (!(result.opt("httpStatus") instanceof Number))
                return loanUncertain();

            int code = result.optInt("httpStatus",0);

            if (code < 200)
                return loanUncertain();

            if (code > 599)
                return loanUncertain();

            if (code >= 300) {
                if (code < 400)
                    return loanUncertain();
            }

            if (result.optJSONObject("body") == null)
                return loanUncertain();

            // Owner controller has already validated
            // response secrets and verified session scope.

            if (result.toString().getBytes(
                StandardCharsets.UTF_8
            ).length > loanResponseLimit(input))
                return loanUncertain();

            return result;

        } catch (Exception ignored) {
            return loanUncertain();
        }
    }

    private static int messageLimit(
        String operation,
        JSONObject input
    ) {

        if ("loan.request".equals(operation)) {

            return loanRequestLimit(
                text(input,"operation")
            ) * 2 + 4096;
        }

        if ("customer.write".equals(operation)) {

            if ("media/part".equals(text(input,"operation")))
                return CUSTOMER_PART_MESSAGE;

            return MAX_MESSAGE;
        }

        if (!"settings.save".equals(operation)) {
            return MAX_MESSAGE;
        }

        return photoSection(input)
            ? SETTINGS_PHOTO_MESSAGE
            : SETTINGS_SMALL_MESSAGE;
    }

    private final WebView webView;

    private final CloudBridgeDispatcher dispatcher;

    private final Handler main =
        new Handler(Looper.getMainLooper());

    private final ExecutorService worker =
        Executors.newSingleThreadExecutor();

    // TASK5 G1-D3B: bounded photo-only worker pool.
    private final ExecutorService customerPhotoWorker =
        Executors.newFixedThreadPool(3);

    // Main thread state only.
    private int customerPhotosPending;

    // Invalidates admitted photos when logout begins.
    private volatile long customerPhotoEpoch;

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
            case "auth.navigation.read":
            case "auth.navigation.save":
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
            case "receipt.authorize":
            case "loan.request":
            case "customer.write":
            case "customer.photo":
            case "customer.read":
            case "settings.read":
            case "settings.save":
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
        return containsPrivateFields(
            value,recoveryGrant,depth,100
        );
    }

    private static boolean containsPrivateFields(
        Object value,
        boolean recoveryGrant,
        int depth,
        int arrayLimit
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
                        depth+1,
                        arrayLimit
                    )
                ) {

                    return true;
                }
            }

        } else if (value instanceof JSONArray) {

            JSONArray array = (JSONArray)value;

            if (array.length() > arrayLimit) {

                return true;
            }

            for (int i=0; i<array.length(); i++) {

                if (
                    containsPrivateFields(
                        array.opt(i),
                        recoveryGrant,
                        depth+1,
                        arrayLimit
                    )
                ) {

                    return true;
                }
            }
        }

        return false;
    }

    private static boolean privateSettingsField(
        Object value,
        int depth
    ) {
        return privateSettingsField(value,depth,100);
    }

    private static boolean privateSettingsField(
        Object value,
        int depth,
        int arrayLimit
    ) {

        if (depth > 12) return true;

        if (value instanceof JSONObject) {

            JSONObject object = (JSONObject)value;
            Iterator<String> names = object.keys();

            while (names.hasNext()) {

                String key = names.next();

                if (
                    key.toLowerCase(Locale.US).matches(
                        "token|bearer|secret|privatekey|" +
                        "accesstoken|refreshtoken|apikey|cookie"
                    )
                ) {
                    return true;
                }

                if (
                    privateSettingsField(
                        object.opt(key),
                        depth+1,
                        arrayLimit
                    )
                ) {
                    return true;
                }
            }

        } else if (value instanceof JSONArray) {

            JSONArray array = (JSONArray)value;

            if (array.length() > arrayLimit) return true;

            for (int i=0; i<array.length(); i++) {

                if (
                    privateSettingsField(
                        array.opt(i),
                        depth+1,
                        arrayLimit
                    )
                ) {
                    return true;
                }
            }
        }

        return false;
    }

    // PAISARULE R199S53
    private static final int GOLD_ARRAY_LIMIT = 10000;

    private static JSONObject protectResult(
        String operation,
        JSONObject input,
        JSONObject result
    ) {

        if (result == null) {

            return fail("NATIVE_OPERATION_UNAVAILABLE");
        }

        String section =
            input == null ? "" : text(input,"section");

        JSONObject body = result.optJSONObject("body");

        boolean goldStorage =
            settingsOperation(operation) &&
            "GOLD_STORAGE".equals(section);

        boolean goldCustody =
            "settings.read".equals(operation) &&
            "GOLD_CUSTODY".equals(section);

        boolean goldResponse =
            (goldStorage || goldCustody) &&
            result.optInt("httpStatus",0) == 200 &&
            body != null &&
            Boolean.TRUE.equals(body.opt("success")) &&
            section.equals(text(body,"section"));

        int arrayLimit = 100;

        if (goldResponse) {

            int byteLimit = goldCustody
                ? 8 * 1024 * 1024 + 4096
                : 1024 * 1024 + 4096;

            if (
                result.toString().getBytes(
                    StandardCharsets.UTF_8
                ).length > byteLimit
            ) {
                return fail("SETTINGS_RESPONSE_TOO_LARGE");
            }

            arrayLimit = GOLD_ARRAY_LIMIT;
        }

        if (
            (settingsOperation(operation) || "customer.read".equals(operation) || "customer.photo".equals(operation)) &&
            privateSettingsField(result,0,arrayLimit)
        ) {
            return fail("NATIVE_RESPONSE_DENIED");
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
                result,grant,0,arrayLimit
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
                raw.length() > SETTINGS_PHOTO_MESSAGE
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

            final int limit =
                messageLimit(operation,input);

            if (
                raw.length() > limit ||
                raw.getBytes(
                    StandardCharsets.UTF_8
                ).length > limit
            ) {

                reply(
                    proxy,id,
                    fail("REQUEST_BODY_TOO_LARGE"),
                    current
                );

                return;
            }

            // Settings are available only in
            // the authenticated application page.
            if ("loan.request".equals(operation)) {

                if (binding == null) {
                    reply(
                        proxy,id,
                        loanFailure(401,"SESSION_INVALID"),
                        current
                    );
                    return;
                }

                if (!binding.equals(text(input,"binding"))) {
                    reply(
                        proxy,id,
                        loanFailure(401,"SESSION_INVALID"),
                        current
                    );
                    return;
                }
            }

            if ("customer.write".equals(operation)) {

                if (binding == null) {

                    reply(
                        proxy,id,
                        customerWriteFailure(
                            input,401,"SESSION_INVALID"
                        ),
                        current
                    );

                    return;
                }

                if (!binding.equals(text(input,"binding"))) {

                    reply(
                        proxy,id,
                        customerWriteFailure(
                            input,401,"SESSION_INVALID"
                        ),
                        current
                    );

                    return;
                }
            }

            if (settingsOperation(operation) |
                "customer.read".equals(operation) |
                "customer.photo".equals(operation) |
                "customer.write".equals(operation) |
                "loan.request".equals(operation)) {

                String path =
                    Uri.parse(webView.getUrl()).getPath();

                if (
                    !"/".equals(path) &&
                    !"/index.html".equals(path)
                ) {

                    reply(
                        proxy,id,
                        fail("IPC_OPERATION_DENIED"),
                        current
                    );

                    return;
                }
            }

            if ("customer.photo".equals(operation)) {

                if (binding == null ||
                    !binding.equals(text(input,"binding"))) {

                    reply(
                        proxy,id,
                        customerWriteFailure(
                            input,401,"SESSION_INVALID"
                        ),
                        current
                    );
                    return;
                }

                if (pending || customerPhotosPending >= 3) {
                    reply(
                        proxy,id,
                        customerWriteFailure(
                            input,409,"REQUEST_IN_PROGRESS"
                        ),
                        current
                    );
                    return;
                }

                final String photoBinding = binding;
                final long photoEpoch = customerPhotoEpoch;

                customerPhotosPending++;

                try {
                    customerPhotoWorker.execute(() -> {

                        JSONObject result =
                            fail("NATIVE_OPERATION_UNAVAILABLE");

                        try {
                            if (!closed &&
                                foreground &&
                                generation == current &&
                                photoEpoch == customerPhotoEpoch) {

                                result = protectResult(
                                    operation,input,
                                    dispatcher.executeParallelCustomerPhoto(
                                        input
                                    )
                                );

                                if (result.toString().getBytes(
                                    StandardCharsets.UTF_8
                                ).length >
                                    24 * 1024 * 1024 + 4096) {

                                    result = fail(
                                        "CUSTOMER_PHOTO_RESPONSE_TOO_LARGE"
                                    );
                                }
                            }
                        } catch (Exception ignored) {
                            result = fail(
                                "NATIVE_OPERATION_UNAVAILABLE"
                            );
                        } finally {
                            final JSONObject output = result;

                            main.post(() -> {
                                customerPhotosPending--;

                                if (closed ||
                                    !foreground ||
                                    generation != current ||
                                    !trustedPage())
                                    return;

                                if (photoEpoch != customerPhotoEpoch ||
                                    !photoBinding.equals(binding)) {
                                    reply(
                                        proxy,id,
                                        fail("SESSION_INVALID"),
                                        current
                                    );
                                    return;
                                }

                                reply(proxy,id,output,current);
                            });
                        }
                    });
                } catch (RuntimeException ignored) {
                    customerPhotosPending--;

                    reply(
                        proxy,id,
                        fail("NATIVE_OPERATION_UNAVAILABLE"),
                        current
                    );
                }

                return;
            }

            final boolean photoSafeLogout =
                ("auth.logout".equals(operation) ||
                 "reception.logout".equals(operation)) &&
                input.length() == 0;

            if (pending ||
                (customerPhotosPending > 0 && !photoSafeLogout)) {

                reply(
                    proxy,id,
                    ("loan.request".equals(operation) ? loanFailure(409,"REQUEST_IN_PROGRESS") : fail("REQUEST_IN_PROGRESS")),
                    current
                );

                return;
            }

            if (photoSafeLogout) {
                customerPhotoEpoch++;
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

                        if ("loan.request".equals(operation)) {

                            result = protectLoanResult(
                                input,
                                dispatcher.execute(operation,input)
                            );

                        } else if ("customer.write".equals(operation)) {

                            result = protectCustomerWriteResult(
                                input,
                                dispatcher.execute(operation,input)
                            );

                        } else {

                            result = protectResult(operation,input,dispatcher.execute(
                                    operation,input
                                )
                            );
                        }
                    }

                } catch (Exception ignored) {

                    result =
                        fail(
                            "NATIVE_OPERATION_UNAVAILABLE"
                        );
                }

                if ("loan.request".equals(operation)) {
                    result = protectLoanResult(input,result);
                }

                if ("customer.write".equals(operation)) {

                    if (result.toString().getBytes(
                        StandardCharsets.UTF_8
                    ).length > customerWriteResponseLimit(input)) {

                        result = customerWriteUncertain(input);
                    }
                }

                if ("customer.photo".equals(operation) &&
                    result.toString().getBytes(StandardCharsets.UTF_8).length >
                    24 * 1024 * 1024 + 4096) {
                    result = fail("CUSTOMER_PHOTO_RESPONSE_TOO_LARGE");
                }

                if ("customer.read".equals(operation) &&
                    result.toString().getBytes(StandardCharsets.UTF_8).length > 8 * 1024 * 1024 + 4096) {
                    result = fail("CUSTOMER_RESPONSE_TOO_LARGE");
                }

                if (settingsOperation(operation)) {

                    String section = text(input,"section");

                    int responseLimit =
                        "GOLD_CUSTODY".equals(section)
                            ? 8 * 1024 * 1024 + 4096
                            : "GOLD_STORAGE".equals(section)
                                ? 1024 * 1024 + 4096
                                : photoSection(input)
                                    ? SETTINGS_PHOTO_RESPONSE
                                    : 36 * 1024;

                    if (
                        result.toString().getBytes(
                            StandardCharsets.UTF_8
                        ).length > responseLimit
                    ) {
                        result = fail(
                            "SETTINGS_RESPONSE_TOO_LARGE"
                        );
                    }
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

                    if ("loan.request".equals(operation)) {

                        if (binding == null) {
                            reply(proxy,id,loanUncertain(),current);
                            return;
                        }

                        if (!binding.equals(text(input,"binding"))) {
                            reply(proxy,id,loanUncertain(),current);
                            return;
                        }

                    } else if ("customer.write".equals(operation)) {

                        if (binding == null) {

                            reply(
                                proxy,id,
                                customerWriteUncertain(input),
                                current
                            );

                            return;
                        }

                        if (!binding.equals(text(input,"binding"))) {

                            reply(
                                proxy,id,
                                customerWriteUncertain(input),
                                current
                            );

                            return;
                        }

                    } else {

                        updateSession(
                            output,proxy
                        );
                    }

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

        customerPhotoWorker.shutdownNow();
        worker.shutdown();
    }
}