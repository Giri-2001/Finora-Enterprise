package com.paisarule.cloud;

import android.os.SystemClock;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

final class CloudOwnerAuthController {

    private static final String UUID =
        "[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-" +
        "[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-" +
        "[a-fA-F0-9]{12}";

    private static final String TOKEN =
        "[a-f0-9]{64}";

    private static final String USERNAME =
        "[a-z0-9._]{3,64}";

    private static final long MAX_IDLE =
        3600000L;

    private final CloudHttpsTransport transport =
        new CloudHttpsTransport();

    // Privileged memory only.
    // Never expose this state through Capacitor.

    private String token;

    private JSONObject identity;

    private long deadline;

    private JSONObject recovery;
    private JSONObject challenge;

    private static JSONObject result(
        boolean success,
        String status
    ) {

        JSONObject data = new JSONObject();

        try {

            data.put("success", success);
            data.put("status", status);

        } catch (Exception failure) {

            throw new IllegalStateException(
                "RESULT_CREATION_FAILED"
            );
        }

        return data;
    }

    private static JSONObject fail(String status) {

        return result(false, status);
    }

    private static String text(
        JSONObject data,
        String key
    ) {

        Object value = data.opt(key);

        return value instanceof String
            ? (String) value
            : "";
    }

    private static boolean validName(String value) {

        return value != null &&
            !value.isEmpty() &&
            value.length() <= 256 &&
            value.equals(value.trim()) &&
            !value.matches(".*[\\x00-\\x1f\\x7f].*");
    }

    private static boolean validCredentials(
        String username,
        String password
    ) {

        return username != null &&
            username.matches(USERNAME) &&
            password != null &&
            password.length() >= 12 &&
            password.length() <= 128 &&
            password.getBytes(
                StandardCharsets.UTF_8
            ).length <= 256 &&
            !password.matches(
                ".*[\\x00-\\x1f\\x7f].*"
            );
    }

    private static long time(String value)
        throws Exception {

        SimpleDateFormat format =
            new SimpleDateFormat(
                "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
                Locale.US
            );

        format.setLenient(false);

        format.setTimeZone(
            TimeZone.getTimeZone("UTC")
        );

        Date parsed = format.parse(value);

        if (
            parsed == null ||
            !format.format(parsed).equals(value)
        ) {
            throw new IllegalArgumentException(
                "INVALID_SERVER_TIME"
            );
        }

        return parsed.getTime();
    }

    private static long duration(JSONObject data)
        throws Exception {

        long now = time(
            text(data, "databaseNow")
        );

        long expires = time(
            text(data, "expiresAt")
        );

        long duration = expires - now;

        if (duration <= 0 || duration > MAX_IDLE) {

            throw new IllegalArgumentException(
                "INVALID_SESSION_DURATION"
            );
        }

        return duration;
    }

    private static boolean sameScope(
        JSONObject first,
        JSONObject second
    ) {

        if (first == null || second == null) {
            return false;
        }

        for (String key : new String[] {
            "ownerId",
            "businessId",
            "branchId"
        }) {

            String value = text(first, key);

            if (
                !value.matches(UUID) ||
                !value.equals(text(second, key))
            ) {
                return false;
            }
        }

        return true;
    }

    private static boolean matchesResponse(
        CloudHttpsTransport.Result response,
        int status,
        String expected
    ) {

        return response != null &&
            response.httpStatus == status &&
            Boolean.TRUE.equals(
                response.body.opt("success")
            ) &&
            expected.equals(
                text(response.body, "status")
            );
    }

    private static boolean invalidSession(
        CloudHttpsTransport.Result response
    ) {

        if (
            response.httpStatus != 401 ||
            !Boolean.FALSE.equals(
                response.body.opt("success")
            )
        ) {
            return false;
        }

        JSONObject body = response.body;

        String status = text(body, "status");
        String error = text(body, "error");

        if (
            body.has("status") &&
            body.has("error") &&
            !status.equals(error)
        ) {
            return false;
        }

        String code =
            body.has("status") ? status : error;

        return "SESSION_INVALID".equals(code) ||
            "OWNER_SESSION_INVALID".equals(code);
    }

