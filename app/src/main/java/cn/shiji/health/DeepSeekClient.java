package cn.shiji.health;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;

import javax.net.ssl.HttpsURLConnection;

/** One instance per user request, including at most one formatting/fallback attempt. */
final class DeepSeekClient {
    private static final String ENDPOINT = "https://api.deepseek.com/responses";
    static final int MAX_PHOTO_BASE64 = 2_796_204;
    private static final String PHOTO_PREFIX = "data:image/jpeg;base64,";
    private static final String PRO = "deepseek-v4-pro";
    private static final String VISION = "deepseek-flash";
    private static final String FOOD_FIELDS =
            "每道食物返回类似 { \"name\":\"蒸熟米饭\",\"grams\":200,\"basisGrams\":100,"
            + "\"carbs\":28.17,\"protein\":2.69,\"fat\":0.28,\"note\":\"按熟饭估算\","
            + "\"leafy\":false,\"sourceUrl\":\"\" } 的 JSON。grams 是本次实吃的总克数。"
            + "三项营养数值的单位均为克，basisGrams 是这些数值对应的食物重量。若已知整杯/整份营养，"
            + "直接保留整份的数值，并将 basisGrams 填为这一整杯/整份的重量；若依据每100克数据则填100。"
            + "保留名称中的品牌、规格、甜度和温度。纯无油绿叶菜 leafy 为 true，混合菜及带油菜为 false。"
            + "note 简短说明估计依据，sourceUrl 仅在有直接参考条目时填写。";
    private static final String UNKNOWN =
            "确实无法识别或没有食物时返回 {\"error\":\"简短的中文说明\"}。";
    private static final String ESTIMATE =
            "根据用户的文字生成一餐的待核对清单，返回含 items 数组的 JSON 对象，单项也放入数组。"
            + "按可单独称重的主食、菜品、饮品分项，混合菜作为一道，不重复列它的原料。"
            + "每个克数和按价称重只用于对应的菜。明确给出的整餐总重按比例分摊，不要给每道菜都套同一重量。"
            + "按日常用语理解商品名、杯型、冷热、甜度和实际份量。"
            + "品牌食品饮料优先搜索品牌官方的营养表、点单规格，必要时再查可靠公开资料；"
            + "匹配不到完全相同的定制款时，根据最接近的版本及其奶、茶、糖等配料作合理估算。"
            + "估计杯装饮品的实际可食液体重量（不计包装）；勺、碗等模糊单位按该食物的常见熟食份量估计。"
            + "对估量值说明假设，特别是不同糖度和杯量的近似换算。缺少精确资料时也给出可用的估计，"
            + "不能把估量标为品牌实测或把热量单独当作三项营养。没有份量描述时默认为100克。"
            + FOOD_FIELDS + UNKNOWN;
    private static final String PORTION =
            "估计用户所描述食物本次吃下的可食重量。结合食物的密度、碗、勺、杯、份数和熟重。"
            + "价格计重按实付金额除以单价再乘计价克数。只返回 {\"grams\":正数}。"
            + "用常见份量作合理估计，确实无法判断时返回 {\"error\":\"需要补充的具体信息\"}。";
    private static final String CHAT =
            "你是个人饮食记录助手，用简体中文回答。品牌菜单以当前官方营养和规格为优先来源，"
            + "必要时搜索。区分每100克与整杯/整份，说明估算及假设。"
            + "对于询问含量的用户，给出本次份量、碳水、蛋白质、脂肪的克数，以便用户从回答直接记账。"
            + "用户可使用界面上的记账操作，请不要声称尚未执行的记录已保存。";
    private static final String MEALS =
            "返回 JSON 对象，含 items 数组。餐次只在用户明确给出时填写 mealType"
            + "（早餐、午餐、晚餐、加餐）。" + FOOD_FIELDS + UNKNOWN;
    private static final String CHAT_MEAL =
            "用户从聊天记录发起了记账。输入是对话数据，按最近的记账指令识别其指代对象，"
            + "或按末尾被选中的回答提取这份食物。可用搜索且涉及陌生品牌时优先查询对应规格。优先保留对话已经给出的本次份量和三项数据，"
            + "给的是范围就取中值写明估计，未给份量时作合理估计。只选本次要记的，"
            + "一般知识、假设举例、候选项比较、明确否定入账，或无法判明用户选择时返回 error，"
            + "不能把多个备选都记为已吃。" + MEALS;
    private static final String PHOTO =
            "这是一张待用户确认的餐食照片。根据照片、餐具尺度和补充说明，逐项识别能分开称重的主食、"
            + "菜、饮品，估计每项可食熟重与对应营养；一盘混合菜作为一道菜，不重复计入其原料。"
            + "只列可见的食物。每项应有唯一且跨轮稳定的 uid 和简短的 location（在餐盘的位置）。"
            + "本轮输入包含同一张原图、previous（前一轮的核对清单，营养三项均按每100克）、dialogue（先前对话）以及 note（当前用户发言）。"
            + "优先相信食用者对菜名、位置、做法和实吃部分的补充。只调整提到的项目，把一格混合菜作为一道；未提的项目逐项保留原 uid、营养值和重量。"
            + "仅当用户在本轮明确修改某一项的实吃份量时给该项 adjustWeight=true；否则保留用户手填重量及按价重量。"
            + "若用户本轮明确修正某项的食材、做法或每100克营养值，对该项给 adjustFood=true；其余保留手动核对数据。"
            + "需要删除或合并前一轮的某项时，以 removedUids 数组明确列出要删除的旧 uid。"
            + "已手动校正的份量优先。用户只是提问时，回答提问并带回当前清单。每次额外返回中文字段 reply，用一两句说清改了哪一项或询问不确定的细节。"
            + "无餐食图片时返回 error。" + MEALS;

