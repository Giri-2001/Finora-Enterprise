package com.paisarule.cloud;

import org.json.JSONObject;
import org.json.JSONTokener;

import java.net.URL;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;

import javax.net.ssl.HttpsURLConnection;

final class CloudHealth {

    private static final String ENDPOINT =
        "https://api.paisarule.com/db-health";

    private static JSONObject unavailable() {

        try {

            return new JSONObject()
                .put("success",false)
                .put("status","UNAVAILABLE")
                .put("httpStatus",503);

        } catch (Exception ignored) {

            throw new IllegalStateException(
                "HEALTH_RESULT_FAILED"
            );
        }
    }

    synchronized JSONObject check() {

        HttpsURLConnection connection = null;

        try {

            connection = (HttpsURLConnection)
                new URL(ENDPOINT).openConnection();

            connection.setRequestMethod("GET");
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(10000);
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);

            connection.setRequestProperty(
                "Accept","application/json"
            );

            connection.setRequestProperty(
                "Cache-Control","no-store"
            );

            if (connection.getResponseCode() != 200) {

                return unavailable();
            }

            String type =
                connection.getContentType();

            if (
                type == null ||
                !"application/json".equalsIgnoreCase(
                    type.split(";")[0].trim()
                )
            ) {

                return unavailable();
            }

            byte[] bytes;

            try (
                InputStream input =
                    connection.getInputStream();

                ByteArrayOutputStream output =
                    new ByteArrayOutputStream()
            ) {

                byte[] buffer = new byte[1024];

                int count;

                while (
                    (count = input.read(buffer)) != -1
                ) {

                    if (output.size()+count > 8192) {

                        return unavailable();
                    }

                    output.write(buffer,0,count);
                }

                bytes = output.toByteArray();
            }

            String raw = StandardCharsets.UTF_8
                .newDecoder()
                .decode(
                    java.nio.ByteBuffer.wrap(bytes)
                ).toString();

            JSONTokener parser =
                new JSONTokener(raw);

            Object parsed = parser.nextValue();

            if (
                !(parsed instanceof JSONObject) ||
                parser.nextClean() != 0
            ) {

                return unavailable();
            }

            JSONObject data = (JSONObject)parsed;

            if (
                !Boolean.TRUE.equals(
                    data.opt("success")
                ) ||
                !"PAISARULE".equals(
                    data.opt("brand")
                ) ||
                !"paisarule-cloud-api".equals(
                    data.opt("service")
                ) ||
                !"CONNECTED".equals(
                    data.opt("database")
                ) ||
                !"READY".equals(
                    data.opt("status")
                )
            ) {

                return unavailable();
            }

            return new JSONObject()
                .put("success",true)
                .put("httpStatus",200)
                .put("brand","PAISARULE")
                .put("service","paisarule-cloud-api")
                .put("database","CONNECTED")
                .put("status","READY");

        } catch (Exception ignored) {

            return unavailable();

        } finally {

            if (connection != null) {

                connection.disconnect();
            }
        }
    }
}