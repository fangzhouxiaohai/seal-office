package com.sealoffice.cloud.vip;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sealoffice.cloud.admin.AdminAudit;
import com.sealoffice.cloud.common.ApiException;
import com.sealoffice.cloud.config.SealProperties;
import com.sealoffice.cloud.security.ClockHolder;
import com.sealoffice.cloud.security.SessionContext.AdminPrincipal;
import com.sealoffice.cloud.space.UsageService;
import com.sealoffice.cloud.store.AuditRecorder;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * VIP 套餐、会员、订单与生效额度。空间统一按 1024 进制，基础配额固定沿用 SealProperties.quota。
 * 到期时刻即时回落：AI 额度与云空间都不等次日或定时任务，读取会员时即时判定并落库。
 */
@Service
public class VipService {

    public static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");
    public static final long GRACE_MS = 15L * 86400000L;
    public static final long GB = 1073741824L;
    public static final long MB = 1048576L;

    private final JdbcTemplate jdbc;
    private final ClockHolder clock;
    private final SealProperties properties;
    private final UsageService usage;
    private final AuditRecorder audit;
    private final ObjectMapper om;

    public VipService(JdbcTemplate jdbc, ClockHolder clock, SealProperties properties, UsageService usage,
                      AuditRecorder audit, ObjectMapper om) {
        this.jdbc = jdbc;
        this.clock = clock;
        this.properties = properties;
        this.usage = usage;
        this.audit = audit;
        this.om = om;
    }

    public long baseQuota() {
        return properties.getQuota();
    }

    // ---------- AI 设置读取（倍率换算） ----------

    public Map<String, Object> settingsRow() {
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT * FROM ai_settings WHERE id=1");
        if (rows.isEmpty()) {
            Map<String, Object> def = new LinkedHashMap<>();
            def.put("thinking_enabled", 1);
            def.put("thinking_level", "medium");
            def.put("free_daily_limit", 30);
            def.put("vip_daily_limit", 500);
            def.put("quota_warn_threshold", 20);
            def.put("benefit_multiplier_mode", "auto");
            def.put("benefit_multiplier_text", "");
            def.put("updated", 0L);
            return def;
        }
        return rows.get(0);
    }

    public static int intOf(Object value, int fallback) {
        return value instanceof Number n ? n.intValue() : fallback;
    }

    public static long longOf(Object value, long fallback) {
        return value instanceof Number n ? n.longValue() : fallback;
    }

    /** 自动换算倍数文案：VIP ÷ 免费，四舍五入保留一位小数 */
    public String multiplierText(int vipLimit, int freeLimit) {
        double ratio = freeLimit <= 0 ? 0 : Math.round((vipLimit * 10.0 / freeLimit)) / 10.0;
        return "约为免费的 " + String.format(Locale.ROOT, "%.1f", ratio) + " 倍";
    }

    /** 单个套餐的 AI 权益文案：套餐自定义优先，否则按倍数自动生成或使用全局自定义文案 */
    private String benefitTextFor(int planLimit) {
        Map<String, Object> s = settingsRow();
        int free = intOf(s.get("free_daily_limit"), 30);
        int vip = intOf(s.get("vip_daily_limit"), 500);
        int limit = planLimit > 0 ? planLimit : vip;
        String mode = String.valueOf(s.get("benefit_multiplier_mode"));
        if ("custom".equals(mode)) {
            String custom = String.valueOf(s.getOrDefault("benefit_multiplier_text", ""));
            if (!custom.isBlank()) return custom;
        }
        return "每日海豹 AI 使用量" + multiplierText(limit, free);
    }

    public String globalBenefitText() {
        Map<String, Object> s = settingsRow();
        String mode = String.valueOf(s.get("benefit_multiplier_mode"));
        if ("custom".equals(mode)) {
            String custom = String.valueOf(s.getOrDefault("benefit_multiplier_text", ""));
            if (!custom.isBlank()) return custom;
        }
        return benefitTextFor(intOf(s.get("vip_daily_limit"), 500));
    }