    static final class Feedback extends Exception {
        Feedback(String message) { super(message); }
    }

    private HttpsURLConnection active;
    private boolean cancelled;

    void cancel() {
        final HttpsURLConnection connection;
        synchronized (this) {
            cancelled = true;
            connection = active;
        }
        if (connection != null) {
            new Thread(connection::disconnect, "deepseek-cancel").start();
        }
    }

    JSONObject send(String key, String kind, JSONObject payload) throws IOException, Feedback, JSONException {
        JSONObject result = requestResult(key, kind, requestBody(kind, payload));
        if ("estimate".equals(kind) && !payload.isNull("grams")) {
            JSONArray items = result.optJSONArray("items");
            if (items == null) result.put("grams", grams(payload, "grams"));
            else if (items.length() == 1) items.getJSONObject(0).put("grams", grams(payload, "grams"));
        }
        return result;
    }

    private JSONObject requestResult(String key, String kind, JSONObject body) throws IOException, Feedback, JSONException {
        Reply reply;
        try {
            reply = post(key, body);
        } catch (SocketTimeoutException timeout) {
            if (!"estimate".equals(kind)) throw timeout;
            // Research can stall. Give the user a clearly labelled recipe-based estimate.
            body.remove("tools");
            body.put("instructions", ESTIMATE + "此次搜索超时，按常见规格与配方近似，note 写明未经检索核实。");
            JSONObject approximate = decode(kind, post(key, body));
            JSONArray rows = approximate.optJSONArray("items");
            if (rows == null) rows = new JSONArray().put(approximate);
            for (int i = 0; i < rows.length(); i++) {
                JSONObject row = rows.getJSONObject(i);
                row.remove("sourceUrl");
                row.put("note", "联网查询超时，按常见配方估算。" + row.optString("note"));
            }
            return approximate;
        }
        try {
            return decode(kind, reply);
        } catch (JSONException malformed) {
            if ("chat".equals(kind)) throw malformed;
            // Web search uses normal text generation; repair malformed fields once without searching again.
            body.remove("tools");
            body.put("instructions", body.getString("instructions")
                    + "上一答复的结构无法读取。只输出一个完整 JSON 对象，数值字段写数字，"
                    + "保留已取得的事实和份量。无依据时返回 error。");
            if (!reply.text.isEmpty() && !"photo".equals(kind)) {
                body.put("input", new JSONObject().put("original", body.get("input"))
                        .put("previousAnswer", reply.text).toString());
            }
            Reply repaired = post(key, body);
            repaired.sources.addAll(reply.sources);
            return decode(kind, repaired);
        }
    }

