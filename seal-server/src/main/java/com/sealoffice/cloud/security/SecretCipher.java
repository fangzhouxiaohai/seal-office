package com.sealoffice.cloud.security;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;

/**
 * 敏感配置加密：AES-256-GCM，按用途（ai / pay）从主密钥派生独立 256 位密钥。
 * 主密钥来自 SEAL_KEY_SECRET（未配置时使用本机默认值，仅用于本地与初始部署，生产建议显式配置）。
 * 密文格式：v1:{base64(iv[12] + ciphertext + tag[16])}。
 */
@Component
public class SecretCipher {

    private static final SecureRandom RANDOM = new SecureRandom();
    private final String master;

    public SecretCipher(@Value("${seal.key-secret:seal-office-cloud-2026-local-key}") String master) {
        this.master = master == null || master.isEmpty() ? "seal-office-cloud-2026-local-key" : master;
    }

    private SecretKeySpec key(String scope) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest((master + ":" + scope).getBytes(StandardCharsets.UTF_8));
            return new SecretKeySpec(digest, "AES");
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    public String encrypt(String scope, String plaintext) {
        if (plaintext == null || plaintext.isEmpty()) return null;
        try {
            byte[] iv = new byte[12];
            RANDOM.nextBytes(iv);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key(scope), new GCMParameterSpec(128, iv));
            byte[] encrypted = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
            byte[] combined = new byte[iv.length + encrypted.length];
            System.arraycopy(iv, 0, combined, 0, iv.length);
            System.arraycopy(encrypted, 0, combined, iv.length, encrypted.length);
            return "v1:" + Base64.getEncoder().encodeToString(combined);
        } catch (Exception error) {
            throw new IllegalStateException("敏感配置加密失败", error);
        }
    }

    public String decrypt(String scope, String value) {
        if (value == null || value.isEmpty()) return null;
        try {
            if (!value.startsWith("v1:")) return null;
            byte[] combined = Base64.getDecoder().decode(value.substring(3));
            byte[] iv = new byte[12];
            System.arraycopy(combined, 0, iv, 0, 12);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(scope), new GCMParameterSpec(128, iv));
            byte[] plain = cipher.doFinal(combined, 12, combined.length - 12);
            return new String(plain, StandardCharsets.UTF_8);
        } catch (Exception error) {
            return null;
        }
    }

    /** 脱敏标识：仅保留末尾 4 位，短值完全遮蔽 */
    public static String mask(String value, int keepTail) {
        if (value == null || value.isEmpty()) return "";
        String clean = value.replaceAll("\\s+", "");
        if (clean.length() <= keepTail + 2) return "****";
        return "****" + clean.substring(clean.length() - keepTail);
    }
}
