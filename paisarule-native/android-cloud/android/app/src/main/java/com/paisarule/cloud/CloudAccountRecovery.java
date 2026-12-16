package com.paisarule.cloud;

import android.os.SystemClock;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Locale;

final class CloudAccountRecovery {

    private static final String UUID =
        "[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-" +
        "[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-" +
        "[a-fA-F0-9]{12}";

    private static final String TOKEN =
        "[a-f0-9]{64}";

    private static final String USERNAME =
        "[a-z][a-z0-9._]{3,23}";

    private static final String GMAIL =
        "(?i)[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@gmail\\.com";

    private static final long GRANT_LIFETIME_MS =
        300000L;

    private final CloudOwnerAuthController auth;

    private final CloudHttpsTransport transport =
        new CloudHttpsTransport();

    private final SecureRandom random =
        new SecureRandom();

    private String username;
    private String email;
    private String challengeId;

    // Never send the actual authorization token
    // to the renderer.

    private String authorizationId;
    private String authorizationToken;
    private String publicHandle;

    private long grantDeadline;
    private long resendDeadline;

    CloudAccountRecovery(
        CloudOwnerAuthController auth
    ) {

        if (auth == null) {

            throw new IllegalArgumentException(
                "AUTH_REQUIRED"
            );
        }

        this.auth = auth;
    }

    private static JSONObject response(
        int code,
        JSONObject data
    ) {

        try {

            return new JSONObject()
                .put("code",code)
                .put("data",data);

        } catch (Exception failure) {

            throw new IllegalStateException(
                "ACCOUNT_RESULT_FAILED"
            );
        }
    }

    private static JSONObject statusData(
        String status
    ) throws Exception {

        return new JSONObject()
            .put("status",status);
    }

    private static JSONObject failure(
        int code,
        String status
    ) {

        try {

            return response(
                code,
                statusData(status)
                    .put("success",false)
            );

        } catch (Exception ignored) {

            throw new IllegalStateException(
                "ACCOUNT_RESULT_FAILED"
            );
        }
    }

    private static String text(
        JSONObject data,
        String key
    ) {

        if (data == null) {
            return "";
        }

        Object value = data.opt(key);

        return value instanceof String
            ? (String)value
            : "";
    }

    private static boolean exactKeys(
        JSONObject data,
        String... keys
    ) {

        if (
            data == null ||
            data.length() != keys.length
        ) {
            return false;
        }

        for (String key : keys) {

            if (
                !data.has(key) ||
                !(data.opt(key) instanceof String)
            ) {
                return false;
            }
        }

        return true;
    }

    private static boolean validIdentity(
        JSONObject input
    ) {

        String user = text(input,"username");
        String mail = text(input,"email");

        return user.matches(USERNAME) &&
            mail.length() <= 254 &&
            mail.matches(GMAIL);
    }

    private boolean sameIdentity(
        JSONObject input
    ) {

        return username != null &&
            email != null &&
            username.equals(text(input,"username")) &&
            email.equals(text(input,"email"));
    }

    private String newHandle() {

        byte[] bytes = new byte[32];

        random.nextBytes(bytes);

        StringBuilder value =
            new StringBuilder();

        for (byte item : bytes) {

            value.append(
                String.format(
                    Locale.US,
                    "%02x",
                    item & 255
                )
            );
        }

        java.util.Arrays.fill(bytes,(byte)0);

        return value.toString();
    }

    private void clearGrant() {

        authorizationId = null;
        authorizationToken = null;
        publicHandle = null;
        grantDeadline = 0L;
    }

    private void clear() {

        clearGrant();

        username = null;
        email = null;
        challengeId = null;
        resendDeadline = 0L;
    }

    private boolean activeGrant() {

        return authorizationToken != null &&
            publicHandle != null &&
            SystemClock.elapsedRealtime() <
                grantDeadline;
    }

    private CloudHttpsTransport.Result send(
        CloudHttpsTransport.Operation operation,
        JSONObject body
    ) throws Exception {

        if (
            body.toString().getBytes(
                StandardCharsets.UTF_8
            ).length > 1024
        ) {

            throw new IllegalArgumentException(
                "ACCOUNT_PAYLOAD_TOO_LARGE"
            );
        }

        return transport.execute(
            operation,null,body
        );
    }

