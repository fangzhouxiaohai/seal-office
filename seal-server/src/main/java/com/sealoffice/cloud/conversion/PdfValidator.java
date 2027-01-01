package com.sealoffice.cloud.conversion;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.DataFormatException;
import java.util.zip.Inflater;

/**
 * PDF 输出校验：Node converter/pdf.cjs 的等价实现（无 pdf-lib 依赖的结构性等价）。
 * 校验文件头版本、尾部 %%EOF、startxref 引用与至少一个页面对象；
 * 伪装内容（仅有头尾但无交叉引用与页面）一律拒绝。
 * 兼容 PDF 1.5+ 对象流：页对象可能压缩在 FlateDecode 的 /ObjStm 流中。
 */
public final class PdfValidator {

    private static final Pattern HEAD = Pattern.compile("^%PDF-1\\.[0-9]|^%PDF-2\\.0");
    private static final Pattern EOF = Pattern.compile("%%EOF\\s*$");
    private static final Pattern PAGE = Pattern.compile("/Type\\s*/Page(?![a-zA-Z])");

    private PdfValidator() {
    }

    /** 校验失败抛出 IllegalArgumentException，由调用方统一转 502。 */
    public static void validate(byte[] data) {
        if (data == null || data.length < 9) {
            throw new IllegalArgumentException("转换结果不是完整的 PDF");
        }
        String head = new String(data, 0, 9, StandardCharsets.US_ASCII);
        if (!HEAD.matcher(head).find()) {
            throw new IllegalArgumentException("转换结果不是完整的 PDF");
        }
        int tailStart = Math.max(0, data.length - 2048);
        String tail = new String(data, tailStart, data.length - tailStart, StandardCharsets.ISO_8859_1);
        if (!EOF.matcher(tail).find() || !tail.contains("startxref")) {
            throw new IllegalArgumentException("转换结果不是完整的 PDF");
        }
        String whole = new String(data, StandardCharsets.ISO_8859_1);
        if (!PAGE.matcher(whole).find() && !hasPageInCompressedStreams(data)) {
            throw new IllegalArgumentException("转换结果 PDF 没有页面");
        }
    }

    /** 解压 PDF 中的 FlateDecode 流（含对象流 /ObjStm），检查页对象字典。 */
    private static boolean hasPageInCompressedStreams(byte[] data) {
        byte[] marker = "stream".getBytes(StandardCharsets.ISO_8859_1);
        int from = 0;
        while (from < data.length) {
            int at = indexOf(data, marker, from);
            if (at < 0) return false;
            int start = at + marker.length;
            if (start >= data.length) return false;
            if (data[start] == '\r') start++;
            if (start < data.length && data[start] == '\n') start++;
            int end = indexOf(data, "endstream".getBytes(StandardCharsets.ISO_8859_1), start);
            if (end < 0) return false;
            if (end - start <= 20 * 1024 * 1024 && looksDeflated(data, start)) {
                String text = inflate(data, start, end - start);
                if (text != null && PAGE.matcher(text).find()) return true;
            }
            from = end + 9;
        }
        return false;
    }

    private static boolean looksDeflated(byte[] data, int start) {
        if (start + 1 >= data.length) return false;
        int b0 = data[start] & 0xff;
        int b1 = data[start + 1] & 0xff;
        return (b0 & 0x0f) == 8 && ((b0 << 8) | b1) % 31 == 0;
    }

    private static String inflate(byte[] data, int offset, int length) {
        Inflater inflater = new Inflater();
        try {
            inflater.setInput(data, offset, length);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int total = 0;
            while (!inflater.finished() && total <= 20 * 1024 * 1024) {
                int read;
                try {
                    read = inflater.inflate(buffer);
                } catch (DataFormatException error) {
                    return null;
                }
                if (read == 0) {
                    if (inflater.needsInput() || inflater.needsDictionary()) break;
                    continue;
                }
                out.write(buffer, 0, read);
                total += read;
            }
            return total > 0 ? out.toString(StandardCharsets.ISO_8859_1) : null;
        } finally {
            inflater.end();
        }
    }

    private static int indexOf(byte[] data, byte[] pattern, int from) {
        outer:
        for (int i = Math.max(0, from); i <= data.length - pattern.length; i++) {
            for (int j = 0; j < pattern.length; j++) {
                if (data[i + j] != pattern[j]) continue outer;
            }
            return i;
        }
        return -1;
    }
}
