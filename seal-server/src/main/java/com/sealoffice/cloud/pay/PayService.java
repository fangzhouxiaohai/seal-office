package com.sealoffice.cloud.pay;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sealoffice.cloud.admin.AdminAudit;
import com.sealoffice.cloud.common.ApiException;
import com.sealoffice.cloud.config.SealProperties;
import com.sealoffice.cloud.security.ClockHolder;
import com.sealoffice.cloud.security.SecretCipher;
import com.sealoffice.cloud.security.SessionContext.AdminPrincipal;
import com.sealoffice.cloud.store.AuditRecorder;
import com.sealoffice.cloud.vip.VipService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.io.ByteArrayInputStream;
import java.math.BigDecimal;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;

/**
 * 在线支付：微信支付 APIv3（Native）与支付宝（电脑网站支付）。
 * 两个通道初始化时均为空配置且未启用，密钥按用途 pay 以 AES-256-GCM 加密落库、只回显脱敏标识。
 * 回调验签、金额校验与幂等入账；重复回调不会重复延长会员。
 */
@Slf4j
@Service
public class PayService {

    public static final String WECHAT = "wechat";
    public static final String ALIPAY = "alipay";
    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");
    private static final DateTimeFormatter ALIPAY_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final int NOTIFY_SKEW_SECONDS = 300;