    private static boolean validIdentity(
        JSONObject data
    ) {

        try {

            if (
                !Boolean.TRUE.equals(
                    data.opt("success")
                ) ||
                !"OWNER".equals(
                    text(data, "role")
                )
            ) {
                return false;
            }

            for (String key : new String[] {
                "ownerId",
                "businessId",
                "branchId"
            }) {

                if (!text(data, key).matches(UUID)) {
                    return false;
                }
            }

            if (!text(data,"username").matches(USERNAME)) {
                return false;
            }

            for (String key : new String[] {
                "ownerName",
                "businessName",
                "branchName"
            }) {

                if (!validName(text(data,key))) {
                    return false;
                }
            }

            if (
                time(text(data,"loginAt")) >
                time(text(data,"databaseNow"))
            ) {
                return false;
            }

            duration(data);

            return true;

        } catch (Exception ignored) {

            return false;
        }
    }

    private static String binding(String value)
        throws Exception {

        byte[] bytes = MessageDigest
            .getInstance("SHA-256")
            .digest(
                (
                    "PAISARULE_NATIVE_BINDING_V1:" +
                    value
                ).getBytes(StandardCharsets.UTF_8)
            );

        StringBuilder output = new StringBuilder();

        for (byte item : bytes) {

            output.append(
                String.format(
                    Locale.US,
                    "%02x",
                    item & 0xff
                )
            );
        }

        return output.toString();
    }

    private static JSONObject publicIdentity(
        JSONObject data,
        String sessionToken,
        String status
    ) throws Exception {

        JSONObject safe = result(true, status);

        safe.put("role", "OWNER");

        // Exact public metadata allowlist.

        for (String key : new String[] {
            "ownerId",
            "businessId",
            "branchId",
            "username",
            "ownerName",
            "businessName",
            "branchName",
            "loginAt",
            "databaseNow",
            "expiresAt"
        }) {

            safe.put(key, text(data,key));
        }

        safe.put(
            "binding",
            binding(sessionToken)
        );

        return safe;
    }

    private static JSONObject copy(JSONObject data)
        throws Exception {

        return new JSONObject(data.toString());
    }

    private void clear() {

        token = null;
        identity = null;
        deadline = 0;
        recovery = null;
        challenge = null;
    }

    private boolean revoke(String value) {

        CloudHttpsTransport.Result response =
            transport.execute(
                CloudHttpsTransport.Operation.LOGOUT,
                value,
                null
            );

        return matchesResponse(
            response,200,"OWNER_LOGGED_OUT"
        ) || invalidSession(response);
    }

    private JSONObject conflict(
        JSONObject data,
        String username
    ) throws Exception {

        recovery = null;
        challenge = null;

        JSONObject safe =
            fail("ALREADY_LOGGED_IN");

        safe.put("recoveryAvailable", false);

        String intent = text(data,"intentId");

        String recoveryToken =
            text(data,"recoveryToken");

        String masked =
            text(data,"maskedEmail");

        String expires =
            text(data,"recoveryExpiresAt");

        if (
            !Boolean.FALSE.equals(
                data.opt("success")
            ) ||
            !Boolean.TRUE.equals(
                data.opt("recoveryAvailable")
            ) ||
            !intent.matches(UUID) ||
            !recoveryToken.matches(TOKEN) ||
            !masked.matches(
                "(?:[a-z0-9][a-z0-9._+-]{2}xxx" +
                "[a-z0-9._+-]{3}|" +
                "[a-z0-9]xxx[a-z0-9._+-]|xxx)" +
                "@gmail\\.com"
            )
        ) {
            return safe;
        }

        long remaining =
            time(expires) - System.currentTimeMillis();

        if (remaining <= 0 || remaining > 660000L) {

            return safe;
        }

        JSONObject privateRecovery =
            new JSONObject();

        privateRecovery.put("intentId",intent);

        privateRecovery.put(
            "recoveryToken",
            recoveryToken
        );

        privateRecovery.put("username",username);

        privateRecovery.put(
            "recoveryExpiresAt",
            expires
        );

        recovery = privateRecovery;

        safe.put("recoveryAvailable",true);

        safe.put("maskedEmail",masked);

        safe.put("recoveryExpiresAt",expires);

        return safe;
    }

