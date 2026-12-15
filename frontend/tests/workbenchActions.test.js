import assert from "node:assert/strict";
import test from "node:test";
import { posLabels } from "../../agent/contract.js";
import { posNames, labelNames } from "../src/api.js";
import { saveAction } from "../src/workbenchActions.js";

const document = {
  id: "doc", currentRevisionId: "rev", currentSnapshotId: "saved",
  snapshot: { jobId: "first", producerKind: "automatic" },
};
const candidate = {
  id: "next", documentId: "doc", revisionId: "rev",
  state: "success", response: { layers: { ner: { status: "success" } } },
};
const action = (patch = {}) => saveAction({ document, completedLayers: 1, conflictReviewed: true, ...patch });

test("an idle document has an explicit save label, not an orphaned dropdown", () => {
  assert.deepEqual(action(), { label: "已保存", disabled: true });
  assert.deepEqual(action({ document: { id: "new" } }), { label: "保存", disabled: true });
  assert.deepEqual(action({ historical: true }), { label: "只读", disabled: true });
  assert.equal(action({ document: { ...document, archived: true }, candidate }).disabled, true);
});

test("only a completed candidate owned by the writable revision can be published", () => {
  for (const state of ["queued", "running", "failed", "interrupted"])
    assert.equal(action({ candidate: { ...candidate, state } }).disabled, true);
  for (const state of ["success", "partialFailure"])
    assert.deepEqual(action({ candidate: { ...candidate, state } }), { label: "保存", disabled: false, kind: "candidate" });
  for (const patch of [{ id: null }, { revisionId: "past" }, { documentId: "other" }, { id: "first" }, { response: null }])
    assert.equal(action({ candidate: { ...candidate, ...patch } }).disabled, true);
  assert.equal(action({ candidate, completedLayers: 0 }).disabled, true);
  assert.equal(action({ candidate, conflictReviewed: false }).disabled, true);
  assert.equal(action({ candidate, document: { ...document, permissions: { annotate: false } } }).disabled, true);
});

test("unsaved manual and source states override candidates and cannot be double-submitted", () => {
  const manual = { editing: true, draftCount: 2, candidate };
  assert.deepEqual(action(manual), { label: "保存", disabled: false, kind: "manual" });
  assert.equal(action({ ...manual, conflictReviewed: false }).disabled, true);
  assert.equal(action({ ...manual, draftCount: 0 }).disabled, true);
  const source = { candidate, sourceEditing: true, sourceChanged: true };
  assert.deepEqual(action(source), { label: "保存原文", disabled: false, kind: "source" });
  assert.equal(action({ ...source, sourceChanged: false }).disabled, true);
  for (const view of [manual, source, { candidate }])
    assert.deepEqual(action({ ...view, busy: true }), { label: "保存中…", disabled: true });
});

test("all supported POS labels retain a unique code with the same Chinese caption across surfaces", () => {
  assert.deepEqual(Object.keys(posNames).sort(), [...posLabels].sort());
  for (const id of posLabels) {
    assert.match(posNames[id], /^\p{Script=Han}+$/u);
    assert.equal(labelNames[id], posNames[id]);
  }
  assert.equal(posNames.PROPN, "专有名词");
  assert.equal(posNames.CCONJ, "并列连词");
});
