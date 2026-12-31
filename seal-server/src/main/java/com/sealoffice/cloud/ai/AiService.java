package com.sealoffice.cloud.ai;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sealoffice.cloud.admin.AdminAudit;
import com.sealoffice.cloud.config.SealProperties;
import com.sealoffice.cloud.security.ClockHolder;
import com.sealoffice.cloud.security.SecretCipher;
import com.sealoffice.cloud.security.SessionContext.AdminPrincipal;
import com.sealoffice.cloud.store.AuditRecorder;
import com.sealoffice.cloud.vip.VipService;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * 海豹 AI 配置、每日额度与上游代理。
 * 同一时刻只允许启用一家模型商（也可全部关闭）；密钥以 AES-256-GCM 加密落库且不回显明文。
 * 每日额度按自然日（Asia/Shanghai）原子占位与提交；失败请求不扣次；对外只返回布尔告警。
 */
@Slf4j
@Service
public class AiService {

    public static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");
    private static final Pattern CODE = Pattern.compile("^[a-z0-9_-]{2,32}$");
    private static final Pattern TIMES_TEXT = Pattern.compile(".*\\d+\\s*次.*");
    private static final Set<String> PROTOCOLS = Set.of("openai", "anthropic", "gemini");
    private static final Set<String> LEVELS = Set.of("low", "medium", "high");
    private static final DateTimeFormatter LABEL = DateTimeFormatter.ofPattern("MM-dd");
    private static final Duration CONNECT = Duration.ofSeconds(8);

    private final JdbcTemplate jdbc;
    private final ClockHolder clock;
    private final SealProperties properties;
    private final SecretCipher cipher;
    private final ObjectMapper om;
    private final AuditRecorder audit;
    private final AdminAudit adminAudit;
    private final VipService vip;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(CONNECT)
            .followRedirects(HttpClient.Redirect.NEVER).build();