    synchronized JSONObject login(
        String username,
        String password
    ) {

        if (token != null) {

            return fail("SESSION_ALREADY_PRESENT");
        }

        if (!validCredentials(username,password)) {

            return fail("INVALID_CREDENTIALS");
        }

        recovery = null;
        challenge = null;

        String issued = null;

        try {

            JSONObject credentials =
                new JSONObject();

            credentials.put("username",username);

            credentials.put("password",password);

            CloudHttpsTransport.Result response =
                transport.execute(
                    CloudHttpsTransport.Operation.LOGIN,
                    null,
                    credentials
                );

            JSONObject data = response.body;

            if (
                response.httpStatus == 409 &&
                "ALREADY_LOGGED_IN".equals(
                    text(data,"status")
                )
            ) {

                return conflict(data,username);
            }

            if (
                response.httpStatus == 401 &&
                "INVALID_CREDENTIALS".equals(
                    text(data,"status")
                )
            ) {

                return fail("INVALID_CREDENTIALS");
            }

            if (response.httpStatus == 429) {

                return fail("RATE_LIMITED");
            }

            if (
                !matchesResponse(
                    response,200,"OWNER_LOGGED_IN"
                ) ||
                !text(data,"sessionToken").matches(TOKEN)
            ) {

                return fail(
                    "LOGIN_OUTCOME_UNCONFIRMED"
                );
            }

            issued = text(data,"sessionToken");

            CloudHttpsTransport.Result checked =
                transport.execute(
                    CloudHttpsTransport.Operation.VERIFY,
                    issued,
                    null
                );

            JSONObject verified = checked.body;

            if (
                !matchesResponse(
                    checked,200,"OWNER_SESSION_VALID"
                ) ||
                !validIdentity(verified) ||
                !"OWNER".equals(text(data,"role")) ||
                !sameScope(data,verified) ||
                !username.equals(text(data,"username")) ||
                !username.equals(
                    text(verified,"username")
                )
            ) {

                throw new IllegalStateException(
                    "VERIFICATION_FAILED"
                );
            }

            duration(data);

            long remaining = duration(verified);

            JSONObject safe =
                publicIdentity(
                    verified,
                    issued,
                    "OWNER_SESSION_VALID"
                );

            JSONObject output = copy(safe);

            token = issued;
            identity = safe;

            deadline =
                SystemClock.elapsedRealtime() +
                remaining;

            issued = null;

            return output;

        } catch (Exception ignored) {

            clear();

            if (issued != null) {

                if (!revoke(issued)) {

                    // Keep uncertain session privately.
                    // Never permit another login until
                    // explicit cleanup is confirmed.

                    token = issued;

                    return fail(
                        "SESSION_CLEANUP_REQUIRED"
                    );
                }

                return fail(
                    "SESSION_VERIFICATION_FAILED"
                );
            }

            return fail(
                "LOGIN_OUTCOME_UNCONFIRMED"
            );
        }
    }

    synchronized JSONObject verifySession() {

        return checkSession(false);
    }

    synchronized JSONObject touchSession() {

        return checkSession(true);
    }

