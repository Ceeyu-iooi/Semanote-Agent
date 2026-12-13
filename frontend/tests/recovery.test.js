import test from "node:test";
import assert from "node:assert/strict";
import { chooseCandidate, documentStatus, executionSummary } from "../src/annotationPresentation.js";
import { rawFromLayers } from "../src/manualDraft.js";

const doc = { id: "a", currentRevisionId: "r" };

test("usage separates local layer reuse, unknown provider usage and a measured zero", () => {
  const run = { networkCalls: 1, durationMs: 1580, requestedLayers: 10, reusedLayers: 6,
    cachedTokens: 75, promptTokens: 100 };
  assert.equal(executionSummary(run), "1.6 秒 · 远程 1 次 · 分块图层复用 6/10 · 输入缓存 75.0%");
  assert.match(executionSummary({ ...run, cachedTokens: null }), /输入缓存未知/);
  assert.match(executionSummary({ ...run, cachedTokens: 0 }), /输入缓存 0.0%/);
  assert.doesNotMatch(executionSummary({ ...run, networkCalls: 0 }), /输入缓存/);
  assert.equal(executionSummary(null), "");
});
const job = { id: "j", documentId: "a", revisionId: "r", state: "partialFailure", createdAt: "2026-12-12T10:00:00Z" };

test("reopen restores only the newest usable result on the same document revision", () => {
  const jobs = [{ ...job, documentId: "b" }, { ...job, revisionId: "old" },
    { ...job, state: "failed" }, job, { ...job, state: "success" }];
  assert.equal(chooseCandidate(doc, jobs), job);
  assert.equal(documentStatus(doc, jobs), "候选待保存");
  assert.equal(documentStatus(doc, [{ ...job, state: "running" }]), "标注中");
  assert.equal(chooseCandidate(doc, jobs.slice(0, 3)), null);
});

test("a prior or already saved candidate cannot displace a snapshot", () => {
  for (const snapshot of [{ createdAt: job.createdAt }, { createdAt: "invalid" },
    { createdAt: "2026-12-11T12:00:00Z", jobId: job.id }]) {
    assert.equal(chooseCandidate({ ...doc, snapshot }, [job]), null);
  }
  assert.equal(chooseCandidate({ ...doc, snapshot: { createdAt: "2026-12-10T10:00:00Z" } }, [job]), job);
});

test("manual drafts keep explicit repeated role positions and exclude failed layers", () => {
  const text = "🌱夏天。夏天。";
  const role = { itemText: "夏天", spans: [{ start: 4, end: 6 }] };
  const raw = rawFromLayers({
    semantic: { status: "failed", result: null },
    events: { status: "success", result: { items: [{
      itemText: "夏天。", label: "季节", spans: [{ start: 4, end: 7 }], roles: { time: [role] },
    }] } },
  }, text);
  assert.deepEqual(Object.keys(raw), ["events"]);
  assert.equal(raw.events[0].occurrence, 1);
  assert.deepEqual(raw.events[0].roles.time[0].occurrences, [1]);
});

test("only an explicitly opened failed NER job can be restored for manual review", () => {
  const failed = { ...job, state: "failed" };
  assert.equal(chooseCandidate(doc, [failed]), null);
  assert.equal(chooseCandidate(doc, [failed], failed.id), failed);
  assert.equal(chooseCandidate(doc, [failed], "other"), null);
  assert.equal(chooseCandidate({ ...doc, currentRevisionId: "changed" }, [failed], failed.id), null);
  assert.equal(chooseCandidate({ ...doc, snapshot: { createdAt: job.createdAt } }, [failed], failed.id), null);
});

test("local suggestions are separate from accepted labels and input token reuse", () => {
  assert.match(executionSummary({localNlp:{engine:"hanlp-portable-1.8.6",hit:true,offered:2}}),/本地复用 · 提供 2 条候选/);
  assert.match(executionSummary({localNlp:{engine:"unavailable"}}),/不可用/);
});
