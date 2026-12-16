package com.paisarule.cloud;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;

final class CloudSavedAccounts {

    private static final int MAX_ACCOUNTS = 100;

    private static final String UUID =
        "[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-" +
        "[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-" +
        "[a-fA-F0-9]{12}";

    private static final String ID =
        "[a-f0-9]{64}";

    private static final String USERNAME =
        "[a-z0-9._]{3,64}";

    private static final String[] PUBLIC_FIELDS = {
        "id",
        "username",
        "ownerId",
        "businessId",
        "branchId",
        "ownerName",
        "businessName",
        "branchName"
    };

    private final CloudSecureVault vault;

    private final CloudOwnerAuthController auth;

    CloudSavedAccounts(
        CloudSecureVault vault,
        CloudOwnerAuthController auth
    ) {

        if (vault == null || auth == null) {

            throw new IllegalArgumentException(
                "NATIVE_DEPENDENCY_REQUIRED"
            );
        }

        this.vault = vault;
        this.auth = auth;
    }

    private static JSONObject result(
        boolean success,
        String status
    ) {

        try {

            return new JSONObject()
                .put("success",success)
                .put("status",status);

        } catch (Exception failure) {

            throw new IllegalStateException(
                "RESULT_CREATION_FAILED"
            );
        }
    }

    private static JSONObject fail(String status) {

        return result(false,status);
    }

    private static String text(
        JSONObject object,
        String field
    ) {

        Object value = object.opt(field);

        return value instanceof String
            ? (String) value
            : "";
    }

    private static boolean noControls(String value) {

        for (int i=0; i<value.length(); i++) {

            char c = value.charAt(i);

            if (c < 32 || c == 127) {
                return false;
            }
        }

        return true;
    }

    private static boolean validPassword(
        String password
    ) {

        return password != null &&
            password.length() >= 12 &&
            password.length() <= 128 &&
            password.getBytes(
                StandardCharsets.UTF_8
            ).length <= 256 &&
            noControls(password);
    }

    private static boolean validName(String value) {

        return !value.isEmpty() &&
            value.length() <= 256 &&
            value.equals(value.trim()) &&
            noControls(value);
    }

    private static boolean verified(JSONObject data) {

        return Boolean.TRUE.equals(
            data.opt("success")
        ) &&
        "OWNER_SESSION_VALID".equals(
            text(data,"status")
        ) &&
        "OWNER".equals(
            text(data,"role")
        );
    }

    private static String accountId(
        JSONObject account
    ) throws Exception {

        String key = new JSONArray()
            .put(text(account,"branchId"))
            .put(text(account,"ownerId"))
            .put(text(account,"username"))
            .toString();

        byte[] digest = MessageDigest
            .getInstance("SHA-256")
            .digest(
                key.getBytes(
                    StandardCharsets.UTF_8
                )
            );

        StringBuilder output =
            new StringBuilder();

        for (byte value : digest) {

            output.append(
                String.format(
                    Locale.US,
                    "%02x",
                    value & 255
                )
            );
        }

        return output.toString();
    }

    private static void validateLegacyRecord(
        JSONObject account
    ) throws Exception {

        if (
            account.length() != 9 ||
            !text(account,"username").matches(USERNAME) ||
            !text(account,"id").matches(ID) ||
            !validPassword(text(account,"password"))
        ) {

            throw new IllegalStateException(
                "INVALID_SAVED_ACCOUNT"
            );
        }

        for (String key : new String[] {
            "ownerId",
            "businessId",
            "branchId"
        }) {

            if (!text(account,key).matches(UUID)) {

                throw new IllegalStateException(
                    "INVALID_ACCOUNT_SCOPE"
                );
            }
        }

        for (String key : new String[] {
            "ownerName",
            "businessName",
            "branchName"
        }) {

            if (!validName(text(account,key))) {

                throw new IllegalStateException(
                    "INVALID_ACCOUNT_METADATA"
                );
            }
        }

        if (
            !accountId(account).equals(
                text(account,"id")
            )
        ) {

            throw new IllegalStateException(
                "ACCOUNT_ID_MISMATCH"
            );
        }
    }

        private static String metadataTimestamp() {

        java.text.SimpleDateFormat format =
            new java.text.SimpleDateFormat(
                "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
                java.util.Locale.US
            );

        format.setTimeZone(
            java.util.TimeZone.getTimeZone("UTC")
        );

        format.setLenient(false);

        return format.format(new java.util.Date());
    }

