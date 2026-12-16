package com.sealoffice.cloud.release;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** 为已有数据库补充版本下载计数字段，不修改存量业务数据。 */
@Component
public class ReleaseDownloadMigration implements ApplicationRunner {
    private final JdbcTemplate jdbc;

    public ReleaseDownloadMigration(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void run(ApplicationArguments args) {
        try {
            jdbc.execute("ALTER TABLE releases ADD COLUMN download_count BIGINT NOT NULL DEFAULT 0");
        } catch (Exception ignored) {
            // 新库与已迁移数据库已包含该列
        }
    }
}