    private JSONObject checkSession(boolean renew) {

        if (token == null) {

            return fail("SESSION_REQUIRED");
        }

        if (identity == null) {

            return fail(
                "SESSION_CLEANUP_REQUIRED"
            );
        }

        if (
            SystemClock.elapsedRealtime() >= deadline
        ) {

            // Lock the UI immediately.
            // Require server confirmation before
            // discarding an existing bearer token.

            CloudHttpsTransport.Result expired =
                transport.execute(
                    CloudHttpsTransport.Operation.VERIFY,
                    token,
                    null
                );

            if (invalidSession(expired)) {

                clear();

                return fail("SESSION_INVALID");
            }

            return fail("SESSION_UNAVAILABLE");
        }

        try {

            CloudHttpsTransport.Operation operation =
                renew
                    ? CloudHttpsTransport.Operation.TOUCH
                    : CloudHttpsTransport.Operation.VERIFY;

            CloudHttpsTransport.Result response =
                transport.execute(
                    operation,
                    token,
                    null
                );

            if (invalidSession(response)) {

                clear();

                return fail("SESSION_INVALID");
            }

            String expected = renew
                ? "OWNER_SESSION_RENEWED"
                : "OWNER_SESSION_VALID";

            if (
                !matchesResponse(
                    response,200,expected
                )
            ) {

                return fail("SESSION_UNAVAILABLE");
            }

            JSONObject data = response.body;

            if (
                !validIdentity(data) ||
                !sameScope(identity,data) ||
                !text(identity,"username").equals(
                    text(data,"username")
                ) ||
                !text(identity,"loginAt").equals(
                    text(data,"loginAt")
                )
            ) {

                identity = null;
                deadline = 0;

                return fail(
                    "SESSION_SCOPE_MISMATCH"
                );
            }

            if (
                renew &&
                time(text(data,"expiresAt")) <
                time(text(identity,"expiresAt"))
            ) {

                return fail(
                    "SESSION_UNAVAILABLE"
                );
            }

            long next =
                SystemClock.elapsedRealtime() +
                duration(data);

            long nextDeadline = renew
                ? next
                : Math.min(deadline,next);

            if (
                nextDeadline <=
                SystemClock.elapsedRealtime()
            ) {

                return fail(
                    "SESSION_UNAVAILABLE"
                );
            }

            JSONObject safe =
                publicIdentity(
                    data,
                    token,
                    "OWNER_SESSION_VALID"
                );

            JSONObject output = copy(safe);

            output.put("status",expected);

            deadline = nextDeadline;
            identity = safe;

            return output;

        } catch (Exception ignored) {

            return fail("SESSION_UNAVAILABLE");
        }
    }

    synchronized JSONObject recoverSession() {

        JSONObject checked = verifySession();

        String status = text(checked,"status");

        if (
            "SESSION_REQUIRED".equals(status) ||
            "SESSION_INVALID".equals(status)
        ) {

            return result(
                true,"NO_LOCAL_SESSION"
            );
        }

        return checked;
    }

    private void clearOtpRecovery() {

        recovery = null;
        challenge = null;
    }

    private boolean recoveryAvailable() {

        try {

            return token == null &&
                recovery != null &&
                time(
                    text(
                        recovery,
                        "recoveryExpiresAt"
                    )
                ) > System.currentTimeMillis();

        } catch (Exception ignored) {

            return false;
        }
    }

    private static boolean allowedStatus(
        String status,
        String... allowed
    ) {

        for (String item : allowed) {

            if (item.equals(status)) {
                return true;
            }
        }

        return false;
    }

    private JSONObject recoveryRequest()
        throws Exception {

        return new JSONObject()
            .put(
                "intentId",
                text(recovery,"intentId")
            )
            .put(
                "recoveryToken",
                text(recovery,"recoveryToken")
            );
    }

