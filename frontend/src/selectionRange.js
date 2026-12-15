// Keep UI handles on grapheme boundaries. Persist only source code-point offsets.
const graphemes = new Intl.Segmenter("zh", { granularity: "grapheme" });
export function selectionMap(text) {
  const chars = Array.from(text), boundaries = [0];
  for (const { segment } of graphemes.segment(text))
    boundaries.push(boundaries.at(-1) + Array.from(segment).length);
  function range(start, end) {
    if (start == null || end == null || start >= end) return null;
    const value = chars.slice(start, end).join("");
    return value.trim() ? { start, end, text: value } : null;
  }
  function character(index) {
    const next = boundaries.findIndex(n => n > index);
    return next > 0 ? { start: boundaries[next - 1], end: boundaries[next] } : null;
  }
  function between(a, b) {
    const first = character(Math.min(a, b)), last = character(Math.max(a, b));
    return first && last && range(first.start, last.end);
  }
  function adjust(value, edge, step) {
    const i = boundaries.indexOf(value[edge]);
    if (i < 0) return null;
    const next = boundaries[i + step];
    return edge === "start" ? range(next, value.end) : range(value.start, next);
  }
  return { character, between, adjust };
}

// A caret is the nearest insertion boundary, not necessarily the character
// under the pointer. Check the glyph rectangles on both sides of that boundary.
export function hitCharacter(canvas, event) {
  const x = event.clientX, y = event.clientY;
  const caret = document.caretPositionFromPoint?.(x, y) ?? document.caretRangeFromPoint?.(x, y);
  const node = caret?.offsetNode ?? caret?.startContainer;
  const offset = caret?.offset ?? caret?.startOffset;
  if (node?.nodeType !== Node.TEXT_NODE || !canvas.contains(node)) return null;
  const span = node.parentElement.closest("[data-start]");
  if (!span) return null;
  const probe = document.createRange();
  const segments = Array.from(graphemes.segment(node.data));
  const candidates = [];
  for (let idx = 0; idx < segments.length; idx++) {
    const seg = segments[idx];
    const segEnd = seg.index + seg.segment.length;
    if (offset >= seg.index && offset < segEnd) {
      candidates.push(seg);
      if (idx > 0) candidates.push(segments[idx - 1]);
      break;
    }
    if (offset === segEnd) {
      if (idx + 1 < segments.length) candidates.push(segments[idx + 1]);
      candidates.push(seg);
      break;
    }
  }
  for (const seg of candidates) {
    probe.setStart(node, seg.index);
    probe.setEnd(node, seg.index + seg.segment.length);
    const rect = probe.getBoundingClientRect();
    if (rect.width && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)
      return Number(span.dataset.start) + Array.from(node.data.slice(0, seg.index)).length;
  }
  return null;
}
