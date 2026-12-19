package com.paisarule.cloud;

import org.json.JSONObject;
import org.json.JSONTokener;

import java.net.URL;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

import javax.net.ssl.HttpsURLConnection;

final class CloudHttpsTransport {

    private static final String BASE =
        "https://native-api.paisarule.com/native/v1";

    private static final int MAX_RESPONSE =
        128 * 1024;

    private static final int MAX_REQUEST =
        16 * 1024;

    private static final int SETTINGS_SMALL_LIMIT =
        32 * 1024;

    private static final int SETTINGS_PHOTO_REQUEST =
        22 * 1024 * 1024;

    private static final int SETTINGS_PHOTO_RESPONSE =
        24 * 1024 * 1024;

    private static boolean isSettings(
        Operation operation
    ) {
        return operation.route.startsWith(
            "/owner/settings/"
        );
    }

    private static boolean isPhotoSettings(
        Operation operation
    ) {
        return operation == Operation.SETTINGS_BRANCH_READ ||
            operation == Operation.SETTINGS_BRANCH_SAVE ||
            operation == Operation.SETTINGS_OWNER_READ ||
            operation == Operation.SETTINGS_OWNER_SAVE;
    }

    private static int requestLimit(
        Operation operation
    ) {
        if (!isSettings(operation)) {
            return MAX_REQUEST;
        }

        return isPhotoSettings(operation)
            ? SETTINGS_PHOTO_REQUEST
            : SETTINGS_SMALL_LIMIT;
    }

    private static int responseLimit(
        Operation operation
    ) {
        if (!isSettings(operation)) {
            return MAX_RESPONSE;
        }

        if (operation == Operation.SETTINGS_GOLD_CUSTODY_READ) {
            return 8 * 1024 * 1024;
        }

        if (
            operation == Operation.SETTINGS_GOLD_STORAGE_READ ||
            operation == Operation.SETTINGS_GOLD_STORAGE_SAVE
        ) {
            return 1024 * 1024;
        }

        return isPhotoSettings(operation)
            ? SETTINGS_PHOTO_RESPONSE
            : SETTINGS_SMALL_LIMIT;
    }

    enum Operation {

        RECOVERY_REQUEST("/owner/auth/recovery/request", "POST"),
        RECOVERY_VERIFY("/owner/auth/recovery/verify", "POST"),
        RECOVERY_RESET("/owner/auth/recovery/reset", "POST"),

        LOGIN("/owner/auth/login", "POST"),
        VERIFY("/owner/auth/session", "GET"),
        TOUCH("/owner/auth/session/touch", "POST"),
        LOGOUT("/owner/auth/session/logout", "POST"),

        OTP_SEND(
            "/owner/auth/remote-logout/send",
            "POST"
        ),

        OTP_VERIFY(
            "/owner/auth/remote-logout/verify",
            "POST"
        ),

        // PAISARULE R199S9 - Settings only.
        SETTINGS_BUSINESS_READ(
            "/owner/settings/business", "GET"
        ),
        SETTINGS_BUSINESS_SAVE(
            "/owner/settings/business", "PUT"
        ),
        SETTINGS_BRANCH_READ(
            "/owner/settings/branch", "GET"
        ),
        SETTINGS_BRANCH_SAVE(
            "/owner/settings/branch", "PUT"
        ),
        SETTINGS_OWNER_READ(
            "/owner/settings/profile", "GET"
        ),
        SETTINGS_OWNER_SAVE(
            "/owner/settings/profile", "PUT"
        ),
        SETTINGS_NUMBERING_READ(
            "/owner/settings/numbering", "GET"
        ),
        SETTINGS_NUMBERING_SAVE(
            "/owner/settings/numbering", "PUT"
        ),
        SETTINGS_GOLD_STORAGE_READ(
            "/owner/settings/gold-storage", "GET"
        ),
        SETTINGS_GOLD_STORAGE_SAVE(
            "/owner/settings/gold-storage", "PUT"
        ),
        SETTINGS_GOLD_CUSTODY_READ(
            "/owner/settings/gold-custody", "GET"
        );

        final String route;
        final String method;

        Operation(String route, String method) {
            this.route = route;
            this.method = method;
        }
    }

    static final class Result {

        final int httpStatus;
        final JSONObject body;