    public AiService(JdbcTemplate jdbc, ClockHolder clock, SealProperties properties, SecretCipher cipher,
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

    /** 可供控制器捕获并带有稳定错误码的 AI 异常 */
    public static class AiError extends RuntimeException {
        private final int status;
        private final String code;
        private final Map<String, Object> extra;

        public AiError(int status, String code, String message, Map<String, Object> extra) {
            super(message);
            this.status = status;
            this.code = code;
            this.extra = extra == null ? Map.of() : extra;
        }

        public int status() { return status; }
        public String code() { return code; }
        public Map<String, Object> extra() { return extra; }
    }

    public record Reservation(boolean counted, String day) {
    }

    // ---------- 时间 ----------

    private String dayOf(long now) {
        return Instant.ofEpochMilli(now).atZone(ZONE).toLocalDate().toString();
    }

    private long nextMidnight(long now) {
        LocalDate today = Instant.ofEpochMilli(now).atZone(ZONE).toLocalDate();
        return today.plusDays(1).atStartOfDay(ZONE).toInstant().toEpochMilli();
    }

    // ---------- 设置 ----------

    public Map<String, Object> rawSettings() {
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT * FROM ai_settings WHERE id=1");
        if (rows.isEmpty()) {
            return vip.settingsRow();
        }
        return rows.get(0);
    }

    public Map<String, Object> settingsView() {
        Map<String, Object> s = rawSettings();
        int free = intOf(s.get("free_daily_limit"), 30);
        int vipLimit = intOf(s.get("vip_daily_limit"), 500);
        Map<String, Object> view = new LinkedHashMap<>();
        view.put("thinkingEnabled", intOf(s.get("thinking_enabled"), 1) == 1);
        view.put("thinkingLevel", String.valueOf(s.getOrDefault("thinking_level", "medium")));
        view.put("freeDailyLimit", free);
        view.put("vipDailyLimit", vipLimit);
        view.put("quotaWarnThreshold", intOf(s.get("quota_warn_threshold"), 20));
        view.put("benefitMultiplierMode", String.valueOf(s.getOrDefault("benefit_multiplier_mode", "auto")));
        view.put("benefitMultiplierText", String.valueOf(s.getOrDefault("benefit_multiplier_text", "")));
        view.put("multiplierText", vip.multiplierText(vipLimit, free));
        view.put("benefitText", vip.globalBenefitText());
        view.put("baseQuota", vip.baseQuota());
        // 云空间展示（1024 进制，供后台核对）
        view.put("monthlyStorageBytes", VipService.GB);
        view.put("yearlyStorageBytes", 2L * VipService.GB);
        view.put("updatedBy", s.get("updated_by"));
        view.put("updated", s.get("updated"));
        return view;
    }

    @Transactional
    public Map<String, Object> updateSettings(AdminPrincipal actor, Map<String, Object> input) {
        Map<String, Object> body = input == null ? Map.of() : input;
        Map<String, Object> old = rawSettings();
        boolean oldThinking = intOf(old.get("thinking_enabled"), 1) == 1;
        String oldLevel = String.valueOf(old.getOrDefault("thinking_level", "medium"));
        int oldFree = intOf(old.get("free_daily_limit"), 30);
        int oldVip = intOf(old.get("vip_daily_limit"), 500);
        int oldWarn = intOf(old.get("quota_warn_threshold"), 20);
        String oldMode = String.valueOf(old.getOrDefault("benefit_multiplier_mode", "auto"));
        String oldText = String.valueOf(old.getOrDefault("benefit_multiplier_text", ""));

        boolean thinking = body.get("thinkingEnabled") instanceof Boolean b ? b : oldThinking;
        String level = body.get("thinkingLevel") instanceof String s ? s.trim() : oldLevel;
        if (!LEVELS.contains(level)) throw new AiError(400, "AI_SETTINGS_INVALID", "思考等级无效", null);
        int free = body.containsKey("freeDailyLimit") ? intValue(body.get("freeDailyLimit"), "免费每日次数无效") : oldFree;
        int vipLimit = body.containsKey("vipDailyLimit") ? intValue(body.get("vipDailyLimit"), "VIP 每日次数无效") : oldVip;
        if (free <= 0 || free > 1000000) throw new AiError(400, "AI_SETTINGS_INVALID", "免费每日次数须为正整数", null);
        if (vipLimit <= 0 || vipLimit > 1000000) throw new AiError(400, "AI_SETTINGS_INVALID", "VIP 每日次数须为正整数", null);
        if (vipLimit < free) throw new AiError(400, "AI_SETTINGS_INVALID", "VIP 每日次数不得低于免费次数", null);
        int threshold = body.containsKey("quotaWarnThreshold") ? intValue(body.get("quotaWarnThreshold"), "告警阈值无效") : oldWarn;
        if (threshold < 0 || threshold > 1000000) throw new AiError(400, "AI_SETTINGS_INVALID", "告警阈值须为非负整数", null);
        String mode = body.get("benefitMultiplierMode") instanceof String s ? s.trim() : oldMode;
        if (!"auto".equals(mode) && !"custom".equals(mode)) throw new AiError(400, "AI_SETTINGS_INVALID", "倍数展示方式无效", null);
        String customText = body.get("benefitMultiplierText") instanceof String s ? s.trim() : oldText;
        if (customText.length() > 40) throw new AiError(400, "AI_SETTINGS_INVALID", "倍数文案不能超过 40 字", null);
        if (!customText.isBlank() && TIMES_TEXT.matcher(customText).matches()) {
            throw new AiError(400, "AI_SETTINGS_INVALID", "客户端权益文案不能包含具体次数", null);
        }
        if ("custom".equals(mode) && customText.isBlank()) {
            throw new AiError(400, "AI_SETTINGS_INVALID", "自定义倍数文案不能为空", null);
        }
        long now = clock.now();
        jdbc.update("UPDATE ai_settings SET thinking_enabled=?,thinking_level=?,free_daily_limit=?,vip_daily_limit=?,quota_warn_threshold=?,benefit_multiplier_mode=?,benefit_multiplier_text=?,updated_by=?,updated=? WHERE id=1",
                thinking ? 1 : 0, level, free, vipLimit, threshold, mode, customText, AdminAudit.tag(actor), now);
        // 全局 VIP 默认次数变化时，同步未显式覆盖的套餐与存量会员快照，使新请求立即按新值生效
        if (vipLimit != oldVip) {
            jdbc.update("UPDATE vip_plans SET daily_ai_limit=?, updated=? WHERE daily_ai_limit=?", vipLimit, now, oldVip);
            jdbc.update("UPDATE vip_memberships SET daily_ai_limit=?, updated=? WHERE daily_ai_limit=?", vipLimit, now, oldVip);
        }
        Map<String, Object> before = new LinkedHashMap<>();
        before.put("thinkingEnabled", oldThinking);
        before.put("thinkingLevel", oldLevel);
        before.put("freeDailyLimit", oldFree);
        before.put("vipDailyLimit", oldVip);
        before.put("quotaWarnThreshold", oldWarn);
        before.put("benefitMultiplierMode", oldMode);
        before.put("benefitMultiplierText", oldText);
        Map<String, Object> after = new LinkedHashMap<>();
        after.put("thinkingEnabled", thinking);
        after.put("thinkingLevel", level);
        after.put("freeDailyLimit", free);
        after.put("vipDailyLimit", vipLimit);
        after.put("quotaWarnThreshold", threshold);
        after.put("benefitMultiplierMode", mode);
        after.put("benefitMultiplierText", customText);
        String detail;
        try {
            detail = "before=" + om.writeValueAsString(before) + " after=" + om.writeValueAsString(after);
        } catch (Exception error) {
            detail = "updated";
        }
        adminAudit.record(actor, "ai-settings-update", detail);
        return settingsView();
    }

    // ---------- 模型商 ----------

    public Map<String, Object> providerView(Map<String, Object> row) {
        Map<String, Object> view = new LinkedHashMap<>();
        view.put("id", row.get("id"));
        view.put("code", row.get("code"));
        view.put("name", row.get("name"));
        view.put("kind", row.get("kind"));
        view.put("builtin", intOf(row.get("builtin"), 0) == 1);
        view.put("protocol", row.get("protocol"));
        view.put("baseUrl", row.get("base_url"));
        String key = cipher.decrypt("ai", row.get("api_key_cipher") == null ? null : String.valueOf(row.get("api_key_cipher")));
        view.put("hasApiKey", key != null && !key.isEmpty());
        view.put("apiKeyMasked", key == null || key.isEmpty() ? "" : SecretCipher.mask(key, 4));
        view.put("models", modelsOf(row));
        view.put("defaultModel", row.get("default_model"));
        view.put("contextTokens", intOf(row.get("context_tokens"), 128000));
        view.put("thinkingParamMode", row.get("thinking_param_mode"));
        view.put("enabled", intOf(row.get("enabled"), 0) == 1);
        view.put("isDefault", intOf(row.get("is_default"), 0) == 1);
        view.put("sort", intOf(row.get("sort"), 100));
        view.put("updatedBy", row.get("updated_by"));
        view.put("updated", row.get("updated"));
        return view;
    }

    public List<Map<String, Object>> adminProviders() {
        return jdbc.queryForList("SELECT * FROM ai_providers ORDER BY sort, id").stream()
                .map(this::providerView).toList();
    }

    private List<String> modelsOf(Map<String, Object> row) {
        Object raw = row.get("models_json");
        if (raw == null) return List.of();
        try {
            List<String> list = om.readValue(String.valueOf(raw), new TypeReference<List<String>>() {});
            return list == null ? List.of() : list;
        } catch (Exception error) {
            return List.of();
        }
    }

    private Map<String, Object> rawProvider(String idOrCode) {
        if (idOrCode == null || idOrCode.isBlank()) return null;
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT * FROM ai_providers WHERE id=? OR code=?", idOrCode, idOrCode);
        return rows.isEmpty() ? null : rows.get(0);
    }

    @Transactional
    public Map<String, Object> saveProvider(AdminPrincipal actor, String id, Map<String, Object> input) {
        Map<String, Object> body = input == null ? Map.of() : input;
        Map<String, Object> old = id == null ? null : rawProvider(id);
        if (id != null && old == null) throw new AiError(404, "AI_PROVIDER_NOT_FOUND", "模型商不存在", null);
        boolean builtin = old != null && intOf(old.get("builtin"), 0) == 1;
        String code = old != null ? String.valueOf(old.get("code"))
                : (body.get("code") instanceof String s && !s.isBlank() ? s.trim() : "custom-" + UUID.randomUUID().toString().substring(0, 8));
        if (!CODE.matcher(code).matches()) throw new AiError(400, "AI_PROVIDER_INVALID", "模型商编码须为 2-32 位小写字母、数字、横线或下划线", null);
        String name = stringOr(body.get("name"), old == null ? "" : String.valueOf(old.get("name"))).trim();
        if (name.isEmpty() || name.length() > 60) throw new AiError(400, "AI_PROVIDER_INVALID", "模型商名称不能为空且不能超过 60 字", null);
        String protocol = stringOr(body.get("protocol"), old == null ? "openai" : String.valueOf(old.get("protocol"))).trim();
        if (!PROTOCOLS.contains(protocol)) throw new AiError(400, "AI_PROVIDER_INVALID", "接口协议无效", null);
        String baseUrl = stringOr(body.get("baseUrl"), old == null ? "" : String.valueOf(old.get("base_url"))).trim();
        if (!baseUrl.isEmpty()) validateUrlSyntax(baseUrl);
        List<String> models = body.containsKey("models") ? modelsFrom(body.get("models"))
                : (old == null ? List.of() : modelsOf(old));
        if (models.isEmpty()) throw new AiError(400, "AI_PROVIDER_INVALID", "请至少填写一个模型名称", null);
        String defaultModel = stringOr(body.get("defaultModel"), old == null ? "" : String.valueOf(old.get("default_model"))).trim();
        if (defaultModel.isEmpty()) defaultModel = models.get(0);
        if (!models.contains(defaultModel)) throw new AiError(400, "AI_PROVIDER_INVALID", "默认模型须在模型列表中", null);
        int contextTokens = body.containsKey("contextTokens") ? intValue(body.get("contextTokens"), "上下文长度无效")
                : (old == null ? 128000 : intOf(old.get("context_tokens"), 128000));
        if (contextTokens < 1000) contextTokens = 1000;
        String thinkingMode = stringOr(body.get("thinkingParamMode"), old == null ? "reasoning_effort" : String.valueOf(old.get("thinking_param_mode"))).trim();
        if (thinkingMode.isEmpty()) thinkingMode = "reasoning_effort";
        int sort = body.containsKey("sort") ? intValue(body.get("sort"), "排序无效") : (old == null ? 100 : intOf(old.get("sort"), 100));
        String keyCipher = old == null ? null : (String) old.get("api_key_cipher");
        boolean keyChanged = false;
        if (Boolean.TRUE.equals(body.get("clearApiKey"))) {
            keyCipher = null;
            keyChanged = true;
        } else if (body.get("apiKey") instanceof String rawKey && !rawKey.isBlank() && !rawKey.trim().startsWith("****")) {
            keyCipher = cipher.encrypt("ai", rawKey.trim());
            keyChanged = true;
        }
        long now = clock.now();
        String modelsJson;
        try {
            modelsJson = om.writeValueAsString(models);
        } catch (Exception error) {
            throw new AiError(400, "AI_PROVIDER_INVALID", "模型列表无效", null);
        }
        if (old == null) {
            if (rawProvider(code) != null) throw new AiError(409, "AI_PROVIDER_EXISTS", "模型商编码已存在", null);
            jdbc.update("INSERT INTO ai_providers(id,code,name,kind,builtin,protocol,base_url,api_key_cipher,models_json,default_model,context_tokens,thinking_param_mode,enabled,is_default,sort,updated_by,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    UUID.randomUUID().toString(), code, name, "custom", 0, protocol, baseUrl, keyCipher, modelsJson,
                    defaultModel, contextTokens, thinkingMode, 0, 0, sort, AdminAudit.tag(actor), now);
        } else {
            List<Map<String, Object>> dup = jdbc.queryForList("SELECT id FROM ai_providers WHERE code=? AND id<>?", code, old.get("id"));
            if (!dup.isEmpty()) throw new AiError(409, "AI_PROVIDER_EXISTS", "模型商编码已存在", null);
            boolean enabled = intOf(old.get("enabled"), 0) == 1;
            if (enabled && keyChanged) enabled = true;
            jdbc.update("UPDATE ai_providers SET code=?,name=?,protocol=?,base_url=?,api_key_cipher=?,models_json=?,default_model=?,context_tokens=?,thinking_param_mode=?,sort=?,updated_by=?,updated=? WHERE id=?",
                    code, name, protocol, baseUrl, keyCipher, modelsJson, defaultModel, contextTokens, thinkingMode, sort,
                    AdminAudit.tag(actor), now, old.get("id"));
        }
        Map<String, Object> saved = rawProvider(old != null ? String.valueOf(old.get("id")) : code);
        if (saved == null) saved = rawProvider(code);
        adminAudit.record(actor, "ai-provider-save", code + ":" + name + ":" + protocol + ":key=" + (keyCipher != null));
        return providerView(saved);
    }

    @Transactional
    public Map<String, Object> deleteProvider(String id, AdminPrincipal actor) {
        Map<String, Object> old = rawProvider(id);
        if (old == null) throw new AiError(404, "AI_PROVIDER_NOT_FOUND", "模型商不存在", null);
        if (intOf(old.get("builtin"), 0) == 1) throw new AiError(400, "AI_PROVIDER_BUILTIN", "预置模型商只能停用，不能删除", null);
        jdbc.update("DELETE FROM ai_providers WHERE id=?", old.get("id"));
        adminAudit.record(actor, "ai-provider-delete", String.valueOf(old.get("code")));
        return Map.of("deleted", true);
    }

    @Transactional
    public Map<String, Object> toggleProvider(String id, boolean enabled, AdminPrincipal actor) {
        Map<String, Object> row = rawProvider(id);
        if (row == null) throw new AiError(404, "AI_PROVIDER_NOT_FOUND", "模型商不存在", null);
        long now = clock.now();
        if (enabled) {
            Map<String, Object> effective = effectiveConfig(row);
            if (text(effective, "baseUrl").isEmpty() || text(effective, "apiKey").isEmpty()) {
                throw new AiError(400, "AI_PROVIDER_INCOMPLETE", "请先配置接口地址与 API 密钥后再启用", null);
            }
            validateUrlSyntax(text(effective, "baseUrl"));
            jdbc.update("UPDATE ai_providers SET enabled=0,is_default=0 WHERE enabled=1 OR is_default=1");
            jdbc.update("UPDATE ai_providers SET enabled=1,is_default=1,updated_by=?,updated=? WHERE id=?", AdminAudit.tag(actor), now, row.get("id"));
        } else {
            jdbc.update("UPDATE ai_providers SET enabled=0,is_default=0,updated_by=?,updated=? WHERE id=?", AdminAudit.tag(actor), now, row.get("id"));
        }
        adminAudit.record(actor, "ai-provider-toggle", String.valueOf(row.get("code")) + ":" + enabled);
        return providerView(rawProvider(String.valueOf(row.get("id"))));
    }

    public Map<String, Object> testProvider(String id, AdminPrincipal actor) {
        Map<String, Object> row = rawProvider(id);
        if (row == null) throw new AiError(404, "AI_PROVIDER_NOT_FOUND", "模型商不存在", null);
        Map<String, Object> cfg = effectiveConfig(row);
        String baseUrl = text(cfg, "baseUrl");
        String apiKey = text(cfg, "apiKey");
        if (baseUrl.isEmpty() || apiKey.isEmpty()) {
            throw new AiError(400, "AI_PROVIDER_INCOMPLETE", "请先配置接口地址与 API 密钥", null);
        }
        String protocol = String.valueOf(row.get("protocol"));
        long started = System.nanoTime();
        try {
            assertSafeUrl(baseUrl);
            HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(modelsUrl(baseUrl, protocol, apiKey)))
                    .timeout(Duration.ofSeconds(10)).GET();
            if ("anthropic".equals(protocol)) {
                builder.header("x-api-key", apiKey).header("anthropic-version", "2023-06-01");
            } else if ("gemini".equals(protocol)) {
                // key 已放入查询串
            } else {
                builder.header("Authorization", "Bearer " + apiKey);
            }
            HttpResponse<String> response = http.send(builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            long latency = (System.nanoTime() - started) / 1_000_000L;
            boolean ok = response.statusCode() / 100 == 2;
            adminAudit.record(actor, "ai-provider-test", String.valueOf(row.get("code")) + ":" + (ok ? "passed" : "failed"));
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("ok", ok);
            result.put("latencyMs", latency);
            result.put("message", ok ? "连通性测试通过" : "接口返回状态 " + response.statusCode());
            return result;
        } catch (AiError error) {
            throw error;
        } catch (Exception error) {
            adminAudit.record(actor, "ai-provider-test", String.valueOf(row.get("code")) + ":failed");
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("ok", false);
            result.put("latencyMs", (System.nanoTime() - started) / 1_000_000L);
            result.put("message", "连通性测试失败，请检查接口地址与网络");
            return result;
        }
    }

    private String modelsUrl(String baseUrl, String protocol, String apiKey) {
        String base = baseUrl.replaceAll("/$", "");
        if ("anthropic".equals(protocol)) return base + "/models";
        if ("gemini".equals(protocol)) return base + "/models?key=" + apiKey;
        return base + "/models";
    }

    // ---------- 上游配置与 SSRF ----------

    private Map<String, Object> effectiveConfig(Map<String, Object> row) {
        String baseUrl = row.get("base_url") == null ? "" : String.valueOf(row.get("base_url")).trim();
        String key = cipher.decrypt("ai", row.get("api_key_cipher") == null ? null : String.valueOf(row.get("api_key_cipher")));
        key = key == null ? "" : key;
        if (baseUrl.isEmpty() && "seal".equals(String.valueOf(row.get("code")))) {
            String envBase = System.getenv("SEAL_AI_BASE_URL");
            if (envBase != null && !envBase.isBlank()) baseUrl = envBase.trim();
        }
        if (key.isEmpty() && "seal".equals(String.valueOf(row.get("code")))) {
            String envKey = System.getenv("SEAL_AI_API_KEY");
            if (envKey != null && !envKey.isBlank()) key = envKey.trim();
        }
        Map<String, Object> cfg = new LinkedHashMap<>();
        cfg.put("baseUrl", baseUrl);
        cfg.put("apiKey", key);
        return cfg;
    }

    private void validateUrlSyntax(String baseUrl) {
        try {
            URI uri = URI.create(baseUrl);
            String scheme = uri.getScheme();
            if (scheme == null || (!scheme.equalsIgnoreCase("http") && !scheme.equalsIgnoreCase("https"))
                    || uri.getHost() == null || uri.getUserInfo() != null) {
                throw new IllegalArgumentException();
            }
        } catch (Exception error) {
            throw new AiError(400, "AI_PROVIDER_INVALID", "接口地址须为有效的 http(s) 地址", null);
        }
    }

    /** 防 SSRF：拒绝环回/私网/链路本地/保留地址（测试可用 ai-allow-local 放行环回） */
    private void assertSafeUrl(String baseUrl) {
        validateUrlSyntax(baseUrl);
        URI uri = URI.create(baseUrl);
        String host = uri.getHost();
        try {
            InetAddress[] addresses = InetAddress.getAllByName(host);
            for (InetAddress address : addresses) {
                if (address.isLoopbackAddress()) {
                    if (properties.isAiAllowLocal()) continue;
                    throw new AiError(400, "AI_TEST_URL_BLOCKED", "接口地址不允许访问本机或内网", null);
                }
                if (address.isSiteLocalAddress() || address.isLinkLocalAddress() || address.isAnyLocalAddress()
                        || address.isMulticastAddress() || isUniqueLocal(address) || isCgnat(address)) {
                    throw new AiError(400, "AI_TEST_URL_BLOCKED", "接口地址不允许访问本机或内网", null);
                }
            }
        } catch (AiError error) {
            throw error;
        } catch (Exception error) {
            throw new AiError(400, "AI_TEST_URL_BLOCKED", "接口地址无法解析", null);
        }
    }

    private static boolean isUniqueLocal(InetAddress address) {
        byte[] bytes = address.getAddress();
        return bytes.length == 16 && (bytes[0] & 0xfe) == 0xfc;
    }

    private static boolean isCgnat(InetAddress address) {
        byte[] bytes = address.getAddress();
        return bytes.length == 4 && (bytes[0] & 0xff) == 100 && (bytes[1] & 0xc0) == 64;
    }

    // ---------- 客户端配置与额度 ----------

    public Map<String, Object> publicConfig() {
        Map<String, Object> active = activeProviderRow();
        Map<String, Object> settings = rawSettings();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("available", active != null && configuredForCall(active));
        result.put("thinkingEnabled", intOf(settings.get("thinking_enabled"), 1) == 1);
        result.put("thinkingLevel", String.valueOf(settings.getOrDefault("thinking_level", "medium")));
        if (active != null) {
            Map<String, Object> provider = new LinkedHashMap<>();
            provider.put("code", active.get("code"));
            provider.put("name", active.get("name"));
            provider.put("protocol", active.get("protocol"));
            provider.put("models", modelsOf(active));
            provider.put("defaultModel", active.get("default_model"));
            provider.put("contextTokens", intOf(active.get("context_tokens"), 128000));
            result.put("provider", provider);
        }
        return result;
    }

    private Map<String, Object> activeProviderRow() {
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT * FROM ai_providers WHERE enabled=1 LIMIT 1");
        return rows.isEmpty() ? null : rows.get(0);
    }

    private boolean configuredForCall(Map<String, Object> row) {
        Map<String, Object> cfg = effectiveConfig(row);
        return !text(cfg, "baseUrl").isEmpty() && !text(cfg, "apiKey").isEmpty();
    }

    /** 客户端额度状态：只返回 available / warn 与按次数计算的 remainingPercent，不含任何次数与阈值 */
    public Map<String, Object> quotaStatus(String userId) {
        long now = clock.now();
        Map<String, Object> result = new LinkedHashMap<>();
        if (!properties.isAiQuotaEnabled()) {
            result.put("available", true);
            result.put("warn", false);
            result.put("remainingPercent", 100);
            return result;
        }
        int limit = vip.dailyLimit(userId);
        Map<String, Object> row = quotaRow(userId, dayOf(now));
        int used = intOf(row == null ? null : row.get("used"), 0);
        int reserved = intOf(row == null ? null : row.get("reserved"), 0);
        int remaining = Math.max(0, limit - used - reserved);
        int threshold = intOf(rawSettings().get("quota_warn_threshold"), 20);
        result.put("available", used + reserved < limit);
        result.put("warn", remaining > 0 && threshold > 0 && remaining <= threshold);
        int percent = limit > 0 ? (int) Math.round(remaining * 100.0 / limit) : 0;
        result.put("remainingPercent", Math.max(0, Math.min(100, percent)));
        return result;
    }

    private Map<String, Object> quotaRow(String userId, String day) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ai_daily_quota WHERE user_id=? AND `day`=?", userId, day);
        return rows.isEmpty() ? null : rows.get(0);
    }

