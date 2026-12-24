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
        if (operation == Operation.CUSTOMER_READ) return 8 * 1024 * 1024;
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

        // TASK3 R12: fixed, read-only Customer operation.
        CUSTOMER_READ("/owner/storage/customers/read", "GET"),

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

    // TASK3 R12: only a validated, fixed Customer query can carry URL parameters.
    static String customerQuery(JSONObject query) {
        if (query == null || !query.has("limit") || !query.has("offset") ||
            query.length() != (query.has("id") ? 3 : 2)) return null;
        Object rawLimit = query.opt("limit");
        Object rawOffset = query.opt("offset");
        if (!(rawLimit instanceof Number) || !(rawOffset instanceof Number)) return null;
        double limit = ((Number) rawLimit).doubleValue();
        double offset = ((Number) rawOffset).doubleValue();
        if (Double.isNaN(limit) || Double.isNaN(offset) || Double.isInfinite(limit) || Double.isInfinite(offset) ||
            limit != Math.floor(limit) || offset != Math.floor(offset) ||
            limit < 1 || limit > 100 || offset < 0 || offset > 1000000) return null;
        String result = "limit=" + (int)limit + "&offset=" + (int)offset;
        if (query.has("id")) {
            Object id = query.opt("id");
            if (!(id instanceof String) || !((String)id).matches("PAISA-CUS-(?!000000$)[0-9]{6}")) return null;
            result += "&id=" + (String)id;
        }
        return result;
    }

    static boolean validPhotoId(String id) {
        return id != null &&
            id.matches("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}");
    }

    private static boolean photoMagic(byte[] b,int offset,int... values) {
        if(offset+values.length>b.length)return false;
        for(int i=0;i<values.length;i++){
            if((b[offset+i]&255)!=values[i])return false;
        }
        return true;
    }

    private static String photoMime(byte[] b) {
        if(photoMagic(b,0,255,216,255))return "image/jpeg";
        if(photoMagic(b,0,137,80,78,71,13,10,26,10))return "image/png";
        if(photoMagic(b,0,82,73,70,70)&&photoMagic(b,8,87,69,66,80))return "image/webp";
        if(photoMagic(b,0,71,73,70,56,55,97)||photoMagic(b,0,71,73,70,56,57,97))return "image/gif";
        if(photoMagic(b,4,102,116,121,112)&&
           (photoMagic(b,8,97,118,105,102)||photoMagic(b,8,97,118,105,115)))return "image/avif";
        return null;
    }

    Result executeCustomerPhoto(String mediaId,String bearer,String binding) {

        final int max=16*1024*1024;

        if(!validPhotoId(mediaId)||
           bearer==null||!bearer.matches("[a-f0-9]{64}")||
           binding==null||!binding.matches("[a-f0-9]{64}"))
            return unavailable();

        HttpsURLConnection connection=null;
        boolean photoResponseReusable = false;

        try {

            URL url=new URL(BASE+
                "/owner/storage/customers/media/original/"+mediaId);

            if(!"https".equals(url.getProtocol())||
               !"native-api.paisarule.com".equals(url.getHost())||
               url.getPort()!=-1||url.getUserInfo()!=null||
               url.getQuery()!=null||url.getRef()!=null)
                return unavailable();

            connection=(HttpsURLConnection)url.openConnection();

            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(15000);
            connection.setUseCaches(false);
            connection.setRequestMethod("GET");

            connection.setRequestProperty("Authorization","Bearer "+bearer);
            connection.setRequestProperty("X-Paisarule-Session-Binding",binding);
            connection.setRequestProperty("Accept-Encoding","identity");
            connection.setRequestProperty("Cache-Control","no-store");
            connection.setRequestProperty("Accept",
                "image/jpeg,image/png,image/webp,image/gif,image/avif");

            int status=connection.getResponseCode();

            if(status!=200) {

                if(status!=400&&status!=401&&status!=403&&
                   status!=404&&status!=405&&status!=415&&status!=503)
                    status=503;

                return new Result(status,new JSONObject()
                    .put("success",false)
                    .put("error","PRIVATE_PHOTO_UNAVAILABLE"));
            }

            long length=connection.getContentLengthLong();

            String encoding=connection.getContentEncoding();

            if(length<1||length>max||
               (encoding!=null&&!"identity".equalsIgnoreCase(encoding)))
                return unavailable();

            byte[] bytes=readBounded(connection.getInputStream(),(int)length);

            if(bytes.length!=length)return unavailable();

            String mime=photoMime(bytes);

            if(mime==null||!mime.equals(connection.getContentType()))
                return new Result(415,new JSONObject()
                    .put("success",false)
                    .put("error","INVALID_PHOTO_FORMAT"));

            Result photoResult = new Result(200,new JSONObject()
                .put("success",true)
                .put("mediaId",mediaId)
                .put("mimeType",mime)
                .put("base64",android.util.Base64.encodeToString(
                    bytes,android.util.Base64.NO_WRAP)));

            photoResponseReusable = true;
            return photoResult;

        }catch(Exception ignored){

            return unavailable();

        }finally{

            if(connection!=null && !photoResponseReusable)connection.disconnect();
        }
    }

    // TASK3 R37H3B - fixed Customer write transport connection.
    CloudCustomerWriteHttps.Result executeCustomerWrite(
        String operation,
        JSONObject payload,
        byte[] originalPart,
        CloudCustomerWriteHttps.Scope scope,
        String bearer,
        CloudCustomerWriteHttps.CurrentScope currentScope
    ) {

        CloudCustomerWriteHttps client =
            new CloudCustomerWriteHttps(
                true,
                url -> {

                    final String prefix =
                        "/native/v1/owner/storage/customers/";

                    if (!"https".equals(url.getProtocol()))
                        throw new IOException("INVALID_CUSTOMER_ENDPOINT");

                    if (!"native-api.paisarule.com".equals(url.getHost()))
                        throw new IOException("INVALID_CUSTOMER_ENDPOINT");

                    if (url.getPort() != -1)
                        throw new IOException("INVALID_CUSTOMER_ENDPOINT");

                    if (url.getUserInfo() != null)
                        throw new IOException("INVALID_CUSTOMER_ENDPOINT");

                    if (url.getQuery() != null)
                        throw new IOException("INVALID_CUSTOMER_ENDPOINT");

                    if (url.getRef() != null)
                        throw new IOException("INVALID_CUSTOMER_ENDPOINT");

                    if (!url.getPath().startsWith(prefix))
                        throw new IOException("INVALID_CUSTOMER_ENDPOINT");

                    String selected =
                        url.getPath().substring(prefix.length());

                    if (!CloudCustomerWriteRequest.allowed(selected))
                        throw new IOException("INVALID_CUSTOMER_ENDPOINT");

                    if (!selected.equals(operation))
                        throw new IOException("INVALID_CUSTOMER_ENDPOINT");

                    if (!url.toExternalForm().equals(
                        BASE + "/owner/storage/customers/" + selected
                    ))
                        throw new IOException("INVALID_CUSTOMER_ENDPOINT");

                    // Existing native HTTPS connection mechanism.
                    return (HttpsURLConnection)url.openConnection();
                }
            );

        return client.execute(
            operation,
            payload,
            originalPart,
            scope,
            bearer,
            currentScope
        );
    }

    CloudLoanHttps.Result executeLoanRequest(
        String operation,
        String rawBody,
        CloudLoanHttps.Scope scope,
        String bearer,
        CloudLoanHttps.CurrentScope currentScope
    ) {

        CloudLoanHttps client =
            new CloudLoanHttps(
                true,
                url -> {

                    final boolean collectionRequest =
                        "collections/list".equals(operation) ||
                        "collections/quote".equals(operation) ||
                        "collections/save".equals(operation) ||
                        "collections/recover".equals(operation);

                    if (!CloudLoanHttps.allowed(operation))
                        throw new IOException("INVALID_LOAN_ENDPOINT");

                    final String prefix = collectionRequest
                        ? "/native/v1/owner/storage/collections/"
                        : "/native/v1/owner/storage/loans/draft/";

                    final String expectedOperation = collectionRequest
                        ? operation.substring("collections/".length())
                        : operation;

                    if (!url.getPath().equals(prefix + expectedOperation))
                        throw new IOException("INVALID_LOAN_ENDPOINT");

                    if (!"https".equals(url.getProtocol()))
                        throw new IOException("INVALID_LOAN_ENDPOINT");

                    if (!"native-api.paisarule.com".equals(url.getHost()))
                        throw new IOException("INVALID_LOAN_ENDPOINT");

                    if (url.getPort() != -1)
                        throw new IOException("INVALID_LOAN_ENDPOINT");

                    if (url.getUserInfo() != null)
                        throw new IOException("INVALID_LOAN_ENDPOINT");

                    if (url.getQuery() != null)
                        throw new IOException("INVALID_LOAN_ENDPOINT");

                    if (url.getRef() != null)
                        throw new IOException("INVALID_LOAN_ENDPOINT");

                    if (!url.getPath().startsWith(prefix))
                        throw new IOException("INVALID_LOAN_ENDPOINT");

                    String selected =
                        url.getPath().substring(prefix.length());

                    final String selectedOperation = collectionRequest
                        ? "collections/" + selected
                        : selected;

                    if (!CloudLoanHttps.allowed(selectedOperation))
                        throw new IOException("INVALID_LOAN_ENDPOINT");

                    if (!selectedOperation.equals(operation))
                        throw new IOException("INVALID_LOAN_ENDPOINT");

                    if (!url.toExternalForm().equals(
                        "https://native-api.paisarule.com" + prefix + selected
                    ))
                        throw new IOException("INVALID_LOAN_ENDPOINT");

                    // Existing native HTTPS connection mechanism.
                    return (HttpsURLConnection)url.openConnection();
                }
            );

        return client.execute(
            operation,
            rawBody,
            scope,
            bearer,
            currentScope
        );
    }

    Result executeCustomerRead(JSONObject query, String bearer) {
        String validated = customerQuery(query);
        if (validated == null) return unavailable();
        return execute(Operation.CUSTOMER_READ,bearer,null,validated);
    }

    Result execute(Operation operation, String bearer, JSONObject body) {
        return execute(operation,bearer,body,null);
    }

    private Result execute(Operation operation, String bearer, JSONObject body, String customerQuery) {

        HttpsURLConnection connection = null;
        boolean responseReusable = false;

        try {

            if (operation == null) {
                return unavailable();
            }

            if ((operation == Operation.CUSTOMER_READ) != (customerQuery != null)) return unavailable();
            if (operation == Operation.CUSTOMER_READ &&
                (bearer == null || !bearer.matches("[a-f0-9]{64}") || body != null)) return unavailable();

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

            URL url = new URL(BASE + operation.route + (customerQuery == null ? "" : "?" + customerQuery));

            if (
                !"https".equals(url.getProtocol()) ||
                !"native-api.paisarule.com".equals(
                    url.getHost()
                ) ||
                url.getPort() != -1 ||
                url.getUserInfo() != null ||
                (customerQuery == null ? url.getQuery() != null : !customerQuery.equals(url.getQuery())) ||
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

            responseReusable = status >= 200 && status < 300;
            return new Result(
                status,
                (JSONObject) parsed
            );

        } catch (Exception ignored) {

            return unavailable();

        } finally {

            if (connection != null && !responseReusable) {
                connection.disconnect();
            }
        }
    }
}