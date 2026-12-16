package com.paisarule.cloud;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;

import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.Arrays;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class CloudSecureVault {

    private static final Object LOCK = new Object();

    private static final String KEYSTORE =
        "AndroidKeyStore";

    private static final int IV_LENGTH = 12;

    private static final int MAX_PLAINTEXT =
        256 * 1024;

    private static final int MAX_STORED =
        MAX_PLAINTEXT + 29;

    enum Slot {

        SESSION(
            "session.v1.enc",
            "paisarule.cloud.session.v1"
        ),

        SAVED_ACCOUNTS(
            "saved-accounts.v1.enc",
            "paisarule.cloud.saved-accounts.v1"
        );

        final String fileName;
        final String keyAlias;

        Slot(String fileName, String keyAlias) {

            this.fileName = fileName;
            this.keyAlias = keyAlias;
        }
    }

    private final File directory;

    CloudSecureVault(Context context)
        throws IOException {

        directory = new File(
            context.getApplicationContext()
                .getNoBackupFilesDir(),
            "paisarule-secure"
        );

        if (
            !directory.isDirectory() &&
            !directory.mkdirs()
        ) {
            throw new IOException(
                "VAULT_DIRECTORY_UNAVAILABLE"
            );
        }
    }

    private AtomicFile storage(Slot slot) {

        return new AtomicFile(
            new File(directory, slot.fileName)
        );
    }

    private boolean hasArtifacts(AtomicFile file) {

        File base = file.getBaseFile();

        return base.exists() ||
            new File(base.getPath() + ".bak").exists() ||
            new File(base.getPath() + ".new").exists();
    }

    private SecretKey key(
        Slot slot,
        boolean create
    ) throws Exception {

        KeyStore store =
            KeyStore.getInstance(KEYSTORE);

        store.load(null);

        if (store.containsAlias(slot.keyAlias)) {

            java.security.Key existing =
                store.getKey(slot.keyAlias, null);

            if (!(existing instanceof SecretKey)) {

                throw new IOException(
                    "INVALID_VAULT_KEY"
                );
            }

            return (SecretKey) existing;
        }

        if (!create) {

            throw new IOException("VAULT_KEY_MISSING");
        }

        KeyGenerator generator =
            KeyGenerator.getInstance(
                KeyProperties.KEY_ALGORITHM_AES,
                KEYSTORE
            );

        generator.init(
            new KeyGenParameterSpec.Builder(
                slot.keyAlias,
                KeyProperties.PURPOSE_ENCRYPT |
                KeyProperties.PURPOSE_DECRYPT
            )
            .setBlockModes(
                KeyProperties.BLOCK_MODE_GCM
            )
            .setEncryptionPaddings(
                KeyProperties.ENCRYPTION_PADDING_NONE
            )
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .build()
        );

        return generator.generateKey();
    }

    private byte[] aad(Slot slot) {

        return slot.keyAlias.getBytes(
            StandardCharsets.UTF_8
        );
    }

    private byte[] readEncrypted(AtomicFile file)
        throws IOException {

        try (
            FileInputStream input = file.openRead();
            ByteArrayOutputStream output =
                new ByteArrayOutputStream()
        ) {

            byte[] buffer = new byte[4096];

            int count;
            int total = 0;

            while ((count = input.read(buffer)) != -1) {

                total += count;

                if (total > MAX_STORED) {

                    throw new IOException(
                        "VAULT_SIZE_LIMIT"
                    );
                }

                output.write(buffer, 0, count);
            }

            return output.toByteArray();

        } catch (FileNotFoundException missing) {

            if (hasArtifacts(file)) {

                throw new IOException(
                    "VAULT_RECOVERY_REQUIRED",
                    missing
                );
            }

            return null;
        }
    }

    void write(
        Slot slot,
        byte[] plaintext
    ) throws Exception {

        synchronized (LOCK) {

            if (
                plaintext == null ||
                plaintext.length == 0 ||
                plaintext.length > MAX_PLAINTEXT
            ) {

                throw new IOException(
                    "INVALID_VAULT_PAYLOAD"
                );
            }

            AtomicFile file = storage(slot);

            SecretKey secret =
                key(slot, !hasArtifacts(file));

            Cipher cipher =
                Cipher.getInstance("AES/GCM/NoPadding");

            cipher.init(
                Cipher.ENCRYPT_MODE,
                secret
            );

            cipher.updateAAD(aad(slot));

            byte[] iv = cipher.getIV();

            if (iv.length != IV_LENGTH) {

                throw new IOException(
                    "INVALID_VAULT_IV"
                );
            }

            byte[] ciphertext =
                cipher.doFinal(plaintext);

            ByteBuffer buffer = ByteBuffer.allocate(
                1 + IV_LENGTH + ciphertext.length
            );

            buffer.put((byte) 1);
            buffer.put(iv);
            buffer.put(ciphertext);

            byte[] encoded = buffer.array();

            FileOutputStream output = null;

            try {

                output = file.startWrite();

                output.write(encoded);

                file.finishWrite(output);

                output = null;

            } catch (Exception failure) {

                if (output != null) {
                    file.failWrite(output);
                }

                throw failure;
            }

            byte[] persisted = readEncrypted(file);

            if (
                persisted == null ||
                !MessageDigest.isEqual(encoded, persisted)
            ) {

                throw new IOException(
                    "VAULT_WRITE_NOT_CONFIRMED"
                );
            }

            byte[] verified = read(slot);

            try {

                if (
                    verified == null ||
                    !MessageDigest.isEqual(
                        plaintext, verified
                    )
                ) {

                    throw new IOException(
                        "VAULT_READBACK_FAILED"
                    );
                }

            } finally {

                if (verified != null) {
                    Arrays.fill(verified, (byte) 0);
                }
            }
        }
    }

    byte[] read(Slot slot) throws Exception {

        synchronized (LOCK) {

            byte[] stored =
                readEncrypted(storage(slot));

            if (stored == null) {
                return null;
            }

            if (
                stored.length < 30 ||
                stored.length > MAX_STORED
            ) {

                throw new IOException(
                    "INVALID_VAULT_LENGTH"
                );
            }

            ByteBuffer buffer =
                ByteBuffer.wrap(stored);

            if (buffer.get() != 1) {

                throw new IOException(
                    "INVALID_VAULT_VERSION"
                );
            }

            byte[] iv = new byte[IV_LENGTH];

            buffer.get(iv);

            byte[] ciphertext =
                new byte[buffer.remaining()];

            buffer.get(ciphertext);

            Cipher cipher =
                Cipher.getInstance("AES/GCM/NoPadding");

            cipher.init(
                Cipher.DECRYPT_MODE,
                key(slot, false),
                new GCMParameterSpec(128, iv)
            );

            cipher.updateAAD(aad(slot));

            return cipher.doFinal(ciphertext);
        }
    }

    void clear(Slot slot) throws IOException {

        synchronized (LOCK) {

            AtomicFile file = storage(slot);

            file.delete();

            if (hasArtifacts(file)) {

                throw new IOException(
                    "VAULT_CLEAR_FAILED"
                );
            }
        }
    }
}