    private Reply post(String key, JSONObject body) throws IOException, Feedback, JSONException {
        HttpsURLConnection conn = (HttpsURLConnection) new URL(ENDPOINT).openConnection();
        synchronized (this) {
            if (cancelled) throw new IOException("已取消");
            active = conn;
        }
        try {
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("POST");
            conn.setRequestProperty("Authorization", "Bearer " + key);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("Accept", "application/json");
            conn.setConnectTimeout(10_000);
            conn.setReadTimeout(38_000);
            conn.setUseCaches(false);
            conn.setDoOutput(true);
            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            conn.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream out = conn.getOutputStream()) { out.write(bytes); }
            int status = conn.getResponseCode();
            if (status != 200) throw new Feedback(httpError(status));
            try (InputStream in = conn.getInputStream()) {
                return reply(new JSONObject(readBody(in)));
            }
        } finally {
            synchronized (this) { active = null; }
            conn.disconnect();
        }
    }

    static JSONObject requestBody(String kind, JSONObject payload) throws JSONException, Feedback {
        JSONObject body = new JSONObject().put("model", PRO)
                .put("reasoning", new JSONObject().put("effort", "none"));
        switch (kind) {
            case "chat":
            case "estimate":
                body.put("tools", new JSONArray().put(new JSONObject().put("type", "web_search")));
                if ("chat".equals(kind)) return body.put("instructions", CHAT)
                        .put("input", messages(payload)).put("max_output_tokens", 2200);
                if (payload.optString("name").trim().isEmpty()) throw new Feedback("请填食物或饮品名称。");
                return body.put("instructions", ESTIMATE).put("input", payload.toString()).put("max_output_tokens", 3000);
            case "portion":
                if (payload.optString("portion").trim().isEmpty()) throw new Feedback("请填这次吃了多少。");
                return body.put("instructions", PORTION).put("input", payload.toString()).put("max_output_tokens", 300);
            case "chatMeal":
                if (payload.optBoolean("lookup")) body.put("tools", new JSONArray().put(new JSONObject().put("type", "web_search")));
                return body.put("instructions", CHAT_MEAL).put("input", messages(payload).toString())
                        .put("max_output_tokens", 3000);
            case "photo":
                String image = payload.optString("image");
                int length = image.length() - PHOTO_PREFIX.length();
                if (!image.startsWith(PHOTO_PREFIX) || length < 4 || length > MAX_PHOTO_BASE64)
                    throw new Feedback("请选择一张清晰、可读取的餐食照片后重试。");
                JSONObject context = new JSONObject();
                context.put("previous", payload.optJSONArray("previous") == null ? new JSONArray() : payload.getJSONArray("previous"));
                context.put("dialogue", payload.optJSONArray("dialogue") == null ? new JSONArray() : payload.getJSONArray("dialogue"));
                context.put("note", payload.optString("note", "").trim());
                JSONArray parts = new JSONArray()
                        .put(new JSONObject().put("type", "input_text").put("text",
                                "核对这张餐盘照片。当前记录和用户消息：" + context.toString()))
                        .put(new JSONObject().put("type", "input_image").put("image_url", image).put("detail", "high"));
                return body.put("model", VISION).put("instructions", PHOTO)
                        .put("input", new JSONArray().put(new JSONObject().put("role", "user").put("content", parts)))
                        .put("max_output_tokens", 3200);
            default: throw new Feedback("无法识别这类 AI 请求。");
        }
    }

    private static JSONArray messages(JSONObject payload) throws Feedback, JSONException {
        JSONArray history = payload.optJSONArray("messages");
        JSONArray messages = new JSONArray();
        if (history != null) for (int i = 0; i < history.length(); i++) {
            JSONObject item = history.optJSONObject(i);
            if (item == null) continue;
            String role = item.optString("role");
            String text = item.optString("content").trim();
            if (!text.isEmpty() && ("user".equals(role) || "assistant".equals(role)))
                messages.put(new JSONObject().put("role", role).put("content", text));
        }
        if (messages.length() == 0) throw new Feedback("请先输入食物描述或选择一条回答。");
        return messages;
    }

    static final class Reply {
        final String text;
        final Set<String> sources;
        Reply(String text, Set<String> sources) { this.text = text; this.sources = sources; }
    }

    static Reply reply(JSONObject response) throws JSONException, Feedback {
        if (!"completed".equals(response.optString("status"))) throw new Feedback("DeepSeek 未完整返回结果，请重试。");
        JSONArray output = response.getJSONArray("output");
        StringBuilder answer = new StringBuilder();
        Set<String> sources = new HashSet<>();
        for (int i = 0; i < output.length(); i++) {
            JSONObject item = output.optJSONObject(i);
            if (item == null) continue;
            if ("web_search_call".equals(item.optString("type"))) {
                JSONObject action = item.optJSONObject("action");
                if (action != null) {
                    addSource(action, sources);
                    collectUrls(action.optJSONArray("sources"), sources);
                }
            }
            if (!"message".equals(item.optString("type")) || "commentary".equals(item.optString("phase"))) continue;
            JSONArray parts = item.optJSONArray("content");
            if (parts == null) continue;
            for (int j = 0; j < parts.length(); j++) {
                JSONObject part = parts.optJSONObject(j);
                if (part == null || !"output_text".equals(part.optString("type"))) continue;
                answer.append(part.optString("text"));
                collectUrls(part.optJSONArray("annotations"), sources);
            }
        }
        return new Reply(answer.toString().trim(), sources);
    }

    static JSONObject decode(String kind, Reply reply) throws Feedback, JSONException {
        if ("chat".equals(kind)) {
            if (reply.text.isEmpty()) throw new Feedback("DeepSeek 回复为空，请重试。");
            return new JSONObject().put("text", reply.text);
        }
        // Accept code fences, source markers and brief text surrounding the JSON object.
        int start = reply.text.indexOf('{');
        int end = reply.text.lastIndexOf('}');
        if (start < 0 || end < start) throw new JSONException("Missing JSON object");
        JSONObject value = new JSONObject(reply.text.substring(start, end + 1));
        String error = value.optString("error", "").trim();
        if (!error.isEmpty() && !"null".equals(error)) throw new Feedback(error);
        if ("portion".equals(kind)) return new JSONObject().put("grams", grams(value, "grams"));
        if ("estimate".equals(kind) && !value.has("items")) return food(value, reply.sources);
        JSONArray items = value.getJSONArray("items");
        if (items.length() == 0) throw new Feedback("没有识别到食物，请补充菜名或份量后重试。");
        if (items.length() > 60) throw new Feedback("这餐包含的项目过多，请分开记录。");
        JSONArray foods = new JSONArray();
        for (int i = 0; i < items.length(); i++) foods.put(food(items.getJSONObject(i), reply.sources));
        JSONObject meal = new JSONObject().put("items", foods);
        if ("photo".equals(kind)) {
            meal.put("reply", value.optString("reply", "请核对各项菜名和实吃份量。"));
            if (value.optJSONArray("removedUids") != null) meal.put("removedUids", value.getJSONArray("removedUids"));
        }
        String type = value.optString("mealType");
        if (type.matches("早餐|午餐|晚餐|加餐")) meal.put("mealType", type);
        return meal;
    }

    private static double grams(JSONObject value, String field) throws JSONException {
        double weight = value.getDouble(field);
        if (!Double.isFinite(weight) || weight <= 0 || weight > 100000) throw new JSONException("Invalid " + field);
        return weight;
    }

    private static JSONObject food(JSONObject value, Set<String> sources) throws JSONException {
        String name = value.getString("name").trim();
        if (name.isEmpty() || value.isNull("name")) throw new JSONException("Missing food name");
        JSONObject food = new JSONObject().put("name", name).put("grams", grams(value, "grams"))
                .put("note", value.optString("note", "")).put("leafy", value.optBoolean("leafy", false));
        if (value.optBoolean("adjustFood", false)) food.put("adjustFood", true);
        if (value.optBoolean("adjustWeight", false)) food.put("adjustWeight", true);
        for (String field : new String[]{"uid", "location"}) {
            if (!value.isNull(field)) food.put(field, value.optString(field));
        }
        double basis = value.has("basisGrams") ? grams(value, "basisGrams") : 100;
        double sum = 0;
        for (String key : new String[]{"carbs", "protein", "fat"}) {
            double nutrient = value.getDouble(key) * 100 / basis;
            if (!Double.isFinite(nutrient) || nutrient < 0 || nutrient > 100) throw new JSONException("Invalid " + key);
            // Keep full precision when converting whole-cup data. Only the UI rounds grams.
            food.put(key, nutrient);
            sum += nutrient;
        }
        if (sum > 101) throw new JSONException("Invalid macro total");
        String url = value.optString("sourceUrl");
        if (sources.contains(url)) food.put("sourceUrl", url);
        return food;
    }

    private static void collectUrls(JSONArray entries, Set<String> sources) {
        if (entries != null) for (int i = 0; i < entries.length(); i++) addSource(entries.optJSONObject(i), sources);
    }

    private static void addSource(JSONObject entry, Set<String> sources) {
        if (entry == null) return;
        String url = entry.optString("url");
        try {
            URI uri = URI.create(url);
            if (uri.getHost() != null && uri.getUserInfo() == null && "https".equalsIgnoreCase(uri.getScheme()))
                sources.add(url);
        } catch (IllegalArgumentException ignored) { }
    }

    private static String readBody(InputStream in) throws IOException, Feedback {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int count;
        while ((count = in.read(buffer)) != -1) {
            if (out.size() + count > 2_000_000) throw new Feedback("DeepSeek 返回的资料过长，请简化描述后重试。");
            out.write(buffer, 0, count);
        }
        return out.toString("UTF-8");
    }

    private static String httpError(int code) {
        switch (code) {
            case 401:
            case 403: return "DeepSeek 拒绝了访问，请检查密钥及账户权限。";
            case 402: return "DeepSeek 余额不足，请充值后重试。";
            case 408:
            case 504: return "DeepSeek 响应超时，请重试。";
            case 429: return "DeepSeek 请求过于频繁，请稍后重试。";
            case 400:
            case 422: return "DeepSeek 未能处理本次输入，请修改描述或重选照片。";
            default: return "DeepSeek 服务暂时不可用（HTTP " + code + "），请稍后重试。";
        }
    }
}