    // ---------- 套餐 ----------

    public Map<String, Object> planView(Map<String, Object> row) {
        Map<String, Object> view = new LinkedHashMap<>();
        int daily = intOf(row.get("daily_ai_limit"), 500);
        String ownText = String.valueOf(row.getOrDefault("benefit_ai_text", ""));
        view.put("id", row.get("id"));
        view.put("code", row.get("code"));
        view.put("name", row.get("name"));
        view.put("priceCents", intOf(row.get("price_cents"), 0));
        view.put("durationMonths", intOf(row.get("duration_months"), 1));
        view.put("storageBytes", longOf(row.get("storage_bytes"), GB));
        view.put("dailyAiLimit", daily);
        view.put("benefitAiText", ownText == null || ownText.isBlank() ? benefitTextFor(daily) : ownText);
        view.put("badgeName", row.get("badge_name"));
        view.put("badgeStyle", row.get("badge_style"));
        view.put("enabled", intOf(row.get("enabled"), 0) == 1);
        view.put("sort", intOf(row.get("sort"), 0));
        view.put("created", longOf(row.get("created"), 0));
        view.put("updated", longOf(row.get("updated"), 0));
        return view;
    }

    public List<Map<String, Object>> allPlans() {
        return jdbc.queryForList("SELECT * FROM vip_plans ORDER BY sort, created, id").stream()
                .map(this::planView).toList();
    }

    public List<Map<String, Object>> publicPlans() {
        return allPlans().stream().filter(p -> Boolean.TRUE.equals(p.get("enabled"))).toList();
    }

    private Map<String, Object> rawPlan(String idOrCode) {
        if (idOrCode == null) return null;
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM vip_plans WHERE id=? OR code=?", idOrCode, idOrCode);
        return rows.isEmpty() ? null : rows.get(0);
    }

