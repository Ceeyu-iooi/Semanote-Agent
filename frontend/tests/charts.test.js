import assert from "node:assert/strict";
import test from "node:test";
import {
  CHART_COLORS,
  chartColor,
  clamp,
  linearScale,
  niceTicks,
  pathFromPoints,
  smoothPath,
  areaPath,
  stackedAreaPath,
  stackSeries,
  dashArrayForArc,
  quantileBreaks,
  heatLevel,
  formatCompact,
} from "../src/charts/scale.js";
import {
  pruneHiddenKeys,
  toggleHiddenKey,
  visibleMarks,
} from "../src/charts/legend.js";
import {
  DEFAULT_DURATION,
  easeOutCubic,
  countTo,
  growthProgress,
  frameProgress,
} from "../src/charts/motion.js";

test("chart palette stays addressable and wraps around", () => {
  assert.ok(CHART_COLORS.length >= 4);
  assert.equal(chartColor(0), CHART_COLORS[0]);
  assert.equal(chartColor(1), CHART_COLORS[1]);
  assert.equal(chartColor(CHART_COLORS.length), CHART_COLORS[0]);
  assert.equal(chartColor(-1), CHART_COLORS[CHART_COLORS.length - 1]);
  assert.equal(chartColor(undefined), CHART_COLORS[0]);
});

test("clamp keeps numbers inside the range and falls back on non-finite input", () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-1, 0, 10), 0);
  assert.equal(clamp(11, 0, 10), 10);
  assert.equal(clamp(Number.NaN, 2, 8), 2);
});

test("linearScale maps domain to range including degenerate domains", () => {
  const scale = linearScale([0, 10], [0, 100]);
  assert.equal(scale(0), 0);
  assert.equal(scale(5), 50);
  assert.equal(scale(10), 100);
  const flat = linearScale([4, 4], [0, 100]);
  assert.equal(flat(4), 50, "degenerate domain pins to the range midpoint");
});

test("niceTicks always yields ascending unique values that cover the maximum", () => {
  const ticks = niceTicks(0, 97, 5);
  assert.ok(ticks.length >= 2);
  for (let index = 1; index < ticks.length; index += 1) {
    assert.ok(ticks[index] > ticks[index - 1]);
  }
  assert.ok(ticks[ticks.length - 1] >= 97);
  const single = niceTicks(0, 0);
  assert.ok(single.length >= 2, "empty series still has a usable axis");
  assert.ok(single[0] <= 0 && single[single.length - 1] >= 0, "single-point domain is expanded symmetrically");
});

test("path builders degrade safely instead of emitting NaN", () => {
  assert.equal(pathFromPoints([]), "");
  assert.equal(pathFromPoints([{ x: 1, y: 2 }]), "M 1 2");
  assert.equal(
    pathFromPoints([
      { x: 0, y: 0 },
      { x: 10, y: 5 },
    ]),
    "M 0 0 L 10 5",
  );
  assert.equal(smoothPath([]), "");
  assert.equal(smoothPath([{ x: 3, y: 4 }]), "M 3 4");
  assert.equal(areaPath([]), "");
  const area = areaPath(
    [
      { x: 0, y: 10 },
      { x: 20, y: 0 },
    ],
    50,
  );
  assert.ok(area.startsWith("M 0 10 L 20 0"));
  assert.ok(area.endsWith("Z"));
});

test("dashArrayForArc splits the circumference into visible and hidden length", () => {
  const quarter = dashArrayForArc(100, 90);
  const circumference = 2 * Math.PI * 100;
  assert.equal(Math.round(quarter.circumference), Math.round(circumference));
  assert.ok(Math.abs(quarter.visibleLength - circumference / 4) < 1e-6);
  assert.ok(
    Math.abs(quarter.dasharray[0] + quarter.dasharray[1] - circumference) < 1e-6,
    "dasharray pair always sums to the full circumference",
  );
  const gapped = dashArrayForArc(100, 90, 10);
  assert.ok(gapped.visibleLength < quarter.visibleLength);
  assert.equal(dashArrayForArc(100, 0).visibleLength, 0);
});