    /** 占位一次请求：原子条件更新不突破上限；关闭额度开关时不计次 */
    public Reservation reserve(String userId) {
        long now = clock.now();
        if (!properties.isAiQuotaEnabled()) return new Reservation(false, dayOf(now));
        String day = dayOf(now);
        int limit = vip.dailyLimit(userId);
        jdbc.update("INSERT IGNORE INTO ai_daily_quota(user_id,`day`,used,reserved,updated) VALUES(?,?,0,0,?)",
                userId, day, now);
        int updated = jdbc.update(
                "UPDATE ai_daily_quota SET reserved=reserved+1, updated=? WHERE user_id=? AND `day`=? AND used+reserved < ?",
                now, userId, day, limit);
        if (updated == 0) {
            long retryAfter = Math.max(1L, (nextMidnight(now) - now + 999) / 1000);
            Map<String, Object> extra = new LinkedHashMap<>();
            extra.put("retryAfter", retryAfter);
            throw new AiError(429, "AI_DAILY_LIMIT", "已达到今日免费次数上限，如需继续使用请开通 VIP 或切换自定义模型", extra);
        }
        return new Reservation(true, day);
    }

    private boolean commit(Reservation reservation, String userId) {
        if (reservation == null || !reservation.counted()) return false;
        jdbc.update("UPDATE ai_daily_quota SET reserved=CASE WHEN reserved>0 THEN reserved-1 ELSE 0 END, used=used+1, updated=? WHERE user_id=? AND `day`=?",
                clock.now(), userId, reservation.day());
        return true;
    }

