package com.paisarule.cloud;

import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import org.json.JSONObject;

import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

final class CloudSessionMonitor {

    private static final long INTERVAL_SECONDS = 600L;
    private static final long MIN_HINT_INTERVAL = 1000L;

    interface Listener {

        void onSessionState(
            String status,
            long generation
        );
    }

    private final CloudOwnerAuthController auth;

    private final Handler main =
        new Handler(Looper.getMainLooper());

    private final ScheduledExecutorService worker =
        Executors.newSingleThreadScheduledExecutor();

    private ScheduledFuture<?> scheduled;
    private ScheduledFuture<?> pendingHint;

    private CloudSessionEventStream stream;

    private long generation;
    private long lastVerification;

    private boolean running;
    private boolean closed;
    private boolean terminating;

    private String expectedBinding;
    private Listener listener;

    CloudSessionMonitor(
        CloudOwnerAuthController auth
    ) {

        if (auth == null) {

            throw new IllegalArgumentException(
                "AUTH_REQUIRED"
            );
        }

        this.auth = auth;
    }

    synchronized void start(
        String binding,
        Listener callback
    ) {

        if (
            closed ||
            binding == null ||
            !binding.matches("[a-f0-9]{64}") ||
            callback == null
        ) {

            throw new IllegalArgumentException(
                "INVALID_MONITOR_START"
            );
        }

        stop();

        expectedBinding = binding;
        listener = callback;

        running = true;
        terminating = false;

        final long current = generation;

        scheduled = worker.scheduleWithFixedDelay(
            () -> verify(current),
            0L,
            INTERVAL_SECONDS,
            TimeUnit.SECONDS
        );
    }

    synchronized void stop() {

        generation++;

        running = false;
        terminating = false;
        lastVerification = 0L;

        expectedBinding = null;
        listener = null;

        if (scheduled != null) {

            scheduled.cancel(false);
            scheduled = null;
        }

        if (pendingHint != null) {

            pendingHint.cancel(false);
            pendingHint = null;
        }

        if (stream != null) {

            stream.close();
            stream = null;
        }
    }

    synchronized boolean isCurrent(long value) {

        return !closed &&
            running &&
            generation == value;
    }

    private synchronized void hint(long current) {

        if (
            !isCurrent(current) ||
            terminating ||
            pendingHint != null
        ) {

            return;
        }

        long elapsed =
            SystemClock.elapsedRealtime() -
            lastVerification;

        long delay = Math.max(
            0L,
            MIN_HINT_INTERVAL - elapsed
        );

        pendingHint = worker.schedule(
            () -> {

                synchronized (this) {

                    if (!isCurrent(current)) {
                        return;
                    }

                    pendingHint = null;
                }

                verify(current);
            },
            delay,
            TimeUnit.MILLISECONDS
        );
    }

    private void ensureStream(
        long current,
        String binding
    ) {

        synchronized (this) {

            if (
                !isCurrent(current) ||
                terminating ||
                stream != null
            ) {

                return;
            }
        }

        // This executes on the worker, not UI thread.
        CloudSessionEventStream created =
            auth.createEventStream(
                binding,
                () -> hint(current)
            );

        if (created == null) {

            return;
        }

        synchronized (this) {

            if (
                !isCurrent(current) ||
                terminating ||
                stream != null
            ) {

                created.close();

                return;
            }

            stream = created;

            try {

                stream.start();

            } catch (RuntimeException failure) {

                stream.close();
                stream = null;
            }
        }
    }

    private static boolean terminal(String state) {

        return "SESSION_REVOKED".equals(state) ||
            "SESSION_REQUIRED".equals(state) ||
            "SESSION_SCOPE_MISMATCH".equals(state) ||
            "SESSION_CLEANUP_REQUIRED".equals(state) ||
            "STALE_SESSION_EVENT".equals(state);
    }

    private void verify(long current) {

        String binding;

        synchronized (this) {

            if (
                !isCurrent(current) ||
                terminating
            ) {

                return;
            }

            binding = expectedBinding;

            lastVerification =
                SystemClock.elapsedRealtime();
        }

        String state;

        try {

            // Old monitor callbacks cannot verify
            // a newly selected owner session.

            JSONObject checked =
                auth.verifyExpectedSession(binding);

            String status =
                checked.optString("status","");

            if (
                Boolean.TRUE.equals(
                    checked.opt("success")
                ) &&
                "OWNER_SESSION_VALID".equals(status)
            ) {

                state = binding.equals(
                    checked.optString("binding","")
                )
                    ? "SESSION_VALID"
                    : "SESSION_SCOPE_MISMATCH";

            } else if (
                Boolean.FALSE.equals(
                    checked.opt("success")
                ) &&
                "SESSION_INVALID".equals(status)
            ) {

                state = "SESSION_REVOKED";

            } else if (
                "SESSION_REQUIRED".equals(status) ||
                "SESSION_SCOPE_MISMATCH".equals(status) ||
                "SESSION_CLEANUP_REQUIRED".equals(status) ||
                "STALE_SESSION_EVENT".equals(status)
            ) {

                state = status;

            } else {

                state = "SESSION_UNAVAILABLE";
            }

        } catch (Exception ignored) {

            state = "SESSION_UNAVAILABLE";
        }

        synchronized (this) {

            if (!isCurrent(current)) {

                return;
            }

            if (terminal(state)) {

                terminating = true;

                if (scheduled != null) {

                    scheduled.cancel(false);
                    scheduled = null;
                }

                if (pendingHint != null) {

                    pendingHint.cancel(false);
                    pendingHint = null;
                }

                if (stream != null) {

                    stream.close();
                    stream = null;
                }
            }
        }

        if ("SESSION_VALID".equals(state)) {

            ensureStream(current,binding);
        }

        final String delivered = state;

        main.post(() -> {

            Listener callback;

            synchronized (this) {

                if (!isCurrent(current)) {

                    return;
                }

                callback = listener;
            }

            try {

                callback.onSessionState(
                    delivered,
                    current
                );

            } finally {

                if (terminal(delivered)) {

                    synchronized (this) {

                        if (isCurrent(current)) {

                            stop();
                        }
                    }
                }
            }
        });
    }

    synchronized void close() {

        if (closed) {

            return;
        }

        stop();

        closed = true;

        worker.shutdownNow();
    }
}