    @Transactional
    public Map<String, Object> savePlan(AdminPrincipal actor, String id, Map<String, Object> input) {
        if (input == null) input = Map.of();
        Map<String, Object> old = id == null ? null : rawPlan(id);
        if (id != null && old == null) throw ApiException.of(404, "VIP 套餐不存在");
        String code = old != null ? String.valueOf(old.get("code"))
                : String.valueOf(input.getOrDefault("code", "plan-" + UUID.randomUUID().toString().substring(0, 8)));
        if (!code.matches("^[a-z0-9_-]{2,32}$")) throw ApiException.of(400, "套餐编码须为 2-32 位小写字母、数字、横线或下划线");
        String name = text(input.get("name"), old == null ? null : (String) old.get("name"), "套餐名称不能为空且不能超过 60 字", 60);
        int price = number(input.get("priceCents"), old == null ? -1 : intOf(old.get("price_cents"), -1));
        if (price < 0) throw ApiException.of(400, "套餐价格不能为负数");
        int months = number(input.get("durationMonths"), old == null ? 1 : intOf(old.get("duration_months"), 1));
        if (months < 1 || months > 120) throw ApiException.of(400, "套餐周期须为 1-120 个自然月");
        long storage = numberLong(input.get("storageBytes"), old == null ? GB : longOf(old.get("storage_bytes"), GB));
        if (storage < baseQuota()) throw ApiException.of(400, "VIP 云空间不得低于基础配额 300 MB");
        int daily = number(input.get("dailyAiLimit"), old == null ? 500 : intOf(old.get("daily_ai_limit"), 500));
        Map<String, Object> settings = settingsRow();
        int free = intOf(settings.get("free_daily_limit"), 30);
        if (daily < free) throw ApiException.of(400, "VIP 每日次数不得低于免费次数");
        String benefit = stringOr(input.get("benefitAiText"), old == null ? "" : String.valueOf(old.get("benefit_ai_text")));
        if (benefit.length() > 40) throw ApiException.of(400, "权益文案不能超过 40 字");
        if (!benefit.isBlank() && benefit.matches(".*\\d+\\s*次.*")) {
            throw ApiException.of(400, "客户端权益文案不能包含具体次数");
        }
        String badgeName = text(input.get("badgeName"), old == null ? "VIP 尊贵名牌" : (String) old.get("badge_name"),
                "尊贵名牌名称不能为空且不能超过 60 字", 60);
        String badgeStyle = text(input.get("badgeStyle"), old == null ? "gold" : (String) old.get("badge_style"),
                "名牌样式无效", 32);
        boolean enabled = input.containsKey("enabled") && input.get("enabled") instanceof Boolean b ? b
                : old == null || intOf(old.get("enabled"), 1) == 1;
        int sort = number(input.get("sort"), old == null ? 10 : intOf(old.get("sort"), 10));
        long now = clock.now();
        if (old == null) {
            if (rawPlan(code) != null) throw ApiException.of(409, "套餐编码已存在");
            jdbc.update("INSERT INTO vip_plans(id,code,name,price_cents,duration_months,storage_bytes,daily_ai_limit,benefit_ai_text,badge_name,badge_style,enabled,sort,created,updated) "
                            + "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    UUID.randomUUID().toString(), code, name, price, months, storage, daily, benefit, badgeName, badgeStyle,
                    enabled ? 1 : 0, sort, now, now);
        } else {
            List<Map<String, Object>> dup = jdbc.queryForList("SELECT id FROM vip_plans WHERE code=? AND id<>?", code, old.get("id"));
            if (!dup.isEmpty()) throw ApiException.of(409, "套餐编码已存在");
            jdbc.update("UPDATE vip_plans SET code=?,name=?,price_cents=?,duration_months=?,storage_bytes=?,daily_ai_limit=?,benefit_ai_text=?,badge_name=?,badge_style=?,enabled=?,sort=?,updated=? WHERE id=?",
                    code, name, price, months, storage, daily, benefit, badgeName, badgeStyle, enabled ? 1 : 0, sort, now, old.get("id"));
        }
        Map<String, Object> saved = rawPlan(old != null ? String.valueOf(old.get("id")) : code);
        if (old == null) {
            saved = jdbc.queryForList("SELECT * FROM vip_plans WHERE code=?", code).get(0);
        }
        audit.record(AdminAudit.tag(actor), "vip-plan-save", code + ":" + name + ":price=" + price + ":storage=" + storage);
        return planView(saved);
    }

    @Transactional
    public Map<String, Object> togglePlan(AdminPrincipal actor, String id, boolean enabled) {
        Map<String, Object> old = rawPlan(id);
        if (old == null) throw ApiException.of(404, "VIP 套餐不存在");
        jdbc.update("UPDATE vip_plans SET enabled=?, updated=? WHERE id=?", enabled ? 1 : 0, clock.now(), old.get("id"));
        audit.record(AdminAudit.tag(actor), "vip-plan-toggle", old.get("code") + ":" + enabled);
        return planView(jdbc.queryForList("SELECT * FROM vip_plans WHERE id=?", old.get("id")).get(0));
    }

    /** 有会员或历史订单引用的套餐禁止删除，只能停用 */
    @Transactional
    public Map<String, Object> deletePlan(AdminPrincipal actor, String id) {
        Map<String, Object> old = rawPlan(id);
        if (old == null) throw ApiException.of(404, "VIP 套餐不存在");
        String code = String.valueOf(old.get("code"));
        if (hasReference(code)) throw ApiException.of(409, "套餐已有会员或订单引用，只能停用不能删除");
        Long members = jdbc.queryForObject("SELECT COUNT(*) FROM vip_memberships WHERE plan_code=?", Long.class, code);
        Long orders = jdbc.queryForObject("SELECT COUNT(*) FROM vip_orders WHERE plan_code=?", Long.class, code);
        if ((members != null && members > 0) || (orders != null && orders > 0)) {
            throw ApiException.of(409, "套餐已有会员或订单引用，只能停用不能删除");
        }
        jdbc.update("DELETE FROM vip_plans WHERE id=?", old.get("id"));
        audit.record(AdminAudit.tag(actor), "vip-plan-delete", code);
        return Map.of("deleted", true);
    }

