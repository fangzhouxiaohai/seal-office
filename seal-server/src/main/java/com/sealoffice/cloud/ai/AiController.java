package com.sealoffice.cloud.ai;

import com.sealoffice.cloud.auth.AccountService;
import com.sealoffice.cloud.security.SessionContext;
import com.sealoffice.cloud.store.entity.UserEntity;
import com.sealoffice.cloud.store.mapper.UserMapper;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 海豹 AI 客户端接口：
 * - /v1/ai/identity 保持与旧版一致；
 * - 新增 /v1/ai/config、/v1/ai/quota、/v1/ai/chat，全部要求已登录且完成手机号验证。
 * 额度接口只返回布尔 available / warn，不包含任何免费 / VIP 次数、剩余或阈值。
 */
@RestController
public class AiController {

    private static final String CODE = "AI_IDENTITY_REQUIRED";

    private final UserMapper userMapper;
    private final AiService ai;

    public AiController(UserMapper userMapper, AiService ai) {
        this.userMapper = userMapper;
        this.ai = ai;
    }

    @GetMapping("/v1/ai/identity")
    public ResponseEntity<Map<String, Object>> identity() {
        ResponseEntity<Map<String, Object>> denied = requireVerified();
        if (denied != null) {
            return denied;
        }
        SessionContext.ClientUser client = SessionContext.user();
        UserEntity user = userMapper.selectById(client.id());
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("accountId", user.getId());
        body.put("verified", true);
        body.put("method", "phone");
        return ResponseEntity.ok(body);
    }

    @GetMapping("/v1/ai/config")
    public ResponseEntity<Map<String, Object>> config() {
        ResponseEntity<Map<String, Object>> denied = requireVerified();
        if (denied != null) {
            return denied;
        }
        return ResponseEntity.ok(ai.publicConfig());
    }

    /** 客户端额度状态：{ available, warn, remainingPercent }，不返回具体次数与阈值 */
    @GetMapping("/v1/ai/quota")
    public ResponseEntity<Map<String, Object>> quota() {
        ResponseEntity<Map<String, Object>> denied = requireVerified();
        if (denied != null) {
            return denied;
        }
        SessionContext.ClientUser client = SessionContext.user();
        return ResponseEntity.ok(ai.quotaStatus(client.id()));
    }

    @PostMapping("/v1/ai/chat")
    public ResponseEntity<Map<String, Object>> chat(@RequestBody(required = false) Map<String, Object> input,
                                                    HttpServletResponse response) {
        ResponseEntity<Map<String, Object>> denied = requireVerified();
        if (denied != null) {
            return denied;
        }
        SessionContext.ClientUser client = SessionContext.user();
        Map<String, Object> body = input == null ? Map.of() : input;
        boolean stream = !Boolean.FALSE.equals(body.get("stream"));
        AiService.Reservation reservation = ai.reserve(client.id());
        if (stream) {
            ai.streamChat(client.id(), body, reservation, response);
            return null;
        }
        return ResponseEntity.ok(ai.chatOnce(client.id(), body, reservation));
    }

    /** 登录与手机实名校验：通过返回 null，否则返回 401 / 403 错误体 */
    private ResponseEntity<Map<String, Object>> requireVerified() {
        SessionContext.ClientUser client = SessionContext.user();
        UserEntity user = client == null ? null : userMapper.selectById(client.id());
        if (user == null) {
            return ResponseEntity.status(401).body(error("使用 AI 功能前请先登录并完成手机号验证"));
        }
        if (!AccountService.phoneVerified(user)) {
            return ResponseEntity.status(403).body(error("请先使用手机号短信验证登录，再使用 AI 功能"));
        }
        return null;
    }

    private static Map<String, Object> error(String message) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("error", message);
        body.put("code", CODE);
        return body;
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
