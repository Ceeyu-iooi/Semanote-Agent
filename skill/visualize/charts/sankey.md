# Sankey

Use a Sankey to trace additive counts through 2–4 ordered stages. Supply one row per complete, mutually exclusive path. Use distinct stage fields with nonblank, distinguishable text labels and a separate positive safe-integer count. The total must be exactly representable. Aggregate duplicate complete paths only after review. The chart sums shared adjacent steps into links. Empty rows are valid.

Keep every named destination, including small and explicit no-outcome paths. The chart grows to fit the busiest stage (24 px of margins, 12 px per node, 16 px between nodes, up to 800 px or 28 nodes per stage). Narrow charts scroll horizontally when labels need room. Count distinct adjacent links across stages, not input rows. Above 96 links or the height limit, split into clearly scoped views or provide the complete path table. Do not silently group the tail.

Hover for counts and shares. Select a node to highlight its paths locally. Links show totals for adjacent stages. For exact complete paths, provide the source rows in a searchable table or an independently labeled record selector. The public chart has no selection callback. Keep the record control independent of chart selection and avoid reading marks or labels from the chart DOM. Skipped stages, overlapping populations, ratios, currency, edge tables and Cartesian options are unsupported. `colorByColumn` is fixed to `false`.

```ts
export type SankeySpec = {
  type: "sankey";
  stages:
    | [string, string]
    | [string, string, string]
    | [string, string, string, string];
  value: string;
  colorByColumn?: false;
};
export type SankeyChart = SingleChart & { spec: SankeySpec };
```