    private boolean hasReference(String code) {
        Long members = jdbc.queryForObject("SELECT COUNT(*) FROM vip_memberships WHERE plan_code=?", Long.class, code);
        Long orders = jdbc.queryForObject("SELECT COUNT(*) FROM vip_orders WHERE plan_code=?", Long.class, code);
        return (members != null && members > 0) || (orders != null && orders > 0);
    }

    /** 当前有效会员数、今日到期数、宽限会员数等后台概览指标 */
    public Map<String, Object> adminStats() {
        long now = clock.now();
        refreshAllDue(now);
        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("membersTotal", count("SELECT COUNT(*) FROM vip_memberships WHERE status IN ('active','grace')"));
        stats.put("activeMembers", count("SELECT COUNT(*) FROM vip_memberships WHERE status='active'"));
        stats.put("graceMembers", count("SELECT COUNT(*) FROM vip_memberships WHERE status='grace'"));
        stats.put("paidOrders", count("SELECT COUNT(*) FROM vip_orders WHERE status='paid'"));
        stats.put("pendingOrders", count("SELECT COUNT(*) FROM vip_orders WHERE status='pending'"));
        stats.put("revenueCents", sum("SELECT COALESCE(SUM(amount_cents),0) FROM vip_orders WHERE status='paid'"));
        stats.put("plans", allPlans());
        return stats;
    }

    private long count(String sql) {
        Long value = jdbc.queryForObject(sql, Long.class);
        return value == null ? 0L : value;
    }

    private long sum(String sql) {
        Long value = jdbc.queryForObject(sql, Long.class);
        return value == null ? 0L : value;
    }

    // ---------- 会员状态与生效额度 ----------

    public Map<String, Object> refreshMembership(String userId) {
        return refreshMembershipAt(userId, clock.now());
    }

    public Map<String, Object> refreshMembershipAt(String userId, long now) {
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT * FROM vip_memberships WHERE user_id=?", userId);
        if (rows.isEmpty()) return null;
        Map<String, Object> row = new LinkedHashMap<>();
        for (Map.Entry<String, Object> entry : rows.get(0).entrySet()) {
            row.put(entry.getKey().toLowerCase(Locale.ROOT), entry.getValue());
        }
        String status = String.valueOf(row.get("status"));
        long expires = longOf(row.get("expires_at"), 0);
        long base = baseQuota();
        if ("active".equals(status) && expires <= now) {
            long used = usage.usage(userId);
            if (used > base) {
                long graceUntil = expires + GRACE_MS;
                jdbc.update("UPDATE vip_memberships SET status='grace', grace_until=?, updated=? WHERE user_id=? AND status='active'",
                        graceUntil, now, userId);
                row.put("status", "grace");
                row.put("grace_until", graceUntil);
            } else {
                jdbc.update("UPDATE vip_memberships SET status='expired', grace_until=NULL, updated=? WHERE user_id=? AND status='active'",
                        now, userId);
                row.put("status", "expired");
                row.put("grace_until", null);
            }
            status = String.valueOf(row.get("status"));
        } else if ("grace".equals(status) && usage.usage(userId) <= base) {
            jdbc.update("UPDATE vip_memberships SET status='expired', updated=? WHERE user_id=? AND status='grace'", now, userId);
            row.put("status", "expired");
            status = "expired";
        }
        row.put("status", status);
        return row;
    }

    public List<Map<String, Object>> refreshAllDue(long now) {
        List<String> ids = jdbc.queryForList(
                "SELECT user_id FROM vip_memberships WHERE status IN ('active','grace')", String.class);
        List<Map<String, Object>> changed = new ArrayList<>();
        for (String id : ids) {
            Map<String, Object> row = refreshMembershipAt(id, now);
            if (row != null) changed.add(row);
        }
        return changed;
    }

    public boolean isActive(Map<String, Object> membership) {
        return membership != null && "active".equals(membership.get("status"));
    }

    public long effectiveQuota(String userId) {
        return effectiveQuotaAt(userId, clock.now());
    }

