<div align="center">
  <h1><img src="frontend/src/assets/semanote.svg" width="38" align="absmiddle" alt="Semanote 标识"> Semanote-Agent</h1>
  <p><strong>中文文本标注工作台</strong></p>
  <p>在原文中标出人名、时间和事件，把核对过的结果导出为 JSON 或 CSV。</p>
  <p>
    <a href="https://semanote.ceeyuiooi.com">打开工作台</a>　<a href="#开始使用">开始使用</a>　<a href="#标注能力">标注能力</a>　<a href="#架构与设计">系统架构</a>　<a href="CHANGELOG.md">更新记录</a>
  </p>
  <a href="https://github.com/Ceeyu-iooi/Semanote-Agent/releases/latest"><img src="https://img.shields.io/github/v/release/Ceeyu-iooi/Semanote-Agent?style=flat-square&amp;color=087970" alt="最新发布"></a>
  <img src="https://img.shields.io/badge/local-Windows_x64-314761?style=flat-square" alt="本机运行 Windows x64">
  <img src="https://img.shields.io/badge/server-Docker_Compose-3675ad?style=flat-square" alt="服务器部署 Docker Compose">
  <img src="https://img.shields.io/badge/stack-Vue_·_Spring_Boot_·_MySQL-087970?style=flat-square" alt="Vue、Spring Boot 和 MySQL">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-4a586c?style=flat-square" alt="MIT 许可证"></a>
</div>

![工作台首页，查看文本总数、待保存数量和实体分布](assets/readme/dashboard.png)

## 简介

把一篇文章粘进文本库，或从 CSV 批量导入。你可以直接选中文字做标注，也可以先让模型给出候选，再逐项核对。保存快照后，点开「文本统计」就能查看每个条目对应的原文和位置。

多人协作时，管理员批量派发文本，标注人提交快照，验收人通过或退回。团队成员都能看到各自还剩多少任务。

## 标注能力

<table width="100%">
  <thead><tr><th>图层</th><th>标注结果</th><th>如何查看</th></tr></thead>
  <tbody>
    <tr><td>分词、词性</td><td>词语边界和词性</td><td>勾选名词、动词等类别，在正文中核对用法。</td></tr>
    <tr><td>关键词、命名实体</td><td>关键词、人名、地点、机构、时间和金额</td><td>查看词云，按实体类别定位原文。</td></tr>
    <tr><td>分段、语义</td><td>段落边界、主题、说明和列举</td><td>在结构化表格里查看片段和区间。</td></tr>
    <tr><td>关系、事件</td><td>实体关系、事件参与者和时间</td><td>点选关系连线查看证据，沿时间轴浏览事件。</td></tr>
    <tr><td>情感、意图</td><td>情感倾向和表达意图</td><td>按类别筛选，回到原句核对。</td></tr>
    <tr><td>错误</td><td>错别字、用词、语法和标点问题</td><td>对照原文决定是否采纳修改建议。</td></tr>
  </tbody>
</table>

![读书会示例，右侧的时间、人名、地名和机构标签对应正文中的高亮片段](assets/readme/annotation-demo.png)

## 开始使用

已有账号？[登录工作台](https://semanote.ceeyuiooi.com)，从「任务管理 → 团队进度」打开分配给你的文本。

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

**第一次标注**　打开「文本库 → 新建文本」，选中一个人名，在「人工标注」里添加实体并保存。要生成自动候选，先在「设置 → 模型 API」填写接口地址、模型和 API Key。

## 架构与设计

[![浏览器经 OpenResty 访问 Spring Boot，服务读写 MySQL，通过队列调用 Node.js 智能体。GitHub Actions 负责部署。](assets/readme/architecture.svg)](docs/diagrams/system-architecture.html)

Spring Boot 管理会话和任务。Node.js 智能体把长文本分块，合并候选，再校验每条标注能否对应到原文。MySQL 保留文本修订和标注快照。

[系统架构原图](docs/diagrams/system-architecture.html) · [设计规范](docs/design/README.md) · [标注格式](docs/annotation-contract.md) · [Web 接口](docs/web-contract.md) · [协作规则](docs/collaboration-contract.md)

## 数据和隐私

- 原文和标注保存在当前实例的 MySQL 中。请勿提交含有密钥、缓存和备份的 `profile/` 目录。
- 使用远程模型时，服务端会把待标注文本发送给所选供应商。发送前请确认你有权分享这些内容。
- 登录成员共享工作区。只有管理员能管理账号和派发任务。公网部署须启用认证和 HTTPS。

## 常见问题

| 问题 | 处理方式 |
| --- | --- |
| 没有 API Key 能用吗？ | 可以管理文本、人工标注和本地分段。 |
| 怎样看导入进度？ | 把鼠标移到顶部灵动球上，点击可固定进度面板。 |
| 模型请求失败了怎么办？ | 在「统计概览 → 用量统计」查看调用状态，核对接口地址、模型和密钥后重试。 |
| 导出缺少刚才的修改？ | 先保存快照。完整结果选 JSON，当前筛选的条目选 CSV。 |

## Contributors

<a href="https://github.com/Ceeyu-iooi"><img src="https://avatars.githubusercontent.com/u/203427495?s=96" alt="Ceeyu-iooi" width="48" height="48"></a>
<a href="https://github.com/husterout"><img src="https://avatars.githubusercontent.com/u/184135678?s=96" alt="husterout" width="48" height="48"></a>

[查看全部贡献者](https://github.com/Ceeyu-iooi/Semanote-Agent/graphs/contributors)

## 致谢

工作台移植了 [Papilot](https://github.com/PapilotAI/papilot) 的界面组件，交互图表来自 [Lingxi-Workspace](https://github.com/Ceeyu-iooi/Lingxi-Workspace)。[第三方声明](THIRD_PARTY_NOTICES.md) · [技能与工具](skill/README.md)

## 许可证

原创代码采用 [MIT 许可证](LICENSE)。第三方组件和素材沿用[各自的许可](docs/licenses)。
