package com.sealoffice.cloud.space;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * 云文件版本保留策略：每个文件只保留当前版本，历史版本在写入新版本时立即删除。
 * 个人云文件与团队文件分别写 versions / team_versions；版本行删除与写入同事务，
 * 对象文件由调用方在事务提交后清理，清理失败不阻断保存，孤儿对象由维护任务回收。
 */
@Service
public class VersionRetentionService {

    /** 每个文件保留的版本数量：只保留当前版本 */
    public static final int KEEP_VERSIONS = 1;

    private final JdbcTemplate jdbc;

    public VersionRetentionService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * 裁剪个人云文件版本：保留当前版本，删除其余版本行。
     * 必须在调用方事务内执行；返回需要在事务提交后删除的对象标识。
     */
    public List<String> trim(String nodeId, long currentVersion) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id, `blob`, `version` FROM versions WHERE node_id = ? ORDER BY `version` DESC", nodeId);
        return removeOlder(rows, currentVersion, "versions");
    }

    /**
     * 裁剪团队文件版本：保留当前版本，删除其余版本行。
     * 必须在调用方事务内执行；返回需要在事务提交后删除的对象标识。
     */
    public List<String> trimTeam(String teamId, String nodeId, long currentVersion) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id, `blob`, `version` FROM team_versions WHERE team_id = ? AND node_id = ? "
                        + "ORDER BY `version` DESC", teamId, nodeId);
        return removeOlder(rows, currentVersion, "team_versions");
    }

    /** 按版本倒序保留最新 KEEP_VERSIONS 个与当前版本，其余行删除并返回对象标识 */
    private List<String> removeOlder(List<Map<String, Object>> rows, long currentVersion, String table) {
        List<String> removedBlobs = new ArrayList<>();
        int kept = 0;
        for (Map<String, Object> row : rows) {
            long version = ((Number) row.get("version")).longValue();
            if (version == currentVersion || kept < KEEP_VERSIONS) {
                kept++;
                continue;
            }
            jdbc.update("DELETE FROM " + table + " WHERE id = ?", row.get("id"));
            removedBlobs.add((String) row.get("blob"));
        }
        return removedBlobs;
    }
}
