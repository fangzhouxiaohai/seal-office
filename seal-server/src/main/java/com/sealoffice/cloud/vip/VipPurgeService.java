package com.sealoffice.cloud.vip;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sealoffice.cloud.config.SealProperties;
import com.sealoffice.cloud.security.ClockHolder;
import com.sealoffice.cloud.space.ObjectStorageService;
import com.sealoffice.cloud.space.UsageService;
import com.sealoffice.cloud.store.AuditRecorder;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.locks.ReentrantLock;

/**
 * VIP 到期宽限与 15 天受控清理。
 * 宽限期只读由 VipService 拦截；宽限期满仍未续费时按
 * 回收站 → 历史版本 → 实时协作 → 最久未修改文件 的顺序释放空间，只删到 ≤ 基础配额即停止。
 * 续费（状态回到 active）在任何一批删除前都会被复核并中止清理。
 */
@Slf4j
@Service
public class VipPurgeService {

    private static final int LOCK_STRIPES = 32;

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final ClockHolder clock;
    private final SealProperties properties;
    private final VipService vip;
    private final UsageService usage;
    private final ObjectStorageService storage;
    private final AuditRecorder audit;
    private final ObjectMapper om;
    private final ReentrantLock[] locks;

    public VipPurgeService(JdbcTemplate jdbc, TransactionTemplate tx, ClockHolder clock, SealProperties properties,
                           VipService vip, UsageService usage, ObjectStorageService storage, AuditRecorder audit,
                           ObjectMapper om) {
        this.jdbc = jdbc;
        this.tx = tx;
        this.clock = clock;
        this.properties = properties;
        this.vip = vip;
        this.usage = usage;
        this.storage = storage;
        this.audit = audit;
        this.om = om;
        this.locks = new ReentrantLock[LOCK_STRIPES];
        for (int i = 0; i < LOCK_STRIPES; i++) locks[i] = new ReentrantLock();
    }

    /** 定时入口：刷新到期状态，再对宽限期已满的会员逐个执行清理。 */
    public void runDuePurges(long now) {
        if (!properties.isVipPurgeEnabled()) return;
        vip.refreshAllDue(now);
        List<String> ids = jdbc.queryForList(
                "SELECT user_id FROM vip_memberships WHERE status='grace' AND grace_until IS NOT NULL AND grace_until <= ?",
                String.class, now);
        for (String userId : ids) {
            try {
                purgeIfDue(userId, now);
            } catch (Exception error) {
                log.error("VIP 到期清理失败：{}", userId, error);
            }
        }
    }

    /** 单个用户：仅在宽限期已满且仍为 grace 时执行。 */
    public Map<String, Object> purgeIfDue(String userId, long now) {
        if (!properties.isVipPurgeEnabled()) return null;
        Map<String, Object> m = vip.refreshMembershipAt(userId, now);
        if (m == null || !"grace".equals(m.get("status"))) return null;
        long graceUntil = m.get("grace_until") instanceof Number n ? n.longValue() : 0L;
        if (graceUntil <= 0 || graceUntil > now) return null;
        return purgeWithLock(userId, now);
    }

    private ReentrantLock lock(String userId) {
        return locks[Math.floorMod(userId.hashCode(), LOCK_STRIPES)];
    }

