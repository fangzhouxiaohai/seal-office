package com.sealoffice.cloud.vip;

import com.sealoffice.cloud.admin.AdminAccessService;
import com.sealoffice.cloud.admin.AdminSessionController;
import com.sealoffice.cloud.common.ApiException;
import com.sealoffice.cloud.security.SessionContext.AdminPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 管理端 VIP 套餐、会员、订单与清理记录。
 * 套餐管理要求 vip:plan:manage；会员与订单要求 vip:member:view。
 */
@RestController
public class VipAdminController {

    private final VipService vip;
    private final AdminAccessService access;

    public VipAdminController(VipService vip, AdminAccessService access) {
        this.vip = vip;
        this.access = access;
    }

    private AdminPrincipal require(String permission) {
        AdminPrincipal actor = AdminSessionController.actor();
        if (!access.allowed(actor, permission)) {
            throw ApiException.of(403, "没有执行此操作的权限");
        }
        return actor;
    }

    @GetMapping("/v1/admin/vip/plans")
    public Map<String, Object> plans() {
        require("vip:plan:manage");
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("items", vip.allPlans());
        result.put("benefitText", vip.globalBenefitText());
        return result;
    }

    @PostMapping("/v1/admin/vip/plans")
    public Map<String, Object> createPlan(@RequestBody(required = false) Map<String, Object> input) {
        return vip.savePlan(require("vip:plan:manage"), null, input);
    }

    @PutMapping("/v1/admin/vip/plans/{id}")
    public Map<String, Object> updatePlan(@PathVariable String id, @RequestBody(required = false) Map<String, Object> input) {
        return vip.savePlan(require("vip:plan:manage"), id, input);
    }

    @PatchMapping("/v1/admin/vip/plans/{id}/toggle")
    public Map<String, Object> togglePlan(@PathVariable String id, @RequestBody(required = false) Map<String, Object> input) {
        AdminPrincipal actor = require("vip:plan:manage");
        boolean enabled = input != null && Boolean.TRUE.equals(input.get("enabled"));
        return vip.togglePlan(actor, id, enabled);
    }

    @DeleteMapping("/v1/admin/vip/plans/{id}")
    public Map<String, Object> deletePlan(@PathVariable String id) {
        return vip.deletePlan(require("vip:plan:manage"), id);
    }

    @GetMapping("/v1/admin/vip/members")
    public Map<String, Object> members(@RequestParam(defaultValue = "") String q) {
        require("vip:member:view");
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("items", vip.adminMembers(q));
        result.put("stats", vip.adminStats());
        return result;
    }

    @GetMapping("/v1/admin/vip/members/{userId}/purge-records")
    public Map<String, Object> purgeRecords(@PathVariable String userId) {
        require("vip:member:view");
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("items", vip.purgeRecords(userId));
        return result;
    }

    @PostMapping("/v1/admin/vip/grant")
    public Map<String, Object> grant(@RequestBody(required = false) Map<String, Object> input) {
        return vip.grant(require("vip:member:view"), input);
    }

    @PostMapping("/v1/admin/vip/members/{userId}/cancel")
    public Map<String, Object> cancel(@PathVariable String userId, @RequestBody(required = false) Map<String, Object> input) {
        return vip.cancel(require("vip:member:view"), userId, input);
    }

    @GetMapping("/v1/admin/vip/orders")
    public Map<String, Object> orders(@RequestParam(defaultValue = "") String q,
                                      @RequestParam(defaultValue = "") String status,
                                      @RequestParam(defaultValue = "1") int page,
                                      @RequestParam(defaultValue = "20") int size) {
        require("vip:member:view");
        return vip.adminOrders(q, status, page, size);
    }
}
