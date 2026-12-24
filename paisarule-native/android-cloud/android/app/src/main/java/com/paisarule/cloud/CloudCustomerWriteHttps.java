package com.paisarule.cloud;

import org.json.JSONObject;
import org.json.JSONTokener;

import javax.net.ssl.HttpsURLConnection;

import java.io.InputStream;
import java.io.OutputStream;
import java.io.ByteArrayOutputStream;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.charset.CodingErrorAction;
import java.util.Locale;
import java.util.Map;

/*
 * TASK3 R37H2B
 * Fixed Customer write HTTPS transport.
 * Owner session authority remains outside this class.
 * No renderer exposure, token storage or automatic retry.
 */
final class CloudCustomerWriteHttps {

    interface ConnectionFactory {
        HttpsURLConnection open(URL url) throws Exception;
    }

    interface CurrentScope {
        Scope snapshot() throws Exception;
    }

    static final class Scope {

        final String ownerId;
        final String businessId;
        final String branchId;
        final String binding;

        Scope(
            String ownerId,
            String businessId,
            String branchId,
            String binding
        ) {
            this.ownerId = ownerId;
            this.businessId = businessId;
            this.branchId = branchId;
            this.binding = binding;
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

    private final boolean enabled;
    private final ConnectionFactory factory;

    CloudCustomerWriteHttps(
        boolean enabled,
        ConnectionFactory factory
    ) {
        if (factory == null) {
            throw new IllegalArgumentException(
                "INVALID_CONFIGURATION"
            );
        }

        this.enabled = enabled;
        this.factory = factory;
    }

    private static boolean sha(String value) {
        if (value == null) return false;
        return value.matches("[a-f0-9]{64}");
    }

    private static boolean uuid(String value) {

        if (value == null) return false;

        return value.matches(
            "[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}"
        );
    }

    private static boolean validScope(Scope scope) {

        if (scope == null) return false;
        if (!uuid(scope.ownerId)) return false;
        if (!uuid(scope.businessId)) return false;
        if (!uuid(scope.branchId)) return false;

        return sha(scope.binding);
    }

    private static boolean sameScope(Scope a, Scope b) {

        if (!validScope(a)) return false;
        if (!validScope(b)) return false;

        if (!a.ownerId.equals(b.ownerId)) return false;
        if (!a.businessId.equals(b.businessId)) return false;
        if (!a.branchId.equals(b.branchId)) return false;

        return a.binding.equals(b.binding);
    }

    private static Result denied(
        int status,
        String error
    ) {
        try {
            JSONObject body = new JSONObject();

            body.put("success",false);
            body.put("error",error);

            return new Result(status,body);

        } catch (Exception ignored) {

            throw new IllegalStateException(
                "CUSTOMER_RESULT_FAILED"
            );
        }
    }

    private static void deadlineCheck(
        long deadline
    ) throws Exception {

        if (System.nanoTime() >= deadline) {
            throw new java.io.IOException(
                "REQUEST_DEADLINE_EXCEEDED"
            );
        }

        if (Thread.currentThread().isInterrupted()) {
            throw new java.io.IOException(
                "REQUEST_INTERRUPTED"
            );
        }
    }

    private static JSONObject readJson(
        HttpsURLConnection connection,
        int status,
        int maxBytes,
        long deadline
    ) throws Exception {

        String type = connection.getContentType();

        if (type == null) {
            throw new java.io.IOException(
                "INVALID_CONTENT_TYPE"
            );
        }

        String mediaType = type
            .split(";",2)[0]
            .trim()
            .toLowerCase(Locale.ROOT);

        if (!mediaType.equals("application/json")) {
            throw new java.io.IOException(
                "INVALID_CONTENT_TYPE"
            );
        }

        InputStream source;

        if (status >= 400) {
            source = connection.getErrorStream();
        } else {
            source = connection.getInputStream();
        }

        if (source == null) {
            throw new java.io.IOException(
                "EMPTY_RESPONSE"
            );
        }

        byte[] bytes;

        try (
            InputStream input = source;
            ByteArrayOutputStream output =
                new ByteArrayOutputStream()
        ) {

            byte[] block = new byte[8192];

            int count;

            while ((count = input.read(block)) != -1) {

                deadlineCheck(deadline);

                if (count > maxBytes-output.size()) {
                    throw new java.io.IOException(
                        "RESPONSE_LIMIT"
                    );
                }

                output.write(block,0,count);
            }

            bytes = output.toByteArray();
        }

        deadlineCheck(deadline);

        String decoded = StandardCharsets.UTF_8
            .newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(bytes))
            .toString();

        JSONTokener parser = new JSONTokener(decoded);

        Object result = parser.nextValue();

        if (!(result instanceof JSONObject)) {
            throw new java.io.IOException(
                "INVALID_JSON_RESPONSE"
            );
        }

        if (parser.nextClean() != 0) {
            throw new java.io.IOException(
                "INVALID_JSON_RESPONSE"
            );
        }

        return (JSONObject)result;
    }

