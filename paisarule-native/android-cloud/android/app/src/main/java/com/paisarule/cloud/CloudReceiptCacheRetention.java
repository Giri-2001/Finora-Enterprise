package com.paisarule.cloud;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.concurrent.atomic.AtomicBoolean;

final class CloudReceiptCacheRetention {

    private static final long RETENTION_MS =
        24L * 60L * 60L * 1000L;

    private static final AtomicBoolean started =
        new AtomicBoolean(false);

    private CloudReceiptCacheRetention() {}

    static boolean expired(long modified, long now) {
        return modified > 0L
            && modified <= now
            && now - modified >= RETENTION_MS;
    }

    static boolean allowedBinding(String name) {
        return name != null
            && name.matches("[a-f0-9]{64}");
    }

    static boolean allowedOutput(String folder, String name) {

        if (name == null || name.contains("..")) {
            return false;
        }

        if ("finora_receipt_share".equals(folder)) {
            return ".nomedia".equals(name)
                || name.matches(
                    "[A-Za-z0-9_-][A-Za-z0-9_.-]{0,179}[.]png"
                );
        }

        if ("paisarule-reports".equals(folder)) {
            return name.matches(
                "[A-Za-z0-9_-][A-Za-z0-9_.-]{0,179}[.]pdf"
            );
        }

        return false;
    }

    private static boolean directChild(
        File parent,
        File child
    ) throws IOException {

        return !Files.isSymbolicLink(child.toPath())
            && parent.getCanonicalFile().equals(
                child.getCanonicalFile().getParentFile()
            );
    }

    static void clean(File cache, long now)
        throws IOException {

        File root = new File(
            cache, "paisarule-session-output"
        );

        if (!root.isDirectory()
            || !directChild(cache, root)) {
            return;
        }

        File[] sessions = root.listFiles();

        if (sessions == null) {
            return;
        }

        for (File session : sessions) {

            if (!allowedBinding(session.getName())
                || !session.isDirectory()
                || !directChild(root, session)) {
                continue;
            }

            for (String folder : new String[]{
                "finora_receipt_share",
                "paisarule-reports"
            }) {

                File directory = new File(session, folder);

                if (!directory.isDirectory()
                    || !directChild(session, directory)) {
                    continue;
                }

                File[] outputs = directory.listFiles();

                if (outputs == null) {
                    continue;
                }

                for (File output : outputs) {

                    if (output.isFile()
                        && directChild(directory, output)
                        && allowedOutput(folder, output.getName())
                        && expired(output.lastModified(), now)) {

                        Files.deleteIfExists(output.toPath());
                    }
                }
            }
        }
    }

    static void startOnce(File cache) {

        if (cache == null
            || !started.compareAndSet(false, true)) {
            return;
        }

        new Thread(() -> {

            try {
                clean(cache, System.currentTimeMillis());
            } catch (Exception ignored) {
                // Retention failure must not block login.
            }

        }, "paisarule-private-cache-retention").start();
    }
}