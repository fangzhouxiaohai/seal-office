package com.sealoffice.cloud.space;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** Adds current-content pointers on upgrades without deleting legacy data. */
@Component
public class CloudContentMigration implements ApplicationRunner {
    private final JdbcTemplate jdbc;
    public CloudContentMigration(JdbcTemplate jdbc) { this.jdbc = jdbc; }
    @Override public void run(ApplicationArguments args) {
        add("nodes", "current_blob VARCHAR(36), current_bytes BIGINT NOT NULL DEFAULT 0, content_created BIGINT, revision BIGINT NOT NULL DEFAULT 0");
        add("team_nodes", "current_blob VARCHAR(36), current_bytes BIGINT NOT NULL DEFAULT 0, content_created BIGINT, revision BIGINT NOT NULL DEFAULT 0");
        try {
            jdbc.update("UPDATE nodes n JOIN (SELECT v.node_id, v.`blob`, v.bytes, v.created, v.`version` FROM versions v JOIN (SELECT node_id, MAX(`version`) version FROM versions GROUP BY node_id) x ON x.node_id=v.node_id AND x.version=v.`version`) v ON v.node_id=n.id SET n.current_blob=v.`blob`, n.current_bytes=v.bytes, n.content_created=v.created, n.revision=GREATEST(n.revision,v.`version`)");
        } catch (Exception ignored) { /* H2 test fixtures may not have legacy rows. */ }
    }
    private void add(String table, String columns) {
        for (String column : columns.split(", ")) {
            String name = column.substring(0, column.indexOf(' '));
            try { jdbc.execute("ALTER TABLE " + table + " ADD COLUMN " + column); } catch (Exception ignored) { }
        }
    }
}
