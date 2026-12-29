package com.paisarule.cloud;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.CharBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;

import javax.net.ssl.HttpsURLConnection;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

final class CloudLoanHttps {

    private static final String BASE =
        "https://native-api.paisarule.com/native/v1/owner/storage/loans/draft/";

    private static final int MAX_REQUEST = 2101248;
    private static final int MAX_RESPONSE = 2162688;
    private static final int MAX_DOCUMENT = 11206656;

    private static final Set<String> OPERATIONS =
        new HashSet<String>(Arrays.asList(
            "commit",
            "confirmations",
            "create",
            "details",
            "document-download",
            "document-preview",
            "document-recovery",
            "document-remove",
            "document-upload",
            "get",
            "history",
            "list",
            "portfolio",
            "recover",
            "reject",
            "rejected",
            "save"
        ));

    private static final Set<Integer> STATUSES =
        new HashSet<Integer>(Arrays.asList(
            200,201,400,401,403,404,409,413,503
        ));

    private static final Set<String> PRIVATE_KEYS =
        new HashSet<String>(Arrays.asList(
            "authorization",
            "bearer",
            "token",
            "sessiontoken",
            "accesstoken",
            "refreshtoken",
            "cookie",
            "password"
        ));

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
            this.ownerId=ownerId;
            this.businessId=businessId;
            this.branchId=branchId;
            this.binding=binding;
        }
    }

    static final class Result {

        final int httpStatus;
        final JSONObject body;

        Result(int httpStatus,JSONObject body) {
            this.httpStatus=httpStatus;
            this.body=body;
        }
    }

    private final boolean enabled;
    private final ConnectionFactory factory;

    CloudLoanHttps(
        boolean enabled,
        ConnectionFactory factory
    ) {
        if(factory==null)
            throw new IllegalArgumentException(
                "INVALID_CONFIGURATION"
            );

        this.enabled=enabled;
        this.factory=factory;
    }

    private static final String COLLECTION_BASE =
        "https://native-api.paisarule.com/native/v1/owner/storage/collections/";

    private static final Set<String> COLLECTION_OPERATIONS =
        new HashSet<String>(Arrays.asList(
            "collections/list",
            "collections/quote",
            "collections/save",
            "collections/recover"
        ));

    private static boolean collectionOperation(String operation) {
        return COLLECTION_OPERATIONS.contains(operation);
    }

    private static String operationUrl(String operation) {
        if ("notification-customer".equals(operation)) {
            return "https://native-api.paisarule.com/native/v1/owner/notifications/customer";
        }
        if (collectionOperation(operation)) {
            return COLLECTION_BASE +
                operation.substring("collections/".length());
        }

        if (OPERATIONS.contains(operation)) {
            return BASE + operation;
        }

        throw new IllegalArgumentException("INVALID_LOAN_REQUEST");
    }

    static boolean allowed(String operation) {
        return "notification-customer".equals(operation) || OPERATIONS.contains(operation) || collectionOperation(operation);
    }

    private static boolean hex(String value) {

        if(value==null)return false;

        return value.matches("[a-f0-9]{64}");
    }

    private static boolean uuid(String value) {

        if(value==null)return false;

        return value.matches(
            "[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}"
        );
    }

    private static boolean valid(Scope scope) {

        if(scope==null)return false;
        if(!uuid(scope.ownerId))return false;
        if(!uuid(scope.businessId))return false;
        if(!uuid(scope.branchId))return false;

        return hex(scope.binding);
    }

    private static boolean same(Scope a,Scope b) {

        if(!valid(a))return false;
        if(!valid(b))return false;
        if(!a.ownerId.equals(b.ownerId))return false;
        if(!a.businessId.equals(b.businessId))return false;
        if(!a.branchId.equals(b.branchId))return false;

        return a.binding.equals(b.binding);
    }

    private static String hash(byte[] bytes)
        throws Exception {

        byte[] digest=MessageDigest
            .getInstance("SHA-256")
            .digest(bytes);

        StringBuilder result=new StringBuilder();

        for(byte value:digest){

            int n=value&255;

            if(n<16)result.append('0');

            result.append(Integer.toHexString(n));
        }

        return result.toString();
    }

    private static byte[] utf8(String value)
        throws Exception {

        ByteBuffer buffer=StandardCharsets.UTF_8
            .newEncoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
            .encode(CharBuffer.wrap(value));

        byte[] bytes=new byte[buffer.remaining()];

        buffer.get(bytes);

        return bytes;
    }

    private static void checkDepth(String value) {

        int depth=0;
        boolean quoted=false;
        boolean escaped=false;

        for(int i=0;i<value.length();i++){

            char c=value.charAt(i);

            if(quoted){

                if(escaped){
                    escaped=false;
                    continue;
                }

                if(c=='\\'){
                    escaped=true;
                    continue;
                }

                if(c=='"')quoted=false;

                continue;
            }

            if(c=='"'){
                quoted=true;
                continue;
            }

            if(c=='{' | c=='[')depth++;

            if(c=='}' | c==']')depth--;

            if(depth>64)
                throw new IllegalArgumentException(
                    "JSON_DEPTH_LIMIT"
                );

            if(depth<0)
                throw new IllegalArgumentException(
                    "INVALID_JSON"
                );
        }

        if(depth!=0)
            throw new IllegalArgumentException(
                "INVALID_JSON"
            );

        if(quoted)
            throw new IllegalArgumentException(
                "INVALID_JSON"
            );
    }

    private static JSONObject parse(String text)
        throws Exception {

        checkDepth(text);

        JSONTokener parser=new JSONTokener(text);

        Object value=parser.nextValue();

        if(!(value instanceof JSONObject))
            throw new IllegalArgumentException(
                "INVALID_JSON_OBJECT"
            );

        if(parser.nextClean()!=0)
            throw new IllegalArgumentException(
                "INVALID_JSON_TRAILING_DATA"
            );

        return (JSONObject)value;
    }

    static boolean hidden(
        Object value,
        String bearer
    ) throws Exception {

        if(value instanceof String){

            return ((String)value).contains(bearer);
        }

        if(value instanceof JSONObject){

            JSONObject object=(JSONObject)value;

            Iterator<String> keys=object.keys();

            while(keys.hasNext()){

                String key=keys.next();

                String normalized=key
                    .toLowerCase(java.util.Locale.ROOT)
                    .replace("-","")
                    .replace("_","");

                if(PRIVATE_KEYS.contains(normalized))
                    return true;

                if(hidden(object.opt(key),bearer))
                    return true;
            }
        }

        if(value instanceof JSONArray){

            JSONArray array=(JSONArray)value;

            for(int i=0;i<array.length();i++){

                if(hidden(array.opt(i),bearer))
                    return true;
            }
        }

        return false;
    }

    private static int requestLimit(String operation) {

        if ("notification-customer".equals(operation)) return 8192;

        if (collectionOperation(operation))
            return 32 * 1024;

        if("create".equals(operation))return MAX_REQUEST;
        if("save".equals(operation))return MAX_REQUEST;
        if("reject".equals(operation))return 8192;

        if("document-upload".equals(operation))
            return MAX_DOCUMENT;

        return 1024;
    }

    private static int responseLimit(String operation) {

        if ("notification-customer".equals(operation)) return 131072;

        if("document-download".equals(operation))
            return MAX_DOCUMENT;

        if("document-preview".equals(operation))
            return MAX_DOCUMENT;

        return MAX_RESPONSE;
    }

    private static Result denied(int status,String error) {

        try{

            return new Result(
                status,
                new JSONObject()
                    .put("success",false)
                    .put("error",error)
            );

        }catch(Exception impossible){

            throw new IllegalStateException(
                "FAILURE_RESULT_REQUIRED"
            );
        }
    }

    private static Result uncertain() {

        return denied(
            503,
            "LOAN_DRAFT_RECONCILIATION_REQUIRED"
        );
    }

    private static byte[] bounded(
        InputStream stream,
        int limit
    ) throws Exception {

        if(stream==null)
            throw new IllegalArgumentException(
                "RESPONSE_REQUIRED"
            );

        try(
            InputStream input=stream;
            ByteArrayOutputStream output=
                new ByteArrayOutputStream()
        ){

            byte[] buffer=new byte[8192];

            int total=0;
            int count;

            while((count=input.read(buffer))!=-1){

                total+=count;

                if(total>limit)
                    throw new IllegalArgumentException(
                        "LOAN_RESPONSE_LIMIT"
                    );

                output.write(buffer,0,count);
            }

            return output.toByteArray();
        }
    }

    static boolean validRequest(
        String operation,
        String rawBody,
        String bearer
    ) {

        try {

            if(!allowed(operation))return false;
            if(!hex(bearer))return false;
            if(rawBody==null)return false;

            byte[] bytes=utf8(rawBody);

            if(bytes.length<1)return false;

            if(bytes.length>requestLimit(operation))
                return false;

            return !hidden(parse(rawBody),bearer);

        }catch(Exception invalid){

            return false;
        }
    }

    Result execute(
        String operation,
        String rawBody,
        Scope scope,
        String bearer,
        CurrentScope currentScope
    ) {

        if(!enabled)
            return denied(503,"NATIVE_LOAN_DISABLED");

        if(!hex(bearer))
            return denied(401,"SESSION_REQUIRED");

        if(!valid(scope))
            return denied(401,"SESSION_REQUIRED");

        if(currentScope==null)
            return denied(401,"SESSION_REQUIRED");

        byte[] body;

        try{

            String expectedBinding=hash(
                utf8("PAISARULE_NATIVE_BINDING_V1:"+bearer)
            );

            if(!expectedBinding.equals(scope.binding))
                return denied(401,"SESSION_INVALID");

            if(!allowed(operation))
                return denied(400,"INVALID_LOAN_REQUEST");

            if(rawBody==null)
                return denied(400,"INVALID_LOAN_REQUEST");

            body=utf8(rawBody);

            if(body.length<1)
                return denied(400,"INVALID_LOAN_REQUEST");

            if(body.length>requestLimit(operation))
                return denied(413,"LOAN_REQUEST_LIMIT");

            JSONObject parsed=parse(rawBody);

            if(hidden(parsed,bearer))
                return denied(400,"PRIVATE_FIELD_DENIED");

            if(!same(scope,currentScope.snapshot()))
                return denied(401,"SESSION_INVALID");

        }catch(Exception invalid){

            return denied(400,"INVALID_LOAN_REQUEST");
        }

        HttpsURLConnection connection=null;
        boolean responseReusable = false;

        try{

            URL url=new URL(operationUrl(operation));

            connection=factory.open(url);

            if(connection==null)return uncertain();

            if(!url.toExternalForm().equals(
                connection.getURL().toExternalForm()
            ))return uncertain();

            connection.setInstanceFollowRedirects(false);

            connection.setConnectTimeout(10000);

            connection.setReadTimeout(
                operation.startsWith("document-")
                    ?180000:45000
            );

            connection.setUseCaches(false);
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);

            connection.setRequestProperty(
                "Content-Type",
                "application/json"
            );

            connection.setRequestProperty(
                "Authorization",
                "Bearer "+bearer
            );

            connection.setRequestProperty(
                "X-Paisarule-Session-Binding",
                scope.binding
            );

            connection.setRequestProperty(
                "Accept-Encoding",
                "identity"
            );

            connection.setRequestProperty(
                "Cache-Control",
                "no-store"
            );

            connection.setFixedLengthStreamingMode(
                body.length
            );

            try(OutputStream output=
                connection.getOutputStream()){

                output.write(body);
            }

            int status=connection.getResponseCode();

            if(!STATUSES.contains(status))
                return uncertain();

            if(!url.toExternalForm().equals(
                connection.getURL().toExternalForm()
            ))return uncertain();

            String type=connection.getContentType();

            if(type==null)return uncertain();

            if(!"application/json".equalsIgnoreCase(
                type.split(";")[0].trim()
            ))return uncertain();

            byte[] bytes=bounded(
                status>=400
                    ?connection.getErrorStream()
                    :connection.getInputStream(),
                responseLimit(operation)
            );

            String text=StandardCharsets.UTF_8
                .newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(bytes))
                .toString();

            JSONObject response=parse(text);

            if(hidden(response,bearer))
                return uncertain();

            if(!same(scope,currentScope.snapshot()))
                return uncertain();

            responseReusable = status >= 200 && status < 300;
            return new Result(status,response);

        }catch(Exception unavailable){

            return uncertain();

        }finally{

            if(connection!=null && !responseReusable)
                connection.disconnect();
        }
    }
}
