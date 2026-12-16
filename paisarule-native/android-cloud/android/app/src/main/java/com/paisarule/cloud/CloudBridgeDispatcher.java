package com.paisarule.cloud;

import android.content.Context;
import android.os.Looper;

import org.json.JSONObject;

final class CloudBridgeDispatcher {

    private final CloudOwnerAuthController auth =
        new CloudOwnerAuthController();

    private final CloudAccountRecovery recovery =
        new CloudAccountRecovery(auth);

    private final CloudHealth health =
        new CloudHealth();

    private final CloudSessionMonitor monitor =
        new CloudSessionMonitor(auth);

    private CloudSavedAccounts saved;

    private boolean closed;

    CloudBridgeDispatcher(Context context) {

        if (context == null) {

            throw new IllegalArgumentException(
                "CONTEXT_REQUIRED"
            );
        }

        try {

            CloudSecureVault vault =
                new CloudSecureVault(
                    context.getApplicationContext()
                );

            saved = new CloudSavedAccounts(
                vault,auth
            );

        } catch (Exception ignored) {

            // Vault failure must not disable
            // normal verified owner login.

            saved = null;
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

    private static JSONObject accountFail(
        int code,
        String status
    ) {

        try {

            return new JSONObject()
                .put("code",code)
                .put("data",fail(status));

        } catch (Exception ignored) {

            throw new IllegalStateException(
                "ACCOUNT_RESULT_FAILED"
            );
        }
    }

    private static boolean keys(
        JSONObject input,
        String... fields
    ) {

        if (
            input == null ||
            input.length() != fields.length
        ) {

            return false;
        }

        for (String field : fields) {

            if (!input.has(field)) {

                return false;
            }
        }

        return true;
    }

    private static String text(
        JSONObject input,
        String field
    ) {

        Object value = input.opt(field);

        return value instanceof String
            ? (String)value
            : "";
    }

    private static boolean validId(
        JSONObject input
    ) {

        return keys(input,"id") &&
            text(input,"id").matches(
                "[a-f0-9]{64}"
            );
    }

    private static boolean credentialFields(
        JSONObject input
    ) {

        return
            input.opt("username") instanceof String &&
            input.opt("password") instanceof String &&
            text(input,"username").length() <= 64 &&
            text(input,"password").length() <= 128;
    }

    private static boolean accountOperation(
        String operation
    ) {

        return operation.startsWith("account.") ||
            operation.startsWith("registration.");
    }

    synchronized JSONObject execute(
        String operation,
        JSONObject input
    ) {

        if (
            Looper.myLooper() ==
                Looper.getMainLooper()
        ) {

            return fail(
                "MAIN_THREAD_OPERATION_DENIED"
            );
        }

        if (closed) {

            return fail("BRIDGE_CLOSED");
        }

        if (
            operation == null ||
            operation.length() > 64 ||
            input == null
        ) {

            return fail(
                "IPC_INVALID_ARGUMENTS"
            );
        }

        try {

            if (
                input.toString().getBytes(
                    java.nio.charset.StandardCharsets.UTF_8
                ).length > 4096
            ) {

                return fail(
                    "IPC_INVALID_ARGUMENTS"
                );
            }

            switch(operation) {

                case "auth.login":

                    if (
                        !keys(
                            input,
                            "username",
                            "password"
                        ) ||
                        !credentialFields(input)
                    ) {

                        return fail(
                            "IPC_INVALID_ARGUMENTS"
                        );
                    }

                    recovery.invalidate();

                    return auth.login(
                        text(input,"username"),
                        text(input,"password")
                    );

                case "auth.verify":
                case "reception.validate":

                    return keys(input)
                        ? auth.verifySession()
                        : fail(
                            "IPC_INVALID_ARGUMENTS"
                        );

                case "auth.recover":

                    return keys(input)
                        ? auth.recoverSession()
                        : fail(
                            "IPC_INVALID_ARGUMENTS"
                        );

                case "auth.touch":
                case "reception.touch":

                    return keys(input)
                        ? auth.touchSession()
                        : fail(
                            "IPC_INVALID_ARGUMENTS"
                        );

                case "auth.logout":
                case "reception.logout":

                    if (!keys(input)) {

                        return fail(
                            "IPC_INVALID_ARGUMENTS"
                        );
                    }

                    recovery.invalidate();

                    return auth.logout();

                case "auth.otp.send":

                    return keys(input)
                        ? auth.sendRemoteLogoutOtp()
                        : fail(
                            "IPC_INVALID_ARGUMENTS"
                        );

                case "auth.otp.verify":

                    if (
                        !keys(input,"code") ||
                        !text(input,"code")
                            .matches("[0-9]{6}")
                    ) {

                        return fail(
                            "INVALID_OTP_FORMAT"
                        );
                    }

                    recovery.invalidate();

                    return auth.verifyRemoteLogoutOtp(
                        text(input,"code")
                    );

                case "auth.otp.cancel":

                    return keys(input)
                        ? auth.cancelRemoteLogout()
                        : fail(
                            "IPC_INVALID_ARGUMENTS"
                        );

                case "saved.list":

                    if (!keys(input)) {

                        return fail(
                            "IPC_INVALID_ARGUMENTS"
                        );
                    }

                    return saved == null
                        ? fail(
                            "SAVED_ACCOUNTS_UNAVAILABLE"
                        )
                        : saved.list();

                case "saved.rememberLogin":

                    if (
                        !keys(
                            input,
                            "username",
                            "password",
                            "consent"
                        ) ||
                        !credentialFields(input) ||
                        !Boolean.TRUE.equals(
                            input.opt("consent")
                        )
                    ) {

                        return fail(
                            "IPC_INVALID_ARGUMENTS"
                        );
                    }

                    recovery.invalidate();

                    if (saved == null) {

                        JSONObject login = auth.login(
                            text(input,"username"),
                            text(input,"password")
                        );

                        if (
                            Boolean.TRUE.equals(
                                login.opt("success")
                            ) &&
                            "OWNER_SESSION_VALID".equals(
                                text(login,"status")
                            )
                        ) {

                            login.put(
                                "savedAccountStatus",
                                "SAVED_ACCOUNT_NOT_REMEMBERED"
                            );
                        }

                        return login;
                    }

                    return saved.rememberAndLogin(
                        text(input,"username"),
                        text(input,"password"),
                        true
                    );

                case "saved.login":

                    if (!validId(input)) {

                        return fail(
                            "IPC_INVALID_ARGUMENTS"
                        );
                    }

                    if (saved == null) {

                        return fail(
                            "SAVED_ACCOUNTS_UNAVAILABLE"
                        );
                    }

                    recovery.invalidate();

                    return saved.loginSaved(
                        text(input,"id")
                    );

                case "saved.remove":

                    if (!validId(input)) {

                        return fail(
                            "IPC_INVALID_ARGUMENTS"
                        );
                    }

                    return saved == null
                        ? fail(
                            "SAVED_ACCOUNTS_UNAVAILABLE"
                        )
                        : saved.remove(
                            text(input,"id")
                        );

                case "account.recovery.request":

                    return recovery.requestRecovery(
                        input
                    );

                case "account.recovery.verify":

                    return recovery.verifyRecovery(
                        input
                    );

                case "account.recovery.reset":

                    return recovery.resetPassword(
                        input
                    );

                case "account.recovery.cancel":

                    return keys(input)
                        ? recovery.cancelRecovery()
                        : accountFail(
                            400,
                            "INVALID_ACCOUNT_ARGUMENTS"
                        );

                case "registration.username":
                case "registration.intent":
                case "registration.send":
                case "registration.verify":

                    // Production registration is
                    // intentionally release-locked.

                    return recovery.registrationLocked();

                case "health.check":

                    return keys(input)
                        ? health.check()
                        : fail(
                            "IPC_INVALID_ARGUMENTS"
                        );

                default:

                    return fail(
                        "IPC_OPERATION_DENIED"
                    );
            }

        } catch (Exception ignored) {

            // Never expose exception text,
            // request bodies or private credentials.

            if (accountOperation(operation)) {

                return accountFail(
                    503,
                    "ACCOUNT_OPERATION_NOT_CONFIRMED"
                );
            }

            return fail(
                "NATIVE_OPERATION_UNAVAILABLE"
            );
        }
    }

    synchronized boolean startMonitor(
        String binding,
        CloudSessionMonitor.Listener listener
    ) {

        if (
            closed ||
            binding == null ||
            !binding.matches("[a-f0-9]{64}") ||
            listener == null
        ) {

            return false;
        }

        monitor.start(binding,listener);

        return true;
    }

    synchronized void stopMonitor() {

        monitor.stop();
    }

    synchronized void invalidateRecovery() {

        recovery.invalidate();

        auth.cancelRemoteLogout();
    }

    synchronized void close() {

        if (closed) {
            return;
        }

        closed = true;

        monitor.close();

        recovery.invalidate();

        auth.cancelRemoteLogout();

        // Closing the renderer is not an
        // authoritative server logout operation.
    }
}