        Result(int httpStatus, JSONObject body) {
            this.httpStatus = httpStatus;
            this.body = body;
        }
    }

    private static Result unavailable() {

        JSONObject body = new JSONObject();

        try {
            body.put("success", false);
            body.put("status", "SESSION_UNAVAILABLE");
        } catch (Exception ignored) {}

        return new Result(503, body);
    }

    private static byte[] readBounded(
        InputStream stream,
        int limit
    ) throws IOException {

        try (
            InputStream input = stream;
            ByteArrayOutputStream output =
                new ByteArrayOutputStream()
        ) {

            byte[] buffer = new byte[4096];

            int total = 0;
            int count;

            while ((count = input.read(buffer)) != -1) {

                total += count;

                if (total > limit) {
                    throw new IOException(
                        "RESPONSE_LIMIT_EXCEEDED"
                    );
                }

                output.write(buffer, 0, count);
            }

            return output.toByteArray();
        }
    }

    Result execute(
        Operation operation,
        String bearer,
        JSONObject body
    ) {

        HttpsURLConnection connection = null;

        try {

            if (operation == null) {
                return unavailable();
            }

            if (isSettings(operation)) {

                if (
                    bearer == null ||
                    !bearer.matches("[a-f0-9]{64}")
                ) {
                    return unavailable();
                }

                if (
                    "PUT".equals(operation.method) &&
                    body == null
                ) {
                    return unavailable();
                }
            }

            if (bearer != null) {

                if (
                    bearer.isEmpty() ||
                    bearer.length() > 8192 ||
                    bearer.matches(".*[\\s\\p{Cntrl}].*")
                ) {
                    return unavailable();
                }
            }

            if (
                "GET".equals(operation.method) &&
                body != null
            ) {
                return unavailable();
            }

            URL url = new URL(BASE + operation.route);

            if (
                !"https".equals(url.getProtocol()) ||
                !"native-api.paisarule.com".equals(
                    url.getHost()
                ) ||
                url.getPort() != -1 ||
                url.getUserInfo() != null ||
                url.getQuery() != null ||
                url.getRef() != null
            ) {
                return unavailable();
            }

            connection =
                (HttpsURLConnection) url.openConnection();

            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(15000);
            connection.setUseCaches(false);

            connection.setRequestMethod(operation.method);

            connection.setRequestProperty(
                "Accept", "application/json"
            );

            connection.setRequestProperty(
                "Cache-Control", "no-store"
            );

            if (bearer != null) {

                connection.setRequestProperty(
                    "Authorization",
                    "Bearer " + bearer
                );
            }

            if (
                (
                    "POST".equals(operation.method) ||
                    "PUT".equals(operation.method)
                ) &&
                body != null
            ) {

                byte[] payload = (
                    body == null ? "{}" : body.toString()
                ).getBytes(StandardCharsets.UTF_8);

                if (payload.length > requestLimit(operation)) {
                    return unavailable();
                }

                connection.setDoOutput(true);

                connection.setRequestProperty(
                    "Content-Type",
                    "application/json"
                );

                connection.setFixedLengthStreamingMode(
                    payload.length
                );

                try (
                    OutputStream output =
                        connection.getOutputStream()
                ) {
                    output.write(payload);
                }
            }

            int status = connection.getResponseCode();

            if (status >= 300 && status < 400) {
                return unavailable();
            }

            String contentType =
                connection.getContentType();

            if (
                contentType == null ||
                !contentType.split(";")[0]
                    .trim()
                    .equalsIgnoreCase("application/json")
            ) {
                return unavailable();
            }

            if (
                connection.getContentLengthLong()
                    > responseLimit(operation)
            ) {
                return unavailable();
            }

            InputStream stream = status >= 400
                ? connection.getErrorStream()
                : connection.getInputStream();

            if (stream == null) {
                return unavailable();
            }

            String text = new String(
                readBounded(stream, responseLimit(operation)),
                StandardCharsets.UTF_8
            );

            JSONTokener parser = new JSONTokener(text);

            Object parsed = parser.nextValue();

            if (
                !(parsed instanceof JSONObject) ||
                parser.nextClean() != 0
            ) {
                return unavailable();
            }

            return new Result(
                status,
                (JSONObject) parsed
            );

        } catch (Exception ignored) {

            return unavailable();

        } finally {

            if (connection != null) {
                connection.disconnect();
            }
        }
    }
}