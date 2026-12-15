<div align="center">
  <img src="frontend/src/assets/semanote.svg" width="100" height="100" alt="Smark 标识">
  <h1>Smark</h1>
  <p>中文文本标注工作台 · 协作标注，核对原文，导出 JSON 或 CSV</p>
  <p>
    <a href="https://semanote.ceeyuiooi.com">打开工作台</a>　<a href="#开始使用">开始使用</a>　<a href="#标注能力">标注能力</a>　<a href="#架构与设计">系统架构</a>　<a href="CHANGELOG.md">更新记录</a>
  </p>
  <a href="https://github.com/Ceeyu-iooi/Semanote-Agent/releases/latest"><img src="https://img.shields.io/badge/release-0.1.3.1-087970?style=flat-square" alt="发布版本 0.1.3.1"></a>
  <img src="https://img.shields.io/badge/local-Windows_x64-314761?style=flat-square" alt="本机运行 Windows x64">
  <img src="https://img.shields.io/badge/server-Docker_Compose-3675ad?style=flat-square" alt="服务器部署 Docker Compose">
  <img src="https://img.shields.io/badge/stack-Vue_·_Spring_Boot_·_MySQL-087970?style=flat-square" alt="Vue、Spring Boot 和 MySQL">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-4a586c?style=flat-square" alt="MIT 许可证"></a>
</div>

![工作台首页，查看文本总数、待保存数量和实体分布](assets/readme/dashboard.png?v=8aef5ae712)

## 简介

粘贴原文，或拖入 CSV、TXT、Markdown、DOCX 和带文字层的 PDF，直接标注或校对模型候选。工作台集中显示正文、分类标签与关系事件；保存快照后，在「文本统计」查看分布并定位原文。

在文本库切换详细或简略列表，勾选多篇文本批量标注。管理员可批量派发，成员提交快照后由另一人验收。

工作台右上角的蓝色「保存」始终可点。没有新改动时只提示已保存，不重复提交。点旁边的箭头，再选「导出为」，即可在侧边菜单选择 Markdown、JSON 或 TXT；导出取自已保存快照。

## 标注能力

<picture>
  <source media="(max-width: 640px)" srcset="assets/readme/layers-compact.svg">
  <img width="100%" src="assets/readme/layers.svg" alt="十一层标注包括分词、词性、关键词、命名实体、分段、语义、关系、事件、情感、意图和错误。">
</picture>

![读书会示例，右侧的时间、人名、地名和机构标签对应正文中的高亮片段](assets/readme/annotation-demo.png?v=8b2d787725)

### 裁判文书

对识别到司法结构的文本，标注区分诉讼角色、当事人主张、法院查明或认定和裁判结果。关系与事件可点回原文；有冲突的陈述不合并成同一事实。同名节点不代表同一人，判项不代表已经履行。

轻量引述分类器仅用原创合成短语训练，用于辅助识别陈述来源。没有用真实裁判文书微调大模型；标注用于人工校对，不作法律判断。查看[裁判文书示例与回归](docs/judgment-annotation-evaluation.md)或[标注契约](docs/annotation-contract.md)。

## 开始使用