    public long effectiveQuotaAt(String userId, long now) {
        Map<String, Object> m = refreshMembershipAt(userId, now);
        if (properties.isVipStorageEnabled() && isActive(m)) {
            return Math.max(baseQuota(), longOf(m.get("storage_bytes"), baseQuota()));
        }
        return baseQuota();
    }

    /** 有效会员每日 AI 次数：会员权益快照优先，否则用全局 VIP 默认 */
    public int dailyLimit(String userId) {
        Map<String, Object> m = refreshMembership(userId);
        if (isActive(m)) {
            int snap = intOf(m.get("daily_ai_limit"), 0);
            if (snap > 0) return snap;
            return intOf(settingsRow().get("vip_daily_limit"), 500);
        }
        return intOf(settingsRow().get("free_daily_limit"), 30);
    }

    /** 宽限期且超出基础额度：只读保护，禁止增加占用的写入 */
    public boolean readOnlyOverQuota(String userId) {
        Map<String, Object> m = refreshMembership(userId);
        return m != null && "grace".equals(m.get("status")) && usage.usage(userId) > baseQuota();
    }

    public void requireWritable(String userId, long added) {
        if (added > 0 && readOnlyOverQuota(userId)) {
            throw ApiException.of(413, "云空间已超出基础额度，请续费 VIP 或清理文件");
        }
    }

    /** 客户端空间与会员可见状态（空间明确显示已用/总额；不含任何 AI 次数） */
    public Map<String, Object> publicStatus(String userId) {
        long now = clock.now();
        Map<String, Object> m = refreshMembershipAt(userId, now);
        long used = usage.usage(userId);
        long quota = isActive(m) ? Math.max(baseQuota(), longOf(m.get("storage_bytes"), baseQuota())) : baseQuota();
        Map<String, Object> view = new LinkedHashMap<>();
        boolean active = isActive(m);
        view.put("active", active);
        view.put("status", m == null ? "free" : String.valueOf(m.get("status")).equals("cancelled") ? "free" : m.get("status"));
        view.put("used", used);
        view.put("quota", quota);
        view.put("overBytes", Math.max(0, used - baseQuota()));
        if (m != null) {
            view.put("planCode", m.get("plan_code"));
            view.put("planName", m.get("plan_name"));
            view.put("expiresAt", m.get("expires_at"));
            view.put("badgeName", active ? m.get("badge_name") : null);
            view.put("badgeStyle", active ? m.get("badge_style") : null);
            if ("grace".equals(m.get("status"))) {
                long graceUntil = longOf(m.get("grace_until"), 0);
                view.put("graceUntil", graceUntil);
                long left = Math.max(0, (graceUntil - now + 86399999L) / 86400000L);
                view.put("graceDaysLeft", left);
            }
        }
        return view;
    }

    // ---------- 自然月计算 ----------

    /** 自然月对齐：保留原时刻，月底溢出按 Java 月份规则收敛到当月最后一天 */
    public static long addNaturalMonths(long fromMillis, int months) {
        ZonedDateTime start = Instant.ofEpochMilli(fromMillis).atZone(ZONE);
        return start.plusMonths(months).toInstant().toEpochMilli();
    }

    // ---------- 订单与生效 ----------

    public Map<String, Object> snapshot(AdminPrincipal actor, Map<String, Object> plan, String reason) {
        Map<String, Object> snap = new LinkedHashMap<>();
        snap.put("planCode", plan.get("code"));
        snap.put("planName", plan.get("name"));
        snap.put("durationMonths", intOf(plan.get("duration_months"), 1));
        snap.put("storageBytes", longOf(plan.get("storage_bytes"), GB));
        snap.put("dailyAiLimit", intOf(plan.get("daily_ai_limit"), 500));
        snap.put("badgeName", plan.get("badge_name"));
        snap.put("badgeStyle", plan.get("badge_style"));
        snap.put("benefitAiText", planView(plan).get("benefitAiText"));
        if (reason != null) snap.put("reason", reason);
        return snap;
    }