    private Map<String, Object> purgeWithLock(String userId, long now) {
        ReentrantLock lock = lock(userId);
        lock.lock();
        try {
            // 加锁后再复核，避免并发清理与续费交叉
            Map<String, Object> m = vip.refreshMembershipAt(userId, now);
            if (m == null || !"grace".equals(m.get("status"))) return null;
            long graceUntil = m.get("grace_until") instanceof Number n ? n.longValue() : 0L;
            if (graceUntil > now) return null;

            long base = vip.baseQuota();
            long before = usage.usage(userId);
            String recordId = UUID.randomUUID().toString();
            long startedAt = clock.now();
            List<Map<String, Object>> deleted = new ArrayList<>();
            List<Path> blobs = new ArrayList<>();
            List<Path> incoming = new ArrayList<>();
            String result = "completed";
            if (before > base) {
                // 1. 回收站节点（含其后代，trashTree 已标记 deleted=1）
                for (Map<String, Object> node : jdbc.queryForList(
                        "SELECT id, kind, meta, updated FROM nodes WHERE user_id=? AND deleted=1 ORDER BY updated, id",
                        userId)) {
                    if (!stillGrace(userId, now, base)) {
                        result = abortResult(userId, base);
                        break;
                    }
                    long bytes = removeNode(userId, node, deleted, blobs, incoming, "trash");
                    if (bytes >= 0) {
                        // 复核释放后是否已达标
                        if (usage.usage(userId) <= base) break;
                    }
                }
            }
            // 2. 历史版本：保留每个节点最新版本，删除旧版本占用
            if ("completed".equals(result) && usage.usage(userId) > base) {
                for (Map<String, Object> row : jdbc.queryForList(
                        "SELECT v.id, v.node_id, v.`version`, v.`blob`, v.bytes FROM versions v "
                                + "JOIN nodes n ON n.id = v.node_id WHERE n.user_id = ? AND v.`version` < n.`version` "
                                + "ORDER BY v.created, v.id", userId)) {
                    if (!stillGrace(userId, now, base)) {
                        result = abortResult(userId, base);
                        break;
                    }
                    tx.executeWithoutResult(status -> jdbc.update("DELETE FROM versions WHERE id=?", row.get("id")));
                    blobs.add(storage.objectsPath(String.valueOf(row.get("blob"))));
                    deleted.add(nodeEntry(String.valueOf(row.get("node_id")), "version", longOf(row.get("bytes"))));
                    if (usage.usage(userId) <= base) break;
                }
            }
            // 3. 实时协作房间与过期更新/回执
            if ("completed".equals(result) && usage.usage(userId) > base) {
                List<String> rooms = jdbc.queryForList("SELECT id FROM realtime_rooms WHERE owner_id=?", String.class, userId);
                for (String room : rooms) {
                    if (!stillGrace(userId, now, base)) {
                        result = abortResult(userId, base);
                        break;
                    }
                    tx.executeWithoutResult(status -> {
                        for (String table : new String[]{"realtime_updates", "realtime_receipts", "realtime_presence"}) {
                            jdbc.update("DELETE FROM " + table + " WHERE room_id=?", room);
                        }
                        jdbc.update("DELETE FROM realtime_rooms WHERE id=?", room);
                    });
                    deleted.add(nodeEntry(room, "realtime", 0));
                    if (usage.usage(userId) <= base) break;
                }
            }
            // 4. 按最近修改时间从早到晚删除文件节点（连同版本、公开对象、分享与标签）
            if ("completed".equals(result) && usage.usage(userId) > base) {
                for (Map<String, Object> node : jdbc.queryForList(
                        "SELECT id, kind, meta, updated FROM nodes WHERE user_id=? ORDER BY updated, id", userId)) {
                    if (!stillGrace(userId, now, base)) {
                        result = abortResult(userId, base);
                        break;
                    }
                    removeNode(userId, node, deleted, blobs, incoming, "file");
                    if (usage.usage(userId) <= base) break;
                }
            }
            long after = usage.usage(userId);
            long freed = Math.max(0, before - after);
            if (after > base && "completed".equals(result)) result = "partial";
            // 记录清理结果并把仍为 grace 的会员置为 expired
            final long finishedAt = clock.now();
            final long beforeVal = before;
            final long afterVal = after;
            final long freedVal = freed;
            String deletedJson;
            try {
                deletedJson = om.writeValueAsString(deleted);
            } catch (Exception e) {
                deletedJson = "[]";
            }
            String finalDeletedJson = deletedJson;
            String finalResult = result;
            tx.executeWithoutResult(status -> {
                jdbc.update("INSERT INTO vip_purge_records(id,user_id,before_bytes,base_bytes,after_bytes,freed_bytes,deleted_nodes,result,started_at,finished_at) "
                                + "VALUES(?,?,?,?,?,?,?,?,?,?)",
                        recordId, userId, beforeVal, base, afterVal, freedVal, finalDeletedJson, finalResult,
                        startedAt, finishedAt);
                jdbc.update("UPDATE vip_memberships SET status='expired', grace_until=NULL, updated=? WHERE user_id=? AND status='grace'",
                        finishedAt, userId);
            });
            for (Path path : blobs) unlinkQuietly(path);
            for (Path path : incoming) unlinkQuietly(path);
            audit.record(userId, "vip-purge", recordId + ":" + finalResult + ":freed=" + freedVal);
            Map<String, Object> reply = new LinkedHashMap<>();
            reply.put("id", recordId);
            reply.put("userId", userId);
            reply.put("beforeBytes", beforeVal);
            reply.put("afterBytes", afterVal);
            reply.put("freedBytes", freedVal);
            reply.put("result", finalResult);
            reply.put("deletedNodes", deleted);
            return reply;
        } finally {
            lock.unlock();
        }
    }

