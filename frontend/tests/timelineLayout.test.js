import test from "node:test";
import assert from "node:assert/strict";
import { timelineLayout } from "../src/archifyWorkspace.js";

test("14 events wrap into adjacent rows without skipping a turn", () => {
  for (const narrow of [false, true]) {
    const { width, height, positions } = timelineLayout(14, narrow);
    assert.equal(new Set(positions.map(([x]) => x)).size, narrow ? 2 : 4);
    assert.equal(positions.length, 14);
    assert.equal(new Set(positions.map(String)).size, 14);
    positions.forEach(([x, y], i) => {
      assert.ok(x >= 0 && x + 192 <= width && y >= 0 && y + 64 <= height);
      if (!i) return;
      const [px, py] = positions[i - 1];
      assert.ok((px === x && y - py === 128) || (py === y && Math.abs(x - px) === 256));
    });
  }
});