    @Transactional
    public Map<String, Object> createOrder(String userId, Map<String, Object> plan, String channel, String operator, String reason) {
        long now = clock.now();
        String id = UUID.randomUUID().toString();
        String snapJson;
        try {
            snapJson = om.writeValueAsString(snapshot(null, plan, reason));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
        jdbc.update("INSERT INTO vip_orders(id,user_id,plan_code,plan_name,amount_cents,status,channel,created,benefits_json,operator,reason) "
                        + "VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                id, userId, plan.get("code"), plan.get("name"), intOf(plan.get("price_cents"), 0),
                "pending", channel, now, snapJson, operator, reason);
        audit.record(userId, "vip-order-create", id + ":" + channel + ":" + plan.get("code"));
        return jdbc.queryForList("SELECT * FROM vip_orders WHERE id=?", id).get(0);
    }

    /** 订单支付成功：幂等；同一订单只延长一次，续费从 max(now, expires_at) 起算 */
    @Transactional
    public boolean activateOrder(String orderId, String channelTradeNo) {
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT * FROM vip_orders WHERE id=?", orderId);
        if (rows.isEmpty()) return false;
        Map<String, Object> order = rows.get(0);
        long now = clock.now();
        int updated = jdbc.update("UPDATE vip_orders SET status='paid', paid_at=?, channel_trade_no=? WHERE id=? AND status='pending'",
                now, channelTradeNo, orderId);
        if (updated == 0) return false;
        Map<String, Object> snap;
        try {
            snap = order.get("benefits_json") == null ? Map.of()
                    : om.readValue(String.valueOf(order.get("benefits_json")), Map.class);
        } catch (Exception e) {
            snap = Map.of();
        }
        Map<String, Object> plan = rawPlan(String.valueOf(order.get("plan_code")));
        int months = intOf(snap.get("durationMonths"), plan == null ? 1 : intOf(plan.get("duration_months"), 1));
        long storage = longOf(snap.get("storageBytes"), plan == null ? GB : longOf(plan.get("storage_bytes"), GB));
        int daily = intOf(snap.get("dailyAiLimit"), plan == null ? 500 : intOf(plan.get("daily_ai_limit"), 500));
        String planName = String.valueOf(snap.getOrDefault("planName", order.get("plan_name")));
        String badgeName = String.valueOf(snap.getOrDefault("badgeName", "VIP 尊贵名牌"));
        String badgeStyle = String.valueOf(snap.getOrDefault("badgeStyle", "gold"));
        activate(userIdOf(order), String.valueOf(order.get("plan_code")), planName, months, storage, daily,
                badgeName, badgeStyle, String.valueOf(order.get("channel")).equals("manual") ? "admin_grant" : "order", now);
        return true;
    }

    private static String userIdOf(Map<String, Object> order) {
        return String.valueOf(order.get("user_id"));
    }

    private void activate(String userId, String planCode, String planName, int months, long storage, int daily,
                          String badgeName, String badgeStyle, String source, long now) {
        List<Map<String, Object>> existing = jdbc.queryForList("SELECT * FROM vip_memberships WHERE user_id=?", userId);
        long start = now;
        long startedAt = now;
        if (!existing.isEmpty()) {
            Map<String, Object> old = existing.get(0);
            String status = String.valueOf(old.get("status"));
            long oldExpires = longOf(old.get("expires_at"), 0);
            if (("active".equals(status) || "grace".equals(status)) && oldExpires > now) {
                start = oldExpires;
                startedAt = longOf(old.get("started_at"), now);
            }
        }
        long expires = addNaturalMonths(start, months);
        if (existing.isEmpty()) {
            jdbc.update("INSERT INTO vip_memberships(user_id,plan_code,plan_name,started_at,expires_at,status,grace_until,storage_bytes,daily_ai_limit,badge_name,badge_style,source,updated) "
                            + "VALUES(?,?,?,?,?,'active',NULL,?,?,?,?,?,?)",
                    userId, planCode, planName, startedAt, expires, storage, daily, badgeName, badgeStyle, source, now);
        } else {
            jdbc.update("UPDATE vip_memberships SET plan_code=?,plan_name=?,started_at=?,expires_at=?,status='active',grace_until=NULL,storage_bytes=?,daily_ai_limit=?,badge_name=?,badge_style=?,source=?,updated=? WHERE user_id=?",
                    planCode, planName, startedAt, expires, storage, daily, badgeName, badgeStyle, source, now, userId);
        }
    }

    public Map<String, Object> grant(AdminPrincipal actor, Map<String, Object> input) {
        if (input == null) input = Map.of();
        String reason = input.get("reason") instanceof String r ? r.trim() : "";
        if (reason.isEmpty()) throw ApiException.of(400, "请填写补单或赠送原因");
        Map<String, Object> plan = rawPlan(input.get("planId") instanceof String s ? s : String.valueOf(input.getOrDefault("planCode", "")));
        if (plan == null) throw ApiException.of(404, "VIP 套餐不存在");
        String userId = resolveUser(input.get("userId") instanceof String u ? u : null,
                input.get("phone") instanceof String p ? p : null);
        Map<String, Object> order = createOrder(userId, plan, "manual", AdminAudit.tag(actor), reason);
        activateOrder(String.valueOf(order.get("id")), "manual-" + order.get("id"));
        audit.record(AdminAudit.tag(actor), "vip-grant", userId + ":" + plan.get("code") + ":" + reason);
        return jdbc.queryForList("SELECT * FROM vip_orders WHERE id=?", order.get("id")).get(0);
    }

    public Map<String, Object> cancel(AdminPrincipal actor, String userId, Map<String, Object> input) {
        String reason = input == null || !(input.get("reason") instanceof String r) || r.isBlank() ? "管理员取消" : r.trim();
        Map<String, Object> m = refreshMembership(userId);
        if (m == null) throw ApiException.of(404, "会员不存在");
        long now = clock.now();
        jdbc.update("UPDATE vip_memberships SET status='cancelled', expires_at=?, grace_until=NULL, updated=? WHERE user_id=?",
                Math.min(longOf(m.get("expires_at"), now), now), now, userId);
        audit.record(AdminAudit.tag(actor), "vip-cancel", userId + ":" + reason);
        return publicStatus(userId);
    }

    private String resolveUser(String userId, String phone) {
        List<Map<String, Object>> rows;
        if (userId != null && !userId.isBlank()) rows = jdbc.queryForList("SELECT id FROM users WHERE id=?", userId);
        else if (phone != null && !phone.isBlank()) rows = jdbc.queryForList("SELECT id FROM users WHERE phone=?", phone.trim());
        else rows = List.of();
        if (rows.isEmpty()) throw ApiException.of(404, "用户不存在");
        return String.valueOf(rows.get(0).get("id"));
    }

    // ---------- 后台列表 ----------

    public List<Map<String, Object>> adminMembers(String query) {
        refreshAllDue(clock.now());
        String q = query == null ? "" : query.trim();
        List<Map<String, Object>> result = new ArrayList<>();
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT m.*, u.phone FROM vip_memberships m LEFT JOIN users u ON u.id=m.user_id ORDER BY m.updated DESC");
        for (Map<String, Object> row : rows) {
            String phone = String.valueOf(row.get("phone"));
            String userId = String.valueOf(row.get("user_id"));
            if (!q.isEmpty() && !phone.contains(q) && !userId.contains(q)) continue;
            long used = usage.usage(userId);
            long base = baseQuota();
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("userId", userId);
            item.put("phone", maskPhone(phone));
            item.put("planCode", row.get("plan_code"));
            item.put("planName", row.get("plan_name"));
            item.put("status", row.get("status"));
            item.put("startedAt", row.get("started_at"));
            item.put("expiresAt", row.get("expires_at"));
            item.put("graceUntil", row.get("grace_until"));
            item.put("storageBytes", row.get("storage_bytes"));
            item.put("dailyAiLimit", row.get("daily_ai_limit"));
            item.put("badgeName", row.get("badge_name"));
            item.put("badgeStyle", row.get("badge_style"));
            item.put("source", row.get("source"));
            item.put("used", used);
            item.put("quota", "active".equals(row.get("status")) ? Math.max(base, longOf(row.get("storage_bytes"), base)) : base);
            item.put("overBytes", Math.max(0, used - base));
            result.add(item);
        }
        return result;
    }

    public Map<String, Object> adminOrders(String query, String status, int page, int size) {
        String q = query == null ? "" : query.trim();
        String st = status == null ? "" : status.trim();
        List<Map<String, Object>> all = new ArrayList<>();
        for (Map<String, Object> row : jdbc.queryForList(
                "SELECT o.*, u.phone FROM vip_orders o LEFT JOIN users u ON u.id=o.user_id ORDER BY o.created DESC")) {
            String phone = String.valueOf(row.get("phone"));
            String id = String.valueOf(row.get("id"));
            if (!q.isEmpty() && !phone.contains(q) && !id.contains(q) && !String.valueOf(row.get("plan_name")).contains(q)) continue;
            if (!st.isEmpty() && !st.equals(row.get("status"))) continue;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", id);
            item.put("userId", row.get("user_id"));
            item.put("phone", maskPhone(phone));
            item.put("planCode", row.get("plan_code"));
            item.put("planName", row.get("plan_name"));
            item.put("amountCents", row.get("amount_cents"));
            item.put("status", row.get("status"));
            item.put("channel", row.get("channel"));
            item.put("channelTradeNo", row.get("channel_trade_no"));
            item.put("paidAt", row.get("paid_at"));
            item.put("created", row.get("created"));
            item.put("operator", row.get("operator"));
            item.put("reason", row.get("reason"));
            all.add(item);
        }
        int p = Math.max(1, page);
        int s = Math.max(1, Math.min(100, size));
        int from = Math.min(all.size(), (p - 1) * s);
        int to = Math.min(all.size(), from + s);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("items", all.subList(from, to));
        result.put("total", all.size());
        result.put("page", p);
        result.put("size", s);
        return result;
    }

    public List<Map<String, Object>> purgeRecords(String userId) {
        return jdbc.queryForList("SELECT * FROM vip_purge_records WHERE user_id=? ORDER BY started_at DESC LIMIT 50", userId);
    }

    public Map<String, Object> orderById(String id) {
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT * FROM vip_orders WHERE id=?", id);
        return rows.isEmpty() ? null : rows.get(0);
    }

    @Transactional
    public void markOrderStatus(String id, String status, String reason) {
        jdbc.update("UPDATE vip_orders SET status=?, reason=CONCAT(COALESCE(reason,''), ?) WHERE id=?",
                status, reason == null ? "" : (" | " + reason), id);
    }

    public static String maskPhone(String phone) {
        if (phone == null || phone.equals("null")) return "";
        return phone.replaceAll("^(\\d{3})\\d{4}(\\d{4})$", "$1****$2");
    }

    private static String text(Object value, String fallback, String error, int max) {
        String result = value instanceof String s ? s.trim() : (fallback == null ? "" : fallback.trim());
        if (result.isEmpty() || result.length() > max) throw ApiException.of(400, error);
        return result;
    }

    private static String stringOr(Object value, String fallback) {
        return value instanceof String s ? s.trim() : (fallback == null ? "" : fallback.trim());
    }

    private static int number(Object value, int fallback) {
        if (value == null) return fallback;
        if (value instanceof Number n && n.doubleValue() == Math.rint(n.doubleValue())) return n.intValue();
        if (value instanceof String s && s.matches("\\d+")) return Integer.parseInt(s);
        throw ApiException.of(400, "数值参数无效");
    }

    private static long numberLong(Object value, long fallback) {
        if (value == null) return fallback;
        if (value instanceof Number n && n.doubleValue() == Math.rint(n.doubleValue())) return n.longValue();
        if (value instanceof String s && s.matches("\\d+")) return Long.parseLong(s);
        throw ApiException.of(400, "数值参数无效");
    }
}
