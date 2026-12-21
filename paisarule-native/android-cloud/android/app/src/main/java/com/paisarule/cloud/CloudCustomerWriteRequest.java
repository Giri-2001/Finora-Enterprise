package com.paisarule.cloud;

import org.json.JSONObject;
import org.json.JSONArray;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/*
 * TASK3 R37H2A
 * Native Android Customer write request preparation.
 * No network connection.
 * No bearer token storage.
 * No generated replacement request IDs.
 */
final class CloudCustomerWriteRequest {

    static final int PART_BYTES = 5242880;

    private static final long MAX_SAFE_INTEGER =
        9007199254740991L;

    private static final String BASE =
        "https://native-api.paisarule.com/native/v1/owner/storage/customers/";

    private static final Pattern UUID = Pattern.compile(
        "^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$"
    );

    private static final Pattern SHA =
        Pattern.compile("^[a-f0-9]{64}$");

    private static final Pattern CUSTOMER =
        Pattern.compile("^PAISA-CUS-(?!000000$)[0-9]{6}$");

    private static final Pattern INLINE_MEDIA =
        Pattern.compile("\"(?:data:|blob:)", Pattern.CASE_INSENSITIVE);

    private static final Set<String> PRIVATE =
        Collections.unmodifiableSet(
            new HashSet<String>(Arrays.asList(
                "authorization",
                "bearer",
                "token",
                "sessiontoken",
                "accesstoken",
                "refreshtoken",
                "cookie",
                "password",
                "secret",
                "secrethex",
                "signingsecret",
                "apikey",
                "__proto__",
                "constructor",
                "prototype"
            ))
        );

    private static final Map<String,Set<String>> ROUTES;

    static {
        Map<String,Set<String>> routes =
            new LinkedHashMap<String,Set<String>>();

        put(routes,"save",
            "requestId","draftId","revision");

        put(routes,"update",
            "requestId","draftId","revision",
            "customerId","customerRevision");

        put(routes,"draft/patch",
            "draftId","revision","currentStep","patch");

        put(routes,"draft/recover","draftId");

        put(routes,"draft/discover");

        put(routes,"draft/cancel",
            "draftId","revision");

        put(routes,"draft/edit/start",
            "draftId","customerId","customerRevision");

        put(routes,"draft/edit/recover",
            "draftId","customerId");

        put(routes,"draft/edit/discover",
            "customerId");

        put(routes,"media/start",
            "mediaId","draftId","originalBytes",
            "originalSha256","partBytes");

        put(routes,"media/status",
            "mediaId","draftId");

        // Binary bytes arrive separately from JSON metadata.
        put(routes,"media/part",
            "mediaId","draftId","partNumber","sha256");

        put(routes,"media/finish",
            "mediaId","draftId");

        put(routes,"media/replace",
            "mediaId","draftId","revision",
            "originalBytes","originalSha256");

        ROUTES = Collections.unmodifiableMap(routes);
    }

    private CloudCustomerWriteRequest() {
    }

    private static void put(
        Map<String,Set<String>> routes,
        String operation,
        String... keys
    ) {
        routes.put(operation,
            Collections.unmodifiableSet(
                new HashSet<String>(
                    Arrays.asList(keys)
                )
            )
        );
    }

    static final class Prepared {

        final String operation;
        final String url;
        final Map<String,String> headers;

        private final byte[] body;

        Prepared(
            String operation,
            Map<String,String> headers,
            byte[] body
        ) {
            this.operation = operation;
            this.url = BASE + operation;

            this.headers = Collections.unmodifiableMap(
                new LinkedHashMap<String,String>(headers)
            );

            this.body = body.clone();
        }

        byte[] bodyBytes() {
            return body.clone();
        }

        boolean isMedia() {
            return operation.startsWith("media/");
        }
    }

    static boolean allowed(String operation) {
        return ROUTES.containsKey(operation);
    }

    private static void require(
        boolean valid,
        String error
    ) {
        if (!valid) {
            throw new IllegalArgumentException(error);
        }
    }

    private static boolean matches(
        Object value,
        Pattern pattern
    ) {
        if (!(value instanceof String)) return false;

        return pattern.matcher((String)value).matches();
    }

    private static Set<String> keys(JSONObject value) {
        Set<String> result = new HashSet<String>();

        Iterator<String> iterator = value.keys();

        while (iterator.hasNext()) {
            result.add(iterator.next());
        }

        return result;
    }

    private static long integer(
        Object value,
        long minimum,
        long maximum
    ) {
        require(value instanceof Number,
            "INVALID_NUMBER");

        double number = ((Number)value).doubleValue();

        require(!Double.isNaN(number),
            "INVALID_NUMBER");

        require(!Double.isInfinite(number),
            "INVALID_NUMBER");

        require(number == Math.rint(number),
            "INVALID_NUMBER");

        require(number >= minimum,
            "INVALID_NUMBER");

        require(number <= maximum,
            "INVALID_NUMBER");

        return (long)number;
    }

    static String sha256(byte[] bytes) throws Exception {

        byte[] digest = MessageDigest
            .getInstance("SHA-256")
            .digest(bytes);

        StringBuilder result = new StringBuilder(64);

        for (byte value : digest) {

            int number = value & 255;

            if (number < 16) {
                result.append('0');
            }

            result.append(Integer.toHexString(number));
        }

        return result.toString();
    }

