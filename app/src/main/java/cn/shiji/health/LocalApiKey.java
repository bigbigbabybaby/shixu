package cn.shiji.health;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.Arrays;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class LocalApiKey {
    private static final String ALIAS = "cn.shiji.health.deepseek.v1";
    private static final String PROVIDER = "AndroidKeyStore";
    private static final String CIPHER = "AES/GCM/NoPadding";
    private final SharedPreferences prefs;

    LocalApiKey(Context context) {
        prefs = context.getSharedPreferences("deepseek_credentials", Context.MODE_PRIVATE);
    }

    boolean exists() {
        return prefs.contains("encrypted") && prefs.contains("iv");
    }

    synchronized void save(String key) throws GeneralSecurityException, IOException {
        Cipher cipher = Cipher.getInstance(CIPHER);
        cipher.init(Cipher.ENCRYPT_MODE, secretKey(true));
        byte[] plain = key.getBytes(StandardCharsets.UTF_8);
        try {
            String encrypted = Base64.encodeToString(cipher.doFinal(plain), Base64.NO_WRAP);
            String iv = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP);
            if (!prefs.edit().putString("encrypted", encrypted).putString("iv", iv).commit()) {
                throw new IOException("无法保存密钥。");
            }
        } finally {
            Arrays.fill(plain, (byte) 0);
        }
    }

    synchronized String read() throws GeneralSecurityException, IOException {
        if (!exists()) return "";
        byte[] iv = Base64.decode(prefs.getString("iv", ""), Base64.NO_WRAP);
        byte[] encrypted = Base64.decode(prefs.getString("encrypted", ""), Base64.NO_WRAP);
        Cipher cipher = Cipher.getInstance(CIPHER);
        cipher.init(Cipher.DECRYPT_MODE, secretKey(false), new GCMParameterSpec(128, iv));
        byte[] plain = cipher.doFinal(encrypted);
        try {
            return new String(plain, StandardCharsets.UTF_8);
        } finally {
            Arrays.fill(plain, (byte) 0);
        }
    }

    synchronized boolean clear() {
        return prefs.edit().clear().commit();
    }

    private SecretKey secretKey(boolean create) throws GeneralSecurityException, IOException {
        KeyStore store = KeyStore.getInstance(PROVIDER);
        store.load(null);
        SecretKey secret = (SecretKey) store.getKey(ALIAS, null);
        if (secret != null) return secret;
        if (!create) throw new GeneralSecurityException("请重新设置 API 密钥。");
        KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build();
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER);
        generator.init(spec);
        return generator.generateKey();
    }
}