    synchronized JSONObject requestRecovery(
        JSONObject input
    ) {

        synchronized (auth) {

            if (!auth.canStartAccountOperation()) {

                clear();

                return failure(
                    403,"ACCOUNT_OPERATION_DENIED"
                );
            }

            if (
                !exactKeys(input,"username","email") ||
                !validIdentity(input)
            ) {

                return failure(
                    400,"INVALID_ACCOUNT_REQUEST"
                );
            }

            if (
                sameIdentity(input) &&
                SystemClock.elapsedRealtime() <
                    resendDeadline
            ) {

                return failure(
                    429,"RATE_LIMITED"
                );
            }

            clear();

            try {

                CloudHttpsTransport.Result raw =
                    send(
                        CloudHttpsTransport.Operation
                            .RECOVERY_REQUEST,
                        input
                    );

                if (raw.httpStatus == 429) {

                    return failure(
                        429,"RATE_LIMITED"
                    );
                }

                if (
                    (
                        raw.httpStatus != 200 &&
                        raw.httpStatus != 202
                    ) ||
                    !"ACCEPTED".equals(
                        text(raw.body,"status")
                    ) ||
                    !text(
                        raw.body,"challengeId"
                    ).matches(UUID)
                ) {

                    return failure(
                        503,
                        "RECOVERY_REQUEST_NOT_CONFIRMED"
                    );
                }

                username = text(input,"username");
                email = text(input,"email");

                challengeId =
                    text(raw.body,"challengeId");

                resendDeadline =
                    SystemClock.elapsedRealtime() +
                    60000L;

                return response(
                    raw.httpStatus,
                    statusData("ACCEPTED")
                        .put("challengeId",challengeId)
                        .put("resendAfterSeconds",60)
                );

            } catch (Exception ignored) {

                clear();

                return failure(
                    503,"RECOVERY_REQUEST_NOT_CONFIRMED"
                );
            }
        }
    }

    synchronized JSONObject verifyRecovery(
        JSONObject input
    ) {

        synchronized (auth) {

            if (!auth.canStartAccountOperation()) {

                clear();

                return failure(
                    403,"ACCOUNT_OPERATION_DENIED"
                );
            }

            if (
                !exactKeys(
                    input,
                    "username",
                    "email",
                    "challengeId",
                    "code"
                ) ||
                !validIdentity(input) ||
                !text(input,"code").matches("[0-9]{6}")
            ) {

                return failure(
                    400,"INVALID_ACCOUNT_REQUEST"
                );
            }

            if (
                !sameIdentity(input) ||
                challengeId == null ||
                !challengeId.equals(
                    text(input,"challengeId")
                )
            ) {

                return failure(
                    403,"RECOVERY_CONTEXT_REQUIRED"
                );
            }

            clearGrant();

            long started =
                SystemClock.elapsedRealtime();

            try {

                CloudHttpsTransport.Result raw =
                    send(
                        CloudHttpsTransport.Operation
                            .RECOVERY_VERIFY,
                        input
                    );

                String status =
                    text(raw.body,"status");

                if (raw.httpStatus == 429) {

                    return failure(
                        429,"RATE_LIMITED"
                    );
                }

                if (
                    raw.httpStatus == 200 &&
                    "INVALID".equals(status)
                ) {

                    return response(
                        200,statusData("INVALID")
                    );
                }

                if (
                    raw.httpStatus != 200 ||
                    !"VERIFIED".equals(status) ||
                    !challengeId.equals(
                        text(raw.body,"challengeId")
                    ) ||
                    !text(
                        raw.body,"authorizationId"
                    ).matches(UUID) ||
                    !text(
                        raw.body,"authorizationToken"
                    ).matches(TOKEN)
                ) {

                    return failure(
                        400,"OTP_NOT_VERIFIED"
                    );
                }

                long deadline =
                    started + GRANT_LIFETIME_MS;

                if (
                    deadline <=
                    SystemClock.elapsedRealtime()
                ) {

                    return failure(
                        503,"RECOVERY_GRANT_EXPIRED"
                    );
                }

                authorizationId =
                    text(raw.body,"authorizationId");

                authorizationToken =
                    text(raw.body,"authorizationToken");

                publicHandle = newHandle();

                grantDeadline = deadline;

                return response(
                    200,
                    statusData("VERIFIED")
                        .put("challengeId",challengeId)
                        .put(
                            "authorizationId",
                            authorizationId
                        )
                        .put(
                            "authorizationToken",
                            publicHandle
                        )
                );

            } catch (Exception ignored) {

                clearGrant();

                return failure(
                    503,"ACCOUNT_OPERATION_NOT_CONFIRMED"
                );
            }
        }
    }

