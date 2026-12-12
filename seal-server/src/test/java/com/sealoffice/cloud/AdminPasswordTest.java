package com.sealoffice.cloud;

import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MvcResult;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AdminPasswordTest extends AdminTestSupport {

    private MvcResult change(String token, String current, String next) throws Exception {
        return post("/v1/admin/password", Map.of("currentPassword", current, "newPassword", next), token, ip);
    }

    private int loginStatus(String user, String password) throws Exception {
        return post("/v1/admin/login", Map.of("username", user, "password", password), null, ip).getResponse().getStatus();
    }

    @Test
    void 内置账号不可改密且不影响当前凭据() throws Exception {
        String current = rootLogin();
        assertEquals(403, change(current, ROOT_PASSWORD, "NewRootPassword-2026").getResponse().getStatus());
        assertEquals(200, loginStatus("admin", ROOT_PASSWORD));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM admin_password_overrides", Integer.class));
    }

    private String ordinaryLogin() throws Exception {
        String root = rootLogin();
        String role = createRole(root, "审计员", List.of("audit:read"));
        createAdmin(root, "auditor", "OldPassword123", List.of(role));
        return adminLogin("auditor", "OldPassword123", ip);
    }

    @Test
    void 普通管理员修改后保留当前会话并撤销其他会话() throws Exception {
        String root = rootLogin();
        String role = createRole(root, "审计员", List.of("audit:read"));
        createAdmin(root, "auditor", "OldPassword123", List.of(role));
        String current = adminLogin("auditor", "OldPassword123", ip);
        String other = adminLogin("auditor", "OldPassword123", ip);
        MvcResult result = change(current, "OldPassword123", "NewPassword456");
        assertEquals(200, result.getResponse().getStatus(), result.getResponse().getContentAsString());
        assertEquals(200, get("/v1/admin/session", current, ip).getResponse().getStatus());
        assertEquals(401, get("/v1/admin/session", other, ip).getResponse().getStatus());
        assertEquals(401, loginStatus("auditor", "OldPassword123"));
        assertEquals(200, loginStatus("auditor", "NewPassword456"));
    }

    @Test
    void 字段错误有明确提示且不会被当作登录失效() throws Exception {
        String token = ordinaryLogin();
        MvcResult wrong = change(token, "wrong-password", "NewRootPassword-2026");
        assertEquals(400, wrong.getResponse().getStatus());
        assertEquals("当前密码不正确", body(wrong).get("error").asText());
        assertEquals("新密码须为 8 至 128 个字符", body(change(token, "OldPassword123", "short")).get("error").asText());
        assertEquals("新密码不能与当前密码相同", body(change(token, "OldPassword123", "OldPassword123")).get("error").asText());
        assertEquals(200, get("/v1/admin/session", token, ip).getResponse().getStatus(), "失败后会话仍有效");
    }

    @Test
    void 连续失败触发限流且审计不含密码() throws Exception {
        String token = ordinaryLogin();
        for (int i = 0; i < 5; i++) {
            assertEquals(400, change(token, "wrong-" + i, "NewRootPassword-2026").getResponse().getStatus());
        }
        assertEquals(429, change(token, "OldPassword123", "NewRootPassword-2026").getResponse().getStatus());
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT action,detail FROM admin_audit WHERE action='password-change'");
        assertEquals(5, rows.size());
        assertTrue(rows.stream().allMatch(r -> String.valueOf(r.get("DETAIL") == null ? r.get("detail") : r.get("DETAIL")).startsWith("failed:")));
        assertFalse(rows.toString().contains("wrong-") || rows.toString().contains("NewRootPassword"));
    }
}
