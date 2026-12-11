# Semanote 设计规范

[唯一现行规范：DESIGN.md](DESIGN.md) 记录 2026-12-11 Papilot 源码移植后的 Vue 工作面与 Lingxi 交互图表。用户明确授权覆盖旧设计；Apple、紫色仪表盘以及此前按日期追加的视觉说明不再作为当前规范。

## 当前资料

| 文件 | 职责 |
|---|---|
| [DESIGN.md](DESIGN.md) | 唯一视觉规范，含机器可读 token 和八节应用规则 |
| [tokens.css](tokens.css) | Papilot 浅/深主题、Bootstrap 与旧组件的语义映射；执行时变量来源 |
| [工作面契约](workspace-surface.md) | 本轮产品方向与布局边界，不能替代实际源码 |
| [Vue 适配样式](../../frontend/src/styles/papilot-workspace.css) | Web/Vue 几何、控件及图表适配基础 |
| [组件细化样式](../../frontend/src/styles/papilot-refinement.css) | 最后加载的侧栏折叠、原生菜单、分层卡片、设置与供应商适配 |
| [Papilot 样式](../../frontend/src/styles/papilot/) | 移植的侧栏、操作及文本库基础规则 |
| [连续章节预览](preview.html) | 保留原章节展示布局，配合当前主题演示 |
| [仪表盘预览](dashboard-preview.html) | 既有独立展示入口；不能作为另一份 token 权威 |
| [本轮交付记录](../papilot-workspace-report.md) | 实际实施、检查与已知边界 |
| [本地设计 sidecar](../../.impeccable/design.json) | 规范扩展元数据与组件片段，不另行定义基础 token |

## 来源与许可

Papilot 的工作区外壳、文本库、属性式设置与主题被移植为 Vue/Web 组件，React 状态和桌面接口通过现有 Vue 状态与 Web API 适配。来源许可见 [Papilot MIT 许可](../licenses/papilot/LICENSE)。不是仅参考外观后重新命名的旧主题。

Lingxi 的图表控制器通过 Vue 生命周期包装接入，相关源码位于 [charts/lingxi](../../frontend/src/charts/lingxi/)，来源许可见 [Lingxi 许可](../licenses/lingxi/LICENSE) 和 [Token Monitor MIT 许可](../licenses/lingxi/token-monitor-LICENSE)。图表宿主使用 Papilot 表面与文字变量，保留交互算法及来源边界。

Apple 来源资料、旧草案和迭代报告保留历史身份，不再覆盖本规范。Archify 独立图查看器继续保持上游许可及图内语义，外围开发者页面沿用当前主题。此次未移动或删除任何历史来源资料。

## 兼容与维护

当前加载关系为 Bootstrap → 共享 tokens → 既有业务样式 → Papilot 基础样式（含设置和外观）→ Lingxi / 证据图表样式 → Papilot Vue 适配层 → 组件细化层。后加载的覆盖为准；tokens.css 内同名变量也以最后声明为准。`--color-*`、`--radius-*` 和 Bootstrap 名称为现有业务兼容桥接，不要求创建第二套主题。

保留 Vue、JavaScript、Bootstrap、现有接口、Unicode 码点区间、十一层标注及中央原文/两侧证据布局。主导航现在是工作区侧栏；开发者页保留自己的顶部导航。旧文档的全局顶部导航、胶囊按钮及不用字重 500 等要求已被覆盖。

新增或修改界面时先核对实际组件，再同步共享变量、唯一规范、sidecar 和既有章节预览。预览的展示顺序不等于业务页布局。实际视觉、键盘、窄屏及主题检查见[本轮交付记录](../papilot-workspace-report.md)；搜索焦点已在共享宿主层修正为有效的蓝色轮廓。

Sidecar 的 OKLCH 色阶是面板展示用的派生预览，不是源码新增 token；基础颜色只在 DESIGN.md 前置数据及实际 CSS 中记录。组件片段独立呈现已存在的样式，不依赖 Vue 运行时。

主动作蓝与强调蓝分别维护：前者用于白色按钮文字和浅色动作文字的对比度，后者保留 Papilot 选择与图表语义。主图已统一接入 Lingxi；文本库回收站采用可恢复的逻辑删除，设置分类支持搜索，窄屏从侧栏进入设置时关闭导航抽屉。

组件细化沿用同一规范：桌面侧栏可收起并保存本机偏好；最近文本菜单使用原生 popover 与键盘导航；余额卡采用深蓝外层、浅蓝内层。设置对话框上限为 1080×760px，桌面分类列 216px，窄屏改横向分类；供应商卡片按三列、两列、单列适配。具体规则及源码落点见 [DESIGN.md](DESIGN.md) 与[移植映射](papilot-port.md)。

文本库“选择本页”仅作用当前页，跨页保留选择，搜索和筛选清空选择；批量删除先确认已选数量，逐项提交并重新读取，首项失败后停止，保留失败及未执行项。既有 HTML 预览保持章节布局，已同步来源链接、圆角角色与蓝色层次；实际交互和验证范围见组件细化交付记录。
