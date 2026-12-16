package io.semanote.agent;

import com.hankcs.hanlp.HanLP;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Set;

/** Offline hints only. No accepted labels or source strings in the in-memory cache. */
final class LocalMentions {
    private static final Set<String> TASKS = Set.of("ner", "relations", "events", "segmentation", "pos", "keywords");
    private static final LinkedHashMap<String, List<Hint>> CACHE = new LinkedHashMap<>(64, .75f, true);
    record Hint(int start, int end, String label) {}

    static void enrich(ObjectNode envelope) {
        JsonNode request = envelope.path("request");
        String mode = request.path("mode").asText("hybrid");
        boolean localOnly = "local".equals(mode);
        boolean hybrid = "hybrid".equals(mode);
        if ((!localOnly && !hybrid) || !"annotate".equals(envelope.path("action").asText()) ||
                (!localOnly && !envelope.path("remoteConsent").asBoolean(false))) return;
        for (JsonNode task : request.path("tasks")) {
            if (!(localOnly ? !"paragraphs".equals(task.asText()) : TASKS.contains(task.asText())) || "success".equals(envelope.path("previousResponse")
                    .path("layers").path(task.asText()).path("status").asText())) continue;
            String text = request.path("text").asText("");
            if (text.isBlank() || text.codePointCount(0, text.length()) > 10000) return;
            var local = envelope.putObject("localNlp");
            try {
                String key = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                        .digest(text.getBytes(StandardCharsets.UTF_8)));
                List<Hint> hints;
                offlineLayers(local, request, text);
                synchronized (CACHE) { hints = CACHE.get(key); }
                local.put("hit", hints != null);
                if (hints == null) {
                    hints = analyze(text);
                    synchronized (CACHE) {
                        CACHE.put(key, hints);
                        if (CACHE.size() > 64) CACHE.remove(CACHE.keySet().iterator().next());
                    }
                }
                var rows = local.putArray("rows");
                for (Hint h : hints) rows.addArray().add(h.start()).add(h.end()).add(h.label());
                local.put("engine", "hanlp-portable-1.8.6");
            } catch (RuntimeException | LinkageError | NoSuchAlgorithmException unavailable) {
                // Fail open only for optional hints. Normal model validation remains mandatory.
                local.removeAll();
                local.put("engine", "unavailable");
            }
            return;
        }
    }

    private static void offlineLayers(ObjectNode local, JsonNode request, String text) {
        var tasks = new java.util.HashSet<String>();
        request.path("tasks").forEach(task -> tasks.add(task.asText()));
        com.hankcs.hanlp.utility.Predefine.logger.setLevel(java.util.logging.Level.OFF);
        if (tasks.contains("segmentation") || tasks.contains("pos")) {
            var tokens = local.putArray("tokens");
            for (var term : HanLP.newSegment().enableCustomDictionary(false).seg(text))
                tokens.addArray().add(term.word).add(String.valueOf(term.nature));
        }
        if (tasks.contains("keywords")) {
            var keywords = local.putArray("keywords");
            HanLP.extractKeyword(text, 15).forEach(keywords::add);
            if ("1".equals(System.getenv("SEMANOTE_LOCAL_KEYWORD_RANKER")) &&
                    text.codePointCount(0, text.length()) <= 1280) {
                // Phrases are lexical voting evidence only; they must not replace
                // the classic fallback if the optional extractor fails.
                try {
                    var phrases = local.putArray("keywordPhrases");
                    HanLP.extractPhrase(text, 20).stream().filter(text::contains).forEach(phrases::add);
                } catch (RuntimeException | LinkageError unavailable) {
                    local.remove("keywordPhrases");
                }
            }
        }
    }

    private static List<Hint> analyze(String text) {
        // Library diagnostics may contain user text. Expose only the engine status.
        com.hankcs.hanlp.utility.Predefine.logger.setLevel(java.util.logging.Level.OFF);
        var segment = HanLP.newSegment().enableCustomDictionary(false).enableOffset(true)
                .enableNameRecognize(true).enablePlaceRecognize(true).enableOrganizationRecognize(true);
        var hints = new ArrayList<Hint>();
        int previous = 0, offset = 0;
        for (var term : segment.seg(text)) {
            int index = term.offset;
            if (index < previous || !text.startsWith(term.word, index)) continue;
            String tag = String.valueOf(term.nature);
            String label = tag.startsWith("nr") ? "PERSON" : tag.startsWith("ns") ? "LOCATION" :
                    tag.startsWith("nt") ? "ORGANIZATION" : tag.equals("t") ? "TIME" : null;
            int length = term.word.codePointCount(0, term.word.length());
            if (label == null || length < 2 || length > 64) continue;
            offset += text.codePointCount(previous, index);
            previous = index;
            hints.add(new Hint(offset, offset + length, label));
        }
        return List.copyOf(hints);
    }
}
