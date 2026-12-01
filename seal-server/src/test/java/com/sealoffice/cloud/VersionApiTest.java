package com.sealoffice.cloud;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MvcResult;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * /v1/versions/{id} 下载与删除：对应 Node index.cjs 版本段与 cloud.test.cjs 的版本删除约束用例。
 */
class VersionApiTest extends CloudApiTestSupport {

    private String enabled(String phone) throws Exception {
        String token = login(phone);
        post("/v1/space/enable", Map.of("consent", true, "agreementVersion", "2026-11-21"), token);
        return token;
    }

    private String createFile(String token) throws Exception {
        String id = UUID.randomUUID().toString();
        MvcResult result = post("/v1/nodes", Map.of("id", id, "kind", "file", "meta", "encrypted"), token);
        assertEquals(200, result.getResponse().getStatus());
        return id;
    }

    private void commitVersion(String token, String nodeId, long expected, byte[] data) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("nodeId", nodeId);
        body.put("expected", expected);
        body.put("bytes", (long) data.length);
        MvcResult created = post("/v1/uploads", body, token);
        assertEquals(200, created.getResponse().getStatus());
        String uploadId = json(created).get("id").asText();
        MvcResult written = mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .put("/v1/uploads/" + uploadId)
                        .contentType(org.springframework.http.MediaType.APPLICATION_OCTET_STREAM)
                        .header("Authorization", "Bearer " + token)
                        .header("X-Seal-Offset", "0")
                        .content(data))
                .andReturn();
        assertEquals(200, written.getResponse().getStatus());
        MvcResult committed = post("/v1/uploads/" + uploadId + "/commit", Map.of(), token);
        assertEquals(200, committed.getResponse().getStatus());
    }

    private JsonNode versions(String token, String nodeId) throws Exception {
        return json(get("/v1/nodes/" + nodeId + "/versions", token)).get("items");
    }

    /** 历史版本列表已下线，当前版本行直接从存储层读取用于校验下载与删除接口 */
    private String currentVersionId(String nodeId) {
        return jdbc.queryForObject(
                "SELECT id FROM versions WHERE node_id = ? ORDER BY `version` DESC LIMIT 1", String.class, nodeId);
    }

    private Path objectsDir() {
        return Path.of(System.getProperty("java.io.tmpdir"), "seal-server-test-data", "objects");
    }

    @Test
    void 版本下载与删除约束() throws Exception {
        String token = enabled("13800000600");
        String userId = json(get("/v1/me", token)).get("id").asText();
        String file = createFile(token);
        byte[] first = "第一版加密内容0123456789abcdef".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        byte[] second = "第二版加密内容0123456789abcdefgh".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        commitVersion(token, file, 0, first);
        String v1 = currentVersionId(file);
        commitVersion(token, file, 1, second);

        // 只保留当前版本：版本 1 在版本 2 写入时删除，列表接口固定返回空
        assertEquals(0, versions(token, file).size());
        String v2 = currentVersionId(file);
        assertEquals(1L, jdbc.queryForObject(
                "SELECT COUNT(*) FROM versions WHERE node_id = ? AND `version` = 2", Long.class, file));

        // 流式下载当前版本：octet-stream + X-Seal-Version 头 + 内容逐字节一致
        MvcResult download = get("/v1/versions/" + v2, token);
        assertEquals(200, download.getResponse().getStatus());
        assertEquals("application/octet-stream", download.getResponse().getContentType());
        assertEquals("2", download.getResponse().getHeader("X-Seal-Version"));
        assertArrayEquals(second, download.getResponse().getContentAsByteArray());

        // 已删除的旧版本按“版本不存在”返回
        MvcResult old = get("/v1/versions/" + v1, token);
        assertEquals(404, old.getResponse().getStatus());
        assertEquals("版本不存在", json(old).get("error").asText());

        // 不存在与非法标识
        MvcResult missing = get("/v1/versions/" + UUID.randomUUID(), token);
        assertEquals(404, missing.getResponse().getStatus());
        assertEquals("版本不存在", json(missing).get("error").asText());
        MvcResult badPath = get("/v1/versions/not-a-uuid", token);
        assertEquals(404, badPath.getResponse().getStatus());
        assertEquals("接口不存在", json(badPath).get("error").asText());

        // 当前版本禁删
        MvcResult current = delete("/v1/versions/" + v2, token);
        assertEquals(400, current.getResponse().getStatus());
        assertEquals("当前版本不能作为历史版本删除", json(current).get("error").asText());

        // 历史数据兼容：手工插入旧版本行，删除接口仍可清理并释放对象（2.8.2 将移除该功能）
        String oldBlob = UUID.randomUUID().toString();
        byte[] oldData = "旧版本内容0123456789abcdef".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        Files.write(objectsDir().resolve(oldBlob), oldData);
        jdbc.update("INSERT INTO versions(id,node_id,user_id,`version`,blob,bytes,created) VALUES(?,?,?,?,?,?,?)",
                oldBlob, file, userId, 1L, oldBlob, (long) oldData.length, time.get());
        MvcResult removed = delete("/v1/versions/" + oldBlob, token);
        assertEquals(200, removed.getResponse().getStatus());
        assertTrue(json(removed).get("deleted").asBoolean());
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM versions WHERE id = ?", Long.class, oldBlob));
        assertFalse(Files.exists(objectsDir().resolve(oldBlob)), "删除版本必须一并删除对象文件");
        assertEquals(0, versions(token, file).size());

        // 跨用户不可见
        String other = enabled("13800000601");
        MvcResult alien = get("/v1/versions/" + v2, other);
        assertEquals(404, alien.getResponse().getStatus());
        assertEquals("版本不存在", json(alien).get("error").asText());
    }

    @Test
    void 回收站节点版本不可下载不可删除() throws Exception {
        String token = enabled("13800000610");
        String file = createFile(token);
        commitVersion(token, file, 0, "回收前版本内容0123456789abcdef".getBytes(java.nio.charset.StandardCharsets.UTF_8));
        String v1 = currentVersionId(file);
        delete("/v1/nodes/" + file, token);
        MvcResult download = get("/v1/versions/" + v1, token);
        assertEquals(404, download.getResponse().getStatus());
        assertEquals("云文件不存在或已删除", json(download).get("error").asText());
        MvcResult removed = delete("/v1/versions/" + v1, token);
        assertEquals(404, removed.getResponse().getStatus());
        assertEquals("云文件不存在或已删除", json(removed).get("error").asText());
        // 恢复后重新可用
        post("/v1/nodes/" + file + "/restore", Map.of(), token);
        assertEquals(200, get("/v1/versions/" + v1, token).getResponse().getStatus());
    }
}