    Result execute(
        String operation,
        JSONObject payload,
        byte[] originalPart,
        Scope scope,
        String bearer,
        CurrentScope currentScope
    ) {

        if (!enabled) {

            return denied(
                503,"NATIVE_CUSTOMER_WRITE_DISABLED"
            );
        }

        if (!sha(bearer)) {
            return denied(401,"SESSION_REQUIRED");
        }

        if (!validScope(scope)) {
            return denied(401,"SESSION_REQUIRED");
        }

        if (currentScope == null) {
            return denied(401,"SESSION_REQUIRED");
        }

        try {

            String calculatedBinding =
                CloudCustomerWriteRequest.sha256(
                    (
                        "PAISARULE_NATIVE_BINDING_V1:" +
                        bearer
                    ).getBytes(StandardCharsets.UTF_8)
                );

            if (!calculatedBinding.equals(scope.binding)) {
                return denied(401,"SESSION_INVALID");
            }

        } catch (Exception ignored) {
            return denied(401,"SESSION_INVALID");
        }

        CloudCustomerWriteRequest.Prepared prepared;

        try {

            prepared = CloudCustomerWriteRequest.prepare(
                operation,payload,originalPart
            );

            if (CloudCustomerWriteRequest.hiddenField(
                payload,bearer
            )) {
                return denied(
                    400,"INVALID_CUSTOMER_OPERATION"
                );
            }

            if (!sameScope(scope,currentScope.snapshot())) {
                return denied(401,"SESSION_INVALID");
            }

        } catch (Exception ignored) {

            return denied(
                400,"INVALID_CUSTOMER_OPERATION"
            );
        }

        boolean media = prepared.isMedia();

        String uncertain = media
            ? "MEDIA_RECONCILIATION_REQUIRED"
            : "RECONCILIATION_REQUIRED";

        int timeout = media ? 180000 : 45000;

        long deadline =
            System.nanoTime() +
            ((long)timeout * 1000000L);

        HttpsURLConnection connection = null;
        boolean responseReusable = false;

        try {

            URL url = new URL(prepared.url);

            connection = factory.open(url);

            if (connection == null) {
                return denied(503,uncertain);
            }

            if (!prepared.url.equals(
                connection.getURL().toExternalForm()
            )) {
                return denied(503,uncertain);
            }

            connection.setRequestMethod("POST");
            connection.setInstanceFollowRedirects(false);

            connection.setUseCaches(false);
            connection.setConnectTimeout(timeout);
            connection.setReadTimeout(timeout);

            connection.setDoInput(true);
            connection.setDoOutput(true);

            connection.setRequestProperty(
                "Authorization","Bearer "+bearer
            );

            connection.setRequestProperty(
                "X-Paisarule-Session-Binding",
                scope.binding
            );

            connection.setRequestProperty(
                "Cache-Control","no-store"
            );

            connection.setRequestProperty(
                "Accept","application/json"
            );

            for (Map.Entry<String,String> entry :
                    prepared.headers.entrySet()) {

                connection.setRequestProperty(
                    entry.getKey(),
                    entry.getValue()
                );
            }

            byte[] body = prepared.bodyBytes();

            connection.setFixedLengthStreamingMode(
                body.length
            );

            if (!sameScope(scope,currentScope.snapshot())) {
                return denied(401,"SESSION_INVALID");
            }

            deadlineCheck(deadline);

            try (
                OutputStream output =
                    connection.getOutputStream()
            ) {
                output.write(body);
                output.flush();
            }

            deadlineCheck(deadline);

            int status = connection.getResponseCode();

            if (status < 200) {
                return denied(503,uncertain);
            }

            if (status > 599) {
                return denied(503,uncertain);
            }

            if (status >= 300) {
                if (status < 400) {
                    return denied(503,uncertain);
                }
            }

            JSONObject response = readJson(
                connection,
                status,
                media ? 8*1024*1024 : 131072,
                deadline
            );

            if (CloudCustomerWriteRequest.hiddenField(
                response,bearer
            )) {
                return denied(503,uncertain);
            }

            if (!sameScope(scope,currentScope.snapshot())) {
                return denied(503,uncertain);
            }

            deadlineCheck(deadline);

            responseReusable = status >= 200 && status < 300;
            return new Result(status,response);

        } catch (Exception ignored) {

            return denied(503,uncertain);

        } finally {

            if (connection != null && !responseReusable) {

                try {
                    connection.disconnect();
                } catch (Exception ignored) {
                    // No retry or token logging.
                }
            }
        }
    }
}