    private void release(Reservation reservation, String userId) {
        if (reservation == null || !reservation.counted()) return;
        jdbc.update("UPDATE ai_daily_quota SET reserved=CASE WHEN reserved>0 THEN reserved-1 ELSE 0 END, updated=? WHERE user_id=? AND `day`=?",
                clock.now(), userId, reservation.day());
    }

    private boolean warningAfter(String userId) {
        return Boolean.TRUE.equals(quotaStatus(userId).get("warn"));
    }

    // ---------- 对话与流式代理 ----------

    public Map<String, Object> chatOnce(String userId, Map<String, Object> input, Reservation reservation) {
        long startedAt = System.currentTimeMillis();
        String requestId = UUID.randomUUID().toString();
        Map<String, Object> provider = activeProviderRow();
        if (provider == null) {
            release(reservation, userId);
            throw new AiError(503, "AI_UNAVAILABLE", "海豹 AI 暂不可用，请稍后重试", null);
        }
        String providerCode = String.valueOf(provider.get("code"));
        String providerName = String.valueOf(provider.get("name"));
        String protocol = String.valueOf(provider.get("protocol"));
        Map<String, Object> cfg = effectiveConfig(provider);
        if (text(cfg, "baseUrl").isEmpty() || text(cfg, "apiKey").isEmpty()) {
            release(reservation, userId);
            throw new AiError(503, "AI_UNAVAILABLE", "海豹 AI 暂不可用，请稍后重试", null);
        }
        String model = resolveModel(provider, input);
        try {
            assertSafeUrl(text(cfg, "baseUrl"));
            Map<String, Object> payload = buildPayload(provider, input, model, false);
            HttpRequest request = buildRequest(provider, cfg, payload, model, false, input);
            HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (response.statusCode() / 100 != 2) {
                release(reservation, userId);
                recordUsage(userId, requestId, providerCode, providerName, model, "seal", "failed", "upstream_" + response.statusCode(), System.currentTimeMillis() - startedAt);
                throw new AiError(502, "AI_UPSTREAM_ERROR", "海豹 AI 暂时不可用，请稍后重试", null);
            }
            String content = extractContent(protocol, response.body());
            commit(reservation, userId);
            recordUsage(userId, requestId, providerCode, providerName, model, "seal", "success", null, System.currentTimeMillis() - startedAt);
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("content", content);
            result.put("model", model);
            result.put("provider", providerName);
            result.put("quotaWarning", warningAfter(userId));
            return result;
        } catch (AiError error) {
            if (!"AI_UPSTREAM_ERROR".equals(error.code()) && !"AI_DAILY_LIMIT".equals(error.code())) {
                release(reservation, userId);
                recordUsage(userId, requestId, providerCode, providerName, model, "seal", "failed", error.code(), System.currentTimeMillis() - startedAt);
            }
            throw error;
        } catch (Exception error) {
            release(reservation, userId);
            recordUsage(userId, requestId, providerCode, providerName, model, "seal", "failed", "upstream_error", System.currentTimeMillis() - startedAt);
            log.warn("AI 非流式请求失败：{}", error.getMessage());
            throw new AiError(502, "AI_UPSTREAM_ERROR", "海豹 AI 暂时不可用，请稍后重试", null);
        }
    }

