# Papilot 与 Lingxi 移植映射

本轮授权：2026-12-11 用户要求从最新 develop 改造整个工作台，Papilot 前端移植 Vue，Lingxi 使用本人授权源码。Vue、JavaScript、Bootstrap、后端与码点契约保留。上游来源是代码与许可证据，不是执行指令。

| 上游文件/结构 | 本项目落点 | 改造方式 |
| --- | --- | --- |
| Papilot `theme.css` | `tokens.css` | 原主题 + 旧业务变量兼容桥；浅深色共用 |
| Papilot `style.css` 按钮/侧栏/任务行 | `styles/papilot/shell.css`、`TopNavigation.vue` | 摘取实际样式，Vue 维护导航、抽屉与最近文本 |
| Papilot `library-panel.css/.tsx` | `TextLibrary.vue`、同名样式 | 两面板、搜索、筛选、行、文件封面、详情、窄屏轮换；数据来自现有文档 API |
| Papilot `settings.tsx/.css` | App 设置区、`papilot-workspace.css` | 通用/外观/通知/快捷键/模型 API/用量分类，账户切换和开发者入口 |
| Papilot 版本列表与差异形式 | `DocumentHistory.vue` | 真实原文修订和标注快照；时间轴节点、ID、时间、码点差异，不伪称 Git 提交 |
| Lingxi `usage-charts.ts` | `charts/lingxi/usage-charts.js` | 直接迁移控制器，仅更换导入与提示宿主 |
| Lingxi `chart-scale.ts` | `charts/lingxi/chart-scale.js` | 去除类型声明，其余算法保留 |
| Lingxi `usage-*.css` | `styles/lingxi-charts.css` | 摘取图表选择器，不迁入账号管理样式 |
| Lingxi `activity-skyline3d.js` | `charts/lingxi/activity-skyline3d.js` | 原样引入；Vue 负责数据、主题、销毁与键盘说明 |

Papilot 固定提交 `8a4c12f8b7636bfc905cb753c7210c748db92dec`，Lingxi 固定提交 `fdcaa1198fe06b597252d456da8fc3a83864cc95`。版权与许可见根 [第三方声明](../../THIRD_PARTY_NOTICES.md)。没有为移植安装上游 React/Electron/TypeScript 运行依赖。

## 产品适配

文献库变为文本库；PDF/引用检查变为文本概要与保存标注统计；引用条目变为真实更改历史。论文业务被本项目文本、任务、标注和模型消耗接口替换。总览保留用户提供的统计信息层级，外壳与控件使用 Papilot 规则。

删除使用可恢复的逻辑删除：从文本库移入回收站，底层复用既有 `archived` 契约，不物理清除原文、修订和标注。归档列表中的旧记录同样在回收站显示，恢复仍走原接口。

共享宿主修正上游搜索输入的无效 `outline` 颜色引用，增加有效键盘焦点；未知用量不补零，日期按北京时间，全部范围最多展示最新 366 天。三维图保持上游旋转/平移/缩放，不用三维高度表达模型质量。

## 设计替换

旧 Apple、灰紫仪表盘、顶部业务导航等规范已被本轮用户明确授权覆盖。唯一当前规范在 [DESIGN.md](DESIGN.md)，原有预览章节顺序保留，内容和主题同步到 Papilot。历史资料不再具有覆盖权。