    static boolean hiddenField(
        Object value,
        String bearer
    ) throws Exception {

        ArrayDeque<Object> stack =
            new ArrayDeque<Object>();

        if (value != null) {
            stack.push(value);
        }

        while (!stack.isEmpty()) {

            Object item = stack.pop();

            if (item instanceof String) {

                if (bearer != null) {

                    if (!bearer.isEmpty()) {

                        if (((String)item).contains(bearer)) {
                            return true;
                        }
                    }
                }

                continue;
            }

            if (item instanceof JSONObject) {

                JSONObject object = (JSONObject)item;

                Iterator<String> iterator = object.keys();

                while (iterator.hasNext()) {

                    String key = iterator.next();

                    String lower =
                        key.toLowerCase(Locale.ROOT);

                    String normalized = lower
                        .replace("-","")
                        .replace("_","");

                    if (PRIVATE.contains(lower)) {
                        return true;
                    }

                    if (PRIVATE.contains(normalized)) {
                        return true;
                    }

                    if (bearer != null) {

                        if (!bearer.isEmpty()) {

                            if (key.contains(bearer)) {
                                return true;
                            }
                        }
                    }

                    Object child = object.opt(key);

                    if (child != null) {
                        stack.push(child);
                    }
                }

            } else if (item instanceof JSONArray) {

                JSONArray array = (JSONArray)item;

                for (int i = 0; i < array.length(); i++) {

                    Object child = array.opt(i);

                    if (child != null) {
                        stack.push(child);
                    }
                }
            }
        }

        return false;
    }

    static Prepared prepare(
        String operation,
        JSONObject payload,
        byte[] originalPart
    ) throws Exception {

        require(allowed(operation),
            "INVALID_CUSTOMER_OPERATION");

        require(payload != null,
            "INVALID_CUSTOMER_OPERATION");

        require(keys(payload).equals(ROUTES.get(operation)),
            "INVALID_CUSTOMER_OPERATION");

        require(!hiddenField(payload,null),
            "INVALID_PRIVATE_FIELD");

        for (String key : Arrays.asList(
            "requestId","draftId","mediaId"
        )) {
            if (payload.has(key)) {

                require(
                    matches(payload.get(key),UUID),
                    "INVALID_CUSTOMER_UUID"
                );
            }
        }

        if (payload.has("customerId")) {

            require(
                matches(payload.get("customerId"),CUSTOMER),
                "INVALID_CUSTOMER_ID"
            );
        }

        for (String key : Arrays.asList(
            "revision","customerRevision"
        )) {
            if (payload.has(key)) {

                integer(
                    payload.get(key),
                    operation.equals("draft/patch") ? 0 : 1,
                    MAX_SAFE_INTEGER
                );
            }
        }

        if (operation.equals("draft/patch")) {

            integer(payload.get("currentStep"),1,3);

            Object value = payload.get("patch");

            require(value instanceof JSONObject,
                "INVALID_DRAFT_PATCH");

            JSONObject patch = (JSONObject)value;

            require(patch.length() > 0,
                "INVALID_DRAFT_PATCH");

            String serialized = patch.toString();

            require(
                serialized.getBytes(
                    StandardCharsets.UTF_8
                ).length <= 2048,
                "INVALID_DRAFT_PATCH"
            );

            require(
                !INLINE_MEDIA.matcher(serialized).find(),
                "INVALID_DRAFT_PATCH"
            );
        }

        if (payload.has("originalBytes")) {

            integer(
                payload.get("originalBytes"),
                1,
                (long)PART_BYTES * 10000L
            );

            require(
                matches(payload.get("originalSha256"),SHA),
                "INVALID_ORIGINAL_MEDIA"
            );
        }

        if (operation.equals("media/start")) {

            integer(
                payload.get("partBytes"),
                PART_BYTES,
                PART_BYTES
            );
        }

        Map<String,String> headers =
            new LinkedHashMap<String,String>();

        byte[] body;

        if (operation.equals("media/part")) {

            long partNumber = integer(
                payload.get("partNumber"),
                1,
                10000
            );

            require(
                matches(payload.get("sha256"),SHA),
                "INVALID_MEDIA_PART"
            );

            require(originalPart != null,
                "ORIGINAL_BINARY_REQUIRED");

            require(originalPart.length > 0,
                "INVALID_ORIGINAL_BINARY");

            require(originalPart.length <= PART_BYTES,
                "INVALID_ORIGINAL_BINARY");

            body = originalPart.clone();

            require(
                sha256(body).equals(
                    payload.getString("sha256")
                ),
                "INVALID_ORIGINAL_BINARY"
            );

            headers.put(
                "Content-Type",
                "application/octet-stream"
            );

            headers.put(
                "X-Paisarule-Media-Id",
                payload.getString("mediaId")
            );

            headers.put(
                "X-Paisarule-Draft-Id",
                payload.getString("draftId")
            );

            headers.put(
                "X-Paisarule-Media-Part-Number",
                Long.toString(partNumber)
            );

            headers.put(
                "X-Paisarule-Part-Sha256",
                payload.getString("sha256")
            );

        } else {

            require(originalPart == null,
                "UNEXPECTED_BINARY");

            String serialized = payload.toString();

            require(serialized != null,
                "INVALID_CUSTOMER_OPERATION");

            JSONObject decoded = new JSONObject(serialized);

            require(
                keys(decoded).equals(ROUTES.get(operation)),
                "INVALID_CUSTOMER_OPERATION"
            );

            require(
                !hiddenField(decoded,null),
                "INVALID_PRIVATE_FIELD"
            );

            body = serialized.getBytes(
                StandardCharsets.UTF_8
            );

            int limit = 1024;

            if (operation.equals("draft/patch")) {
                limit = 4096;
            }

            if (operation.startsWith("media/")) {
                limit = 4096;
            }

            require(body.length <= limit,
                "CUSTOMER_REQUEST_TOO_LARGE");

            headers.put(
                "Content-Type",
                "application/json"
            );
        }

        return new Prepared(
            operation,
            headers,
            body
        );
    }
}