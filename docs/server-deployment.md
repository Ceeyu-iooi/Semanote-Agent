# 服务器部署

浏览器访问 [Semanote](https://semanote.ceeyuiooi.com)。Vue 静态资源、Spring Boot、Node 智能体与 MySQL 运行在服务器；浏览器只负责交互与展示。已有 Windows 本机模式仍可使用。

## 运行目录

| 位置 | 用途 |
| --- | --- |
| `/opt/semanote/source` | 独立 Git 检出与部署入口 |
| `/opt/semanote/environment` | 600 权限的数据库与初始管理员凭据 |
| `/opt/semanote/runtime` | UID 10001 的模型配置、缓存与脱敏运行资料 |
| Compose `database` 卷 | MySQL 持久化数据，不随代码替换 |
| `/opt/semanote/backups` | 更新前 SQL 备份，不能公开 |

`deploy/compose.yaml` 仅把 Web 的 8090 映射到服务器回环；MySQL 不发布宿主端口。OpenResty 在 443 终止 TLS 并转发到回环服务。域名与 HTTPS 来源严格匹配，生产模式开启身份验证，容器使用非 root 用户、资源上限与权限约束。模型配置只由管理员修改。

服务器保持 `X-Frame-Options: DENY`。开发者中心的设计、架构和变更预览通过新标签页打开完整文档；Git 时间轴和调用日志仍在中心内使用。本机模式保留原有内嵌预览，不因服务器防护改变本机功能。

## 首次安装

从已核验提交检出源码，参照 `deploy/.env.example` 在受限环境文件中设置独立随机凭据。准备 UID 10001 可写的运行目录。配置 1Panel 已有 OpenResty 站点、证书与反向代理，再执行 Docker Compose 构建及启动。不要上传本地 `profile`、真实语料或数据库。

构建使用 Node 24、JDK 21、Maven、Vue/Vite 和 Spring Boot 测试；运行镜像只保留 JRE、Node、Git、后端 JAR、前端成品、智能体及必要许可证。`network: host` 只用于 Linux 构建，解决该服务器 Docker 构建网络无法解析外部域名的问题，不改变运行容器的数据库隔离。

## 自动更新

GitHub Actions 工作流在 `main` 更新时触发，并串行执行部署。当前功能集成到 `develop` 不自动更新 `main`；后续仍通过 release PR 发布。

仓库 Secret 为 `DEPLOY_HOST`、`DEPLOY_USER`、`DEPLOY_KEY`、`DEPLOY_KNOWN_HOSTS`。连接器不提供 Secret 写入接口，本轮使用已登录的 GitHub 设置页写入，并核对四项名称。部署 SSH 公钥在服务器设置为只能执行固定部署入口，禁用转发和交互终端；不复用登录密码。主机密钥固定后再连接，不关闭主机校验。

`deploy/deploy.sh` 获取 main，核验完整提交身份、干净检出及互斥锁；先构建和测试，再备份数据库，启动新镜像并检查健康。失败时切回上一应用镜像；数据库不自动降级或删除新增表。备份恢复须先停写、核对目标和新数据，不能把代码回滚当作数据恢复。

首次部署及后续运维凭据保存在本地受忽略资料中，不放入本文件。管理员使用页面「协作任务」创建其他成员。当前没有自助注册、邮件找回密码或组织隔离。

## 测试和恢复

`tools/verify-collaboration.mjs` 仅允许带 `SEMANOTE_ISOLATED_TEST=true` 的隔离环境执行。它会创建合成文本和测试账号，因此不得指向实际工作数据库。可选 `--remote` 仅发送脚本内原创合成文本。

本机开发依赖恢复：`npm ci --prefix frontend`。构建后保留 `frontend/dist`、后端 JAR、锁文件与许可，再执行 `npm prune --omit=dev --prefix frontend`。服务器用已保留镜像回退应用；源码恢复使用现有 Git 基线与提交，先检查新改动，不使用硬重置。