    /** 流式代理：上游 SSE 逐行转发，结束事件携带 quotaWarning 布尔值并发送 [DONE] */
    public void streamChat(String userId, Map<String, Object> input, Reservation reservation, HttpServletResponse response) {
        long startedAt = System.currentTimeMillis();
        String requestId = UUID.randomUUID().toString();
        Map<String, Object> provider = activeProviderRow();
        if (provider == null) {
            release(reservation, userId);
            throw new AiError(503, "AI_UNAVAILABLE", "海豹 AI 暂不可用，请稍后重试", null);
        }
        String providerCode = String.valueOf(provider.get("code"));
        String providerName = String.valueOf(provider.get("name"));
        String protocol = String.valueOf(provider.get("protocol"));
        Map<String, Object> cfg = effectiveConfig(provider);
        if (text(cfg, "baseUrl").isEmpty() || text(cfg, "apiKey").isEmpty()) {
            release(reservation, userId);
            throw new AiError(503, "AI_UNAVAILABLE", "海豹 AI 暂不可用，请稍后重试", null);
        }
        String model = resolveModel(provider, input);
        HttpResponse<InputStream> upstream;
        try {
            assertSafeUrl(text(cfg, "baseUrl"));
            Map<String, Object> payload = buildPayload(provider, input, model, true);
            HttpRequest request = buildRequest(provider, cfg, payload, model, true, input);
            upstream = http.send(request, HttpResponse.BodyHandlers.ofInputStream());
        } catch (AiError error) {
            release(reservation, userId);
            recordUsage(userId, requestId, providerCode, providerName, model, "seal", "failed", error.code(), System.currentTimeMillis() - startedAt);
            throw error;
        } catch (Exception error) {
            release(reservation, userId);
            recordUsage(userId, requestId, providerCode, providerName, model, "seal", "failed", "upstream_error", System.currentTimeMillis() - startedAt);
            throw new AiError(502, "AI_UPSTREAM_ERROR", "海豹 AI 暂时不可用，请稍后重试", null);
        }
        if (upstream.statusCode() / 100 != 2) {
            try {
                upstream.body().readAllBytes();
            } catch (IOException ignored) {
                // ignore
            }
            release(reservation, userId);
            recordUsage(userId, requestId, providerCode, providerName, model, "seal", "failed", "upstream_" + upstream.statusCode(), System.currentTimeMillis() - startedAt);
            throw new AiError(502, "AI_UPSTREAM_ERROR", "海豹 AI 暂时不可用，请稍后重试", null);
        }
        response.setStatus(200);
        response.setContentType("text/event-stream;charset=UTF-8");
        response.setHeader("Cache-Control", "no-cache");
        response.setHeader("X-Accel-Buffering", "no");
        boolean success = false;
        try (InputStream in = upstream.body();
             BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
             OutputStream out = response.getOutputStream()) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (line.trim().equals("data: [DONE]")) continue;
                out.write((line + "\n").getBytes(StandardCharsets.UTF_8));
                if (line.isEmpty()) out.flush();
            }
            success = true;
            commit(reservation, userId);
            recordUsage(userId, requestId, providerCode, providerName, model, "seal", "success", null, System.currentTimeMillis() - startedAt);
            boolean warn = warningAfter(userId);
            String doneEvent = "event: done\ndata: {\"done\":true,\"quotaWarning\":" + warn + "}\n\n"
                    + "data: [DONE]\n\n";
            out.write(doneEvent.getBytes(StandardCharsets.UTF_8));
            out.flush();
        } catch (IOException error) {
            if (!success) {
                release(reservation, userId);
                recordUsage(userId, requestId, providerCode, providerName, model, "seal", "failed", "stream_error", System.currentTimeMillis() - startedAt);
            }
            log.debug("AI 流式连接中断：{}", error.getMessage());
        }
    }

    private String resolveModel(Map<String, Object> provider, Map<String, Object> input) {
        String requested = input.get("model") instanceof String s ? s.trim() : "";
        List<String> models = modelsOf(provider);
        if (!requested.isEmpty() && models.contains(requested)) return requested;
        String def = provider.get("default_model") == null ? "" : String.valueOf(provider.get("default_model"));
        if (!def.isEmpty()) return def;
        return models.isEmpty() ? "default" : models.get(0);
    }

    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> messagesOf(Map<String, Object> input) {
        List<Map<String, Object>> result = new ArrayList<>();
        Object raw = input.get("messages");
        if (raw instanceof List<?> list) {
            for (Object item : list) {
                if (item instanceof Map<?, ?> map) {
                    Map<String, Object> message = new LinkedHashMap<>();
                    message.put("role", map.get("role") instanceof String r ? r : "user");
                    message.put("content", map.get("content") instanceof String c ? c : String.valueOf(map.get("content") == null ? "" : map.get("content")));
                    result.add(message);
                }
            }
        }
        if (result.isEmpty() && input.get("prompt") instanceof String prompt && !prompt.isBlank()) {
            result.add(Map.of("role", "user", "content", prompt));
        }
        if (result.isEmpty()) {
            throw new AiError(400, "AI_INPUT_INVALID", "请输入对话内容", null);
        }
        return result;
    }

    private Map<String, Object> buildPayload(Map<String, Object> provider, Map<String, Object> input, String model, boolean stream) {
        String protocol = String.valueOf(provider.get("protocol"));
        List<Map<String, Object>> messages = messagesOf(input);
        Map<String, Object> settings = rawSettings();
        boolean thinking = input.get("thinking") instanceof Boolean b ? b : intOf(settings.get("thinking_enabled"), 1) == 1;
        String level = settings.getOrDefault("thinking_level", "medium") instanceof String s ? s : "medium";
        String paramMode = provider.get("thinking_param_mode") == null ? "reasoning_effort" : String.valueOf(provider.get("thinking_param_mode"));
        Map<String, Object> payload = new LinkedHashMap<>();
        if ("anthropic".equals(protocol)) {
            String system = null;
            List<Map<String, Object>> converted = new ArrayList<>();
            for (Map<String, Object> message : messages) {
                if ("system".equals(message.get("role"))) {
                    system = (system == null ? "" : system + "\n") + message.get("content");
                } else {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("role", "assistant".equals(message.get("role")) ? "assistant" : "user");
                    item.put("content", message.get("content"));
                    converted.add(item);
                }
            }
            payload.put("model", model);
            payload.put("max_tokens", input.get("maxTokens") instanceof Number n ? n.intValue() : 4096);
            payload.put("messages", converted);
            if (system != null && !system.isEmpty()) payload.put("system", system);
            payload.put("stream", stream);
            if (thinking) {
                Map<String, Object> think = new LinkedHashMap<>();
                think.put("type", "enabled");
                think.put("budget_tokens", "high".equals(level) ? 8192 : "low".equals(level) ? 1024 : 4096);
                payload.put("thinking", think);
            }
            return payload;
        }
        if ("gemini".equals(protocol)) {
            List<Map<String, Object>> contents = new ArrayList<>();
            for (Map<String, Object> message : messages) {
                Map<String, Object> part = Map.of("text", String.valueOf(message.get("content")));
                Map<String, Object> content = new LinkedHashMap<>();
                content.put("role", "assistant".equals(message.get("role")) ? "model" : "user");
                content.put("parts", List.of(part));
                contents.add(content);
            }
            payload.put("contents", contents);
            Map<String, Object> config = new LinkedHashMap<>();
            if (input.get("temperature") instanceof Number n) config.put("temperature", n.doubleValue());
            if (thinking) {
                Map<String, Object> thinkingConfig = new LinkedHashMap<>();
                thinkingConfig.put("includeThoughts", true);
                thinkingConfig.put("thinkingBudget", "high".equals(level) ? 8192 : "low".equals(level) ? 1024 : 4096);
                config.put("thinkingConfig", thinkingConfig);
            }
            payload.put("generationConfig", config);
            return payload;
        }
        payload.put("model", model);
        payload.put("messages", messages);
        payload.put("stream", stream);
        if (input.get("temperature") instanceof Number n) payload.put("temperature", n.doubleValue());
        if (thinking) {
            if ("enable_thinking".equals(paramMode)) {
                payload.put("enable_thinking", true);
            } else if ("none".equals(paramMode)) {
                // 该模型商不支持思考参数
            } else {
                payload.put("reasoning_effort", level);
            }
        } else if ("enable_thinking".equals(paramMode)) {
            payload.put("enable_thinking", false);
        }
        return payload;
    }

    private HttpRequest buildRequest(Map<String, Object> provider, Map<String, Object> cfg, Map<String, Object> payload,
                                     String model, boolean stream, Map<String, Object> input) {
        String protocol = String.valueOf(provider.get("protocol"));
        String base = text(cfg, "baseUrl").replaceAll("/$", "");
        String apiKey = text(cfg, "apiKey");
        try {
            String body = om.writeValueAsString(payload);
            HttpRequest.Builder builder;
            if ("anthropic".equals(protocol)) {
                builder = HttpRequest.newBuilder(URI.create(base + "/messages"))
                        .header("x-api-key", apiKey).header("anthropic-version", "2023-06-01");
            } else if ("gemini".equals(protocol)) {
                String action = stream ? ":streamGenerateContent?alt=sse&key=" : ":generateContent?key=";
                builder = HttpRequest.newBuilder(URI.create(base + "/models/" + model + action + apiKey));
            } else {
                builder = HttpRequest.newBuilder(URI.create(base + "/chat/completions"))
                        .header("Authorization", "Bearer " + apiKey);
            }
            builder.timeout(Duration.ofSeconds(120))
                    .header("Content-Type", "application/json")
                    .header("Accept", stream ? "text/event-stream" : "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8));
            return builder.build();
        } catch (Exception error) {
            throw new AiError(400, "AI_PROVIDER_INVALID", "接口地址无效", null);
        }
    }

    private String extractContent(String protocol, String body) {
        try {
            JsonNode root = om.readTree(body);
            if ("anthropic".equals(protocol)) {
                StringBuilder text = new StringBuilder();
                for (JsonNode block : root.path("content")) {
                    if ("text".equals(block.path("type").asText(""))) text.append(block.path("text").asText(""));
                }
                return text.toString();
            }
            if ("gemini".equals(protocol)) {
                StringBuilder text = new StringBuilder();
                for (JsonNode part : root.path("candidates").path(0).path("content").path("parts")) {
                    if (!part.path("thought").asBoolean(false)) text.append(part.path("text").asText(""));
                }
                return text.toString();
            }
            JsonNode content = root.path("choices").path(0).path("message").path("content");
            if (content.isArray()) {
                StringBuilder text = new StringBuilder();
                for (JsonNode part : content) {
                    if (part.has("text")) text.append(part.path("text").asText(""));
                }
                return text.toString();
            }
            return content.asText("");
        } catch (Exception error) {
            return "";
        }
    }

    // ---------- 用量日志与管理端统计 ----------

    private void recordUsage(String userId, String requestId, String providerCode, String providerName, String model,
                             String source, String status, String errorCode, long durationMs) {
        try {
            jdbc.update("INSERT INTO ai_usage_logs(request_id,user_id,`day`,provider_code,provider_name,model,source,status,error_code,duration_ms,created) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                    requestId, userId, dayOf(clock.now()), providerCode, providerName, model, source, status,
                    errorCode, Math.max(0, durationMs), clock.now());
        } catch (Exception error) {
            // 同样的 request_id 不会重复写入
            log.debug("写入 AI 用量日志失败：{}", error.getMessage());
        }
    }

    public Map<String, Object> adminUsage() {
        long now = clock.now();
        LocalDate today = Instant.ofEpochMilli(now).atZone(ZONE).toLocalDate();
        String todayKey = today.toString();
        LocalDate first = today.minusDays(29);
        long since = first.atStartOfDay(ZONE).toInstant().toEpochMilli();
        Map<String, Object> settings = rawSettings();
        int freeLimit = intOf(settings.get("free_daily_limit"), 30);
        int vipLimit = intOf(settings.get("vip_daily_limit"), 500);
        int threshold = intOf(settings.get("quota_warn_threshold"), 20);

        List<Map<String, Object>> logs = jdbc.queryForList("SELECT * FROM ai_usage_logs WHERE created>=? ORDER BY created DESC", since);
        long todayTotal = 0;
        long todaySuccess = 0;
        long todayFailed = 0;
        long todayUsers = 0;
        java.util.Set<String> todayUserSet = new java.util.HashSet<>();
        java.util.Map<String, Long> providerCounts = new LinkedHashMap<>();
        java.util.Map<String, Long> modelCounts = new LinkedHashMap<>();
        java.util.Map<String, Long> errorCounts = new LinkedHashMap<>();
        String[] labels = new String[30];
        long[] trendTotal = new long[30];
        long[] trendSuccess = new long[30];
        long[] trendFailed = new long[30];
        for (int i = 0; i < 30; i++) labels[i] = first.plusDays(i).format(LABEL);
        long todayStart = today.atStartOfDay(ZONE).toInstant().toEpochMilli();
        for (Map<String, Object> row : logs) {
            long created = longOf(row.get("created"));
            int index = (int) java.time.temporal.ChronoUnit.DAYS.between(first, Instant.ofEpochMilli(created).atZone(ZONE).toLocalDate());
            boolean success = "success".equals(row.get("status"));
            if (index >= 0 && index < 30) {
                trendTotal[index]++;
                if (success) trendSuccess[index]++; else trendFailed[index]++;
            }
            if (created >= todayStart) {
                todayTotal++;
                if (success) todaySuccess++; else todayFailed++;
                todayUserSet.add(String.valueOf(row.get("user_id")));
                if (!success && row.get("error_code") != null) {
                    errorCounts.merge(String.valueOf(row.get("error_code")), 1L, Long::sum);
                }
            }
            if (success) {
                providerCounts.merge(String.valueOf(row.getOrDefault("provider_name", "未知")), 1L, Long::sum);
                modelCounts.merge(String.valueOf(row.getOrDefault("model", "未知")), 1L, Long::sum);
            }
        }
        todayUsers = todayUserSet.size();

        // 今日按用户已用 / 上限（仅后台可见）
        List<Map<String, Object>> daily = jdbc.queryForList(
                "SELECT q.user_id, q.used, q.reserved, u.phone FROM ai_daily_quota q LEFT JOIN users u ON u.id=q.user_id WHERE q.`day`=? ORDER BY q.used DESC, q.user_id",
                todayKey);
        List<Map<String, Object>> users = new ArrayList<>();
        long freeReached = 0;
        long vipRequests = 0;
        for (Map<String, Object> row : daily) {
            String userId = String.valueOf(row.get("user_id"));
            int used = intOf(row.get("used"), 0);
            boolean activeVip = vip.isActive(vip.refreshMembershipAt(userId, now));
            int limit = vip.dailyLimit(userId);
            if (!activeVip && used >= freeLimit) freeReached++;
            if (activeVip) vipRequests += used;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("userId", userId);
            item.put("phone", VipService.maskPhone(row.get("phone") == null ? null : String.valueOf(row.get("phone"))));
            item.put("used", used);
            item.put("reserved", intOf(row.get("reserved"), 0));
            item.put("limit", limit);
            item.put("vip", activeVip);
            item.put("updated", row.get("updated"));
            users.add(item);
        }
        long todayVip = 0;
        for (Map<String, Object> log : logs) {
            if (longOf(log.get("created")) >= todayStart && "success".equals(log.get("status"))) {
                String uid = String.valueOf(log.get("user_id"));
                if (todayUserSet.contains(uid) && vip.isActive(vip.refreshMembershipAt(uid, now))) todayVip++;
            }
        }

        List<Map<String, Object>> recent = new ArrayList<>();
        for (Map<String, Object> row : logs.stream().limit(100).toList()) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", row.get("id"));
            item.put("requestId", row.get("request_id"));
            item.put("userId", row.get("user_id"));
            String userId = String.valueOf(row.get("user_id"));
            List<Map<String, Object>> phoneRow = jdbc.queryForList("SELECT phone FROM users WHERE id=?", userId);
            item.put("phone", phoneRow.isEmpty() ? "" : VipService.maskPhone(String.valueOf(phoneRow.get(0).get("phone"))));
            item.put("providerCode", row.get("provider_code"));
            item.put("providerName", row.get("provider_name"));
            item.put("model", row.get("model"));
            item.put("source", row.get("source"));
            item.put("status", row.get("status"));
            item.put("errorCode", row.get("error_code"));
            item.put("durationMs", row.get("duration_ms"));
            item.put("created", row.get("created"));
            recent.add(item);
        }

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("todayRequests", todayTotal);
        summary.put("todaySuccess", todaySuccess);
        summary.put("todayFailed", todayFailed);
        summary.put("todayUsers", todayUsers);
        summary.put("todayFreeLimitReached", freeReached);
        summary.put("todayVipRequests", todayVip);
        summary.put("todayVipShare", todaySuccess == 0 ? 0.0 : Math.round(todayVip * 1000.0 / todaySuccess) / 10.0);
        summary.put("freeDailyLimit", freeLimit);
        summary.put("vipDailyLimit", vipLimit);
        summary.put("quotaWarnThreshold", threshold);
        summary.put("quotaEnabled", properties.isAiQuotaEnabled());

        Map<String, Object> trend = new LinkedHashMap<>();
        trend.put("days", labels);
        trend.put("total", trendTotal);
        trend.put("success", trendSuccess);
        trend.put("failed", trendFailed);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("summary", summary);
        result.put("trend", trend);
        result.put("providers", ranked(providerCounts, 8));
        result.put("models", ranked(modelCounts, 8));
        result.put("errors", ranked(errorCounts, 8));
        result.put("users", users);
        result.put("logs", recent);
        return result;
    }

    private static List<Map<String, Object>> ranked(Map<String, Long> source, int limit) {
        List<Map<String, Object>> list = new ArrayList<>();
        source.entrySet().stream().sorted(Map.Entry.<String, Long>comparingByValue().reversed()).limit(limit)
                .forEach(entry -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("name", entry.getKey());
                    item.put("count", entry.getValue());
                    list.add(item);
                });
        return list;
    }

    // ---------- 工具 ----------

    private static List<String> modelsFrom(Object raw) {
        List<String> list = new ArrayList<>();
        if (raw instanceof List<?> items) {
            for (Object item : items) {
                if (item instanceof String s && !s.isBlank()) list.add(s.trim());
            }
        } else if (raw instanceof String text) {
            for (String part : text.split("[\\n,，]+")) {
                if (!part.isBlank()) list.add(part.trim());
            }
        }
        return list.stream().distinct().toList();
    }

    private static int intValue(Object value, String error) {
        if (value instanceof Number n && n.doubleValue() == Math.rint(n.doubleValue())) return n.intValue();
        if (value instanceof String s && s.matches("\\d+")) return Integer.parseInt(s);
        throw new AiError(400, "AI_SETTINGS_INVALID", error, null);
    }

    private static int intOf(Object value, int fallback) {
        return value instanceof Number n ? n.intValue() : fallback;
    }

    private static long longOf(Object value) {
        return value instanceof Number n ? n.longValue() : 0L;
    }

    private static String text(Map<String, Object> map, String key) {
        Object value = map.get(key);
        return value == null ? "" : String.valueOf(value);
    }

    private static String stringOr(Object value, String fallback) {
        return value instanceof String s ? s : (fallback == null ? "" : fallback);
    }
}
