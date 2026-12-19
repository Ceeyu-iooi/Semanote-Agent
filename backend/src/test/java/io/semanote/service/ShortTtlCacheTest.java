package io.semanote.service;

import static org.junit.jupiter.api.Assertions.*;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;

class ShortTtlCacheTest {
    @Test
    void concurrentRequestsShareOneRefresh() throws Exception {
        ShortTtlCache cache = new ShortTtlCache(10_000);
        CountDownLatch entered = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        AtomicInteger reads = new AtomicInteger();
        FutureTask<String> first = new FutureTask<>(() -> cache.get("statistics:all", () -> {
            reads.incrementAndGet();
            entered.countDown();
            await(release);
            return "value";
        }));
        FutureTask<String> second = new FutureTask<>(() -> cache.get("statistics:all", () -> {
            reads.incrementAndGet();
            return "unexpected second read";
        }));
        Thread follower = Thread.ofVirtual().unstarted(second);
        Thread.startVirtualThread(first);
        try {
            await(entered);
            follower.start();
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
            while (follower.getState() != Thread.State.BLOCKED && !second.isDone()
                    && System.nanoTime() < deadline) Thread.sleep(1);
            assertEquals(Thread.State.BLOCKED, follower.getState());
        } finally {
            release.countDown();
        }
        assertEquals("value", first.get(5, TimeUnit.SECONDS));
        assertEquals("value", second.get(5, TimeUnit.SECONDS));
        assertEquals(1, reads.get());
    }

    @Test
    void invalidationDoesNotResurrectAnInFlightValue() throws Exception {
        ShortTtlCache cache = new ShortTtlCache(10_000);
        CountDownLatch entered = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        FutureTask<String> old = new FutureTask<>(() -> cache.get("meta", () -> {
            entered.countDown();
            await(release);
            return "old";
        }));
        Thread.startVirtualThread(old);
        try {
            await(entered);
            cache.clear();
        } finally {
            release.countDown();
        }
        assertEquals("old", old.get(5, TimeUnit.SECONDS));
        assertEquals("new", cache.get("meta", () -> "new"));
        assertEquals("new", cache.get("meta", () -> "unreachable"));
    }

    @Test
    void disabledCacheAndLoaderFailuresAreNotStored() {
        ShortTtlCache disabled = new ShortTtlCache(0);
        assertEquals("one", disabled.get("meta", () -> "one"));
        assertEquals("two", disabled.get("meta", () -> "two"));
        ShortTtlCache enabled = new ShortTtlCache(10_000);
        assertThrows(IllegalStateException.class, () -> enabled.get("meta", () -> {
            throw new IllegalStateException();
        }));
        assertEquals("recovered", enabled.get("meta", () -> "recovered"));
    }

    private static void await(CountDownLatch latch) {
        try {
            assertTrue(latch.await(5, TimeUnit.SECONDS));
        } catch (InterruptedException failure) {
            Thread.currentThread().interrupt();
            throw new AssertionError(failure);
        }
    }
}
