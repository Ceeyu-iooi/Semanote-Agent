// Rendering and click handling share the same decision. A saved snapshot may
// still be exported, but must never be published again by the dropdown.
export function saveAction({
  document, historical, sourceEditing, sourceChanged, editing, draftCount,
  conflictReviewed, candidate, completedLayers, busy,
}) {
  const locked = !document || historical || document.archived;
  const canAnnotate = !locked && document.permissions?.annotate !== false;
  if (busy) return { label: "保存中…", disabled: true };
  if (locked) return { label: "只读", disabled: true };
  if (sourceEditing)
    return { label: "保存原文", disabled: !sourceChanged, kind: "source" };
  if (editing)
    return { label: "保存", disabled: !canAnnotate || !draftCount || !conflictReviewed, kind: "manual" };
  if (candidate) {
    const ready = canAnnotate && conflictReviewed && candidate.id && candidate.documentId === document.id &&
      candidate.revisionId === document.currentRevisionId &&
      ["success", "partialFailure"].includes(candidate.state) &&
      completedLayers > 0 && candidate.response?.layers;
    if (candidate.id && candidate.id === document.snapshot?.jobId && document.snapshot.producerKind === "automatic")
      return { label: "已保存", disabled: true };
    return { label: "保存", disabled: !ready, kind: "candidate" };
  }
  return { label: document.currentSnapshotId ? "已保存" : "保存", disabled: true };
}
