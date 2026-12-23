package com.paisarule.cloud;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.cert.Certificate;

import javax.net.ssl.HttpsURLConnection;

final class CloudLoanHttpsT4R5A2Test {

    private static void check(
        boolean condition,
        String message
    ){

        if(!condition)
            throw new AssertionError(message);
    }

    private static String sha(String text)
        throws Exception {

        byte[] bytes=MessageDigest
            .getInstance("SHA-256")
            .digest(text.getBytes(StandardCharsets.UTF_8));

        StringBuilder result=new StringBuilder();

        for(byte value:bytes){

            int n=value&255;

            if(n<16)result.append('0');

            result.append(Integer.toHexString(n));
        }

        return result.toString();
    }

    static final class MockConnection
        extends HttpsURLConnection {

        final ByteArrayOutputStream sent=
            new ByteArrayOutputStream();

        int status=200;

        String type="application/json";

        String response="{\"success\":true}";

        MockConnection(URL url){
            super(url);
        }

        @Override
        public void connect(){}

        @Override
        public void disconnect(){}

        @Override
        public boolean usingProxy(){return false;}

        @Override
        public String getCipherSuite(){return "MOCK";}

        @Override
        public Certificate[] getLocalCertificates(){
            return null;
        }

        @Override
        public Certificate[] getServerCertificates(){
            return null;
        }

        @Override
        public OutputStream getOutputStream(){
            return sent;
        }

        @Override
        public int getResponseCode(){
            return status;
        }

        @Override
        public String getContentType(){
            return type;
        }

        @Override
        public InputStream getInputStream(){

            return new ByteArrayInputStream(
                response.getBytes(
                    StandardCharsets.UTF_8
                )
            );
        }

        @Override
        public InputStream getErrorStream(){
            return getInputStream();
        }
    }

    public static void main(String[] args)
        throws Exception {

        String bearer=String.format("%064d",1);

        String binding=sha(
            "PAISARULE_NATIVE_BINDING_V1:"+bearer
        );

        CloudLoanHttps.Scope scope=
            new CloudLoanHttps.Scope(
                "12345678-1234-1234-1234-123456789abc",
                "22345678-1234-1234-1234-123456789abc",
                "32345678-1234-1234-1234-123456789abc",
                binding
            );

        final CloudLoanHttps.Scope[] current={scope};

        final MockConnection[] last={null};

        final String[] mode={"valid"};

        final int[] calls={0};

        CloudLoanHttps transport=
            new CloudLoanHttps(true,url->{

                calls[0]++;

                MockConnection connection=
                    new MockConnection(url);

                last[0]=connection;

                if("redirect".equals(mode[0]))
                    connection.status=302;

                if("invalid".equals(mode[0]))
                    connection.type="text/plain";

                if("private".equals(mode[0]))
                    connection.response=
                        "{\"token\":\""+bearer+"\"}";

                if("revoked".equals(mode[0]))
                    current[0]=null;

                return connection;
            });

        String[] operations={
            "commit","confirmations","create",
            "details","document-download",
            "document-preview","document-recovery",
            "document-remove","document-upload",
            "get","history","list","portfolio",
            "recover","reject","rejected","save"
        };

        for(String operation:operations){

            String raw="{ \"mock\": true }";

            CloudLoanHttps.Result result=
                transport.execute(
                    operation,raw,scope,bearer,
                    ()->current[0]
                );

            check(result.httpStatus==200,"ROUTE");

            check(last[0].getURL().toExternalForm().equals(
                "https://native-api.paisarule.com/native/v1/owner/storage/loans/draft/"+operation
            ),"EXACT_ENDPOINT");

            check(last[0].sent.toString("UTF-8").equals(raw),
                "RAW_BODY");

            check(!last[0].getInstanceFollowRedirects(),
                "REDIRECT_CONTROL");

            check(
                ("Bearer "+bearer).equals(
                    last[0].getRequestProperty(
                        "Authorization"
                    )
                ),
                "NATIVE_BEARER"
            );
        }

        System.out.println("PASS: Exact 17 Android Loan routes");
        System.out.println("PASS: Original JSON bytes preserved");

        String document=
            "{\"base64\":\"AAEZgMj/\",\"sha256\":\"mock-sha256\"}";

        CloudLoanHttps.Result uploaded=
            transport.execute(
                "document-upload",
                document,
                scope,
                bearer,
                ()->current[0]
            );

        check(uploaded.httpStatus==200,"DOCUMENT");

        check(
            last[0].sent.toString("UTF-8").equals(document),
            "DOCUMENT_BYTES"
        );

        System.out.println("PASS: Mock document bytes preserved");

        int before=calls[0];

        check(
            transport.execute(
                "collections/save","{}",scope,bearer,
                ()->scope
            ).httpStatus==400,
            "UNKNOWN_ROUTE"
        );

        check(
            transport.execute(
                "portfolio","{}",scope,"invalid",
                ()->scope
            ).httpStatus==401,
            "INVALID_BEARER"
        );

        check(
            transport.execute(
                "portfolio","{}",scope,bearer,
                ()->null
            ).httpStatus==401,
            "CURRENT_SCOPE"
        );

        check(calls[0]==before,"NO_INVALID_DISPATCH");

        System.out.println("PASS: Route bearer and scope protection");

        for(String test:new String[]{
            "redirect","invalid","private"
        }){

            mode[0]=test;

            int previous=calls[0];

            check(
                transport.execute(
                    "portfolio","{}",scope,bearer,
                    ()->scope
                ).httpStatus==503,
                test
            );

            check(calls[0]==previous+1,"NO_RETRY");
        }

        System.out.println("PASS: Redirect and response rejection");
        System.out.println("PASS: No automatic retries");

        mode[0]="revoked";

        check(
            transport.execute(
                "portfolio","{}",scope,bearer,
                ()->current[0]
            ).httpStatus==503,
            "REVOKED"
        );

        System.out.println("PASS: Revoked Session response denied");
        System.out.println("PASS: All connections mocked");
        System.out.println("T4R5A2_ANDROID_TEST=PASS");
    }
}
