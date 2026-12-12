package com.sealoffice.cloud;

import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.Base64;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class AdminProfileTest extends AdminTestSupport {
    private static final String ADMINS = "/v1/admin/access/admins";
    private static final String PROFILE = "/v1/admin/profile";

    private String avatar(int size) throws Exception {
        var bytes = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(size, size, BufferedImage.TYPE_INT_RGB), "jpg", bytes);
        return "data:image/jpeg;base64," + Base64.getEncoder().encodeToString(bytes.toByteArray());
    }

    @Test
    void 内置账号只允许更新资料且列表和会话同步() throws Exception {
        String token = rootLogin();
        String photo = avatar(128);
        var result = patch(ADMINS + "/admin", Map.of("nickname", "系统管理", "avatar", photo), token, ip);
        assertEquals(200, result.getResponse().getStatus());
        assertEquals("系统管理", body(get("/v1/admin/session", token, ip)).at("/user/nickname").asText());
        assertEquals(photo, body(get(ADMINS, token, ip)).at("/items/0/avatar").asText());
        for (String key : List.of("password", "enabled", "username", "roleIds")) {
            assertEquals(403, patch(ADMINS + "/admin", Map.of(key, "禁止"), token, ip).getResponse().getStatus());
            assertEquals(403, post(PROFILE, Map.of(key, "禁止"), token, ip).getResponse().getStatus());
        }
        assertEquals(403, delete(ADMINS + "/admin", token, ip).getResponse().getStatus());
    }

    @Test
    void 新增头像与昵称且普通管理员只能自助编辑自身资料() throws Exception {
        String token = rootLogin();
        String role = createRole(token, "审计员", List.of("audit:read"));
        String photo = avatar(64);
        var created = post(ADMINS, Map.of("username", "auditor", "password", "OldPassword123",
                "roleIds", List.of(role), "nickname", "小李", "avatar", photo), token, ip);
        assertEquals(photo, body(created).at("/item/avatar").asText());
        String own = adminLogin("auditor", "OldPassword123", ip);
        assertEquals("小李", body(get("/v1/admin/session", own, ip)).at("/user/nickname").asText());
        assertEquals(403, patch(ADMINS + "/admin", Map.of("nickname", "劫持"), own, ip).getResponse().getStatus());
        assertEquals(200, post(PROFILE, Map.of("nickname", "小王", "avatar", ""), own, ip).getResponse().getStatus());
        var user = body(get("/v1/admin/session", own, ip)).get("user");
        assertEquals("小王", user.get("nickname").asText());
        assertEquals("", user.get("avatar").asText());
    }

    @Test
    void 拒绝非法图片及过长昵称() throws Exception {
        String token = rootLogin();
        for (String value : List.of("https://example.com", "data:image/jpeg;base64,YWJj", avatar(513))) {
            assertEquals(400, post(PROFILE, Map.of("avatar", value), token, ip).getResponse().getStatus());
        }
        assertEquals(400, post(PROFILE, Map.of("nickname", "字".repeat(33)), token, ip).getResponse().getStatus());
    }
}