    private static void validateRecord(
        JSONObject account
    ) throws Exception {

        if (!account.has("savedAt")) {

            validateLegacyRecord(account);
            return;
        }

        Object timestamp = account.get("savedAt");

        if (!(timestamp instanceof String)) {

            throw new IllegalStateException(
                "INVALID_SAVED_TIMESTAMP"
            );
        }

        String savedAt = (String) timestamp;

        if (
            savedAt.length() < 20 ||
            savedAt.length() > 40
        ) {

            throw new IllegalStateException(
                "INVALID_SAVED_TIMESTAMP"
            );
        }

        String canonical = savedAt;

        // Preserve valid existing UTC timestamps.
        // Normalize fractional seconds for API 24 parsing.

        if (canonical.matches(
            "[0-9]{4}-[0-9]{2}-[0-9]{2}T" +
            "[0-9]{2}:[0-9]{2}:[0-9]{2}Z"
        )) {

            canonical = canonical.substring(
                0, canonical.length()-1
            ) + ".000Z";

        } else if (canonical.matches(
            "[0-9]{4}-[0-9]{2}-[0-9]{2}T" +
            "[0-9]{2}:[0-9]{2}:[0-9]{2}" +
            "\\.[0-9]{1,9}Z"
        )) {

            int dot = canonical.indexOf('.');

            String fraction = canonical.substring(
                dot+1,canonical.length()-1
            );

            fraction = (fraction + "000").substring(0,3);

            canonical = canonical.substring(
                0,dot+1
            ) + fraction + "Z";

        } else {

            throw new IllegalStateException(
                "INVALID_SAVED_TIMESTAMP"
            );
        }

        java.text.SimpleDateFormat parser =
            new java.text.SimpleDateFormat(
                "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
                java.util.Locale.US
            );

        parser.setTimeZone(
            java.util.TimeZone.getTimeZone("UTC")
        );

        parser.setLenient(false);

        java.text.ParsePosition position =
            new java.text.ParsePosition(0);

        java.util.Date parsed =
            parser.parse(canonical,position);

        if (
            parsed == null ||
            position.getIndex() != canonical.length() ||
            !parser.format(parsed).equals(canonical)
        ) {

            throw new IllegalStateException(
                "INVALID_SAVED_TIMESTAMP"
            );
        }

        // Preserve the complete legacy schema validation.
        // Remove metadata only from this temporary copy.
        JSONObject legacy = new JSONObject();

        java.util.Iterator<String> keys = account.keys();

        while (keys.hasNext()) {

            String name = keys.next();

            if (!"savedAt".equals(name)) {

                legacy.put(name,account.get(name));
            }
        }

        validateLegacyRecord(legacy);
    }
private JSONArray load() throws Exception {

        byte[] bytes = vault.read(
            CloudSecureVault.Slot.SAVED_ACCOUNTS
        );

        if (bytes == null) {

            return new JSONArray();
        }

        try {

            JSONTokener parser = new JSONTokener(
                new String(
                    bytes,
                    StandardCharsets.UTF_8
                )
            );

            Object value = parser.nextValue();

            if (
                !(value instanceof JSONArray) ||
                parser.nextClean() != 0
            ) {

                throw new IllegalStateException(
                    "INVALID_ACCOUNT_STORAGE"
                );
            }

            JSONArray accounts = (JSONArray) value;

            if (accounts.length() > MAX_ACCOUNTS) {

                throw new IllegalStateException(
                    "ACCOUNT_LIMIT_EXCEEDED"
                );
            }

            HashSet<String> ids = new HashSet<>();

            for (int i=0; i<accounts.length(); i++) {

                JSONObject account =
                    accounts.getJSONObject(i);

                validateRecord(account);

                if (!ids.add(text(account,"id"))) {

                    throw new IllegalStateException(
                        "DUPLICATE_ACCOUNT_ID"
                    );
                }
            }

                        boolean metadataMigrated = false;

            for (int i=0; i<accounts.length(); i++) {

                JSONObject account =
                    accounts.getJSONObject(i);

                if (!account.has("savedAt")) {

                    // Original saved date was not recorded.
                    // Use the actual metadata migration time.
                    account.put(
                        "savedAt",
                        metadataTimestamp()
                    );

                    validateRecord(account);

                    metadataMigrated = true;
                }
            }

            if (metadataMigrated) {

                // Preserve credentials through the same
                // encrypted, atomic native storage path.
                persist(accounts);
            }

            return accounts;

        } finally {

            Arrays.fill(bytes,(byte)0);
        }
    }

    private void persist(JSONArray accounts)
        throws Exception {

        if (accounts.length() > MAX_ACCOUNTS) {

            throw new IllegalStateException(
                "ACCOUNT_LIMIT_EXCEEDED"
            );
        }

        byte[] bytes = accounts.toString()
            .getBytes(StandardCharsets.UTF_8);

        try {

            vault.write(
                CloudSecureVault.Slot.SAVED_ACCOUNTS,
                bytes
            );

        } finally {

            Arrays.fill(bytes,(byte)0);
        }
    }

    private static JSONObject publicRecord(
        JSONObject account
    ) throws Exception {

        JSONObject safe = new JSONObject();

        for (String field : PUBLIC_FIELDS) {

            safe.put(
                field,
                text(account,field)
            );
        }

                safe.put(
            "branchLabel",
            text(account,"branchName")
        );

        safe.put(
            "savedAt",
            text(account,"savedAt")
        );

        return safe;
    }

    synchronized JSONObject list() {

        try {

            JSONArray accounts = load();

            JSONArray safe = new JSONArray();

            for (int i=0; i<accounts.length(); i++) {

                safe.put(
                    publicRecord(
                        accounts.getJSONObject(i)
                    )
                );
            }

            return result(
                true,
                "SAVED_ACCOUNTS_READY"
            ).put("accounts",safe);

        } catch (Exception ignored) {

            return fail(
                "SAVED_ACCOUNTS_UNAVAILABLE"
            );
        }
    }