    synchronized JSONObject sendRemoteLogoutOtp() {

        if (!recoveryAvailable()) {

            clearOtpRecovery();

            return fail(
                "RECOVERY_INTENT_EXPIRED"
            );
        }

        try {

            if (challenge != null) {

                long resendAfter =
                    time(
                        text(challenge,"resendAfter")
                    );

                if (
                    resendAfter >
                    System.currentTimeMillis()
                ) {

                    return fail(
                        "OTP_RESEND_COOLDOWN"
                    );
                }
            }

            CloudHttpsTransport.Result response =
                transport.execute(
                    CloudHttpsTransport.Operation.OTP_SEND,
                    null,
                    recoveryRequest()
                );

            JSONObject data = response.body;

            if (
                !matchesResponse(
                    response,200,"OTP_SENT"
                )
            ) {

                String status =
                    text(data,"status");

                if (
                    "RECOVERY_INTENT_EXPIRED"
                        .equals(status)
                ) {

                    clearOtpRecovery();
                }

                if (
                    Boolean.FALSE.equals(
                        data.opt("success")
                    ) &&
                    allowedStatus(
                        status,
                        "OTP_RESEND_COOLDOWN",
                        "RESEND_COOLDOWN",
                        "OTP_RATE_LIMITED",
                        "RATE_LIMITED",
                        "REMOTE_LOGOUT_RATE_LIMITED",
                        "RECOVERY_INTENT_EXPIRED",
                        "OTP_DELIVERY_FAILED"
                    )
                ) {

                    return fail(status);
                }

                return fail("OTP_UNAVAILABLE");
            }

            String challengeId =
                text(data,"challengeId");

            String expiresAt =
                text(data,"expiresAt");

            String resendAfter =
                text(data,"resendAfter");

            long now =
                System.currentTimeMillis();

            long expiry = time(expiresAt);

            long resend = time(resendAfter);

            if (
                !challengeId.matches(
                    "[a-f0-9]{8}-[a-f0-9]{4}-" +
                    "[a-f0-9]{4}-[a-f0-9]{4}-" +
                    "[a-f0-9]{12}"
                ) ||
                expiry <= now ||
                expiry > now + 330000L ||
                resend >= expiry ||
                resend > now + 90000L
            ) {

                challenge = null;

                return fail("OTP_UNAVAILABLE");
            }

            challenge = new JSONObject()
                .put("challengeId",challengeId)
                .put("expiresAt",expiresAt)
                .put("resendAfter",resendAfter);

            JSONObject safe =
                result(true,"OTP_SENT");

            safe.put("expiresAt",expiresAt);

            safe.put("resendAfter",resendAfter);

            return safe;

        } catch (Exception ignored) {

            challenge = null;

            return fail("OTP_UNAVAILABLE");
        }
    }

