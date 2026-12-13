# 工作台界面契约

模式：Operate。来源：2026-12-11 用户明确指定 Papilot UI 和 Lingxi 图表；保留真实标注、权限、修订和统计契约。

## Direction contract

THESIS：文本、标注和修订成为工作主体，侧栏负责全局导航与继续最近文本。

OWN-WORLD：Papilot 白面板、白画布、细分隔线、蓝色选择，系统字体、紧凑控件、双栏文本库和设置属性行；图表采用 Lingxi 交互。

STORY：从总览或文本库选择文本，进入原文和十一层标注工作面；保存、查看修订或交接任务。

FIRST VIEWPORT：左侧 240px 工作区侧栏，顶部品牌标识，黑色滑块指示当前模块，底部显示头像与昵称；右侧 68px 玻璃导航和模型选择器，下方白画布；文本库左列表右详情，标注采用正文与右侧四层提取栏约 4∶1 的布局，关系与事件跨栏展示。

FORM：seed: none (pinned)。用户指定：“前端代码都是直接用人家 papilot 的”“全面移植 papilot 的 UI 组件到 Vue”。React 状态与桌面接口转换为 Vue 和现有 Web API。

FINISH：unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
