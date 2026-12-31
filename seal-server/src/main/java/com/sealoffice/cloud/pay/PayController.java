package com.sealoffice.cloud.pay;

import com.sealoffice.cloud.security.SessionContext;
import com.sealoffice.cloud.vip.VipService;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 客户端支付与 VIP 接口：公开套餐/通道、登录后下单与查单、官方支付回调。
 * 所有客户端响应均不出现免费/VIP 具体 AI 次数。
 */
@RestController
public class PayController {

    private final PayService pay;
    private final VipService vip;

    public PayController(PayService pay, VipService vip) {
        this.pay = pay;
        this.vip = vip;
    }

    @GetMapping("/v1/pay/channels")
    public Map<String, Object> channels() {
        List<Map<String, Object>> channels = pay.publicChannels();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("payEnabled", !channels.isEmpty());
        result.put("channels", channels);
        return result;
    }

    @GetMapping("/v1/vip/plans")
    public Map<String, Object> plans() {
        List<Map<String, Object>> items = vip.publicPlans().stream().map(plan -> {
            Map<String, Object> view = new LinkedHashMap<>();
            view.put("id", plan.get("id"));
            view.put("code", plan.get("code"));
            view.put("name", plan.get("name"));
            view.put("priceCents", plan.get("priceCents"));
            view.put("durationMonths", plan.get("durationMonths"));
            view.put("storageBytes", plan.get("storageBytes"));
            view.put("benefitAiText", plan.get("benefitAiText"));
            view.put("badgeName", plan.get("badgeName"));
            view.put("badgeStyle", plan.get("badgeStyle"));
            return view;
        }).toList();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("items", items);
        result.put("benefitText", vip.globalBenefitText());
        return result;
    }

    @GetMapping("/v1/vip/me")
    public Map<String, Object> me() {
        String userId = requireUser();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("vip", vip.publicStatus(userId));
        result.put("benefitText", vip.globalBenefitText());
        return result;
    }

    @PostMapping("/v1/vip/orders")
    public Map<String, Object> createOrder(@RequestBody(required = false) Map<String, Object> input) {
        String userId = requireUser();
        Map<String, Object> body = input == null ? Map.of() : input;
        String planId = body.get("planId") instanceof String s ? s : (body.get("planCode") instanceof String s2 ? s2 : "");
        String channel = body.get("channel") instanceof String c ? c : "";
        if (planId.isBlank()) throw com.sealoffice.cloud.common.ApiException.of(400, "请选择 VIP 套餐");
        return pay.createOnlineOrder(userId, planId, channel);
    }

    @GetMapping("/v1/vip/orders/{id}")
    public Map<String, Object> order(@PathVariable String id) {
        return pay.clientOrder(requireUser(), id);
    }

    private String requireUser() {
        SessionContext.ClientUser client = SessionContext.user();
        if (client == null) throw com.sealoffice.cloud.common.ApiException.of(401, "登录已过期，请重新登录");
        return client.id();
    }

    @PostMapping(value = "/v1/pay/wechat/notify", produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<Map<String, Object>> wechatNotify(@RequestHeader Map<String, String> headers,
                                                            @RequestBody(required = false) String body) {
        Map<String, Object> result = pay.wechatNotify(headers, body == null ? "" : body);
        return "SUCCESS".equals(result.get("code"))
                ? ResponseEntity.ok(result)
                : ResponseEntity.status(401).body(result);
    }

    @PostMapping(value = "/v1/pay/alipay/notify", produces = MediaType.TEXT_PLAIN_VALUE)
    public ResponseEntity<String> alipayNotify(@RequestParam Map<String, String> params) {
        return ResponseEntity.ok(pay.alipayNotify(params));
    }
}