[注册或登录工作台](https://semanote.ceeyuiooi.com)，在「任务管理 → 团队进度」打开已分配的任务。

<details>
<summary><picture><source media="(max-width: 640px)" srcset="assets/readme/local-compact.svg"><img src="assets/readme/local.svg" width="94%" align="middle" alt="本机启动 · Windows x64 · 安装与更新"></picture></summary>

安装 Git、JDK 21 和 Node.js 24 后，打开 PowerShell。

~~~powershell
git clone https://github.com/Ceeyu-iooi/Semanote-Agent.git
cd Semanote-Agent
node tools/setup.mjs
.\start.bat
~~~

下次直接双击 [start.bat](start.bat)。更新时，在项目根目录运行以下命令。

~~~powershell
git pull --ff-only
node tools/setup.mjs
~~~

[本机运行手册](docs/web-usage.md)

</details>

<details>
<summary><picture><source media="(max-width: 640px)" srcset="assets/readme/server-compact.svg"><img src="assets/readme/server.svg" width="94%" align="middle" alt="服务器部署 · Linux · Docker Compose · HTTPS"></picture></summary>

首次部署请按[服务器手册](docs/server-deployment.md)准备运行目录、数据库密码和初始管理员密码。将 [Compose 配置](deploy/compose.yaml) 中的 `SEMANOTE_PUBLIC_ORIGIN` 改为自己的 HTTPS 域名，配置反向代理后启动服务。

~~~bash
cd /opt/semanote/source
docker compose --env-file /opt/semanote/environment -f deploy/compose.yaml up -d --build
curl -fsS http://127.0.0.1:8090/api/v1/health
~~~

已有数据的实例请先备份，再按手册更新。

</details>

**首次标注**　新建文本，选中人名，添加实体并保存。自动标注需先在「设置 → 模型 API」配置接口、模型和密钥。设置自动保存。

**查看用量**　按星期和小时查看 Token、估算费用和耗时。

**查看进度**　点击灵动球查看任务进度，展开批次逐篇核对。悬停「部分失败」可查看各图层状态。选择词性会自动分词，工作台索引用中文颜色标签显示词性。核对候选后点击工具栏的「保存」，从旁边的菜单导出 JSON、Markdown 或 TXT。

**阅读图谱**　在「关系与事件」切换事件时间轴和实体关系图。按日期查看可排序的事件，时间未确定的事件单独显示；点击节点或连线可查看证据。

## 架构与设计

[![浏览器经 OpenResty 访问 Spring Boot，服务读写 MySQL，通过队列调用 Node.js 智能体。GitHub Actions 负责部署。](assets/readme/architecture.svg)](docs/diagrams/system-architecture.html)

Spring Boot 调度任务，Node.js 智能体分块处理并校验原文位置，MySQL 保存修订和快照。

[系统架构原图](docs/diagrams/system-architecture.html) · [设计规范](docs/design/README.md) · [标注格式](docs/annotation-contract.md) · [Web 接口](docs/web-contract.md) · [协作规则](docs/collaboration-contract.md)

## 数据和隐私

- 原文和标注保存在当前实例的 MySQL 中。请勿提交含有密钥、缓存和备份的 `profile/` 目录。
- 使用远程模型时，服务端会把待标注文本发送给所选供应商。发送前请确认你有权分享这些内容。
- 服务器开放注册，任何人注册后都能读取、修改、导出和删除共享文本，也能使用已配置的模型。不要在公网实例存放敏感数据。只有管理员能管理账号和派发任务。公网部署须启用认证和 HTTPS。

## 常见问题

<picture>
  <source media="(max-width: 640px)" srcset="assets/readme/faq-compact.svg">
  <img width="100%" src="assets/readme/faq.svg" alt="无密钥可人工标注。悬停灵动球查看导入进度。调用失败请核对模型配置，导出前请保存快照。">
</picture>

## Contributors

<a href="https://github.com/Ceeyu-iooi"><img src="https://avatars.githubusercontent.com/u/203427495?s=96" alt="Ceeyu-iooi" width="48" height="48"></a>
<a href="https://github.com/husterout"><img src="https://avatars.githubusercontent.com/u/184135678?s=96" alt="husterout" width="48" height="48"></a>

[查看全部贡献者](https://github.com/Ceeyu-iooi/Semanote-Agent/graphs/contributors)

## 致谢

工作台移植了 [Papilot](https://github.com/PapilotAI/papilot) 的界面组件，交互图表来自 [Lingxi-Workspace](https://github.com/Ceeyu-iooi/Lingxi-Workspace)。[第三方声明](THIRD_PARTY_NOTICES.md) · [技能与工具](skill/README.md)

## 许可证

原创代码采用 [MIT 许可证](LICENSE)。第三方组件和素材沿用[各自的许可](docs/licenses)。
