# 产品标识

当前使用手绘矢量路径 `frontend/src/assets/semanote.svg`。深色方形底上用白色 S 表示文本行，薄荷色圆点标记起笔位置。导航、登录、标签页和 README 共用图形。

## 历史版本

2026-12-10 用户要求生成新 Logo，并确认使用当前内置图像生成工具。工具未提供模型选择参数，因此本项目不将它标记为指定的“gptimage2.6”输出。

当时的资源为 `frontend/src/assets/semanote-logo.png`，透明背景。业务导航、开发者导航、登录页和 README 共用同一文件；原 SVG 作为既有资源保留，历史也可由 Git 恢复。

生成提示词：

> Create a refined product logo MARK ONLY for Semanote, a Chinese text annotation collaboration application. A compact, memorable flat geometric mark combining two editorial annotation brackets with three short text lines, subtle negative-space S or interlocking note. Exact purposeful geometry, balanced optical proportions, extremely readable at 24px. Use deep ink purple #302842 as main color and one restrained teal #117e79 accent, matching an existing quiet professional annotation dashboard. Transparent background, centered mark with generous clearspace. No text or letters, no wordmark, no gradients, no shadows, no 3D, no glow, no sparkle, no brain/robot, no mockup. Deliver one single polished logo mark, not a grid.

生成方式为内置图像工具，非外部命令行 API；未上传服务器截图、凭据或真实语料作为参考。
