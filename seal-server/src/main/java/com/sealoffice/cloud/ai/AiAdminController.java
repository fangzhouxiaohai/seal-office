package com.sealoffice.cloud.ai;

import com.sealoffice.cloud.admin.AdminAccessService;
import com.sealoffice.cloud.admin.AdminSessionController;
import com.sealoffice.cloud.common.ApiException;
import com.sealoffice.cloud.security.SessionContext.AdminPrincipal;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 管理端海豹 AI 配置与用量：
 * 模型商增删改/测试/单一启用需 ai:config:edit，查看需 ai:config:view，用量统计需 ai:usage:view。
 * 密钥只回显脱敏标识，不下发明文。
 */
@RestController
public class AiAdminController {

    private final AiService ai;
    private final AdminAccessService access;

    public AiAdminController(AiService ai, AdminAccessService access) {
        this.ai = ai;
        this.access = access;
    }

    private AdminPrincipal require(String permission) {
        AdminPrincipal actor = AdminSessionController.actor();
        if (!access.allowed(actor, permission)) {
            throw ApiException.of(403, "没有执行此操作的权限");
        }
        return actor;
    }

    @GetMapping("/v1/admin/ai/providers")
    public Map<String, Object> providers() {
        require("ai:config:view");
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("items", ai.adminProviders());
        result.put("settings", ai.settingsView());
        return result;
    }

    @PostMapping("/v1/admin/ai/providers")
    public Map<String, Object> createProvider(@RequestBody(required = false) Map<String, Object> input) {
        return ai.saveProvider(require("ai:config:edit"), null, input);
    }

    @PutMapping("/v1/admin/ai/providers/{id}")
    public Map<String, Object> updateProvider(@PathVariable String id,
                                              @RequestBody(required = false) Map<String, Object> input) {
        return ai.saveProvider(require("ai:config:edit"), id, input);
    }

    @DeleteMapping("/v1/admin/ai/providers/{id}")
    public Map<String, Object> deleteProvider(@PathVariable String id) {
        return ai.deleteProvider(id, require("ai:config:edit"));
    }

    @PostMapping("/v1/admin/ai/providers/{id}/test")
    public Map<String, Object> testProvider(@PathVariable String id) {
        return ai.testProvider(id, require("ai:config:edit"));
    }

    @PatchMapping("/v1/admin/ai/providers/{id}/toggle")
    public Map<String, Object> toggleProvider(@PathVariable String id,
                                              @RequestBody(required = false) Map<String, Object> input) {
        AdminPrincipal actor = require("ai:config:edit");
        boolean enabled = input != null && Boolean.TRUE.equals(input.get("enabled"));
        return ai.toggleProvider(id, enabled, actor);
    }

    @GetMapping("/v1/admin/ai/settings")
    public Map<String, Object> settings() {
        require("ai:config:view");
        return ai.settingsView();
    }

    @PutMapping("/v1/admin/ai/settings")
    public Map<String, Object> updateSettings(@RequestBody(required = false) Map<String, Object> input) {
        return ai.updateSettings(require("ai:config:edit"), input);
    }

    @GetMapping("/v1/admin/ai/usage")
    public Map<String, Object> usage() {
        require("ai:usage:view");
        return ai.adminUsage();
    }

    @ExceptionHandler(AiService.AiError.class)
    public ResponseEntity<Map<String, Object>> aiError(AiService.AiError error) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("error", error.getMessage());
        body.put("code", error.code());
        body.putAll(error.extra());
        return ResponseEntity.status(error.status()).body(body);
    }
}
