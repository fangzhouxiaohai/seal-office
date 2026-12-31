package com.sealoffice.cloud;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MvcResult;

import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.util.Base64;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 新版后台能力：支付默认留空与加密配置、VIP 手动开通与权益文案、额度配置、
 * 客户端只收到布尔额度的隐私契约与新增权限点隔离。
 */
class VipPayQuotaTest extends AdminTestSupport {

    private static String pem(String type, byte[] der) {
        String body = Base64.getMimeEncoder(64, "\n".getBytes()).encodeToString(der);
        return "-----BEGIN " + type + "-----\n" + body + "\n-----END " + type + "-----";
    }

    @Test
    void 支付默认未配置未启用且回调地址按服务域名预填() throws Exception {
        String root = rootLogin();
        // AI 配置列表：预置模型商可正常读取（排序不得引用不存在的列）
        MvcResult aiList = get("/v1/admin/ai/providers", root, ip);
        assertEquals(200, aiList.getResponse().getStatus());
        JsonNode aiBody = body(aiList);
        assertTrue(aiBody.get("items").size() >= 17);
        assertEquals(30, aiBody.get("settings").get("freeDailyLimit").asInt());
        MvcResult result = get("/v1/admin/pay", root, ip);
        assertEquals(200, result.getResponse().getStatus());
        JsonNode state = body(result);
        assertTrue(state.get("payEnabled").asBoolean());
        assertEquals(2, state.get("channels").size());
        for (JsonNode channel : state.get("channels")) {
            assertEquals("wechat".equals(channel.get("channel").asText()) ? "微信支付" : "支付宝", channel.get("name").asText());
            assertFalse(channel.get("enabled").asBoolean());
            assertTrue(channel.get("notifyUrl").asText().startsWith("https://"));
            assertTrue(channel.get("notifyUrl").asText().endsWith("/api/v1/pay/" + channel.get("channel").asText() + "/notify"));
            if (!channel.get("configured").asBoolean()) {
                assertEquals("", channel.get("fields").get("apiV3Key") == null
                        ? channel.get("fields").get("privateKey").asText() : channel.get("fields").get("apiV3Key").asText());
            }
        }
        // 未配置时客户端不展示在线支付
        JsonNode client = body(get("/v1/pay/channels", null, ip));
        assertFalse(client.get("payEnabled").asBoolean());
        assertEquals(0, client.get("channels").size());
        // 无权限管理员不能访问支付配置
        String role = createRole(root, "普通运营", List.of("template:read"));
        createAdmin(root, "operator", "StrongPassword123", List.of(role));
        String operator = adminLogin("operator", "StrongPassword123", ip);
        assertEquals(403, get("/v1/admin/pay", operator, ip).getResponse().getStatus());
        assertEquals(403, get("/v1/admin/vip/plans", operator, ip).getResponse().getStatus());
        assertEquals(403, get("/v1/admin/quota", operator, ip).getResponse().getStatus());
    }

    @Test
    void 支付密钥加密保存只回显脱敏并可测试启停() throws Exception {
        String root = rootLogin();
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        KeyPair pair = generator.generateKeyPair();
        String privatePem = pem("PRIVATE KEY", pair.getPrivate().getEncoded());
        String publicPem = pem("PUBLIC KEY", pair.getPublic().getEncoded());
        String apiV3Key = "0123456789abcdef0123456789abcdef";
        try {
            MvcResult saved = patch("/v1/admin/pay/channels/wechat", Map.of(
                    "appId", "wx1234567890abcdef",
                    "mchId", "1600000001",
                    "merchantSerialNo", "SERIAL0001",
                    "apiV3Key", apiV3Key,
                    "privateKey", privatePem,
                    "platformCert", publicPem), root, ip);
            assertEquals(200, saved.getResponse().getStatus());
            JsonNode state = body(saved);
            JsonNode wechat = state.get("channels").get(0);
            assertTrue(wechat.get("configured").asBoolean());
            assertFalse(wechat.get("enabled").asBoolean());
            assertFalse(wechat.get("lastTestOk").asBoolean());
            assertTrue(wechat.get("fields").get("apiV3Key").asText().startsWith("****"));
            assertTrue(wechat.get("fields").get("apiV3Key").asText().endsWith("cdef"));
            assertFalse(wechat.get("fields").get("apiV3Key").asText().contains(apiV3Key));
            assertFalse(wechat.toString().contains("BEGIN PRIVATE KEY"));
            String cipher = jdbc.queryForObject("SELECT config_cipher FROM pay_channels WHERE channel='wechat'", String.class);
            assertTrue(cipher.startsWith("v1:"));
            assertFalse(cipher.contains(apiV3Key));

            // 未测试通过不能启用
            assertEquals(400, post("/v1/admin/pay/channels/wechat/toggle", Map.of("enabled", true), root, ip)
                    .getResponse().getStatus());
            MvcResult tested = post("/v1/admin/pay/channels/wechat/test", Map.of(), root, ip);
            assertEquals(200, tested.getResponse().getStatus());
            assertTrue(body(tested).get("ok").asBoolean());
            JsonNode enabled = body(post("/v1/admin/pay/channels/wechat/toggle", Map.of("enabled", true), root, ip));
            assertTrue(enabled.get("channels").get(0).get("enabled").asBoolean());
            assertFalse(enabled.get("channels").get(1).get("enabled").asBoolean());

            // 客户端只显示已启用的微信渠道
            JsonNode client = body(get("/v1/pay/channels", null, ip));
            assertTrue(client.get("payEnabled").asBoolean());
            assertEquals(1, client.get("channels").size());
            assertEquals("wechat", client.get("channels").get(0).get("channel").asText());

            // 修改配置后自动停用并要求重新测试
            JsonNode changed = body(patch("/v1/admin/pay/channels/wechat", Map.of("mchId", "1600000002"), root, ip));
            assertFalse(changed.get("channels").get(0).get("enabled").asBoolean());
            assertFalse(changed.get("channels").get(0).get("lastTestOk").asBoolean());
            assertFalse(body(get("/v1/pay/channels", null, ip)).get("payEnabled").asBoolean());
        } finally {
            patch("/v1/admin/pay/channels/wechat", Map.of("clearConfig", true), root, ip);
        }
    }