test("quantileBreaks and heatLevel keep missing values distinguishable from zero", () => {
  assert.deepEqual(quantileBreaks([]), []);
  const breaks = quantileBreaks([1, 2, 3, 4, 5], 5);
  assert.equal(breaks.length, 4);
  for (let index = 1; index < breaks.length; index += 1) {
    assert.ok(breaks[index] >= breaks[index - 1]);
  }
  assert.equal(heatLevel(null, breaks), -1, "missing data is not level 0");
  assert.equal(heatLevel(Number.NaN, breaks), -1);
  assert.equal(heatLevel(0, breaks), 0);
  assert.equal(heatLevel(5, breaks), breaks.length);
  assert.equal(heatLevel(3, []), 0);
});

test("formatCompact uses Chinese units and never renders NaN", () => {
  assert.equal(formatCompact(9999), "9,999");
  assert.equal(formatCompact(12000), "1.2万");
  assert.equal(formatCompact(120000000), "1.2亿");
  assert.equal(formatCompact(0), "0");
  assert.equal(formatCompact(-12000), "-1.2万");
  assert.equal(formatCompact(Number.NaN), "—");
});

test("easeOutCubic clamps its input and keeps endpoints exact", () => {
  assert.equal(easeOutCubic(0), 0);
  assert.equal(easeOutCubic(1), 1);
  assert.equal(easeOutCubic(-3), 0);
  assert.equal(easeOutCubic(4), 1);
  assert.ok(easeOutCubic(0.5) > 0.5, "ease-out front-loads the motion");
});

test("frameProgress reports when the timeline is exhausted", () => {
  assert.deepEqual(frameProgress(0, 0), { progress: 1, done: true });
  assert.deepEqual(frameProgress(50, 100), { progress: 0.5, done: false });
  assert.deepEqual(frameProgress(200, 100), { progress: 1, done: true });
});

test("countTo lands on the final value without requiring animation frames", () => {
  const seen = [];
  const cancel = countTo(0, 42, 0, (value) => seen.push(value));
  assert.equal(typeof cancel, "function");
  assert.deepEqual(seen, [42], "duration 0 resolves synchronously");
  cancel();
  cancel();

  const fallback = [];
  countTo(Number.NaN, 7, 0, (value) => fallback.push(value));
  assert.deepEqual(fallback, [7]);
});

test("growthProgress resolves immediately for zero duration", () => {
  const seen = [];
  growthProgress({ duration: 0, onProgress: (value) => seen.push(value) });
  assert.deepEqual(seen, [1]);
  assert.equal(DEFAULT_DURATION > 0, true);
});

test("stackSeries accumulates bar/area points by position on the same axis", () => {
  const series = [
    { key: "a", type: "bar", axis: "left", points: [{ x: "一", y: 10 }, { x: "二", y: 20 }] },
    { key: "b", type: "bar", axis: "left", points: [{ x: "一", y: 5 }, { x: "二", y: 1 }] },
  ];
  const stacked = stackSeries(series);
  assert.equal(stacked.length, 2);
  assert.equal(stacked[0].stacked, true);
  assert.equal(stacked[1].stacked, true);
  assert.deepEqual(stacked[0].points.map((point) => [point.lower, point.upper]), [[0, 10], [0, 20]]);
  assert.deepEqual(stacked[1].points.map((point) => [point.lower, point.upper]), [[10, 15], [20, 21]]);
  // 原值必须保留：tooltip 与图例只读 y，不读累计值。
  assert.deepEqual(stacked[1].points.map((point) => point.y), [5, 1]);
});

