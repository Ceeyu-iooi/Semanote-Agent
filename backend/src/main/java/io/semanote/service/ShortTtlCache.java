package io.semanote.service;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Very small read-through cache for hot, read-only aggregate endpoints.
 *
 * <p>Only {@code GET /statistics} and {@code GET /meta} use it. The TTL is deliberately short
 * (default 10 s, {@code semanote.cache-ttl-ms}) so several concurrent browser tabs or users do not
 * each pay for the same aggregation, while a stale value can never outlive a few seconds.
 *
 * <p>Trade-off, stated explicitly: this is a process-local cache, not a distributed one. In a
 * multi-instance deployment an entry can be stale for up to the TTL after another instance writes.
 * Writes performed by this instance call {@link #clear()} immediately, which is why the TTL stays
 * small; correctness of document data never depends on the cache because it only stores
 * derived statistics, and every write path clears it.
 */
@Component
public class ShortTtlCache {
    private record Entry(Object value, long expiresAt) {}

    private static final int REFRESH_STRIPES = 64;
    private final Object[] refreshLocks = new Object[REFRESH_STRIPES];
    // Replace the map on invalidation so an already-running loader cannot restore old data.
    private volatile Map<String, Entry> entries = new ConcurrentHashMap<>();
    private final long ttlMillis;

    public ShortTtlCache(@Value("${semanote.cache-ttl-ms:10000}") long ttlMillis) {
        this.ttlMillis = Math.max(0, ttlMillis);
        for (int i = 0; i < refreshLocks.length; i++) refreshLocks[i] = new Object();
    }

    /** Returns the cached value or computes and stores it. TTL 0 disables caching entirely. */
    @SuppressWarnings("unchecked")
    public <V> V get(String key, Supplier<V> loader) {
        if (ttlMillis == 0) return loader.get();
        long now = System.currentTimeMillis();
        Entry existing = entries.get(key);
        if (existing != null && existing.expiresAt() > now) return (V) existing.value();
        int stripe = Math.floorMod(key.hashCode(), refreshLocks.length);
        synchronized (refreshLocks[stripe]) {
            // Another request may already have refreshed this key while we waited.
            Map<String, Entry> current = entries;
            long acquiredAt = System.currentTimeMillis();
            existing = current.get(key);
            if (existing != null && existing.expiresAt() > acquiredAt) return (V) existing.value();

            V value = loader.get();
            long loadedAt = System.currentTimeMillis();
            current.put(key, new Entry(value, loadedAt + ttlMillis));
            if (current.size() > 256) {
                current.entrySet().removeIf(entry -> entry.getValue().expiresAt() <= loadedAt);
            }
            return value;
        }
    }

    /** Drops every entry; called after any write that can change statistics. */
    public void clear() {
        entries = new ConcurrentHashMap<>();
    }
}