    synchronized JSONObject resetPassword(
        JSONObject input
    ) {

        synchronized (auth) {

            if (!auth.canStartAccountOperation()) {

                clear();

                return failure(
                    403,"ACCOUNT_OPERATION_DENIED"
                );
            }

            if (
                !exactKeys(
                    input,
                    "username",
                    "email",
                    "challengeId",
                    "authorizationId",
                    "authorizationToken",
                    "newPassword",
                    "confirmPassword"
                ) ||
                !validIdentity(input)
            ) {

                return failure(
                    400,"INVALID_ACCOUNT_REQUEST"
                );
            }

            String password =
                text(input,"newPassword");

            if (
                password.length() < 12 ||
                password.length() > 128 ||
                !password.equals(
                    text(input,"confirmPassword")
                )
            ) {

                return failure(
                    400,"INVALID_ACCOUNT_REQUEST"
                );
            }

            if (!activeGrant()) {

                clear();

                return failure(
                    403,"RECOVERY_CONTEXT_REQUIRED"
                );
            }

            if (
                !sameIdentity(input) ||
                !challengeId.equals(
                    text(input,"challengeId")
                ) ||
                !authorizationId.equals(
                    text(input,"authorizationId")
                ) ||
                !publicHandle.equals(
                    text(input,"authorizationToken")
                )
            ) {

                return failure(
                    403,"RECOVERY_CONTEXT_REQUIRED"
                );
            }

            boolean allowRetry = false;

            try {

                JSONObject body =
                    new JSONObject()
                        .put("username",username)
                        .put("email",email)
                        .put("challengeId",challengeId)
                        .put(
                            "authorizationId",
                            authorizationId
                        )
                        .put(
                            "authorizationToken",
                            authorizationToken
                        )
                        .put("newPassword",password)
                        .put(
                            "confirmPassword",
                            password
                        );

                CloudHttpsTransport.Result raw =
                    send(
                        CloudHttpsTransport.Operation
                            .RECOVERY_RESET,
                        body
                    );

                String status =
                    text(raw.body,"status");

                if (raw.httpStatus == 429) {

                    return failure(
                        429,"RATE_LIMITED"
                    );
                }

                if (
                    raw.httpStatus == 200 &&
                    "RESET".equals(status)
                ) {

                    JSONObject safe =
                        statusData("RESET");

                    Object notification =
                        raw.body.opt(
                            "notificationAccepted"
                        );

                    if (
                        notification instanceof Boolean
                    ) {

                        safe.put(
                            "notificationAccepted",
                            notification
                        );
                    }

                    return response(200,safe);
                }

                if (raw.httpStatus == 200) {

                    if (
                        "PASSWORD_REUSED".equals(status) ||
                        "INVALID_PASSWORD".equals(status)
                    ) {

                        allowRetry = activeGrant();

                        return response(
                            200,statusData(status)
                        );
                    }

                    if ("INVALID".equals(status)) {

                        return response(
                            200,statusData("INVALID")
                        );
                    }
                }

                return failure(
                    503,"PASSWORD_RESET_NOT_CONFIRMED"
                );

            } catch (Exception ignored) {

                return failure(
                    503,"PASSWORD_RESET_NOT_CONFIRMED"
                );

            } finally {

                if (!allowRetry) {
                    clear();
                }
            }
        }
    }

    synchronized void invalidate() {

        clear();
    }

    synchronized JSONObject cancelRecovery() {

        clear();

        try {

            return response(
                200,
                statusData("RECOVERY_CANCELLED")
                    .put("success",true)
            );

        } catch (Exception ignored) {

            return failure(
                503,"ACCOUNT_OPERATION_NOT_CONFIRMED"
            );
        }
    }

    synchronized JSONObject registrationLocked() {

        return failure(
            503,"REGISTRATION_RELEASE_PENDING"
        );
    }
}