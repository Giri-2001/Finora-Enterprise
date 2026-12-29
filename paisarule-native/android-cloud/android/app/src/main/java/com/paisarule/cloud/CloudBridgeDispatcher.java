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

    private volatile boolean closed;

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

            auth.attachResumeVault(vault);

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

    private static boolean settingsSection(String section) {

        return "BUSINESS".equals(section) ||
            "BRANCH".equals(section) ||
            "OWNER".equals(section) ||
            "NUMBERING".equals(section) ||
            "GOLD_STORAGE".equals(section) ||
            "GOLD_CUSTODY".equals(section);
    }

    private static JSONObject settingsFailure(
        int code,
        String error
    ) {
        try {
            return new JSONObject()
                .put("httpStatus",code)
                .put("body",new JSONObject()
                    .put("success",false)
                    .put("errorCode",error));
        } catch (Exception ignored) {
            throw new IllegalStateException(
                "SETTINGS_RESULT_FAILED"
            );
        }
    }

    private static boolean photoList(
        JSONObject input,
        String key,
        int maximum
    ) {

        org.json.JSONArray photos =
            input.optJSONArray(key);

        if (
            photos == null ||
            photos.length() > maximum
        ) {
            return false;
        }

        for (int i=0; i<photos.length(); i++) {

            Object value = photos.opt(i);

            if (!(value instanceof String)) {
                return false;
            }

            String photo = (String)value;

            int comma = photo.indexOf(',');

            if (comma < 0 || comma + 1 >= photo.length()) {
                return false;
            }

            String prefix = photo.substring(0,comma);

            if (
                !"data:image/jpeg;base64".equals(prefix) &&
                !"data:image/png;base64".equals(prefix) &&
                !"data:image/webp;base64".equals(prefix)
            ) {
                return false;
            }

            int padding = 0;

            for (int j=comma+1; j<photo.length(); j++) {

                char c = photo.charAt(j);

                if (c == '=') {

                    if (++padding > 2) {
                        return false;
                    }

                } else {

                    boolean valid =
                        (c >= 'A' && c <= 'Z') ||
                        (c >= 'a' && c <= 'z') ||
                        (c >= '0' && c <= '9') ||
                        c == '+' || c == '/';

                    if (!valid || padding != 0) {
                        return false;
                    }
                }
            }
        }

        return true;
    }

    private static boolean integerValue(
        Object value,
        long minimum,
        long maximum
    ) {

        if (
            !(value instanceof Integer) &&
            !(value instanceof Long)
        ) {
            return false;
        }

        long n = ((Number)value).longValue();

        return n >= minimum && n <= maximum;
    }

    private static boolean jsTrimCharacter(char c) {

        return (c >= 0x0009 && c <= 0x000D) ||
            c == 0x0020 ||
            c == 0x00A0 ||
            c == 0x1680 ||
            (c >= 0x2000 && c <= 0x200A) ||
            c == 0x2028 ||
            c == 0x2029 ||
            c == 0x202F ||
            c == 0x205F ||
            c == 0x3000 ||
            c == 0xFEFF;
    }

    private static String jsContactTrim(String value) {

        int start = 0;
        int end = value.length();

        while (
            start < end &&
            jsTrimCharacter(value.charAt(start))
        ) {
            start++;
        }

        while (
            end > start &&
            jsTrimCharacter(value.charAt(end - 1))
        ) {
            end--;
        }

        return value.substring(start,end);
    }

    private static JSONObject contactPhotoPayload(
        JSONObject input,
        String photoField,
        String[] fields,
        int[] limits
    ) throws Exception {

        JSONObject output = new JSONObject()
            .put("revision",input.opt("revision"))
            .put(photoField,input.optJSONArray(photoField));

        for (int i=0; i<fields.length; i++) {

            Object raw = input.opt(fields[i]);

            if (!(raw instanceof String)) {
                return null;
            }

            String value = (String)raw;

            if (
                value.length() > limits[i] ||
                value.indexOf(0) >= 0
            ) {
                return null;
            }

            output.put(
                fields[i],
                jsContactTrim(value)
            );
        }

        return output;
    }


    private static JSONObject settingsPayload(
        String section,
        JSONObject input
    ) throws Exception {

        if (input == null) return null;

        if ("GOLD_STORAGE".equals(section)) {

            if (!keys(input,"revision","settings")) {
                return null;
            }

            Object revision = input.opt("revision");

            if (!input.isNull("revision")) {

                if (
                    !(revision instanceof String) ||
                    !((String)revision).matches("[1-9][0-9]{0,18}")
                ) {
                    return null;
                }

                try {
                    Long.parseLong((String)revision);
                } catch (NumberFormatException invalid) {
                    return null;
                }
            }

            JSONObject configuration =
                input.optJSONObject("settings");

            if (
                configuration == null ||
                !keys(
                    configuration,
                    "rooms","lockers","racks",
                    "updatedAt","updatedBy"
                ) ||
                !(configuration.opt("updatedAt") instanceof String) ||
                !(configuration.opt("updatedBy") instanceof String) ||
                text(configuration,"updatedAt").trim().isEmpty() ||
                text(configuration,"updatedBy").trim().isEmpty()
            ) {
                return null;
            }

            for (String group : new String[]{
                "rooms","lockers","racks"
            }) {

                org.json.JSONArray rows =
                    configuration.optJSONArray(group);

                if (rows == null) {
                    return null;
                }

                for (int i=0; i<rows.length(); i++) {

                    JSONObject row = rows.optJSONObject(i);

                    if (row == null) {
                        return null;
                    }

                    java.util.Iterator<String> names =
                        row.keys();

                    while (names.hasNext()) {

                        String name = names.next();
                        Object value = row.opt(name);

                        if (
                            !name.matches(
                                "id|roomId|lockerId|roomName|roomNumber|lockerName|lockerNumber|rackName|rackNumber|lockerCount|rackCount|defaultRackCapacity|capacity|status|createdAt|updatedAt"
                            ) ||
                            !(value instanceof String ||
                              value instanceof Number)
                        ) {
                            return null;
                        }
                    }
                }
            }

            return new JSONObject(input.toString());
        }

        if ("NUMBERING".equals(section)) {

            return keys(input,"startingCustomerNumber") &&
                integerValue(
                    input.opt("startingCustomerNumber"),
                    1,991000
                )
                ? new JSONObject(input.toString())
                : null;
        }

        if (!integerValue(
            input.opt("revision"),
            0,9007199254740991L
        )) {
            return null;
        }

        // PAISARULE R199S102 - Contact transport.
        // Accept full contacts or legacy photo-only payload.

        if ("BRANCH".equals(section)) {

            if (!photoList(input,"officePhotos",3)) {
                return null;
            }

            if (keys(input,"officePhotos","revision")) {
                return new JSONObject(input.toString());
            }

            if (!keys(
                input,
                "officePhotos","revision",
                "address","phone","email"
            )) {
                return null;
            }

            return contactPhotoPayload(
                input,
                "officePhotos",
                new String[]{"address","phone","email"},
                new int[]{4000,64,320}
            );
        }

        if ("OWNER".equals(section)) {

            if (!photoList(input,"ownerPhotos",2)) {
                return null;
            }

            if (keys(input,"ownerPhotos","revision")) {
                return new JSONObject(input.toString());
            }

            if (!keys(
                input,
                "ownerPhotos","revision",
                "phone","email"
            )) {
                return null;
            }

            return contactPhotoPayload(
                input,
                "ownerPhotos",
                new String[]{"phone","email"},
                new int[]{64,320}
            );
        }

        if (
            !"BUSINESS".equals(section) ||
            !keys(
                input,
                "address","phone","email","gst","revision"
            )
        ) {
            return null;
        }

        String[] fields = {
            "address","phone","email","gst"
        };

        int[] limits = {4000,64,320,64};

        JSONObject output = new JSONObject()
            .put("revision",input.opt("revision"));

        for (int i=0; i<fields.length; i++) {

            Object value = input.opt(fields[i]);

            if (!(value instanceof String)) {
                return null;
            }

            String field = (String)value;

            if (
                field.length() > limits[i] ||
                field.indexOf('\u0000') >= 0
            ) {
                return null;
            }

            output.put(fields[i],field.trim());
        }

        return output;
    }

    // TASK5 G1-D3B: private photo-only concurrent dispatch.
    JSONObject executeParallelCustomerPhoto(JSONObject input) {

        if (Looper.myLooper() == Looper.getMainLooper())
            return fail("MAIN_THREAD_OPERATION_DENIED");

        if (closed)
            return fail("BRIDGE_CLOSED");

        try {
            if (input == null ||
                input.toString().getBytes(
                    java.nio.charset.StandardCharsets.UTF_8
                ).length > 4096 ||
                !keys(input,"mediaId","binding") ||
                !(input.opt("mediaId") instanceof String) ||
                !(input.opt("binding") instanceof String) ||
                !CloudHttpsTransport.validPhotoId(
                    text(input,"mediaId")
                ) ||
                !text(input,"binding").matches("[a-f0-9]{64}"))
                return settingsFailure(
                    400,"IPC_INVALID_ARGUMENTS"
                );

            JSONObject output = auth.executeCustomerPhoto(
                text(input,"mediaId"),
                text(input,"binding")
            );

            if (closed)
                return fail("BRIDGE_CLOSED");

            return output;

        } catch (Exception ignored) {
            return fail("NATIVE_OPERATION_UNAVAILABLE");
        }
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

            // Settings-specific bounded operations.
            // All other operations retain the 4096-byte limit.

            if (
                "settings.read".equals(operation) ||
                "settings.save".equals(operation)
            ) {

                boolean save =
                    "settings.save".equals(operation);

                if (
                    !keys(
                        input,
                        save
                            ? new String[]{"section","payload","binding"}
                            : new String[]{"section","binding"}
                    )
                ) {
                    return settingsFailure(
                        400,"IPC_INVALID_ARGUMENTS"
                    );
                }

                String section = text(input,"section");

                String expectedBinding = text(input,"binding");

                if (
                    !(input.opt("binding") instanceof String) ||
                    expectedBinding == null ||
                    !expectedBinding.matches("[a-f0-9]{64}")
                ) {
                    return settingsFailure(
                        400,"INVALID_SESSION_BINDING"
                    );
                }

                if (
                    !settingsSection(section) ||
                    (save && "GOLD_CUSTODY".equals(section))
                ) {
                    return settingsFailure(
                        400,"SETTINGS_OPERATION_DENIED"
                    );
                }

                if (!save) {
                    return auth.executeSettings(
                        section,false,null,expectedBinding
                    );
                }

                JSONObject payload =
                    input.optJSONObject("payload");

                if (payload == null) {
                    return settingsFailure(
                        400,"INVALID_SETTINGS_INPUT"
                    );
                }

                int limit =
                    "BRANCH".equals(section) ||
                    "OWNER".equals(section)
                        ? 22 * 1024 * 1024
                        : 32 * 1024;

                if (
                    payload.toString().getBytes(
                        java.nio.charset.StandardCharsets.UTF_8
                    ).length > limit
                ) {
                    return settingsFailure(
                        413,"REQUEST_BODY_TOO_LARGE"
                    );
                }

                JSONObject checked =
                    settingsPayload(section,payload);

                if (checked == null) {
                    return settingsFailure(
                        400,"INVALID_SETTINGS_INPUT"
                    );
                }

                return auth.executeSettings(
                    section,true,checked,expectedBinding
                );
            }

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

                // TASK3 R37H4B - narrow native Customer write dispatch.
                case "customer.write": {

                    if (!(input.opt("operation") instanceof String))
                        return settingsFailure(
                            400,"IPC_INVALID_ARGUMENTS"
                        );

                    if (!(input.opt("binding") instanceof String))
                        return settingsFailure(
                            400,"IPC_INVALID_ARGUMENTS"
                        );

                    final String selected =
                        text(input,"operation");

                    final String expectedBinding =
                        text(input,"binding");

                    final JSONObject payload =
                        input.optJSONObject("payload");

                    if (!CloudCustomerWriteRequest.allowed(selected))
                        return settingsFailure(
                            400,"IPC_INVALID_ARGUMENTS"
                        );

                    if (!expectedBinding.matches("[a-f0-9]{64}"))
                        return settingsFailure(
                            400,"IPC_INVALID_ARGUMENTS"
                        );

                    if (payload == null)
                        return settingsFailure(
                            400,"IPC_INVALID_ARGUMENTS"
                        );

                    byte[] originalPart = null;

                    if ("media/part".equals(selected)) {

                        if (!keys(
                            input,
                            "operation",
                            "payload",
                            "binding",
                            "partBase64"
                        ))
                            return settingsFailure(
                                400,"IPC_INVALID_ARGUMENTS"
                            );

                        if (!(input.opt("partBase64") instanceof String))
                            return settingsFailure(
                                400,"IPC_INVALID_ARGUMENTS"
                            );

                        final String base64 =
                            text(input,"partBase64");

                        final int maxEncoded =
                            ((CloudCustomerWriteRequest.PART_BYTES+2)/3)*4;

                        if (base64.isEmpty())
                            return settingsFailure(
                                400,"IPC_INVALID_ARGUMENTS"
                            );

                        if (base64.length() > maxEncoded)
                            return settingsFailure(
                                400,"IPC_INVALID_ARGUMENTS"
                            );

                        if (base64.length()%4 != 0)
                            return settingsFailure(
                                400,"IPC_INVALID_ARGUMENTS"
                            );

                        try {

                            originalPart =
                                android.util.Base64.decode(
                                    base64,
                                    android.util.Base64.NO_WRAP
                                );

                            if (originalPart.length < 1)
                                return settingsFailure(
                                    400,"IPC_INVALID_ARGUMENTS"
                                );

                            if (originalPart.length >
                                    CloudCustomerWriteRequest.PART_BYTES)
                                return settingsFailure(
                                    400,"IPC_INVALID_ARGUMENTS"
                                );

                            String canonical =
                                android.util.Base64.encodeToString(
                                    originalPart,
                                    android.util.Base64.NO_WRAP
                                );

                            if (!canonical.equals(base64))
                                return settingsFailure(
                                    400,"IPC_INVALID_ARGUMENTS"
                                );

                        } catch (IllegalArgumentException ignored) {

                            return settingsFailure(
                                400,"IPC_INVALID_ARGUMENTS"
                            );
                        }

                    } else {

                        if (!keys(
                            input,
                            "operation",
                            "payload",
                            "binding"
                        ))
                            return settingsFailure(
                                400,"IPC_INVALID_ARGUMENTS"
                            );
                    }

                    // Validate exact operation fields and binary SHA
                    // before entering privileged Owner session logic.
                    try {

                        CloudCustomerWriteRequest.prepare(
                            selected,payload,originalPart
                        );

                    } catch (Exception ignored) {

                        return settingsFailure(
                            400,"IPC_INVALID_ARGUMENTS"
                        );
                    }

                    return auth.executeCustomerWrite(
                        selected,
                        payload,
                        originalPart,
                        expectedBinding
                    );
                }

                // TASK4 - Restricted native Loan dispatch.
                case "receipt.authorize": {
                    if (!keys(input,"binding"))
                        return fail("RECEIPT_ARGUMENTS_DENIED");

                    if (!(input.opt("binding") instanceof String))
                        return fail("RECEIPT_ARGUMENTS_DENIED");

                    final String expectedBinding =
                        (String)input.opt("binding");

                    if (!auth.authorizeReceiptOperation(expectedBinding))
                        return fail("RECEIPT_SESSION_DENIED");

                    return new JSONObject()
                        .put("success",true)
                        .put("status","RECEIPT_AUTHORIZED");
                }

                case "loan.request": {

                    if (!keys(input,"operation","rawBody","binding"))
                        return settingsFailure(
                            400,"IPC_INVALID_ARGUMENTS"
                        );

                    if (!(input.opt("operation") instanceof String))
                        return settingsFailure(
                            400,"IPC_INVALID_ARGUMENTS"
                        );

                    if (!(input.opt("rawBody") instanceof String))
                        return settingsFailure(
                            400,"IPC_INVALID_ARGUMENTS"
                        );

                    if (!(input.opt("binding") instanceof String))
                        return settingsFailure(
                            400,"IPC_INVALID_ARGUMENTS"
                        );

                    final String requested =
                        (String)input.opt("operation");

                    final String selected;

                    switch (requested) {
                        case "collection-list":
                            selected = "collections/list";
                            break;
                        case "collection-quote":
                            selected = "collections/quote";
                            break;
                        case "collection-save":
                            selected = "collections/save";
                            break;
                        case "collection-recover":
                            selected = "collections/recover";
                            break;
                        default:
                            selected = requested;
                    }

                    final String rawBody =
                        (String)input.opt("rawBody");

                    final String expectedBinding =
                        (String)input.opt("binding");

                    if (!CloudLoanHttps.allowed(selected))
                        return settingsFailure(
                            400,"IPC_INVALID_ARGUMENTS"
                        );

                    if (rawBody.isEmpty())
                        return settingsFailure(
                            400,"IPC_INVALID_ARGUMENTS"
                        );

                    if (rawBody.length() > 11206656 ||
                        ("notification-customer".equals(selected) &&
                         rawBody.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 8192) ||
                        (selected.startsWith("collections/") &&
                         rawBody.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 32768))
                        return settingsFailure(
                            400,"IPC_INVALID_ARGUMENTS"
                        );

                    if (!expectedBinding.matches("[a-f0-9]{64}"))
                        return settingsFailure(
                            400,"IPC_INVALID_ARGUMENTS"
                        );

                    return auth.executeLoanRequest(
                        selected,rawBody,expectedBinding
                    );
                }

                case "customer.photo":

                    if(!keys(input,"mediaId","binding")||
                       !(input.opt("mediaId") instanceof String)||
                       !(input.opt("binding") instanceof String)||
                       !CloudHttpsTransport.validPhotoId(text(input,"mediaId"))||
                       !text(input,"binding").matches("[a-f0-9]{64}"))
                        return settingsFailure(400,"IPC_INVALID_ARGUMENTS");

                    return auth.executeCustomerPhoto(
                        text(input,"mediaId"),text(input,"binding")
                    );

                case "customer.read":
                    if (!keys(input,"query","binding") || !(input.opt("binding") instanceof String) ||
                        !text(input,"binding").matches("[a-f0-9]{64}") || input.optJSONObject("query") == null) {
                        return settingsFailure(400,"IPC_INVALID_ARGUMENTS");
                    }
                    return auth.executeCustomerRead(input.optJSONObject("query"),text(input,"binding"));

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

                case "auth.navigation.read":

                    return keys(input)
                        ? auth.getResumeNavigation()
                        : fail("IPC_INVALID_ARGUMENTS");

                case "auth.navigation.save":

                    return keys(
                        input,
                        "page",
                        "collectionStudioOpen"
                    )
                        ? auth.saveResumeNavigation(input)
                        : fail("IPC_INVALID_ARGUMENTS");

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