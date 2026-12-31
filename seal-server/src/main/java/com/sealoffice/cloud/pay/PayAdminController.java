package com.sealoffice.cloud.pay;

import com.sealoffice.cloud.admin.AdminAccessService;
import com.sealoffice.cloud.admin.AdminAudit;
import com.sealoffice.cloud.admin.AdminSessionController;
import com.sealoffice.cloud.common.ApiException;
import com.sealoffice.cloud.security.SessionContext.AdminPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 管理端支付配置：配置读写、测试、启停、查单/关单/退款与回调日志。
 * 全部要求 pay:config:manage 权限；密钥只回显脱敏标识。
 */
@RestController
public class PayAdminController {

    private final PayService pay;
    private final AdminAccessService access;

    public PayAdminController(PayService pay, AdminAccessService access) {
        this.pay = pay;
        this.access = access;
    }

    private AdminPrincipal require() {
        AdminPrincipal actor = AdminSessionController.actor();
        if (!access.allowed(actor, "pay:config:manage")) {
            throw ApiException.of(403, "没有执行此操作的权限");
        }
        return actor;
    }

    @GetMapping("/v1/admin/pay")
    public Map<String, Object> state() {
        require();
        return pay.adminState();
    }

    @PatchMapping("/v1/admin/pay/channels/{channel}")
    public Map<String, Object> save(@PathVariable String channel, @RequestBody(required = false) Map<String, Object> input) {
        AdminPrincipal actor = require();
        return pay.saveConfig(channel, input, actor);
    }

    @PostMapping("/v1/admin/pay/channels/{channel}/test")
    public Map<String, Object> test(@PathVariable String channel) {
        AdminPrincipal actor = require();
        return pay.testChannel(channel, actor);
    }

    @PostMapping("/v1/admin/pay/channels/{channel}/toggle")
    public Map<String, Object> toggle(@PathVariable String channel, @RequestBody(required = false) Map<String, Object> input) {
        AdminPrincipal actor = require();
        boolean enabled = input != null && Boolean.TRUE.equals(input.get("enabled"));
        return pay.setEnabled(channel, enabled, actor);
    }

    @GetMapping("/v1/admin/pay/notify-logs")
    public Map<String, Object> logs(@RequestParam(defaultValue = "50") int limit) {
        require();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("items", pay.notifyLogs(limit));
        return result;
    }

    @PostMapping("/v1/admin/pay/orders/{id}/query")
    public Map<String, Object> query(@PathVariable String id) {
        return pay.adminQueryOrder(id, require());
    }

    @PostMapping("/v1/admin/pay/orders/{id}/close")
    public Map<String, Object> close(@PathVariable String id) {
        return pay.adminCloseOrder(id, require());
    }

    @PostMapping("/v1/admin/pay/orders/{id}/refund")
    public Map<String, Object> refund(@PathVariable String id, @RequestBody(required = false) Map<String, Object> input) {
        return pay.adminRefundOrder(id, input, require());
    }
}