test("stackSeries ignores mixed types, single stacks and separate axes", () => {
  const mixed = stackSeries([
    { key: "bar", type: "bar", axis: "left", points: [{ x: "一", y: 3 }] },
    { key: "line", type: "line", axis: "left", points: [{ x: "一", y: 9 }] },
  ]);
  assert.deepEqual(mixed.map((item) => item.stacked), [false, false], "a lone bar never stacks with a line");
  assert.equal(mixed[0].points[0].upper, 3);
  assert.equal(mixed[0].points[0].lower, 0);

  const axes = stackSeries([
    { key: "l", type: "area", axis: "left", points: [{ x: "一", y: 4 }] },
    { key: "r", type: "area", axis: "right", points: [{ x: "一", y: 7 }] },
  ]);
  assert.deepEqual(axes.map((item) => item.stacked), [false, false], "left and right axes accumulate independently");

  const sameAxis = stackSeries([
    { key: "l1", type: "area", axis: "left", points: [{ x: "一", y: 4 }] },
    { key: "l2", type: "area", axis: "left", points: [{ x: "一", y: 6 }] },
  ]);
  assert.equal(sameAxis[1].points[0].lower, 4);
  assert.equal(sameAxis[1].points[0].upper, 10);
});

test("stackSeries handles empty input and non-finite values without NaN", () => {
  assert.deepEqual(stackSeries(), []);
  assert.deepEqual(stackSeries([]), []);
  const [only] = stackSeries([{ key: "s", type: "bar", points: [{ x: "一", y: Number.NaN }, { x: "二", y: 2 }] }]);
  assert.equal(only.stacked, false);
  assert.deepEqual(only.points.map((point) => point.y), [0, 2]);
  assert.ok(Number.isFinite(only.points[0].upper));
});

test("stackedAreaPath closes the band against the lower line", () => {
  const upper = [{ x: 0, y: 10 }, { x: 10, y: 20 }];
  const lower = [{ x: 0, y: 5 }, { x: 10, y: 8 }];
  const path = stackedAreaPath(upper, lower);
  assert.ok(path.startsWith("M 0 10 L 10 20"), "starts on the upper line");
  assert.ok(path.endsWith("Z"), "band is closed");
  assert.ok(path.includes("L 10 8"), "drops onto the lower line at the right edge");
  assert.ok(path.includes("L 0 5"), "returns along the lower line");
  assert.equal(stackedAreaPath([], lower), "");
  assert.equal(stackedAreaPath(upper, []), "");
  const smoothBand = stackedAreaPath(upper, lower, { smooth: true });
  assert.ok(smoothBand.includes("C"), "smooth option uses bezier segments");
});

test("legend helpers keep at least one visible series and prune stale keys", () => {
  const marks = [{ key: "a" }, { key: "b" }, { key: "c" }];
  const keys = marks.map((mark) => mark.key);

  assert.deepEqual(visibleMarks(marks, []), marks);
  assert.deepEqual(visibleMarks(marks, ["b"]).map((mark) => mark.key), ["a", "c"]);
  assert.deepEqual(visibleMarks(marks, ["b"]).map((mark) => mark.key), ["a", "c"]);

  const hidden = toggleHiddenKey(keys, [], "b");
  assert.deepEqual(hidden, ["b"]);
  assert.deepEqual(visibleMarks(marks, hidden).map((mark) => mark.key), ["a", "c"]);

  const reopened = toggleHiddenKey(keys, hidden, "b");
  assert.deepEqual(reopened, [], "clicking a muted legend item restores it");

  assert.deepEqual(toggleHiddenKey(keys, ["a", "b"], "c"), ["a", "b"], "the last visible series cannot be hidden");
  assert.deepEqual(toggleHiddenKey(keys, [], "missing"), [], "unknown keys are ignored");

  assert.deepEqual(pruneHiddenKeys(keys, ["a", "gone"]), ["a"], "stale keys are dropped when series change");
  assert.deepEqual(pruneHiddenKeys([], ["a"]), []);

  // 即便调用方绕过 toggle 把全部项都藏了，也至少留下一条可见序列。
  assert.equal(visibleMarks(marks, ["a", "b", "c"]).length, 1);
  assert.deepEqual(visibleMarks([], ["a"]), []);
});