    synchronized JSONObject rememberAndLogin(
        String username,
        String password,
        boolean remember
    ) {

        synchronized (auth) {

            JSONObject login =
                auth.login(username,password);

            if (!verified(login) || !remember) {

                return login;
            }

            try {

                if (
                    !validPassword(password) ||
                    !username.equals(
                        text(login,"username")
                    )
                ) {

                    throw new IllegalStateException(
                        "ACCOUNT_IDENTITY_MISMATCH"
                    );
                }

                JSONObject account =
                    new JSONObject();

                for (String field : PUBLIC_FIELDS) {

                    if (!"id".equals(field)) {

                        account.put(
                            field,
                            text(login,field)
                        );
                    }
                }

                account.put(
                    "id",
                    accountId(account)
                );

                account.put(
                    "password",
                    password
                );

                account.put(
                    "savedAt",
                    metadataTimestamp()
                );

                validateRecord(account);

                JSONArray current = load();

                JSONArray next = new JSONArray();

                boolean replaced = false;

                for (int i=0; i<current.length(); i++) {

                    JSONObject existing =
                        current.getJSONObject(i);

                    if (
                        text(existing,"id").equals(
                            text(account,"id")
                        )
                    ) {

                        next.put(account);

                        replaced = true;

                    } else {

                        next.put(existing);
                    }
                }

                if (!replaced) {

                    if (
                        current.length() >=
                        MAX_ACCOUNTS
                    ) {

                        throw new IllegalStateException(
                            "ACCOUNT_LIMIT_EXCEEDED"
                        );
                    }

                    next.put(account);
                }

                persist(next);

                login.put(
                    "savedAccountStatus",
                    "SAVED_ACCOUNT_UPDATED"
                );

                return login;

            } catch (Exception ignored) {

                // Login success is not a storage success.
                // Do not discard the verified server session.

                try {

                    login.put(
                        "savedAccountStatus",
                        "SAVED_ACCOUNT_NOT_REMEMBERED"
                    );

                } catch (Exception ignoredAgain) {}

                return login;
            }
        }
    }

    synchronized JSONObject loginSaved(String id) {

        if (id == null || !id.matches(ID)) {

            return fail("INVALID_SAVED_ACCOUNT_ID");
        }

        synchronized (auth) {

            JSONObject selected = null;

            try {

                JSONArray current = load();

                for (int i=0; i<current.length(); i++) {

                    JSONObject account =
                        current.getJSONObject(i);

                    if (id.equals(text(account,"id"))) {

                        selected = account;

                        break;
                    }
                }

            } catch (Exception ignored) {

                return fail(
                    "SAVED_ACCOUNTS_UNAVAILABLE"
                );
            }

            if (selected == null) {

                return fail("SAVED_ACCOUNT_NOT_FOUND");
            }

            JSONObject login = auth.login(
                text(selected,"username"),
                text(selected,"password")
            );

            if (
                "ALREADY_LOGGED_IN".equals(
                    text(login,"status")
                )
            ) {

                // Manual credentials required for OTP
                // until saved-account recovery is scope-bound.

                auth.cancelRemoteLogout();

                return fail("ALREADY_LOGGED_IN");
            }

            if (!verified(login)) {

                return login;
            }

            for (String field : new String[] {
                "ownerId",
                "businessId",
                "branchId",
                "username"
            }) {

                if (
                    !text(selected,field).equals(
                        text(login,field)
                    )
                ) {

                    JSONObject cleanup = auth.logout();

                    if (
                        !Boolean.TRUE.equals(
                            cleanup.opt("success")
                        ) ||
                        !"OWNER_LOGGED_OUT".equals(
                            text(cleanup,"status")
                        )
                    ) {

                        return fail(
                            "SESSION_CLEANUP_REQUIRED"
                        );
                    }

                    return fail(
                        "SAVED_ACCOUNT_SCOPE_MISMATCH"
                    );
                }
            }

            return login;
        }
    }

    synchronized JSONObject remove(String id) {

        if (id == null || !id.matches(ID)) {

            return fail("INVALID_SAVED_ACCOUNT_ID");
        }

        synchronized (auth) {

            try {

                JSONArray current = load();

                JSONArray next = new JSONArray();

                boolean removed = false;

                for (int i=0; i<current.length(); i++) {

                    JSONObject account =
                        current.getJSONObject(i);

                    if (id.equals(text(account,"id"))) {

                        removed = true;

                    } else {

                        next.put(account);
                    }
                }

                if (!removed) {

                    return fail(
                        "SAVED_ACCOUNT_NOT_FOUND"
                    );
                }

                persist(next);

                return result(
                    true,
                    "SAVED_ACCOUNT_REMOVED"
                );

            } catch (Exception ignored) {

                return fail(
                    "SAVED_ACCOUNT_REMOVE_FAILED"
                );
            }
        }
    }
}