    synchronized JSONObject verifyRemoteLogoutOtp(
        String code
    ) {

        if (
            code == null ||
            !code.matches("[0-9]{6}")
        ) {

            return fail("INVALID_OTP_FORMAT");
        }

        if (
            !recoveryAvailable() ||
            challenge == null
        ) {

            return fail("OTP_EXPIRED");
        }

        String issued = null;

        try {

            if (
                time(
                    text(challenge,"expiresAt")
                ) <= System.currentTimeMillis()
            ) {

                challenge = null;

                return fail("OTP_EXPIRED");
            }

            String username =
                text(recovery,"username");

            JSONObject request =
                recoveryRequest();

            request.put(
                "challengeId",
                text(challenge,"challengeId")
            );

            request.put("code",code);

            CloudHttpsTransport.Result response =
                transport.execute(
                    CloudHttpsTransport.Operation.OTP_VERIFY,
                    null,
                    request
                );

            JSONObject data = response.body;

            if (
                response.httpStatus != 200 ||
                !Boolean.TRUE.equals(
                    data.opt("success")
                )
            ) {

                String status =
                    text(data,"status");

                if (
                    allowedStatus(
                        status,
                        "OTP_EXPIRED",
                        "OTP_LOCKED"
                    )
                ) {

                    challenge = null;
                }

                if (
                    "RECOVERY_INTENT_EXPIRED"
                        .equals(status)
                ) {

                    clearOtpRecovery();
                }

                if (
                    Boolean.FALSE.equals(
                        data.opt("success")
                    ) &&
                    allowedStatus(
                        status,
                        "OTP_INVALID",
                        "OTP_EXPIRED",
                        "OTP_LOCKED",
                        "OTP_RATE_LIMITED",
                        "RATE_LIMITED",
                        "RECOVERY_INTENT_EXPIRED"
                    )
                ) {

                    return fail(status);
                }

                return fail(
                    "REMOTE_LOGOUT_UNCONFIRMED"
                );
            }

            String replacementToken =
                text(data,"sessionToken");

            // A successful issuance with a usable
            // token requires cleanup if validation fails.

            if (
                "OWNER_LOGGED_IN".equals(
                    text(data,"status")
                ) &&
                replacementToken.matches(TOKEN)
            ) {

                issued = replacementToken;
            }

            if (
                !"OWNER_LOGGED_IN".equals(
                    text(data,"status")
                ) ||
                !"OWNER".equals(text(data,"role")) ||
                !Boolean.TRUE.equals(
                    data.opt("previousSessionRevoked")
                ) ||
                !text(data,"ownerId").matches(UUID) ||
                !text(data,"businessId").matches(UUID) ||
                !text(data,"branchId").matches(UUID) ||
                !text(data,"sessionId").matches(UUID) ||
                !replacementToken.matches(TOKEN) ||
                !username.matches(USERNAME) ||
                !username.equals(
                    text(data,"username")
                ) ||
                time(text(data,"expiresAt")) <=
                    System.currentTimeMillis()
            ) {

                throw new IllegalStateException(
                    "INVALID_REPLACEMENT"
                );
            }

            long issuedExpiry =
                time(text(data,"expiresAt"));

            clearOtpRecovery();

            CloudHttpsTransport.Result checked =
                transport.execute(
                    CloudHttpsTransport.Operation.VERIFY,
                    issued,
                    null
                );

            JSONObject verified = checked.body;

            if (
                !matchesResponse(
                    checked,
                    200,
                    "OWNER_SESSION_VALID"
                ) ||
                !validIdentity(verified) ||
                !sameScope(data,verified) ||
                !username.equals(
                    text(verified,"username")
                ) ||
                time(text(verified,"expiresAt")) >
                    issuedExpiry
            ) {

                throw new IllegalStateException(
                    "REPLACEMENT_VERIFICATION_FAILED"
                );
            }

            long remaining =
                duration(verified);

            JSONObject safe =
                publicIdentity(
                    verified,
                    issued,
                    "OWNER_SESSION_VALID"
                );

            JSONObject output =
                copy(safe);

            output.put(
                "previousSessionRevoked",
                true
            );

            token = issued;

            identity = safe;

            deadline =
                SystemClock.elapsedRealtime() +
                remaining;

            issued = null;

            return output;

        } catch (Exception ignored) {

            clear();

            if (issued != null) {

                if (!revoke(issued)) {

                    token = issued;

                    return fail(
                        "SESSION_CLEANUP_REQUIRED"
                    );
                }

                return fail(
                    "SESSION_VERIFICATION_FAILED"
                );
            }

            return fail(
                "REMOTE_LOGOUT_UNCONFIRMED"
            );
        }
    }

    synchronized JSONObject cancelRemoteLogout() {

        // Local cancellation only.
        // Never revoke an existing device here.

        clearOtpRecovery();

        return result(
            true,
            "RECOVERY_CANCELLED"
        );
    }

    synchronized CloudSessionEventStream createEventStream(
        String expectedBinding,
        CloudSessionEventStream.Listener listener
    ) {

        if (
            token == null ||
            identity == null ||
            expectedBinding == null ||
            !expectedBinding.equals(
                text(identity,"binding")
            ) ||
            SystemClock.elapsedRealtime() >= deadline
        ) {
            return null;
        }

        return new CloudSessionEventStream(
            token,
            listener
        );
    }

    synchronized JSONObject verifyExpectedSession(
        String expectedBinding
    ) {

        if (
            expectedBinding == null ||
            identity == null ||
            !expectedBinding.equals(
                text(identity,"binding")
            )
        ) {
            return fail("STALE_SESSION_EVENT");
        }

        // This operation cannot renew the session.
        return verifySession();
    }

    synchronized boolean canStartAccountOperation() {

        return token == null &&
            identity == null &&
            recovery == null &&
            challenge == null;
    }

    synchronized JSONObject logout() {

        if (token == null) {

            return fail("SESSION_REQUIRED");
        }

        if (!revoke(token)) {

            return fail("LOGOUT_UNCONFIRMED");
        }

        clear();

        return result(
            true,"OWNER_LOGGED_OUT"
        );
    }
}