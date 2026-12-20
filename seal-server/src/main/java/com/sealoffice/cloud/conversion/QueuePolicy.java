package com.sealoffice.cloud.conversion;

import com.sealoffice.cloud.common.ApiException;
import java.util.LinkedHashMap;
import java.util.Map;

/** 管理端与账号通道共用一份策略，旧配置缺省时保持双槽上限。 */
public final class QueuePolicy {
    private QueuePolicy() {}

    public static Map<String, Object> parse(Object raw) {
        Map<?, ?> input = raw == null ? Map.of() : raw instanceof Map<?, ?> m ? m : null;
        if (input == null || input.containsKey("adaptive") && !(input.get("adaptive") instanceof Boolean)) {
            throw ApiException.of(400, "转换调度策略无效");
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("capacity", number(input, "capacity", 20, 1, 20));
        result.put("adaptive", !Boolean.FALSE.equals(input.get("adaptive")));
        result.put("cpuLimit", number(input, "cpuLimit", 75, 50, 90));
        result.put("memoryLimit", number(input, "memoryLimit", 80, 60, 85));
        result.put("queueSeconds", number(input, "queueSeconds", 60, 5, 75));
        if (!result.keySet().containsAll(input.keySet())) throw ApiException.of(400, "未知的转换调度设置");
        return result;
    }

    private static int number(Map<?, ?> input, String key, int fallback, int min, int max) {
        if (!input.containsKey(key)) return fallback;
        if (input.get(key) instanceof Number n && n.doubleValue() == n.intValue()
                && n.intValue() >= min && n.intValue() <= max) return n.intValue();
        throw ApiException.of(400, "转换调度设置超出允许范围");
    }
}