    /** 每批删除前复核：状态仍为 grace 且确实需要继续清理（未达标、未续费） */
    private boolean stillGrace(String userId, long now, long base) {
        Map<String, Object> fresh = vip.refreshMembershipAt(userId, now);
        if (fresh == null || !"grace".equals(fresh.get("status"))) return false;
        return usage.usage(userId) > base;
    }

    private String abortResult(String userId, long base) {
        Map<String, Object> fresh = vip.refreshMembershipAt(userId, clock.now());
        if (fresh != null && "active".equals(fresh.get("status"))) return "aborted-renewed";
        return usage.usage(userId) <= base ? "completed" : "aborted";
    }

    /** 删除单个节点及其版本/公开对象/标签/分享链接，返回移除的节点标识；节点已不存在返回 -1 */
    private long removeNode(String userId, Map<String, Object> node, List<Map<String, Object>> deleted,
                            List<Path> blobs, List<Path> incoming, String stage) {
        String nodeId = String.valueOf(node.get("id"));
        tx.executeWithoutResult(status -> {
            for (String blob : jdbc.queryForList("SELECT `blob` FROM versions WHERE node_id=?", String.class, nodeId)) {
                blobs.add(storage.objectsPath(blob));
            }
            for (String blob : jdbc.queryForList("SELECT `blob` FROM publications WHERE node_id=?", String.class, nodeId)) {
                blobs.add(storage.objectsPath(blob));
            }
            for (String upload : jdbc.queryForList("SELECT id FROM uploads WHERE node_id=?", String.class, nodeId)) {
                incoming.add(storage.incomingPath(upload));
            }
            jdbc.update("DELETE FROM uploads WHERE node_id=?", nodeId);
            jdbc.update("DELETE FROM versions WHERE node_id=?", nodeId);
            jdbc.update("DELETE FROM publications WHERE node_id=?", nodeId);
            jdbc.update("DELETE FROM node_tags WHERE node_id=?", nodeId);
            jdbc.update("UPDATE share_links SET revoked=1 WHERE node_id=?", nodeId);
            jdbc.update("DELETE FROM shares WHERE node_id=?", nodeId);
            jdbc.update("DELETE FROM nodes WHERE id=?", nodeId);
        });
        deleted.add(nodeEntry(nodeId, stage, 0));
        return 0;
    }

    private static Map<String, Object> nodeEntry(String id, String stage, long bytes) {
        Map<String, Object> entry = new LinkedHashMap<>();
        entry.put("id", id);
        entry.put("stage", stage);
        entry.put("bytes", bytes);
        return entry;
    }

    private static void unlinkQuietly(Path path) {
        try {
            Files.deleteIfExists(path);
        } catch (IOException ignored) {
            // 物理文件删除失败留待维护任务回收孤儿对象
        }
    }

    private static long longOf(Object value) {
        return value instanceof Number n ? n.longValue() : 0L;
    }
}
