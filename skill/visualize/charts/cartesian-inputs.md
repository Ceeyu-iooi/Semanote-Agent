# Cartesian semantics

The shared types define bindings/options. Wide measures bind a nonempty tuple to y (x for horizontal bars); long form uses one measure plus series. Long series: nonblank text and every category/series combination. No duplicate coordinates, ambiguous labels or series names overwriting the category field. Measures share comparable units; preserve observed zeros/permitted null gaps. Standalone stacks require complete observations. Keep overlapping and non-additive measures separate.

Numeric/date trends are ordered; calendar categories use calendar order. Other bar categories retain supplied order unless sortOrder changes it. Comparable panels/domains cover all filter states/stack totals; bars include zero, normalized stacks [0,1]. Legend toggles are local; normalized shares renormalize visible parts, so label "Share of visible categories". Preserve all series, change layout if crowded.

valueDecimals: integer 0–15 caps fractional digits without padding or changing data/ticks; percent precision follows conversion, compact labels apply precision after abbreviation, tooltips stay full. Otherwise precision increases from six significant digits to distinguish values.

Log Y: line/unstacked area. Log X/xDomain: numeric line only. Label log axes; logged values/bounds positive, explicit null Y gaps permitted. No epsilon, dropped values or transformed logs. startAtZero incompatible with log Y. No log bars/stacks. Follow family restrictions for overlays; stacks/sparkline reject them. Unsupported mixed layers/dual axes/label placement use fallback.

## Breakdown

When a reader could usefully ask which groups drove a trend, offer the most relevant source-backed dimensions even if the request only names the overall trend. Keep the comparison in one chart unless the reader needs simultaneous panels.

Put the overall series in `rows`. Each entry in `breakdowns` supplies the menu `label`, the category column in `series` and the grouped `rows`. Use object rows or each view’s own `columns` with tuples. Match filters, units and time buckets across views.

For mutually exclusive nonnegative parts, check the sum against the supplied total in every bucket before rounding. Include unassigned records. The picker splits bars into stacks and lines or areas into stacked bands. Use `stackedArea` for a filled initial trend. A partial week can still stack when its reported groups explain the observed subtotal. Label partial coverage. Supply null for each missing observation, including every group in an unreported week. Use zero only for a measured zero.

Set `compare: true` on a cut for rates, averages, percentiles, signed values, overlapping counts or an explicit comparison. Compute the overall measure and each cut independently. This keeps separate lines or grouped bars even when the numbers happen to add up. The chart also falls back to comparison for percentages and cuts that do not reconcile.

```json
{
  "id": "installs", "title": "Weekly installs",
  "spec": {"type": "stackedArea", "x": "week", "y": "installs"},
  "rows": [{"week": "W1", "installs": 10}, {"week": "W2", "installs": 14}],
  "breakdowns": [
    {"label": "Surface", "series": "surface", "columns": ["week", "surface", "installs"],
     "rows": [["W1", "Web", 6], ["W1", "Mobile", 4], ["W2", "Web", 7], ["W2", "Mobile", 7]]},
    {"label": "Plan", "series": "plan", "columns": ["week", "plan", "installs"],
     "rows": [["W1", "Free", 8], ["W1", "Pro", 2], ["W2", "Free", 9], ["W2", "Pro", 5]]}
  ]
}
```

**Breakdown** starts at **None**. Choose **Surface** or **Plan** to replace the overall marks in place. Click the built-in legend to hide or restore a series. Switching dimensions starts with all of that dimension’s series visible. Choose **None** to return to the supplied total. Omit `breakdowns` for a fixed view.

Use one ungrouped measure on a line, area or bar chart. A 100% stack cannot show the original total and rejects breakdowns. In this example both cuts trace 10 then 14. Hiding a series intentionally shows a subtotal. Update the same chart ID with the filtered total and all cuts together in `chart.config`. The selected dimension persists while available, including across metric tabs that share one chart. Those tabs share a picker beside the card title. Other charts keep the picker in their own header. The 2,000-row and 2 MB limits cover the entire chart.
