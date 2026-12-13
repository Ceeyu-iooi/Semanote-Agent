import { positions, requireValue } from "./contract.js";

/** Only model-added punctuation can be discarded. Every original nonspace character still must match. */
export function groundTokens(tuples, text) {
  requireValue(Array.isArray(tuples), "missingTokens");
  const chars = Array.from(text),
    result = [];
  let cursor = 0;
  const whitespace = () => {
    while (cursor < chars.length && /\s/u.test(chars[cursor])) cursor++;
  };
  for (const tuple of tuples) {
    requireValue(
      Array.isArray(tuple) && typeof tuple[0] === "string" && tuple[0],
      "invalidToken",
    );
    // Whitespace is source layout, not a lexical token. It is retained in the original and spans.
    if (/^\s+$/u.test(tuple[0])) continue;
    for (const piece of tuple[0].match(/[^\s\p{P}]+|\p{P}/gu) || []) {
      whitespace();
      if (/^\p{P}$/u.test(piece)) {
        if (chars[cursor] === piece) {
          result.push([piece, "PUNCT"]);
          cursor++;
        }
        continue;
      }
      while (cursor < chars.length && /^\p{P}$/u.test(chars[cursor])) {
        result.push([chars[cursor++], "PUNCT"]);
        whitespace();
      }
      const end = cursor + Array.from(piece).length;
      requireValue(
        chars.slice(cursor, end).join("") === piece,
        "tokenMismatch",
        "分词词面或顺序与原文不符。",
      );
      result.push([piece, tuple[1]]);
      cursor = end;
    }
  }
  whitespace();
  while (cursor < chars.length && /^\p{P}$/u.test(chars[cursor])) {
    result.push([chars[cursor++], "PUNCT"]);
    whitespace();
  }
  requireValue(cursor === chars.length, "incompleteTokens");
  return result;
}
/** Ordered tasks choose exact occurrences by their source order, never by model-generated offsets. */
export function groundOrdered(raw, text) {
  let cursor = 0;
  return raw.map((item) => {
    const starts = positions(text, item.itemText);
    const occurrence = starts.findIndex((start) => start >= cursor);
    requireValue(occurrence >= 0, "orderedSourceMismatch");
    cursor = starts[occurrence] + Array.from(item.itemText).length;
    return { ...item, occurrence };
  });
}
/** Contextual evidence is expanded to its original sentence, without synthesizing or changing any text. */
export function sentenceEvidence(raw, text) {
  const chars = Array.from(text);
  return raw.map((item) => {
    const starts = positions(text, item.itemText),
      occurrence = item.occurrence ?? 0;
    requireValue(
      Number.isInteger(occurrence) &&
        occurrence >= 0 &&
        occurrence < starts.length,
      "invalidOccurrence",
    );
    let start = starts[occurrence],
      end = start + Array.from(item.itemText).length;
    const isCloser = (ch) => /[”’」』]/u.test(ch);
    const isSentenceEnd = (index) => {
      let i = index;
      while (i >= 0 && isCloser(chars[i])) i--;
      return i >= 0 && /[。！？!?\n\r]/u.test(chars[i]);
    };
    while (start > 0 && !isSentenceEnd(start - 1)) start--;
    while (end < chars.length && !isSentenceEnd(end - 1)) end++;
    while (end < chars.length && isCloser(chars[end])) end++;
    const itemText = chars.slice(start, end).join("");
    return {
      ...item,
      itemText,
      occurrence: positions(text, itemText).indexOf(start),
    };
  });
}

/** Stable source sentences used as input identifiers. The original slice is never rewritten. */
export function sourceSentences(text, boundaries = /[。！？!?\r\n]+[”’」』]*/gu) {
  const result = [], starts = new Map();
  let from = 0;
  const append = (end) => {
    const piece = text.slice(from, end);
    const itemText = piece.trim();
    if (itemText) {
      if (!starts.has(itemText)) starts.set(itemText, positions(text, itemText));
      const utf16Start = from + piece.length - piece.trimStart().length;
      const occurrence = starts.get(itemText).indexOf(Array.from(text.slice(0, utf16Start)).length);
      result.push({ itemText, occurrence });
    }
    from = end;
  };
  for (const match of text.matchAll(boundaries)) {
    append(match.index + match[0].length);
  }
  append(text.length);
  return result;
}
