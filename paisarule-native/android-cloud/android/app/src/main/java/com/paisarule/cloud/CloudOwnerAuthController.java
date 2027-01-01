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

    // PAISARULE T4R19-G3L-D2A
    // Retain the bearer solely for confirmed revocation.
    private boolean logoutPending;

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

    // PAISARULE_R37N_ANDROID_RESUME_STORE
    // Privileged encrypted storage only.
    // The stored record cannot authorize renderer access.

    private CloudSecureVault resumeVault;

    synchronized void attachResumeVault(CloudSecureVault vault) {
        resumeVault = vault;
    }

    private JSONObject readResumeRecord() throws Exception {

        if (resumeVault == null) {
            return null;
        }

        byte[] bytes = resumeVault.read(
            CloudSecureVault.Slot.SESSION
        );

        if (bytes == null) {
            return null;
        }

        try {

            if (bytes.length == 0 || bytes.length > 8192) {
                throw new IllegalArgumentException(
                    "INVALID_RESUME_RECORD"
                );
            }

            JSONObject saved = new JSONObject(
                new String(
                    bytes,
                    StandardCharsets.UTF_8
                )
            );

            if (
                saved.optInt("version",-1) != 1 ||
                (
                    saved.has("logoutPending") &&
                    !(saved.opt("logoutPending") instanceof Boolean)
                ) ||
                !text(saved,"sessionToken").matches(TOKEN) ||
                !sameScope(saved,saved) ||
                !text(saved,"username").matches(USERNAME)
            ) {
                throw new IllegalArgumentException(
                    "INVALID_RESUME_IDENTITY"
                );
            }

            time(text(saved,"loginAt"));

            return saved;

        } finally {

            java.util.Arrays.fill(bytes,(byte)0);
        }
    }

    private boolean hasSavedResume() {

        try {

            return readResumeRecord() != null;

        } catch (Exception ignored) {

            // Unreadable stored session must not permit
            // an unverified replacement login.

            return true;
        }
    }

    private void rememberResume() {

        if (
            resumeVault == null ||
            token == null ||
            identity == null
        ) {
            return;
        }

        byte[] bytes = null;

        try {

            JSONObject saved = new JSONObject();

            saved.put("version",1);
            saved.put("sessionToken",token);

            for (String key : new String[] {
                "ownerId",
                "businessId",
                "branchId",
                "username",
                "loginAt"
            }) {

                saved.put(key,text(identity,key));
            }

            bytes = saved.toString().getBytes(
                StandardCharsets.UTF_8
            );

            resumeVault.write(
                CloudSecureVault.Slot.SESSION,
                bytes
            );

        } catch (Exception ignored) {

            android.util.Log.w(
                "PAISARULE_SESSION",
                "RESUME_STORAGE_UNAVAILABLE"
            );

        } finally {

            if (bytes != null) {

                java.util.Arrays.fill(bytes,(byte)0);
            }
        }
    }

    // PAISARULE_R37N_ANDROID_NAVIGATION
    // Navigation metadata belongs to the verified session.

    private static boolean validResumePage(String page) {

        return "reception".equals(page) ||
            "customerDepartment".equals(page) ||
            "loans".equals(page) ||
            "collections".equals(page) ||
            "accounts".equals(page) ||
            "reports".equals(page) ||
            "settings".equals(page);
    }

    private JSONObject currentNavigationRecord()
        throws Exception {

        if (
            token == null ||
            identity == null ||
            SystemClock.elapsedRealtime() >= deadline
        ) {
            return null;
        }

        JSONObject saved = readResumeRecord();

        if (
            saved == null ||
            !token.equals(text(saved,"sessionToken")) ||
            !sameScope(identity,saved) ||
            !text(identity,"username").equals(
                text(saved,"username")
            ) ||
            !text(identity,"loginAt").equals(
                text(saved,"loginAt")
            )
        ) {
            return null;
        }

        return saved;
    }

    synchronized JSONObject getResumeNavigation() {

        try {

            JSONObject saved = currentNavigationRecord();

            if (saved == null) {

                return fail("SESSION_REQUIRED");
            }

            String page = text(saved,"page");

            if (!validResumePage(page)) {

                page = "reception";
            }

            JSONObject navigation = new JSONObject();

            navigation.put("page",page);

            navigation.put(
                "collectionStudioOpen",
                "collections".equals(page) &&
                saved.optBoolean(
                    "collectionStudioOpen",false
                )
            );

            JSONObject output = result(
                true,"OWNER_NAVIGATION_READY"
            );

            output.put("navigation",navigation);

            return output;

        } catch (Exception ignored) {

            return fail("SESSION_UNAVAILABLE");
        }
    }

    synchronized JSONObject saveResumeNavigation(JSONObject input) {

        byte[] bytes = null;

        try {

            JSONObject saved = currentNavigationRecord();

            if (saved == null) {

                return fail("SESSION_REQUIRED");
            }

            if (
                input == null ||
                input.length() != 2 ||
                !input.has("page") ||
                !validResumePage(text(input,"page")) ||
                !(input.opt("collectionStudioOpen")
                    instanceof Boolean)
            ) {

                return fail("INVALID_NAVIGATION");
            }

            String page = text(input,"page");

            saved.put("page",page);

            saved.put(
                "collectionStudioOpen",
                "collections".equals(page) &&
                input.optBoolean(
                    "collectionStudioOpen",false
                )
            );

            bytes = saved.toString().getBytes(
                StandardCharsets.UTF_8
            );

            resumeVault.write(
                CloudSecureVault.Slot.SESSION,
                bytes
            );

            JSONObject output = getResumeNavigation();

            if (output.optBoolean("success",false)) {

                output.put(
                    "status",
                    "OWNER_NAVIGATION_SAVED"
                );
            }

            return output;

        } catch (Exception ignored) {

            return fail("SESSION_UNAVAILABLE");

        } finally {

            if (bytes != null) {

                java.util.Arrays.fill(bytes,(byte)0);
            }
        }
    }

    private void clearResumeRecord() {

        if (resumeVault == null) {
            return;
        }

        try {

            resumeVault.clear(
                CloudSecureVault.Slot.SESSION
            );

        } catch (Exception ignored) {

            android.util.Log.w(
                "PAISARULE_SESSION",
                "RESUME_CLEAR_UNAVAILABLE"
            );
        }
    }

    private JSONObject restoreStoredSession() {

        if (token != null || identity != null) {

            return fail("SESSION_CLEANUP_REQUIRED");
        }

        try {

            JSONObject saved = readResumeRecord();

            if (saved == null) {

                return fail("SESSION_REQUIRED");
            }

            String bearer = text(saved,"sessionToken");

            if (saved.optBoolean("logoutPending",false)) {
                token = bearer;
                identity = null;
                deadline = 0;
                logoutPending = true;

                return fail("LOGOUT_UNCONFIRMED");
            }

            // No local expiry or local identity grants access.
            // Always obtain a fresh server verification.

            CloudHttpsTransport.Result response =
                transport.execute(
                    CloudHttpsTransport.Operation.VERIFY,
                    bearer,
                    null
                );

            if (invalidSession(response)) {

                clearResumeRecord();

                return fail("SESSION_INVALID");
            }

            if (
                !matchesResponse(
                    response,
                    200,
                    "OWNER_SESSION_VALID"
                )
            ) {

                return fail("SESSION_UNAVAILABLE");
            }

            JSONObject data = response.body;

            if (
                !validIdentity(data) ||
                !sameScope(saved,data) ||
                !text(saved,"username").equals(
                    text(data,"username")
                ) ||
                !text(saved,"loginAt").equals(
                    text(data,"loginAt")
                )
            ) {

                return fail("SESSION_SCOPE_MISMATCH");
            }

            long remaining = duration(data);

            JSONObject safe = publicIdentity(
                data,
                bearer,
                "OWNER_SESSION_VALID"
            );

            JSONObject output = copy(safe);

            token = bearer;
            identity = safe;

            deadline =
                SystemClock.elapsedRealtime() +
                remaining;

            return output;

        } catch (Exception ignored) {

            return fail("SESSION_UNAVAILABLE");
        }
    }

    private void clear() {

        logoutPending = false;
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
        if (token == null && hasSavedResume()) {

            return fail("SESSION_CLEANUP_REQUIRED");
        }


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
                response.httpStatus == 403 &&
                data != null &&
                Boolean.FALSE.equals(data.opt("success"))
            ) {

                String status = text(data,"status");

                if (
                    "OWNER_ACCESS_BLOCKED".equals(status) ||
                    "OWNER_ACCESS_MAINTENANCE".equals(status)
                ) {

                    String startsAt = text(data,"startsAt");

                    String endsAt = text(data,"endsAt");

                    if (
                        !data.has("sessionToken") &&
                        !data.has("bearerToken") &&
                        !data.has("recoveryToken") &&
                        !data.has("authorization") &&
                        !data.has("binding") &&
                        !data.has("flowBinding") &&
                        !data.has("intentId") &&
                        !data.has("challengeId") &&
                        time(endsAt) > time(startsAt)
                    ) {

                        JSONObject safe = fail(status);

                        safe.put("startsAt",startsAt);

                        safe.put("endsAt",endsAt);

                        return safe;
                    }
                }
            }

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

            rememberResume();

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

    // PAISARULE R199S10
    // Settings authority stays inside the native owner session.

    private static JSONObject settingsFailure(
        int httpStatus,
        String errorCode
    ) {
        try {
            return new JSONObject()
                .put("httpStatus",httpStatus)
                .put("body",new JSONObject()
                    .put("success",false)
                    .put("errorCode",errorCode));
        } catch (Exception ignored) {
            throw new IllegalStateException(
                "SETTINGS_RESULT_FAILED"
            );
        }
    }

    synchronized JSONObject executeSettings(
        String section,
        boolean save,
        JSONObject input,
        String expectedBinding
    ) {

        try {

            if (
                token == null ||
                identity == null ||
                SystemClock.elapsedRealtime() >= deadline
            ) {
                return settingsFailure(
                    401,"SESSION_REQUIRED"
                );
            }

            if (
                expectedBinding == null ||
                !expectedBinding.matches("[a-f0-9]{64}")
            ) {
                return settingsFailure(
                    400,"INVALID_SESSION_BINDING"
                );
            }

            if (!expectedBinding.equals(
                text(identity,"binding")
            )) {
                return settingsFailure(
                    401,"SETTINGS_SESSION_CHANGED"
                );
            }

            CloudHttpsTransport.Operation operation;

            switch (section) {

                case "BUSINESS":
                    operation = save
                        ? CloudHttpsTransport.Operation.SETTINGS_BUSINESS_SAVE
                        : CloudHttpsTransport.Operation.SETTINGS_BUSINESS_READ;
                    break;

                case "BRANCH":
                    operation = save
                        ? CloudHttpsTransport.Operation.SETTINGS_BRANCH_SAVE
                        : CloudHttpsTransport.Operation.SETTINGS_BRANCH_READ;
                    break;

                case "OWNER":
                    operation = save
                        ? CloudHttpsTransport.Operation.SETTINGS_OWNER_SAVE
                        : CloudHttpsTransport.Operation.SETTINGS_OWNER_READ;
                    break;

                case "NUMBERING":
                    operation = save
                        ? CloudHttpsTransport.Operation.SETTINGS_NUMBERING_SAVE
                        : CloudHttpsTransport.Operation.SETTINGS_NUMBERING_READ;
                    break;

                case "GOLD_STORAGE":
                    operation = save
                        ? CloudHttpsTransport.Operation.SETTINGS_GOLD_STORAGE_SAVE
                        : CloudHttpsTransport.Operation.SETTINGS_GOLD_STORAGE_READ;
                    break;

                case "GOLD_CUSTODY":
                    if (save) {
                        return settingsFailure(
                            400,"SETTINGS_OPERATION_DENIED"
                        );
                    }

                    operation =
                        CloudHttpsTransport.Operation.SETTINGS_GOLD_CUSTODY_READ;
                    break;

                default:
                    return settingsFailure(
                        400,"SETTINGS_OPERATION_DENIED"
                    );
            }

            if (
                (save && input == null) ||
                (!save && input != null)
            ) {
                return settingsFailure(
                    400,"INVALID_SETTINGS_INPUT"
                );
            }

            final String expectedToken = token;
            final JSONObject original = copy(identity);

            JSONObject verified = verifySession();

            if (
                !Boolean.TRUE.equals(
                    verified.opt("success")
                ) ||
                identity == null ||
                !expectedToken.equals(token) ||
                !sameScope(original,identity) ||
                !text(original,"binding").equals(
                    text(identity,"binding")
                )
            ) {
                return settingsFailure(
                    503,"SESSION_REVALIDATION_REQUIRED"
                );
            }

            CloudHttpsTransport.Result response =
                transport.execute(
                    operation,
                    expectedToken,
                    input
                );

            if (
                identity == null ||
                !expectedToken.equals(token) ||
                !sameScope(original,identity) ||
                !text(original,"binding").equals(
                    text(identity,"binding")
                ) ||
                SystemClock.elapsedRealtime() >= deadline
            ) {
                return settingsFailure(
                    401,"SESSION_REVALIDATION_REQUIRED"
                );
            }

            if (
                response == null ||
                response.body == null
            ) {
                return settingsFailure(
                    503,"SETTINGS_SERVICE_UNAVAILABLE"
                );
            }

            JSONObject body = response.body;

            if (response.httpStatus != 200) {

                String error = text(body,"errorCode");

                if (!error.matches("[A-Z0-9_]{1,100}")) {
                    error = "CLOUD_SETTINGS_UNAVAILABLE";
                }

                return settingsFailure(
                    response.httpStatus,error
                );
            }

            Object rawData = body.opt("data");

            if (
                !Boolean.TRUE.equals(body.opt("success")) ||
                !section.equals(text(body,"section"))
            ) {
                return settingsFailure(
                    503,"INVALID_SETTINGS_RESPONSE"
                );
            }

            if ("GOLD_CUSTODY".equals(section)) {

                if (
                    save ||
                    !(rawData instanceof org.json.JSONArray)
                ) {
                    return settingsFailure(
                        503,"INVALID_GOLD_CUSTODY_RESPONSE"
                    );
                }

                org.json.JSONArray rows =
                    (org.json.JSONArray)rawData;

                for (int i=0; i<rows.length(); i++) {
                    if (!(rows.opt(i) instanceof JSONObject)) {
                        return settingsFailure(
                            503,"INVALID_GOLD_CUSTODY_RESPONSE"
                        );
                    }
                }

                return new JSONObject()
                    .put("httpStatus",200)
                    .put("body",new JSONObject()
                        .put("success",true)
                        .put("section",section)
                        .put("data",rows));
            }

            JSONObject data = body.optJSONObject("data");

            if (data == null) {
                return settingsFailure(
                    503,"INVALID_SETTINGS_RESPONSE"
                );
            }

            if ("GOLD_STORAGE".equals(section)) {

                if (
                    !data.has("settings") ||
                    !data.has("revision")
                ) {
                    return settingsFailure(
                        503,"INVALID_GOLD_SETTINGS_RESPONSE"
                    );
                }

                Object revision = data.opt("revision");

                if (data.isNull("settings")) {

                    if (save || !data.isNull("revision")) {
                        return settingsFailure(
                            503,"INVALID_GOLD_SETTINGS_RESPONSE"
                        );
                    }

                } else {

                    JSONObject configuration =
                        data.optJSONObject("settings");

                    if (
                        !(revision instanceof String) ||
                        !((String)revision).matches("[1-9][0-9]{0,18}") ||
                        configuration == null ||
                        configuration.optJSONArray("rooms") == null ||
                        configuration.optJSONArray("lockers") == null ||
                        configuration.optJSONArray("racks") == null
                    ) {
                        return settingsFailure(
                            503,"INVALID_GOLD_SETTINGS_RESPONSE"
                        );
                    }

                    try {
                        Long.parseLong((String)revision);
                    } catch (NumberFormatException invalid) {
                        return settingsFailure(
                            503,"INVALID_GOLD_REVISION"
                        );
                    }
                }

            } else if ("NUMBERING".equals(section)) {

                String status = text(data,"status");

                if ("LOCKED".equals(status)) {

                    JSONObject config =
                        data.optJSONObject("configuration");

                    if (
                        config == null ||
                        !sameScope(original,config)
                    ) {
                        return settingsFailure(
                            403,"NUMBERING_SCOPE_MISMATCH"
                        );
                    }

                } else if (
                    !"UNCONFIGURED".equals(status) ||
                    !data.isNull("configuration")
                ) {
                    return settingsFailure(
                        503,"INVALID_CUSTOMER_SERIES_STATUS"
                    );
                }

            } else {

                if (
                    !text(original,"businessId").equals(
                        text(data,"businessId")
                    ) ||
                    (
                        !"BUSINESS".equals(section) &&
                        !text(original,"branchId").equals(
                            text(data,"branchId")
                        )
                    )
                ) {
                    return settingsFailure(
                        403,"SETTINGS_SCOPE_MISMATCH"
                    );
                }
            }

            return new JSONObject()
                .put("httpStatus",200)
                .put("body",new JSONObject()
                    .put("success",true)
                    .put("section",section)
                    .put("data",data));

        } catch (Exception ignored) {

            return settingsFailure(
                503,"SETTINGS_SERVICE_UNAVAILABLE"
            );
        }
    }

    // TASK3 R12: same authenticated session discipline as Settings; no mutations.
    private static JSONObject customerFailure(int status,String error) {
        try {
            return new JSONObject().put("httpStatus",status)
                .put("body",new JSONObject().put("success",false).put("error",error));
        } catch (Exception ignored) {
            throw new IllegalStateException("CUSTOMER_RESULT_FAILED");
        }
    }

    private static Long safeActiveCustomerCount(Object value) {
        if (!(value instanceof Number)) {
            return null;
        }

        double count = ((Number)value).doubleValue();

        if (!Double.isFinite(count)) {
            return null;
        }

        if (count < 0) {
            return null;
        }

        if (count > 9007199254740991d) {
            return null;
        }

        if (Math.floor(count) != count) {
            return null;
        }

        return Long.valueOf((long)count);
    }
    synchronized JSONObject executeCustomerRead(JSONObject query,String expectedBinding) {
        try {
            if (CloudHttpsTransport.customerQuery(query) == null) return customerFailure(400,"INVALID_CUSTOMER_QUERY");
            if (token == null || identity == null || SystemClock.elapsedRealtime() >= deadline) return customerFailure(401,"SESSION_REQUIRED");
            if (expectedBinding == null || !expectedBinding.matches("[a-f0-9]{64}") ||
                !expectedBinding.equals(text(identity,"binding"))) return customerFailure(401,"SESSION_INVALID");
            final String expectedToken = token;
            final JSONObject original = copy(identity);
            JSONObject verified = verifySession();
            if (!Boolean.TRUE.equals(verified.opt("success")) || identity == null ||
                !expectedToken.equals(token) || !sameScope(original,identity) ||
                !text(original,"binding").equals(text(identity,"binding"))) return customerFailure(401,"SESSION_REVALIDATION_REQUIRED");

            CloudHttpsTransport.Result response = transport.executeCustomerRead(query,expectedToken);
            if (identity == null || !expectedToken.equals(token) || !sameScope(original,identity) ||
                !text(original,"binding").equals(text(identity,"binding")) ||
                SystemClock.elapsedRealtime() >= deadline) return customerFailure(401,"SESSION_REVALIDATION_REQUIRED");
            if (response == null || response.body == null) return customerFailure(503,"CUSTOMER_STORAGE_UNAVAILABLE");
            if (response.httpStatus != 200) {
                int status = response.httpStatus;
                if (status != 400 && status != 401 && status != 403 && status != 405 && status != 409 && status != 503) status = 503;
                String error = text(response.body,"error");
                if (!error.matches("[A-Z0-9_]{1,100}")) error = "CUSTOMER_STORAGE_UNAVAILABLE";
                return customerFailure(status,error);
            }
            org.json.JSONArray rows = response.body.optJSONArray("data");
            if (!Boolean.TRUE.equals(response.body.opt("success")) || rows == null ||
                rows.length() > query.optInt("limit",0)) return customerFailure(503,"INVALID_CUSTOMER_RESPONSE");
            java.util.HashSet<String> seen = new java.util.HashSet<>();
            for (int i=0;i<rows.length();i++) {
                JSONObject row = rows.optJSONObject(i);
                if (row == null) return customerFailure(503,"INVALID_CUSTOMER_RESPONSE");
                String id = text(row,"id");
                if (id.isEmpty() || !"CUSTOMER".equals(text(row,"entity")) || !seen.add(id) ||
                    (query.has("id") && !id.equals(text(query,"id")))) return customerFailure(503,"INVALID_CUSTOMER_RESPONSE");
            }
            JSONObject output = new JSONObject()
                .put("success",true)
                .put("data",rows);

            Long count = safeActiveCustomerCount(
                response.body.opt("activeCustomerCount")
            );

            if (count != null) {
                output.put("activeCustomerCount",count);
            }

            return new JSONObject()
                .put("httpStatus",200)
                .put("body",output);
        } catch (Exception ignored) {
            return customerFailure(503,"CUSTOMER_STORAGE_UNAVAILABLE");
        }
    }

    // TASK5 G1-D3B: bounded photo-only execution.
    private final java.util.concurrent.Semaphore customerPhotoSlots =
        new java.util.concurrent.Semaphore(3);

    JSONObject executeCustomerPhoto(
        String mediaId,String expectedBinding
    ) {
        if (!CloudHttpsTransport.validPhotoId(mediaId))
            return customerFailure(400,"INVALID_PHOTO_ID");

        if (!customerPhotoSlots.tryAcquire())
            return customerFailure(409,"REQUEST_IN_PROGRESS");

        try {
            final String expectedToken;
            final JSONObject original;

            synchronized (this) {
                if (logoutPending || token == null ||
                    identity == null ||
                    SystemClock.elapsedRealtime() >= deadline)
                    return customerFailure(401,"SESSION_REQUIRED");

                if (expectedBinding == null ||
                    !expectedBinding.matches("[a-f0-9]{64}") ||
                    !expectedBinding.equals(text(identity,"binding")))
                    return customerFailure(401,"SESSION_INVALID");

                expectedToken = token;
                original = copy(identity);

                JSONObject verified = verifySession();

                if (!Boolean.TRUE.equals(verified.opt("success")) ||
                    logoutPending ||
                    identity == null ||
                    !expectedToken.equals(token) ||
                    !sameScope(original,identity) ||
                    !expectedBinding.equals(text(identity,"binding")) ||
                    SystemClock.elapsedRealtime() >= deadline)
                    return customerFailure(
                        401,"SESSION_REVALIDATION_REQUIRED"
                    );
            }

            // Only the private HTTPS photo download runs
            // outside the Owner session monitor.
            CloudHttpsTransport.Result response =
                transport.executeCustomerPhoto(
                    mediaId,expectedToken,expectedBinding
                );

            synchronized (this) {
                if (logoutPending ||
                    identity == null ||
                    !expectedToken.equals(token) ||
                    !sameScope(original,identity) ||
                    !expectedBinding.equals(text(identity,"binding")) ||
                    SystemClock.elapsedRealtime() >= deadline)
                    return customerFailure(
                        401,"SESSION_REVALIDATION_REQUIRED"
                    );

                if (response == null || response.body == null)
                    return customerFailure(
                        503,"PRIVATE_PHOTO_UNAVAILABLE"
                    );

                if (response.httpStatus != 200)
                    return customerFailure(
                        response.httpStatus,
                        "PRIVATE_PHOTO_UNAVAILABLE"
                    );

                if (!Boolean.TRUE.equals(
                        response.body.opt("success")
                    ) ||
                    !mediaId.equals(
                        text(response.body,"mediaId")
                    ))
                    return customerFailure(
                        503,"INVALID_PHOTO_RESPONSE"
                    );

                return new JSONObject()
                    .put("httpStatus",200)
                    .put("body",response.body);
            }

        } catch (Exception ignored) {
            return customerFailure(
                503,"PRIVATE_PHOTO_UNAVAILABLE"
            );
        } finally {
            customerPhotoSlots.release();
        }
    }

    // TASK3 R37H3B - existing Owner session only.
    synchronized JSONObject executeCustomerWrite(
        String operation,
        JSONObject payload,
        byte[] originalPart,
        String expectedBinding
    ) {

        String uncertain = "RECONCILIATION_REQUIRED";

        if (operation != null) {
            if (operation.startsWith("media/"))
                uncertain = "MEDIA_RECONCILIATION_REQUIRED";
        }

        boolean dispatched = false;

        try {

            if (!CloudCustomerWriteRequest.allowed(operation))
                return customerFailure(
                    400,"INVALID_CUSTOMER_OPERATION"
                );

            if (payload == null)
                return customerFailure(
                    400,"INVALID_CUSTOMER_OPERATION"
                );

            if (token == null)
                return customerFailure(
                    401,"SESSION_REQUIRED"
                );

            if (identity == null)
                return customerFailure(
                    401,"SESSION_REQUIRED"
                );

            if (SystemClock.elapsedRealtime() >= deadline)
                return customerFailure(
                    401,"SESSION_REQUIRED"
                );

            if (expectedBinding == null)
                return customerFailure(
                    401,"SESSION_INVALID"
                );

            if (!expectedBinding.matches("[a-f0-9]{64}"))
                return customerFailure(
                    401,"SESSION_INVALID"
                );

            if (!expectedBinding.equals(text(identity,"binding")))
                return customerFailure(
                    401,"SESSION_INVALID"
                );

            final String expectedToken = token;
            final JSONObject original = copy(identity);

            try {

                CloudCustomerWriteRequest.prepare(
                    operation,payload,originalPart
                );

                if (CloudCustomerWriteRequest.hiddenField(
                    payload,expectedToken
                ))
                    return customerFailure(
                        400,"INVALID_CUSTOMER_OPERATION"
                    );

            } catch (Exception ignored) {

                return customerFailure(
                    400,"INVALID_CUSTOMER_OPERATION"
                );
            }

            // Existing fresh session verification.
            // No new login or session renewal mechanism.
            JSONObject verified = verifySession();

            if (verified == null)
                return customerFailure(
                    401,"SESSION_REVALIDATION_REQUIRED"
                );

            if (!Boolean.TRUE.equals(verified.opt("success")))
                return customerFailure(
                    401,"SESSION_REVALIDATION_REQUIRED"
                );

            if (identity == null)
                return customerFailure(
                    401,"SESSION_REVALIDATION_REQUIRED"
                );

            if (!expectedToken.equals(token))
                return customerFailure(
                    401,"SESSION_REVALIDATION_REQUIRED"
                );

            if (!sameScope(original,identity))
                return customerFailure(
                    401,"SESSION_REVALIDATION_REQUIRED"
                );

            if (!expectedBinding.equals(text(identity,"binding")))
                return customerFailure(
                    401,"SESSION_REVALIDATION_REQUIRED"
                );

            if (SystemClock.elapsedRealtime() >= deadline)
                return customerFailure(
                    401,"SESSION_REVALIDATION_REQUIRED"
                );

            final CloudCustomerWriteHttps.Scope initial =
                new CloudCustomerWriteHttps.Scope(
                    text(original,"ownerId"),
                    text(original,"businessId"),
                    text(original,"branchId"),
                    text(original,"binding")
                );

            dispatched = true;

            CloudCustomerWriteHttps.Result response =
                transport.executeCustomerWrite(
                    operation,payload,originalPart,
                    initial,expectedToken,
                    () -> {

                        if (identity == null)
                            return null;

                        if (!expectedToken.equals(token))
                            return null;

                        if (!sameScope(original,identity))
                            return null;

                        if (!expectedBinding.equals(
                            text(identity,"binding")
                        ))
                            return null;

                        if (SystemClock.elapsedRealtime() >= deadline)
                            return null;

                        return new CloudCustomerWriteHttps.Scope(
                            text(identity,"ownerId"),
                            text(identity,"businessId"),
                            text(identity,"branchId"),
                            text(identity,"binding")
                        );
                    }
                );

            if (identity == null)
                return customerFailure(503,uncertain);

            if (!expectedToken.equals(token))
                return customerFailure(503,uncertain);

            if (!sameScope(original,identity))
                return customerFailure(503,uncertain);

            if (!expectedBinding.equals(text(identity,"binding")))
                return customerFailure(503,uncertain);

            if (SystemClock.elapsedRealtime() >= deadline)
                return customerFailure(503,uncertain);

            if (response == null)
                return customerFailure(503,uncertain);

            if (response.body == null)
                return customerFailure(503,uncertain);

            if (CloudCustomerWriteRequest.hiddenField(
                response.body,expectedToken
            ))
                return customerFailure(503,uncertain);

            return new JSONObject()
                .put("httpStatus",response.httpStatus)
                .put("body",response.body);

        } catch (Exception ignored) {

            return customerFailure(
                503,
                dispatched
                    ? uncertain
                    : "CUSTOMER_WRITE_UNAVAILABLE"
            );
        }
    }

    synchronized boolean authorizeReceiptOperation(String expectedBinding) {
        try {
            if (expectedBinding == null
                || !expectedBinding.matches("[a-f0-9]{64}")
                || token == null
                || identity == null
                || SystemClock.elapsedRealtime() >= deadline
                || !expectedBinding.equals(text(identity,"binding"))) {
                return false;
            }

            final String expectedToken = token;
            final JSONObject original = copy(identity);
            JSONObject verified = verifySession();

            return verified != null
                && Boolean.TRUE.equals(verified.opt("success"))
                && identity != null
                && expectedToken.equals(token)
                && sameScope(original,identity)
                && expectedBinding.equals(text(identity,"binding"))
                && SystemClock.elapsedRealtime() < deadline;

        } catch (Exception ignored) {
            return false;
        }
    }

    synchronized JSONObject executeLoanRequest(
        String operation,
        String rawBody,
        String expectedBinding
    ) {

        final String uncertain = "LOAN_DRAFT_RECONCILIATION_REQUIRED";

        boolean dispatched = false;

        try {

            if (!CloudLoanHttps.allowed(operation))
                return customerFailure(
                    400,"INVALID_LOAN_REQUEST"
                );

            if (rawBody == null)
                return customerFailure(
                    400,"INVALID_LOAN_REQUEST"
                );

            if (token == null)
                return customerFailure(
                    401,"SESSION_REQUIRED"
                );

            if (identity == null)
                return customerFailure(
                    401,"SESSION_REQUIRED"
                );

            if (SystemClock.elapsedRealtime() >= deadline)
                return customerFailure(
                    401,"SESSION_REQUIRED"
                );

            if (expectedBinding == null)
                return customerFailure(
                    401,"SESSION_INVALID"
                );

            if (!expectedBinding.matches("[a-f0-9]{64}"))
                return customerFailure(
                    401,"SESSION_INVALID"
                );

            if (!expectedBinding.equals(text(identity,"binding")))
                return customerFailure(
                    401,"SESSION_INVALID"
                );

            final String expectedToken = token;
            final JSONObject original = copy(identity);

            if (!CloudLoanHttps.validRequest(
                operation,rawBody,expectedToken
            ))
                return customerFailure(
                    400,"INVALID_LOAN_REQUEST"
                );

            // Existing fresh session verification.
            // No new login or session renewal mechanism.
            JSONObject verified = verifySession();

            if (verified == null)
                return customerFailure(
                    401,"SESSION_REVALIDATION_REQUIRED"
                );

            if (!Boolean.TRUE.equals(verified.opt("success")))
                return customerFailure(
                    401,"SESSION_REVALIDATION_REQUIRED"
                );

            if (identity == null)
                return customerFailure(
                    401,"SESSION_REVALIDATION_REQUIRED"
                );

            if (!expectedToken.equals(token))
                return customerFailure(
                    401,"SESSION_REVALIDATION_REQUIRED"
                );

            if (!sameScope(original,identity))
                return customerFailure(
                    401,"SESSION_REVALIDATION_REQUIRED"
                );

            if (!expectedBinding.equals(text(identity,"binding")))
                return customerFailure(
                    401,"SESSION_REVALIDATION_REQUIRED"
                );

            if (SystemClock.elapsedRealtime() >= deadline)
                return customerFailure(
                    401,"SESSION_REVALIDATION_REQUIRED"
                );

            final CloudLoanHttps.Scope initial =
                new CloudLoanHttps.Scope(
                    text(original,"ownerId"),
                    text(original,"businessId"),
                    text(original,"branchId"),
                    text(original,"binding")
                );

            dispatched = true;

            CloudLoanHttps.Result response =
                transport.executeLoanRequest(
                    operation,rawBody,
                    initial,expectedToken,
                    () -> {

                        if (identity == null)
                            return null;

                        if (!expectedToken.equals(token))
                            return null;

                        if (!sameScope(original,identity))
                            return null;

                        if (!expectedBinding.equals(
                            text(identity,"binding")
                        ))
                            return null;

                        if (SystemClock.elapsedRealtime() >= deadline)
                            return null;

                        return new CloudLoanHttps.Scope(
                            text(identity,"ownerId"),
                            text(identity,"businessId"),
                            text(identity,"branchId"),
                            text(identity,"binding")
                        );
                    }
                );

            if (identity == null)
                return customerFailure(503,uncertain);

            if (!expectedToken.equals(token))
                return customerFailure(503,uncertain);

            if (!sameScope(original,identity))
                return customerFailure(503,uncertain);

            if (!expectedBinding.equals(text(identity,"binding")))
                return customerFailure(503,uncertain);

            if (SystemClock.elapsedRealtime() >= deadline)
                return customerFailure(503,uncertain);

            if (response == null)
                return customerFailure(503,uncertain);

            if (response.body == null)
                return customerFailure(503,uncertain);

            if (CloudLoanHttps.hidden(
                response.body,expectedToken
            ))
                return customerFailure(503,uncertain);

            return new JSONObject()
                .put("httpStatus",response.httpStatus)
                .put("body",response.body);

        } catch (Exception ignored) {

            return customerFailure(
                503,
                dispatched
                    ? uncertain
                    : "LOAN_REQUEST_UNAVAILABLE"
            );
        }
    }

    synchronized JSONObject verifySession() {

        if (logoutPending) {
            return fail("LOGOUT_UNCONFIRMED");
        }

        if (token == null) {

            return restoreStoredSession();
        }

        return checkSession(false);
    }

    synchronized JSONObject touchSession() {

        return checkSession(true);
    }

    private JSONObject checkSession(boolean renew) {

        if (logoutPending) {
            return fail("LOGOUT_UNCONFIRMED");
        }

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

                clearResumeRecord();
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

                clearResumeRecord();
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

        // PAISARULE_R37N_ANDROID_RESUME_RENEWAL
        // Reopen is activity only after server verification.

        JSONObject checked = verifySession();

        String status = text(checked,"status");

        if (
            logoutPending &&
            "LOGOUT_UNCONFIRMED".equals(status)
        ) {
            JSONObject completed = logout();

            if (
                completed.optBoolean("success",false) &&
                "OWNER_LOGGED_OUT".equals(
                    text(completed,"status")
                )
            ) {
                return result(true,"NO_LOCAL_SESSION");
            }

            return completed;
        }

        if (
            "SESSION_REQUIRED".equals(status) ||
            "SESSION_INVALID".equals(status) ||
            "OWNER_SESSION_INVALID".equals(status) ||
            "SESSION_EXPIRED".equals(status)
        ) {

            return result(
                true,"NO_LOCAL_SESSION"
            );
        }

        if (
            !checked.optBoolean("success",false) ||
            !"OWNER_SESSION_VALID".equals(status)
        ) {

            return checked;
        }

        JSONObject renewed = touchSession();

        String renewedStatus =
            text(renewed,"status");

        if (
            renewed.optBoolean("success",false) &&
            "OWNER_SESSION_RENEWED".equals(renewedStatus)
        ) {

            String[] identityFields = {
                "ownerId",
                "businessId",
                "branchId",
                "username",
                "loginAt"
            };

            for (String field : identityFields) {

                String before = text(checked,field);
                String after = text(renewed,field);

                if (
                    before.isEmpty() ||
                    !before.equals(after)
                ) {
                    return fail(
                        "SESSION_SCOPE_MISMATCH"
                    );
                }
            }

            try {

                JSONObject recovered =
                    new JSONObject(renewed.toString());

                recovered.put(
                    "status",
                    "OWNER_SESSION_VALID"
                );

                return recovered;

            } catch (Exception error) {

                return fail(
                    "SESSION_UNAVAILABLE"
                );
            }
        }

        if (
            "SESSION_REQUIRED".equals(renewedStatus) ||
            "SESSION_INVALID".equals(renewedStatus) ||
            "OWNER_SESSION_INVALID".equals(renewedStatus) ||
            "SESSION_EXPIRED".equals(renewedStatus)
        ) {

            return result(
                true,"NO_LOCAL_SESSION"
            );
        }

        // Retain only the already verified server expiry.
        // Never calculate a new expiry on the device.

        if (
            "SESSION_UNAVAILABLE".equals(renewedStatus) ||
            "OWNER_AUTH_UNAVAILABLE".equals(renewedStatus) ||
            "REQUEST_IN_PROGRESS".equals(renewedStatus)
        ) {

            return checked;
        }

        return renewed;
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

            rememberResume();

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

        return !hasSavedResume() && token == null && identity == null &&
            recovery == null &&
            challenge == null;
    }

    private boolean persistPendingLogout() {
        if (resumeVault == null || token == null) {
            return false;
        }

        byte[] bytes = null;

        try {
            JSONObject saved = readResumeRecord();

            if (saved == null) {
                if (identity == null) {
                    return false;
                }

                saved = new JSONObject();
                saved.put("version",1);
                saved.put("sessionToken",token);

                for (String key : new String[] {
                    "ownerId",
                    "businessId",
                    "branchId",
                    "username",
                    "loginAt"
                }) {
                    saved.put(key,text(identity,key));
                }
            }

            if (!token.equals(text(saved,"sessionToken"))) {
                return false;
            }

            saved.put("logoutPending",true);

            bytes = saved.toString().getBytes(
                StandardCharsets.UTF_8
            );

            resumeVault.write(
                CloudSecureVault.Slot.SESSION,
                bytes
            );

            JSONObject confirmed = readResumeRecord();

            return confirmed != null &&
                token.equals(text(confirmed,"sessionToken")) &&
                Boolean.TRUE.equals(
                    confirmed.opt("logoutPending")
                );

        } catch (Exception ignored) {
            android.util.Log.w(
                "PAISARULE_SESSION",
                "PENDING_LOGOUT_STORAGE_UNAVAILABLE"
            );

            return false;

        } finally {
            if (bytes != null) {
                java.util.Arrays.fill(bytes,(byte)0);
            }
        }
    }

    private void discardUnmarkedResume() {
        try {
            JSONObject saved = readResumeRecord();

            if (
                saved != null &&
                token != null &&
                token.equals(text(saved,"sessionToken")) &&
                !saved.optBoolean("logoutPending",false)
            ) {
                // Do not allow an old active record to restore
                // if the pending marker could not be written.
                clearResumeRecord();
            }
        } catch (Exception ignored) {
            android.util.Log.w(
                "PAISARULE_SESSION",
                "PENDING_LOGOUT_STORAGE_UNAVAILABLE"
            );
        }
    }

    synchronized JSONObject logout() {

        if (token == null) {
            return fail("SESSION_REQUIRED");
        }

        logoutPending = true;

        boolean persisted = persistPendingLogout();

        // Business authorization ends immediately.
        // Only private revocation authority remains.
        identity = null;
        deadline = 0;
        recovery = null;
        challenge = null;

        boolean revoked = false;

        try {
            revoked = revoke(token);

        } catch (Exception ignored) {
            revoked = false;
        }

        if (!revoked) {
            if (!persisted) {
                discardUnmarkedResume();
            }

            return fail("LOGOUT_UNCONFIRMED");
        }

        clearResumeRecord();
        clear();

        return result(
            true,"OWNER_LOGGED_OUT"
        );
    }
}