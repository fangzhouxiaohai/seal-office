package com.sealoffice.cloud.config;

import com.sealoffice.cloud.admin.AdminAccessService;
import com.sealoffice.cloud.admin.AdminSessionController;
import com.sealoffice.cloud.ai.AiService;
import com.sealoffice.cloud.common.ApiException;
import com.sealoffice.cloud.security.SessionContext.AdminPrincipal;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 额度与权益配置：免费 / VIP 每日海豹 AI 次数、告警阈值、倍数展示方式与云空间说明。
 * 仅拥有 quota:config 的管理员可查看与修改；修改写审计并对之后请求立即生效。
 */
@RestController
public class QuotaAdminController {

    private final AiService ai;
    private final AdminAccessService access;
    private final SealProperties properties;

    public QuotaAdminController(AiService ai, AdminAccessService access, SealProperties properties) {
        this.ai = ai;
        this.access = access;
        this.properties = properties;
    }

    private AdminPrincipal require() {
        AdminPrincipal actor = AdminSessionController.actor();
        if (!access.allowed(actor, "quota:config")) {
            throw ApiException.of(403, "没有执行此操作的权限");
        }
        return actor;
    }

    @GetMapping("/v1/admin/quota")
    public Map<String, Object> get() {
        require();
        Map<String, Object> result = new LinkedHashMap<>(ai.settingsView());
        result.put("aiQuotaEnabled", properties.isAiQuotaEnabled());
        result.put("vipStorageEnabled", properties.isVipStorageEnabled());
        result.put("vipPurgeEnabled", properties.isVipPurgeEnabled());
        result.put("baseQuota", properties.getQuota());
        return result;
    }

    @PutMapping("/v1/admin/quota")
    public Map<String, Object> update(@RequestBody(required = false) Map<String, Object> input) {
        AdminPrincipal actor = require();
        Map<String, Object> result = new LinkedHashMap<>(ai.updateSettings(actor, input));
        result.put("aiQuotaEnabled", properties.isAiQuotaEnabled());
        result.put("vipStorageEnabled", properties.isVipStorageEnabled());
        result.put("vipPurgeEnabled", properties.isVipPurgeEnabled());
        return result;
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
