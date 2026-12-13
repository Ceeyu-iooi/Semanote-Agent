# Heatmap

Grid of category pairs: x=column, y=row, value=number. Each coordinate unique; duplicates need reviewed aggregation. Null/absent cells unknown, zero observed; hiding missing cells never imputes or reduces grid size. Full Cartesian grid≤2000 cells. Order lists unique; colorDomain finite increasing (rate fractions commonly[0,1]); rates need reviewed denominator and comparisons need intentional shared domain. missingValues only gap. Preserve authored field names and original values; valueFormat affects measured display only.

For fixed thresholds use `colorBands` instead of `colorDomain`. Supply 1–24 bands in increasing order, each with a legend `label` and an opaque chart color (#RGB, #RRGGBB or a supported theme variable). Each `max` is exclusive in the raw value’s units. Equality enters the next band. Omit `max` on the final band only. For example, `[{max: 0.3, color: "#DCEBFF", label: "<30%"}, {color: "#1859B7", label: "30%+"}]` puts exactly 0.3 in the second band. Omit bands for the default continuous scale.

`xOrder` runs left to right and `yOrder` bottom to top. To mirror a cohort triangle, reverse both order arrays and move the row labels with `yAxisPosition: "right"` (default `"left"`). Update the chart config with the same rows and bands so the values, colors and tooltip fields stay attached to their cohorts.

Set `tooltipFields` on the spec and supply counts on each cell. For cohorts, put starting size beside the signup date and label elapsed age with its unit. A cell can have fewer eligible members than the starting cohort. Leave unobserved ages blank.

```ts
export type HeatmapSpec = AxisLabels & {
  tooltipFields?: { field: string; label: string }[];
  type: "heatmap";
  x: string;
  y: string;
  value: string;
  xOrder?: (string | number)[];
  yOrder?: (string | number)[];
  colorDomain?: Domain;
  colorBands?: { max?: number; color: string; label: string }[];
  yAxisPosition?: "left" | "right";
  hideMissingCells?: boolean;
  showValues?: boolean;
  missingValues?: "gap";
  valueFormat?: ValueFormat;
};
export type HeatmapChart = SingleChart & { spec: HeatmapSpec };
```
