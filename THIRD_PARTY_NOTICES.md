# 第三方来源与许可说明

本文件记录 Semanote-Agent 在实现中参考或兼容的外部项目、其许可与使用边界。项目本体以仓库根 `LICENSE`（MIT）发布；下列来源不改变 MIT 许可，也不把其条款传导到本仓库。

## Lingxi-Workspace（图表组件与设置面板的交互参考）

- 项目：`Ceeyu-iooi/Lingxi-Workspace`（私有仓库，作者与 Semanote-Agent 同一维护者）
- 许可：Creative Commons Attribution-NonCommercial 4.0 International（CC BY-NC 4.0）
- 参考范围：
  - `frontend/compat/usage-charts.ts`、`frontend/compat/usage-view.ts`、`frontend/compat/usage-filters.ts` 的图表交互形态（分段控件切换指标、环形图扇区选中、图例与悬停提示、设置面板折叠）；
  - `frontend/app/count-motion.ts` 的数字滚动思路；
  - `frontend/app/usage-dashboard.css` 的图表卡片布局与配色关系。
- 本仓库的使用方式（重要）：
  - `frontend/src/charts/scale.js`、`frontend/src/charts/motion.js`、`frontend/src/components/charts/*.vue` 均为**独立实现**，使用 Vue 3 + 手写 SVG + 纯 JavaScript，未复制上游 TypeScript 源码，未引入上游依赖，界面文案为本项目重新撰写（中文，贴合标注业务）。
  - 因此上述文件属于「参考交互模式后的原创实现」，不构成 CC BY-NC 4.0 的改编物分发；本仓库 MIT 许可不受其非商业条款约束。
  - 若后续需要直接搬运上游源码（含其界面文案与样式表），必须先在该文件头与本文件中登记来源、许可与文件路径，并按 CC BY-NC 4.0 标注，且不得用于商业分发。

## 参考过设计思路但不含代码的外部资料

| 资料 | 用途 | 是否含代码 |
|---|---|---|
| Bootstrap 5.3（MIT） | 基础布局与控件，作为运行时依赖随 `frontend/package.json` 分发 | 是，按其 MIT 许可使用 |
| Vue 3（MIT） | 前端框架运行时依赖 | 是，按其 MIT 许可使用 |

## 字体与图标

界面使用系统字体栈（`--font-sans`），不内嵌第三方字体文件；图标为项目内联 SVG，未引入图标字体库。

## 维护约定

- 新增任何外部源码、图片、字体、数据集前，先在此登记：来源 URL、许可、文件路径、修改说明。
- 真实语料、标注结果、数据库与截图不属于第三方来源，也不得进入公开仓库（见根 `AGENTS.md`「数据、配置与公开范围」）。
