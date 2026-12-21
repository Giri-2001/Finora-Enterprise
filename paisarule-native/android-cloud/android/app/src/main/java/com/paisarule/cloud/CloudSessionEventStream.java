package com.paisarule.cloud;

import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URL;
import java.nio.charset.StandardCharsets;

import javax.net.ssl.HttpsURLConnection;

final class CloudSessionEventStream implements AutoCloseable {

    private static final String ENDPOINT =
        "https://native-api.paisarule.com/native/v1/owner/auth/session/events";

    private static final int MAX_LINE = 8192;
    private static final int MAX_FRAME = 32768;

    interface Listener {
        void onHint();
    }

    private final Listener listener;

    private volatile boolean closed;
    private volatile HttpsURLConnection connection;

    private Thread worker;
    private String bearer; private boolean cleanReconnect;

    CloudSessionEventStream(
        String bearer,
        Listener listener
    ) {

        if (
            bearer == null ||
            !bearer.matches("[a-f0-9]{64}") ||
            listener == null
        ) {
            throw new IllegalArgumentException(
                "INVALID_EVENT_SESSION"
            );
        }

        this.bearer = bearer;
        this.listener = listener;
    }

    synchronized void start() {

        if (closed || worker != null) {
            throw new IllegalStateException(
                "EVENT_STREAM_NOT_AVAILABLE"
            );
        }

        worker = new Thread(
            this::run,
            "PaisaruleSessionEvents"
        );

        worker.setDaemon(true);
        worker.start();
    }

    private static String readLine(InputStream input)
        throws IOException {

        ByteArrayOutputStream output =
            new ByteArrayOutputStream();

        while (true) {

            int value = input.read();

            if (value == -1) {

                return output.size() == 0
                    ? null
                    : output.toString("UTF-8");
            }

            if (value == 10) {
                break;
            }

            if (output.size() >= MAX_LINE) {
                throw new IOException(
                    "EVENT_LINE_LIMIT"
                );
            }

            output.write(value);
        }

        String line = output.toString("UTF-8");

        if (line.endsWith("\r")) {
            line = line.substring(0,line.length()-1);
        }

        return line;
    }

    private void hint() {

        if (!closed) {
            listener.onHint();
        }
    }

    private void connect() throws Exception {

        HttpsURLConnection local = null;

        try {

            String token;

            synchronized (this) {

                if (closed || bearer == null) {
                    return;
                }

                token = bearer;
            }

            URL url = new URL(ENDPOINT);

            local = (HttpsURLConnection)
                url.openConnection();

            synchronized (this) {

                if (closed) {
                    local.disconnect();
                    return;
                }

                connection = local;
            }

            local.setInstanceFollowRedirects(false);
            local.setConnectTimeout(10000);
            local.setReadTimeout(35000);
            local.setUseCaches(false);
            local.setRequestMethod("GET");

            local.setRequestProperty(
                "Accept","text/event-stream"
            );

            local.setRequestProperty(
                "Authorization","Bearer " + token
            );

            local.setRequestProperty(
                "Cache-Control","no-store"
            );

            int status = local.getResponseCode();

            if (status != 200) {

                // HTTP errors are hints, not proof
                // of session revocation.

                hint();
                return;
            }

            String contentType =
                local.getContentType();

            if (
                contentType == null ||
                !"text/event-stream".equalsIgnoreCase(
                    contentType.split(";")[0].trim()
                )
            ) {
                throw new IOException(
                    "INVALID_EVENT_CONTENT_TYPE"
                );
            }

            try (
                InputStream input =
                    new java.io.BufferedInputStream(
                        local.getInputStream()
                    )
            ) {

                int frameSize = 0;
                boolean hasData = false;
                String eventName = ""; boolean ready = false;

                while (!closed) {

                    String line = readLine(input);

                    if (line == null) {

                        cleanReconnect =
                            ready && frameSize == 0;

                        break;
                    }

                    if (line.isEmpty()) {

                        if (
                            hasData &&
                            "session-ready".equals(eventName)
                        ) {
                            ready = true;
                        }

                        if (
                            hasData &&
                            (
                                "session-revoked".equals(eventName) ||
                                "session-revalidation-required".equals(eventName)
                            )
                        ) {

                            // Treat every data event as
                            // an untrusted hint.
                            // Authority verification is
                            // performed by the controller.

                            hint();
                        }

                        frameSize = 0;
                        hasData = false;
                        eventName = "";
                        continue;
                    }

                    frameSize += line.getBytes(
                        StandardCharsets.UTF_8
                    ).length;

                    if (frameSize > MAX_FRAME) {
                        throw new IOException(
                            "EVENT_FRAME_LIMIT"
                        );
                    }

                    if (line.startsWith("event:")) {

                        eventName = line.substring(6).trim();

                    } else if (line.startsWith("data:")) {

                        hasData = true;
                    }
                }
            }

        } finally {

            if (local != null) {
                local.disconnect();
            }

            connection = null;
        }
    }

    private void run() {

        try {

            while (!closed) {

                cleanReconnect = false;

                try {

                    connect();

                } catch (Exception ignored) {

                    cleanReconnect = false;

                    // Never log raw events or credentials.
                }

                if (closed) {
                    break;
                }

                // Only an abnormal disconnect requires
                // additional authoritative verification.
                if (!cleanReconnect) {
                    hint();
                }

                Thread.sleep(3000L);
            }

        } catch (InterruptedException ignored) {

            Thread.currentThread().interrupt();
        }
    }

    @Override
    public void close() {

        HttpsURLConnection current;
        Thread thread;

        synchronized (this) {

            if (closed) {
                return;
            }

            closed = true;
            bearer = null;

            current = connection;
            thread = worker;
        }

        if (thread != null) {
            thread.interrupt();
        }

        if (current != null) {

            // Avoid blocking the Android UI thread
            // during network disconnection.

            Thread cleanup = new Thread(
                current::disconnect,
                "PaisaruleEventCleanup"
            );

            cleanup.setDaemon(true);
            cleanup.start();
        }
    }
}