    private final JdbcTemplate jdbc;
    private final ClockHolder clock;
    private final SealProperties properties;
    private final SecretCipher cipher;
    private final ObjectMapper om;
    private final AuditRecorder audit;
    private final AdminAudit adminAudit;
    private final VipService vip;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(8)).build();

    public PayService(JdbcTemplate jdbc, ClockHolder clock, SealProperties properties, SecretCipher cipher,
                      ObjectMapper om, AuditRecorder audit, AdminAudit adminAudit, VipService vip) {
        this.jdbc = jdbc;
        this.clock = clock;
        this.properties = properties;
        this.cipher = cipher;
        this.om = om;
        this.audit = audit;
        this.adminAudit = adminAudit;
        this.vip = vip;
    }

    // ---------- 基础信息 ----------

    public String notifyUrl(String channel) {
        String origin = properties.getPublicOrigin() == null ? "" : properties.getPublicOrigin().replaceAll("/$", "");
        return origin + "/api/v1/pay/" + channel + "/notify";
    }

    private static String channelName(String channel) {
        return WECHAT.equals(channel) ? "微信支付" : ALIPAY.equals(channel) ? "支付宝" : channel;
    }

    private static boolean validChannel(String channel) {
        return WECHAT.equals(channel) || ALIPAY.equals(channel);
    }

    private Map<String, Object> channelRow(String channel) {
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT * FROM pay_channels WHERE channel=?", channel);
        if (rows.isEmpty()) {
            jdbc.update("INSERT IGNORE INTO pay_channels(channel,enabled,configured,config_cipher,last_test_ok,updated) VALUES(?,0,0,NULL,0,?)",
                    channel, clock.now());
            rows = jdbc.queryForList("SELECT * FROM pay_channels WHERE channel=?", channel);
        }
        return rows.isEmpty() ? null : rows.get(0);
    }

    private Map<String, Object> loadConfig(String channel) {
        Map<String, Object> row = channelRow(channel);
        if (row == null || row.get("config_cipher") == null) return new LinkedHashMap<>();
        String json = cipher.decrypt("pay", String.valueOf(row.get("config_cipher")));
        if (json == null || json.isBlank()) return new LinkedHashMap<>();
        try {
            return om.readValue(json, new TypeReference<Map<String, Object>>() {});
        } catch (Exception error) {
            return new LinkedHashMap<>();
        }
    }

    private static String text(Map<String, Object> map, String key) {
        Object value = map.get(key);
        return value == null ? "" : String.valueOf(value).trim();
    }

    private static boolean configured(String channel, Map<String, Object> config) {
        if (WECHAT.equals(channel)) {
            return !text(config, "appId").isEmpty() && !text(config, "mchId").isEmpty()
                    && text(config, "apiV3Key").length() == 32
                    && !text(config, "merchantSerialNo").isEmpty()
                    && !text(config, "privateKey").isEmpty()
                    && !text(config, "platformCert").isEmpty();
        }
        return !text(config, "appId").isEmpty() && !text(config, "privateKey").isEmpty()
                && !text(config, "alipayPublicKey").isEmpty();
    }

    // ---------- 管理端 ----------

    public Map<String, Object> adminState() {
        List<Map<String, Object>> channels = new ArrayList<>();
        for (String channel : List.of(WECHAT, ALIPAY)) {
            Map<String, Object> row = channelRow(channel);
            Map<String, Object> cfg = loadConfig(channel);
            Map<String, Object> view = new LinkedHashMap<>();
            view.put("channel", channel);
            view.put("name", channelName(channel));
            view.put("enabled", intOf(row.get("enabled")) == 1 && properties.isPayEnabled());
            view.put("storedEnabled", intOf(row.get("enabled")) == 1);
            view.put("configured", intOf(row.get("configured")) == 1);
            view.put("lastTestAt", row.get("last_test_at"));
            view.put("lastTestOk", intOf(row.get("last_test_ok")) == 1 && intOf(row.get("configured")) == 1);
            view.put("updatedBy", row.get("updated_by"));
            view.put("updated", row.get("updated"));
            view.put("notifyUrl", notifyUrl(channel));
            view.put("fields", publicFields(channel, cfg));
            channels.add(view);
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("payEnabled", properties.isPayEnabled());
        result.put("channels", channels);
        return result;
    }

    /** 配置回显：非密钥字段明文，密钥字段仅返回脱敏尾巴 */
    private Map<String, Object> publicFields(String channel, Map<String, Object> cfg) {
        Map<String, Object> fields = new LinkedHashMap<>();
        if (WECHAT.equals(channel)) {
            fields.put("appId", text(cfg, "appId"));
            fields.put("mchId", text(cfg, "mchId"));
            fields.put("merchantSerialNo", text(cfg, "merchantSerialNo"));
            fields.put("apiV3Key", maskSecret(text(cfg, "apiV3Key"), 4));
            fields.put("privateKey", maskSecret(text(cfg, "privateKey"), 6));
            fields.put("platformCert", maskSecret(text(cfg, "platformCert"), 6));
        } else {
            fields.put("appId", text(cfg, "appId"));
            fields.put("gateway", text(cfg, "gateway").isEmpty() ? "https://openapi.alipay.com/gateway.do" : text(cfg, "gateway"));
            fields.put("privateKey", maskSecret(text(cfg, "privateKey"), 6));
            fields.put("alipayPublicKey", maskSecret(text(cfg, "alipayPublicKey"), 6));
        }
        return fields;
    }

    private static String maskSecret(String value, int keep) {
        if (value == null || value.isEmpty()) return "";
        String clean = value.replaceAll("\\s+", "");
        return SecretCipher.mask(clean, keep);
    }

    private static final Map<String, String> SECRET_FIELDS = Map.of(
            "apiV3Key", "apiV3Key",
            "privateKey", "privateKey",
            "platformCert", "platformCert",
            "alipayPublicKey", "alipayPublicKey");

    @Transactional
    public Map<String, Object> saveConfig(String channel, Map<String, Object> input, AdminPrincipal actor) {
        if (!validChannel(channel)) throw ApiException.of(404, "支付通道不存在");
        Map<String, Object> body = input == null ? Map.of() : input;
        Map<String, Object> old = loadConfig(channel);
        Map<String, Object> next = new LinkedHashMap<>(old);
        List<String> plainFields = WECHAT.equals(channel)
                ? List.of("appId", "mchId", "merchantSerialNo")
                : List.of("appId", "gateway");
        for (String field : plainFields) {
            if (body.containsKey(field)) {
                String value = body.get(field) instanceof String s ? s.trim() : "";
                if (field.equals("gateway") && value.isEmpty()) value = "https://openapi.alipay.com/gateway.do";
                next.put(field, value);
            }
        }
        for (String field : SECRET_FIELDS.keySet()) {
            if (!SECRET_FIELDS.get(field).equals(field)) continue;
            if (!body.containsKey(field)) continue;
            Object raw = body.get(field);
            if (raw == null || (raw instanceof String s && s.trim().isEmpty()) || (raw instanceof String s && s.trim().startsWith("****"))) {
                continue;
            }
            if (!(raw instanceof String value)) throw ApiException.of(400, "支付配置格式无效");
            next.put(field, value.trim());
        }
        if (Boolean.TRUE.equals(body.get("clearConfig"))) {
            next = new LinkedHashMap<>();
        }
        boolean complete = configured(channel, next);
        long now = clock.now();
        String json;
        try {
            json = next.isEmpty() ? null : om.writeValueAsString(next);
        } catch (Exception error) {
            throw ApiException.of(400, "支付配置格式无效");
        }
        String encrypted = json == null ? null : cipher.encrypt("pay", json);
        jdbc.update("UPDATE pay_channels SET config_cipher=?, configured=?, enabled=0, last_test_ok=0, updated_by=?, updated=? WHERE channel=?",
                encrypted, complete ? 1 : 0, AdminAudit.tag(actor), now, channel);
        adminAudit.record(actor, "pay-config-save", channel + ":configured=" + complete);
        return adminState();
    }

    public Map<String, Object> testChannel(String channel, AdminPrincipal actor) {
        if (!validChannel(channel)) throw ApiException.of(404, "支付通道不存在");
        Map<String, Object> row = channelRow(channel);
        Map<String, Object> cfg = loadConfig(channel);
        if (intOf(row.get("configured")) != 1 || !configured(channel, cfg)) {
            throw ApiException.of(400, "请先填写完整的通道配置");
        }
        boolean ok;
        String message;
        try {
            if (WECHAT.equals(channel)) {
                PrivateKey key = privateKey(text(cfg, "privateKey"));
                String probe = "seal-office-pay-selftest:" + clock.now();
                String signature = sign(key, probe);
                PublicKey derived = derivePublicKey(key);
                verify(derived, probe, signature);
                // 校验平台证书/公钥可解析，供回调验签使用
                publicKey(text(cfg, "platformCert"));
                if (text(cfg, "apiV3Key").length() != 32) throw new IllegalArgumentException("APIv3 密钥须为 32 位");
                ok = true;
                message = "商户私钥与平台证书自检通过";
            } else {
                PrivateKey key = privateKey(text(cfg, "privateKey"));
                String probe = "seal-office-pay-selftest:" + clock.now();
                String signature = sign(key, probe);
                verify(derivePublicKey(key), probe, signature);
                publicKey(text(cfg, "alipayPublicKey"));
                ok = true;
                message = "应用私钥与支付宝公钥自检通过";
            }
        } catch (Exception error) {
            ok = false;
            message = "密钥格式或签名自检未通过";
        }
        long now = clock.now();
        jdbc.update("UPDATE pay_channels SET last_test_at=?, last_test_ok=?, updated_by=?, updated=? WHERE channel=?",
                now, ok ? 1 : 0, AdminAudit.tag(actor), now, channel);
        adminAudit.record(actor, "pay-config-test", channel + ":" + (ok ? "passed" : "failed"));
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("ok", ok);
        result.put("channel", channel);
        result.put("message", message);
        result.put("lastTestAt", now);
        return result;
    }

    @Transactional
    public Map<String, Object> setEnabled(String channel, boolean enabled, AdminPrincipal actor) {
        if (!validChannel(channel)) throw ApiException.of(404, "支付通道不存在");
        Map<String, Object> row = channelRow(channel);
        if (enabled) {
            if (!properties.isPayEnabled()) throw ApiException.of(400, "在线支付总开关已关闭");
            if (intOf(row.get("configured")) != 1) throw ApiException.of(400, "请先填写并保存通道配置");
            if (intOf(row.get("last_test_ok")) != 1) throw ApiException.of(400, "启用前请先通过通道测试");
        }
        long now = clock.now();
        jdbc.update("UPDATE pay_channels SET enabled=?, updated_by=?, updated=? WHERE channel=?",
                enabled ? 1 : 0, AdminAudit.tag(actor), now, channel);
        adminAudit.record(actor, "pay-channel-toggle", channel + ":" + enabled);
        return adminState();
    }

    public List<Map<String, Object>> notifyLogs(int limit) {
        int size = Math.max(1, Math.min(200, limit));
        List<Map<String, Object>> items = new ArrayList<>();
        for (Map<String, Object> row : jdbc.queryForList("SELECT * FROM pay_notify_logs ORDER BY id DESC LIMIT ?", size)) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", row.get("id"));
            item.put("channel", row.get("channel"));
            item.put("orderNo", row.get("order_no"));
            item.put("channelTradeNo", row.get("channel_trade_no"));
            item.put("rawDigest", row.get("raw_digest"));
            item.put("result", row.get("result"));
            item.put("detail", row.get("detail"));
            item.put("created", row.get("created"));
            items.add(item);
        }
        return items;
    }

    // ---------- 客户端 ----------

    public List<Map<String, Object>> publicChannels() {
        List<Map<String, Object>> list = new ArrayList<>();
        if (!properties.isPayEnabled()) return list;
        for (String channel : List.of(WECHAT, ALIPAY)) {
            Map<String, Object> row = channelRow(channel);
            if (intOf(row.get("enabled")) != 1 || intOf(row.get("configured")) != 1 || intOf(row.get("last_test_ok")) != 1) {
                continue;
            }
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("channel", channel);
            item.put("name", channelName(channel));
            item.put("icon", WECHAT.equals(channel) ? "wechat" : "alipay");
            list.add(item);
        }
        return list;
    }

    public boolean channelAvailable(String channel) {
        if (!validChannel(channel) || !properties.isPayEnabled()) return false;
        Map<String, Object> row = channelRow(channel);
        return intOf(row.get("enabled")) == 1 && intOf(row.get("configured")) == 1 && intOf(row.get("last_test_ok")) == 1;
    }

    /** 客户端创建在线支付订单：校验套餐与通道后向官方接口下单 */
    public Map<String, Object> createOnlineOrder(String userId, String planId, String channel) {
        if (!validChannel(channel)) throw ApiException.of(400, "请选择支付方式");
        if (!channelAvailable(channel)) throw ApiException.of(400, "该支付方式暂未启用");
        List<Map<String, Object>> plans = jdbc.queryForList("SELECT * FROM vip_plans WHERE id=? OR code=?", planId, planId);
        if (plans.isEmpty() || intOf(plans.get(0).get("enabled")) != 1) throw ApiException.of(404, "VIP 套餐不存在或已停用");
        Map<String, Object> plan = plans.get(0);
        int amount = intOf(plan.get("price_cents"));
        if (amount <= 0) throw ApiException.of(400, "套餐价格无效");
        Map<String, Object> order = vip.createOrder(userId, plan, channel, null, null);
        String orderId = String.valueOf(order.get("id"));
        Map<String, Object> config = loadConfig(channel);
        try {
            Map<String, Object> payment = WECHAT.equals(channel)
                    ? wechatNative(config, orderId, amount, "海豹办公 " + plan.get("name"))
                    : alipayPagePay(config, orderId, amount, "海豹办公 " + plan.get("name"));
            Map<String, Object> reply = new LinkedHashMap<>(payment);
            reply.put("orderId", orderId);
            reply.put("channel", channel);
            reply.put("channelName", channelName(channel));
            reply.put("amountCents", amount);
            reply.put("planName", plan.get("name"));
            return reply;
        } catch (ApiException error) {
            vip.markOrderStatus(orderId, "failed", "下单失败：" + error.getMessage());
            throw error;
        } catch (Exception error) {
            vip.markOrderStatus(orderId, "failed", "下单失败");
            log.error("创建支付订单失败：{} {}", channel, error.getMessage());
            throw ApiException.of(502, "支付下单失败，请稍后重试");
        }
    }

    public Map<String, Object> clientOrder(String userId, String orderId) {
        Map<String, Object> order = vip.orderById(orderId);
        if (order == null || !userId.equals(String.valueOf(order.get("user_id")))) throw ApiException.of(404, "订单不存在");
        Map<String, Object> view = new LinkedHashMap<>();
        view.put("id", order.get("id"));
        view.put("planCode", order.get("plan_code"));
        view.put("planName", order.get("plan_name"));
        view.put("amountCents", order.get("amount_cents"));
        view.put("status", order.get("status"));
        view.put("channel", order.get("channel"));
        view.put("created", order.get("created"));
        view.put("paidAt", order.get("paid_at"));
        return view;
    }

    // ---------- 微信支付 APIv3 ----------

    private Map<String, Object> wechatNative(Map<String, Object> cfg, String orderNo, int amountCents, String description) throws Exception {
        String base = "https://api.mch.weixin.qq.com";
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("appid", text(cfg, "appId"));
        body.put("mchid", text(cfg, "mchId"));
        body.put("description", description);
        body.put("out_trade_no", orderNo);
        body.put("notify_url", notifyUrl(WECHAT));
        body.put("amount", Map.of("total", amountCents, "currency", "CNY"));
        String json = om.writeValueAsString(body);
        String path = "/v3/pay/transactions/native";
        HttpResponse<String> response = wechatRequest("POST", base + path, path, json, cfg);
        if (response.statusCode() / 100 != 2) {
            throw ApiException.of(502, "微信支付下单失败：" + wechatError(response.body()));
        }
        JsonNode node = om.readTree(response.body());
        String codeUrl = node.path("code_url").asText("");
        if (codeUrl.isEmpty()) throw ApiException.of(502, "微信支付下单失败：未返回支付二维码");
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("codeUrl", codeUrl);
        return result;
    }

    private HttpResponse<String> wechatRequest(String method, String url, String pathAndQuery, String body, Map<String, Object> cfg) throws Exception {
        long timestamp = clock.now() / 1000;
        String nonce = randomNonce(32);
        String message = method + "\n" + pathAndQuery + "\n" + timestamp + "\n" + nonce + "\n" + (body == null ? "" : body) + "\n";
        String signature = sign(privateKey(text(cfg, "privateKey")), message);
        String auth = "WECHATPAY2-SHA256-RSA2048 mchid=\"" + text(cfg, "mchId")
                + "\",nonce_str=\"" + nonce + "\",timestamp=\"" + timestamp
                + "\",serial_no=\"" + text(cfg, "merchantSerialNo")
                + "\",signature=\"" + signature + "\"";
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(15))
                .header("Authorization", auth)
                .header("Accept", "application/json")
                .header("User-Agent", "seal-office-pay/1.0");
        if (body == null) {
            builder.method(method, HttpRequest.BodyPublishers.noBody());
        } else {
            builder.header("Content-Type", "application/json");
            builder.method(method, HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8));
        }
        return http.send(builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
    }

    private String wechatError(String body) {
        try {
            JsonNode node = om.readTree(body);
            String message = node.path("message").asText("");
            if (!message.isEmpty()) return message;
        } catch (Exception ignored) {
            // fall through
        }
        return "通道返回异常";
    }

    /** 微信支付回调：平台证书验签 + APIv3 密钥解密 + 金额与订单校验 + 幂等入账 */
    public Map<String, Object> wechatNotify(Map<String, String> headers, String rawBody) {
        String digest = sha256(rawBody);
        String orderNo = null;
        String tradeNo = null;
        String result = "invalid";
        String detail = "";
        try {
            Map<String, Object> cfg = loadConfig(WECHAT);
            if (!configured(WECHAT, cfg)) {
                detail = "通道未配置";
                return Map.of("code", "FAIL", "message", "通道未配置");
            }
            String signature = header(headers, "Wechatpay-Signature");
            String timestamp = header(headers, "Wechatpay-Timestamp");
            String nonce = header(headers, "Wechatpay-Nonce");
            String serial = header(headers, "Wechatpay-Serial");
            if (signature == null || timestamp == null || nonce == null) {
                detail = "缺少签名头";
                return Map.of("code", "FAIL", "message", "验签失败");
            }
            long ts = Long.parseLong(timestamp);
            if (Math.abs(clock.now() / 1000 - ts) > NOTIFY_SKEW_SECONDS) {
                detail = "时间戳超出允许范围";
                return Map.of("code", "FAIL", "message", "验签失败");
            }
            String message = timestamp + "\n" + nonce + "\n" + rawBody + "\n";
            String cert = text(cfg, "platformCert");
            if (!verify(publicKey(cert), message, signature)) {
                detail = "平台证书验签失败(" + (serial == null ? "" : serial) + ")";
                return Map.of("code", "FAIL", "message", "验签失败");
            }
            JsonNode payload = om.readTree(rawBody);
            JsonNode resource = payload.path("resource");
            String ciphertext = resource.path("ciphertext").asText("");
            String nonceValue = resource.path("nonce").asText("");
            String aad = resource.path("associated_data").asText("");
            String plain = decryptWechatResource(text(cfg, "apiV3Key"), ciphertext, nonceValue, aad);
            JsonNode tx = om.readTree(plain);
            orderNo = tx.path("out_trade_no").asText("");
            tradeNo = tx.path("transaction_id").asText("");
            String tradeState = tx.path("trade_state").asText("");
            int paidTotal = tx.path("amount").path("total").asInt(-1);
            if (!"SUCCESS".equals(tradeState)) {
                result = "ignored";
                detail = "交易状态非成功：" + tradeState;
                return Map.of("code", "FAIL", "message", "交易未成功");
            }
            boolean activated = settlePaidOrder(orderNo, tradeNo, paidTotal, "wechat");
            result = activated ? "paid" : "ignored";
            detail = activated ? "入账成功" : "订单已处理或不存在";
            return Map.of("code", "SUCCESS", "message", "成功");
        } catch (Exception error) {
            result = "error";
            detail = error.getMessage() == null ? "处理失败" : error.getMessage();
            return Map.of("code", "FAIL", "message", "回调处理失败");
        } finally {
            logNotify(WECHAT, orderNo, tradeNo, digest, result, detail);
        }
    }

    private String decryptWechatResource(String apiV3Key, String ciphertext, String nonce, String aad) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        SecretKeySpec key = new SecretKeySpec(apiV3Key.getBytes(StandardCharsets.UTF_8), "AES");
        cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, nonce.getBytes(StandardCharsets.UTF_8)));
        if (aad != null && !aad.isEmpty()) cipher.updateAAD(aad.getBytes(StandardCharsets.UTF_8));
        byte[] plain = cipher.doFinal(Base64.getDecoder().decode(ciphertext));
        return new String(plain, StandardCharsets.UTF_8);
    }

    // ---------- 支付宝 ----------

    private Map<String, Object> alipayPagePay(Map<String, Object> cfg, String orderNo, int amountCents, String subject) throws Exception {
        Map<String, String> params = alipayBase(cfg, "alipay.trade.page.pay");
        Map<String, Object> biz = new LinkedHashMap<>();
        biz.put("out_trade_no", orderNo);
        biz.put("total_amount", yuan(amountCents));
        biz.put("subject", subject);
        biz.put("product_code", "FAST_INSTANT_TRADE_PAY");
        params.put("biz_content", om.writeValueAsString(biz));
        String sign = alipaySign(cfg, params);
        params.put("sign", sign);
        String gateway = text(cfg, "gateway");
        if (gateway.isEmpty()) gateway = "https://openapi.alipay.com/gateway.do";
        StringBuilder url = new StringBuilder(gateway).append("?");
        boolean first = true;
        for (Map.Entry<String, String> entry : params.entrySet()) {
            if (entry.getValue() == null || entry.getValue().isEmpty()) continue;
            if (!first) url.append("&");
            first = false;
            url.append(URLEncoder.encode(entry.getKey(), StandardCharsets.UTF_8))
                    .append("=").append(URLEncoder.encode(entry.getValue(), StandardCharsets.UTF_8));
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("payUrl", url.toString());
        return result;
    }

    private Map<String, String> alipayBase(Map<String, Object> cfg, String method) {
        Map<String, String> params = new LinkedHashMap<>();
        params.put("app_id", text(cfg, "appId"));
        params.put("method", method);
        params.put("format", "JSON");
        params.put("charset", "utf-8");
        params.put("sign_type", "RSA2");
        params.put("timestamp", LocalDateTime.now(ZONE).format(ALIPAY_TIME));
        params.put("version", "1.0");
        params.put("notify_url", notifyUrl(ALIPAY));
        return params;
    }

    private String alipaySign(Map<String, Object> cfg, Map<String, String> params) throws Exception {
        TreeMap<String, String> sorted = new TreeMap<>(params);
        StringBuilder content = new StringBuilder();
        for (Map.Entry<String, String> entry : sorted.entrySet()) {
            if ("sign".equals(entry.getKey()) || "sign_type".equals(entry.getKey())) continue;
            if (entry.getValue() == null || entry.getValue().isEmpty()) continue;
            if (content.length() > 0) content.append("&");
            content.append(entry.getKey()).append("=").append(entry.getValue());
        }
        return sign(privateKey(text(cfg, "privateKey")), content.toString());
    }

    private boolean verifyAlipaySign(Map<String, Object> cfg, Map<String, String> params) throws Exception {
        String sign = params.get("sign");
        if (sign == null || sign.isEmpty()) return false;
        TreeMap<String, String> sorted = new TreeMap<>(params);
        StringBuilder content = new StringBuilder();
        for (Map.Entry<String, String> entry : sorted.entrySet()) {
            if ("sign".equals(entry.getKey()) || "sign_type".equals(entry.getKey())) continue;
            if (entry.getValue() == null || entry.getValue().isEmpty()) continue;
            if (content.length() > 0) content.append("&");
            content.append(entry.getKey()).append("=").append(entry.getValue());
        }
        return verify(publicKey(text(cfg, "alipayPublicKey")), content.toString(), sign);
    }

    /** 支付宝异步通知：RSA2 验签 + 金额校验 + 幂等入账，返回纯文本 success/failure */
    public String alipayNotify(Map<String, String> params) {
        String raw = params.toString();
        String digest = sha256(raw);
        String orderNo = params.get("out_trade_no");
        String tradeNo = params.get("trade_no");
        String result = "invalid";
        String detail = "";
        try {
            Map<String, Object> cfg = loadConfig(ALIPAY);
            if (!configured(ALIPAY, cfg)) {
                detail = "通道未配置";
                return "failure";
            }
            if (!verifyAlipaySign(cfg, params)) {
                detail = "验签失败";
                return "failure";
            }
            String appId = params.get("app_id");
            if (appId != null && !appId.equals(text(cfg, "appId"))) {
                detail = "应用标识不匹配";
                return "failure";
            }
            String status = params.get("trade_status");
            if (!"TRADE_SUCCESS".equals(status) && !"TRADE_FINISHED".equals(status)) {
                result = "ignored";
                detail = "交易状态非成功：" + status;
                return "failure";
            }
            int paidTotal;
            try {
                paidTotal = new BigDecimal(params.getOrDefault("total_amount", "0")).multiply(BigDecimal.valueOf(100)).intValueExact();
            } catch (Exception invalid) {
                detail = "金额格式无效";
                return "failure";
            }
            boolean activated = settlePaidOrder(orderNo, tradeNo, paidTotal, "alipay");
            result = activated ? "paid" : "ignored";
            detail = activated ? "入账成功" : "订单已处理或不存在";
            return "success";
        } catch (Exception error) {
            result = "error";
            detail = error.getMessage() == null ? "处理失败" : error.getMessage();
            return "failure";
        } finally {
            logNotify(ALIPAY, orderNo, tradeNo, digest, result, detail);
        }
    }

    // ---------- 统一入账、查单、关单、退款 ----------

    private boolean settlePaidOrder(String orderNo, String tradeNo, int paidTotal, String channel) {
        if (orderNo == null || orderNo.isBlank()) return false;
        Map<String, Object> order = vip.orderById(orderNo);
        if (order == null) return false;
        if (!channel.equals(String.valueOf(order.get("channel")))) return false;
        int expected = intOf(order.get("amount_cents"));
        if (paidTotal != expected) {
            throw ApiException.of(400, "支付金额与订单不一致");
        }
        if ("paid".equals(String.valueOf(order.get("status")))) return false;
        boolean activated = vip.activateOrder(orderNo, tradeNo);
        if (activated) audit.record(String.valueOf(order.get("user_id")), "vip-order-paid", orderNo + ":" + channel + ":" + tradeNo);
        return activated;
    }

    public Map<String, Object> adminQueryOrder(String orderId, AdminPrincipal actor) {
        Map<String, Object> order = requireOnlineOrder(orderId);
        String channel = String.valueOf(order.get("channel"));
        Map<String, Object> reply = new LinkedHashMap<>();
        try {
            Map<String, Object> config = loadConfig(channel);
            if (WECHAT.equals(channel)) {
                String path = "/v3/pay/transactions/out-trade-no/" + orderId + "?mchid=" + text(config, "mchId");
                HttpResponse<String> response = wechatRequest("GET", "https://api.mch.weixin.qq.com" + path, path, null, config);
                if (response.statusCode() / 100 != 2) throw ApiException.of(502, "微信查单失败：" + wechatError(response.body()));
                JsonNode node = om.readTree(response.body());
                String state = node.path("trade_state").asText("");
                String tradeNo = node.path("transaction_id").asText("");
                if ("SUCCESS".equals(state)) {
                    settlePaidOrder(orderId, tradeNo, intOf(order.get("amount_cents")), WECHAT);
                } else if ("CLOSED".equals(state) || "REVOKED".equals(state) || "PAYERROR".equals(state)) {
                    vip.markOrderStatus(orderId, "closed", "查单状态：" + state);
                }
                reply.put("channelStatus", state);
                reply.put("paid", "SUCCESS".equals(state));
            } else {
                Map<String, Object> alipayConfig = loadConfig(ALIPAY);
                Map<String, String> result = alipayApiCall(alipayConfig, "alipay.trade.query",
                        Map.of("out_trade_no", orderId));
                String state = String.valueOf(result.getOrDefault("trade_status", ""));
                if ("TRADE_SUCCESS".equals(state) || "TRADE_FINISHED".equals(state)) {
                    int paidTotal = new BigDecimal(String.valueOf(result.getOrDefault("total_amount", "0")))
                            .multiply(BigDecimal.valueOf(100)).intValue();
                    settlePaidOrder(orderId, String.valueOf(result.getOrDefault("trade_no", "")), paidTotal, ALIPAY);
                    reply.put("paid", true);
                } else {
                    reply.put("paid", false);
                }
                reply.put("channelStatus", state);
            }
            adminAudit.record(actor, "pay-order-query", orderId);
            reply.put("order", vip.orderById(orderId));
            return reply;
        } catch (ApiException error) {
            throw error;
        } catch (Exception error) {
            throw ApiException.of(502, "查单失败，请稍后重试");
        }
    }

    public Map<String, Object> adminCloseOrder(String orderId, AdminPrincipal actor) {
        Map<String, Object> order = requireOnlineOrder(orderId);
        if (!"pending".equals(String.valueOf(order.get("status")))) {
            throw ApiException.of(400, "仅待支付订单可以关闭");
        }
        String channel = String.valueOf(order.get("channel"));
        try {
            if (WECHAT.equals(channel)) {
                Map<String, Object> config = loadConfig(WECHAT);
                String path = "/v3/pay/transactions/out-trade-no/" + orderId + "/close";
                String body = om.writeValueAsString(Map.of("mchid", text(config, "mchId")));
                HttpResponse<String> response = wechatRequest("POST", "https://api.mch.weixin.qq.com" + path, path, body, config);
                if (response.statusCode() != 204 && response.statusCode() / 100 != 2) {
                    throw ApiException.of(502, "微信关单失败：" + wechatError(response.body()));
                }
            } else {
                alipayApiCall(loadConfig(ALIPAY), "alipay.trade.close", Map.of("out_trade_no", orderId));
            }
        } catch (ApiException error) {
            throw error;
        } catch (Exception error) {
            throw ApiException.of(502, "关单失败，请稍后重试");
        }
        vip.markOrderStatus(orderId, "closed", "管理员关单");
        adminAudit.record(actor, "pay-order-close", orderId);
        Map<String, Object> reply = new LinkedHashMap<>();
        reply.put("ok", true);
        reply.put("order", vip.orderById(orderId));
        return reply;
    }

    public Map<String, Object> adminRefundOrder(String orderId, Map<String, Object> input, AdminPrincipal actor) {
        Map<String, Object> order = requireOnlineOrder(orderId);
        if (!"paid".equals(String.valueOf(order.get("status")))) {
            throw ApiException.of(400, "仅已支付订单可以退款");
        }
        String channel = String.valueOf(order.get("channel"));
        int amount = intOf(order.get("amount_cents"));
        String reason = input != null && input.get("reason") instanceof String s && !s.isBlank() ? s.trim() : "管理员退款";
        try {
            if (WECHAT.equals(channel)) {
                Map<String, Object> config = loadConfig(WECHAT);
                String path = "/v3/refund/domestic/refunds";
                Map<String, Object> body = new LinkedHashMap<>();
                body.put("out_trade_no", orderId);
                body.put("out_refund_no", "rf-" + orderId);
                body.put("reason", reason);
                body.put("amount", Map.of("refund", amount, "total", amount, "currency", "CNY"));
                HttpResponse<String> response = wechatRequest("POST", "https://api.mch.weixin.qq.com" + path, path,
                        om.writeValueAsString(body), config);
                if (response.statusCode() / 100 != 2) throw ApiException.of(502, "微信退款失败：" + wechatError(response.body()));
            } else {
                Map<String, String> biz = new LinkedHashMap<>();
                biz.put("out_trade_no", orderId);
                biz.put("refund_amount", yuan(amount));
                biz.put("refund_reason", reason);
                alipayApiCall(loadConfig(ALIPAY), "alipay.trade.refund", biz);
            }
        } catch (ApiException error) {
            throw error;
        } catch (Exception error) {
            throw ApiException.of(502, "退款失败，请稍后重试");
        }
        vip.markOrderStatus(orderId, "refunded", "管理员退款：" + reason);
        adminAudit.record(actor, "pay-order-refund", orderId + ":" + amount);
        Map<String, Object> reply = new LinkedHashMap<>();
        reply.put("ok", true);
        reply.put("order", vip.orderById(orderId));
        return reply;
    }

    private Map<String, Object> requireOnlineOrder(String orderId) {
        Map<String, Object> order = vip.orderById(orderId);
        if (order == null) throw ApiException.of(404, "订单不存在");
        if (!validChannel(String.valueOf(order.get("channel")))) throw ApiException.of(400, "该订单不是在线支付订单");
        return order;
    }

    private Map<String, String> alipayApiCall(Map<String, Object> cfg, String method, Map<String, ?> biz) throws Exception {
        Map<String, String> params = alipayBase(cfg, method);
        // 接口调用使用公共请求参数（去掉异步通知地址）
        params.remove("notify_url");
        params.put("biz_content", om.writeValueAsString(biz));
        params.put("sign", alipaySign(cfg, params));
        StringBuilder form = new StringBuilder();
        for (Map.Entry<String, String> entry : params.entrySet()) {
            if (entry.getValue() == null || entry.getValue().isEmpty()) continue;
            if (form.length() > 0) form.append("&");
            form.append(URLEncoder.encode(entry.getKey(), StandardCharsets.UTF_8))
                    .append("=").append(URLEncoder.encode(entry.getValue(), StandardCharsets.UTF_8));
        }
        String gateway = text(cfg, "gateway");
        if (gateway.isEmpty()) gateway = "https://openapi.alipay.com/gateway.do";
        HttpRequest request = HttpRequest.newBuilder(URI.create(gateway))
                .timeout(Duration.ofSeconds(15))
                .header("Content-Type", "application/x-www-form-urlencoded;charset=utf-8")
                .POST(HttpRequest.BodyPublishers.ofString(form.toString(), StandardCharsets.UTF_8))
                .build();
        HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        if (response.statusCode() / 100 != 2) throw ApiException.of(502, "支付宝接口请求失败");
        JsonNode root = om.readTree(response.body());
        String nodeName = method.replace('.', '_') + "_response";
        JsonNode node = root.path(nodeName);
        if (!"10000".equals(node.path("code").asText())) {
            String message = node.path("sub_msg").asText(node.path("msg").asText("通道返回异常"));
            throw ApiException.of(502, "支付宝接口失败：" + message);
        }
        Map<String, String> result = new LinkedHashMap<>();
        node.fields().forEachRemaining(entry -> result.put(entry.getKey(), entry.getValue().asText("")));
        return result;
    }

    /** 定时查单：仅处理已启用通道的近期待支付订单，失败留待下周期 */
    @Scheduled(initialDelay = 300000L, fixedDelay = 300000L)
    public void reconcilePending() {
        if (!properties.isPayEnabled()) return;
        long since = clock.now() - 2 * 3600000L;
        for (Map<String, Object> order : jdbc.queryForList(
                "SELECT id, channel FROM vip_orders WHERE status='pending' AND channel IN ('wechat','alipay') AND created>=?",
                since)) {
            String channel = String.valueOf(order.get("channel"));
            if (!channelAvailable(channel)) continue;
            try {
                String id = String.valueOf(order.get("id"));
                Map<String, Object> row = requireOnlineOrder(id);
                if (!"pending".equals(String.valueOf(row.get("status")))) continue;
                if (WECHAT.equals(channel)) {
                    Map<String, Object> config = loadConfig(channel);
                    String path = "/v3/pay/transactions/out-trade-no/" + id + "?mchid=" + text(config, "mchId");
                    HttpResponse<String> response = wechatRequest("GET", "https://api.mch.weixin.qq.com" + path, path, null, config);
                    if (response.statusCode() / 100 == 2) {
                        JsonNode node = om.readTree(response.body());
                        if ("SUCCESS".equals(node.path("trade_state").asText(""))) {
                            settlePaidOrder(id, node.path("transaction_id").asText(""), intOf(row.get("amount_cents")), WECHAT);
                        }
                    }
                } else {
                    Map<String, String> result = alipayApiCall(loadConfig(ALIPAY), "alipay.trade.query", Map.of("out_trade_no", id));
                    String state = result.getOrDefault("trade_status", "");
                    if ("TRADE_SUCCESS".equals(state) || "TRADE_FINISHED".equals(state)) {
                        int paidTotal = new BigDecimal(result.getOrDefault("total_amount", "0"))
                                .multiply(BigDecimal.valueOf(100)).intValue();
                        settlePaidOrder(id, result.getOrDefault("trade_no", ""), paidTotal, ALIPAY);
                    }
                }
            } catch (Exception error) {
                log.warn("支付订单查单失败：{} {}", order.get("id"), error.getMessage());
            }
        }
    }

    // ---------- 密码学与工具 ----------

    private static PrivateKey privateKey(String pem) throws Exception {
        String clean = pem.replace("-----BEGIN PRIVATE KEY-----", "").replace("-----END PRIVATE KEY-----", "")
                .replace("-----BEGIN RSA PRIVATE KEY-----", "").replace("-----END RSA PRIVATE KEY-----", "")
                .replaceAll("\\s+", "");
        byte[] der = Base64.getDecoder().decode(clean);
        return KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(der));
    }

    private static PublicKey publicKey(String pem) throws Exception {
        if (pem == null || pem.isBlank()) throw new IllegalArgumentException("缺少公钥或证书");
        if (pem.contains("BEGIN CERTIFICATE")) {
            CertificateFactory factory = CertificateFactory.getInstance("X.509");
            X509Certificate cert = (X509Certificate) factory.generateCertificate(
                    new ByteArrayInputStream(pem.getBytes(StandardCharsets.UTF_8)));
            return cert.getPublicKey();
        }
        String clean = pem.replace("-----BEGIN PUBLIC KEY-----", "").replace("-----END PUBLIC KEY-----", "")
                .replaceAll("\\s+", "");
        return KeyFactory.getInstance("RSA").generatePublic(new X509EncodedKeySpec(Base64.getDecoder().decode(clean)));
    }

    /** 由 RSA 私钥 CRT 参数还原公钥，用于本地私钥自检 */
    private static PublicKey derivePublicKey(PrivateKey privateKey) {
        if (privateKey instanceof java.security.interfaces.RSAPrivateCrtKey crt) {
            try {
                java.security.spec.RSAPublicKeySpec spec = new java.security.spec.RSAPublicKeySpec(
                        crt.getModulus(), crt.getPublicExponent());
                return KeyFactory.getInstance("RSA").generatePublic(spec);
            } catch (Exception error) {
                throw new IllegalStateException("无法校验私钥", error);
            }
        }
        throw new IllegalArgumentException("仅支持 PKCS#8 RSA 私钥");
    }

    private static String sign(PrivateKey key, String content) throws Exception {
        Signature signature = Signature.getInstance("SHA256withRSA");
        signature.initSign(key);
        signature.update(content.getBytes(StandardCharsets.UTF_8));
        return Base64.getEncoder().encodeToString(signature.sign());
    }

    private static boolean verify(PublicKey key, String content, String signatureBase64) throws Exception {
        Signature signature = Signature.getInstance("SHA256withRSA");
        signature.initVerify(key);
        signature.update(content.getBytes(StandardCharsets.UTF_8));
        return signature.verify(Base64.getDecoder().decode(signatureBase64));
    }

    private static String header(Map<String, String> headers, String name) {
        if (headers == null) return null;
        for (Map.Entry<String, String> entry : headers.entrySet()) {
            if (entry.getKey().equalsIgnoreCase(name)) return entry.getValue();
        }
        return null;
    }

    private static String randomNonce(int length) {
        byte[] bytes = new byte[length];
        RANDOM.nextBytes(bytes);
        StringBuilder builder = new StringBuilder();
        String alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
        for (byte b : bytes) builder.append(alphabet.charAt(Math.floorMod(b, alphabet.length())));
        return builder.toString();
    }

    private static String sha256(String value) {
        try {
            byte[] digest = java.security.MessageDigest.getInstance("SHA-256")
                    .digest((value == null ? "" : value).getBytes(StandardCharsets.UTF_8));
            StringBuilder builder = new StringBuilder();
            for (byte b : digest) builder.append(String.format("%02x", b));
            return builder.toString();
        } catch (Exception error) {
            return "";
        }
    }

    private static String yuan(int cents) {
        return BigDecimal.valueOf(cents, 2).toPlainString();
    }

    private static int intOf(Object value) {
        return value instanceof Number n ? n.intValue() : 0;
    }

    private void logNotify(String channel, String orderNo, String tradeNo, String digest, String result, String detail) {
        try {
            String safeDetail = detail == null ? "" : (detail.length() > 280 ? detail.substring(0, 280) : detail);
            jdbc.update("INSERT INTO pay_notify_logs(channel,order_no,channel_trade_no,raw_digest,result,detail,created) VALUES(?,?,?,?,?,?,?)",
                    channel, orderNo, tradeNo, digest, result, safeDetail, clock.now());
        } catch (Exception error) {
            log.warn("写入支付回调日志失败：{}", error.getMessage());
        }
    }
}