    @Test
    void VIP赠送开通并返回自动倍数文案() throws Exception {
        String root = rootLogin();
        JsonNode plans = body(get("/v1/admin/vip/plans", root, ip));
        assertEquals(3, plans.get("items").size());
        assertEquals("每日海豹 AI 使用量约为免费的 16.7 倍", plans.get("benefitText").asText());
        String phone = "13900007701";
        String userToken = login(phone);
        String userId = jdbc.queryForObject("SELECT id FROM users WHERE phone=?", String.class, phone);
        MvcResult grant = post("/v1/admin/vip/grant", Map.of(
                "userId", userId, "planId", "plan-yearly", "reason", "测试赠送"), root, ip);
        assertEquals(200, grant.getResponse().getStatus());
        JsonNode order = body(grant);
        assertEquals("paid", order.get("STATUS").asText());
        assertEquals("manual", order.get("CHANNEL").asText());
        assertTrue(order.get("AMOUNT_CENTS").asInt() > 0);

        JsonNode me = body(get("/v1/vip/me", userToken, ip));
        assertTrue(me.get("vip").get("active").asBoolean());
        assertEquals("VIP 年卡", me.get("vip").get("planName").asText());
        assertEquals(2147483648L, me.get("vip").get("quota").asLong());

        // 缺少原因不可补单
        assertEquals(400, post("/v1/admin/vip/grant", Map.of("userId", userId, "planId", "plan-monthly"), root, ip)
                .getResponse().getStatus());
        JsonNode orders = body(get("/v1/admin/vip/orders?q=" + phone, root, ip));
        assertTrue(orders.get("total").asInt() >= 1);
        // 被订单引用的套餐不能删除
        assertEquals(409, delete("/v1/admin/vip/plans/plan-yearly", root, ip).getResponse().getStatus());
    }

    @Test
    void 额度配置换算倍数且客户端只收到布尔告警() throws Exception {
        String root = rootLogin();
        String phone = "13900007702";
        String userToken = login(phone);
        try {
            JsonNode updated = body(putQuota(root, Map.of(
                    "freeDailyLimit", 35, "vipDailyLimit", 560,
                    "quotaWarnThreshold", 10, "benefitMultiplierMode", "auto")));
            assertEquals("约为免费的 16.0 倍", updated.get("multiplierText").asText());
            assertEquals(10, updated.get("quotaWarnThreshold").asInt());
            // 客户端额度接口只返回状态与按次数计算的百分比，不暴露次数与阈值
            MvcResult quotaResult = get("/v1/ai/quota", userToken, ip);
            assertEquals(200, quotaResult.getResponse().getStatus());
            JsonNode quota = body(quotaResult);
            assertTrue(quota.has("available"));
            assertTrue(quota.has("warn"));
            assertTrue(quota.has("remainingPercent"));
            assertEquals(3, quota.size());
            assertTrue(quota.get("available").asBoolean());
            assertFalse(quota.get("warn").asBoolean());
            assertEquals(100, quota.get("remainingPercent").asInt());
            assertFalse(quota.toString().contains("dailyLimit"));
            assertFalse(quota.toString().contains("threshold"));
            // 按实际次数换算进度：免费 35 次，已用 28 次剩余 7 次约 20%，触发告警阈值
            String userId = jdbc.queryForObject("SELECT id FROM users WHERE phone=?", String.class, phone);
            String day = java.time.LocalDate.now(java.time.ZoneId.of("Asia/Shanghai")).toString();
            jdbc.update("INSERT INTO ai_daily_quota(user_id,`day`,used,reserved,updated) VALUES(?,?,28,0,?) ON DUPLICATE KEY UPDATE used=28, reserved=0",
                    userId, day, System.currentTimeMillis());
            JsonNode low = body(get("/v1/ai/quota", userToken, ip));
            assertTrue(low.get("available").asBoolean());
            assertTrue(low.get("warn").asBoolean());
            assertEquals(20, low.get("remainingPercent").asInt());
            jdbc.update("UPDATE ai_daily_quota SET used=35 WHERE user_id=? AND `day`=?", userId, day);
            JsonNode empty = body(get("/v1/ai/quota", userToken, ip));
            assertFalse(empty.get("available").asBoolean());
            assertEquals(0, empty.get("remainingPercent").asInt());
            // 权限点隔离：缺少 quota:config 不能修改
            String role = createRole(root, "AI专员", List.of("ai:config:view"));
            createAdmin(root, "aioperator", "StrongPassword123", List.of(role));
            String operator = adminLogin("aioperator", "StrongPassword123", ip);
            assertEquals(200, get("/v1/admin/quota", root, ip).getResponse().getStatus());
            assertEquals(403, putQuota(operator, Map.of("freeDailyLimit", 40)).getResponse().getStatus());
        } finally {
            putQuota(root, Map.of(
                    "freeDailyLimit", 30, "vipDailyLimit", 500,
                    "quotaWarnThreshold", 20, "benefitMultiplierMode", "auto"));
        }
    }

    private MvcResult putQuota(String token, Map<String, Object> body) throws Exception {
        return mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put("/v1/admin/quota")
                        .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                        .content(om.writeValueAsString(body))
                        .header("Authorization", "Bearer " + token)
                        .header("X-Real-IP", ip))
                .andReturn();
    }
}
