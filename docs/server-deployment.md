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

服务器使用 `X-Frame-Options: SAMEORIGIN`，只允许同源文档被嵌入。开发者中心的设计规范、系统架构、智能体/前/后端/数据库框架和变更记录都在中心内直接内嵌呈现，不再跳转新标签页；Git 时间轴和调用日志同样在中心内。跨站嵌入仍被拒绝。

## 首次安装

从已核验提交检出源码，参照 `deploy/.env.example` 在受限环境文件中设置独立随机凭据。准备 UID 10001 可写的运行目录。配置 1Panel 已有 OpenResty 站点、证书与反向代理，再执行 Docker Compose 构建及启动。不要上传本地 `profile`、真实语料或数据库。

构建使用 Node 24、JDK 21、Maven、Vue/Vite 和 Spring Boot 测试；运行镜像只保留 JRE、Node、Git、后端 JAR、前端成品、智能体及必要许可证。`network: host` 只用于 Linux 构建，解决该服务器 Docker 构建网络无法解析外部域名的问题，不改变运行容器的数据库隔离。

## 自动更新

GitHub Actions 工作流在 `develop` 更新时触发，并串行执行部署：集成分支的每次合并都会自动构建并发布到服务器。`main` 仍是发布基线，release PR 只做版本事实记录，不再承担部署触发；需要固定版本时用 `workflow_dispatch` 手动指定提交。

仓库 Secret 为 `DEPLOY_HOST`、`DEPLOY_USER`、`DEPLOY_KEY`、`DEPLOY_KNOWN_HOSTS`。连接器不提供 Secret 写入接口，本轮使用已登录的 GitHub 设置页写入，并核对四项名称。部署 SSH 公钥在服务器设置为只能执行固定部署入口（`/opt/semanote/actions-entry.sh` 的 `command=` 强制命令，只接受 `/opt/semanote/source/deploy/deploy.sh <40 位 SHA>`），禁用转发和交互终端；不复用登录密码。主机密钥固定后再连接，不关闭主机校验。

`deploy/deploy.sh` 获取 `origin/develop`，核验提交是 develop 祖先、干净检出及互斥锁；先构建和测试，再备份数据库，启动新镜像并检查健康。失败时切回上一应用镜像；数据库不自动降级或删除新增表。备份恢复须先停写、核对目标和新数据，不能把代码回滚当作数据恢复。

切换部署分支时存在一次引导依赖：脚本由服务器检出自身的副本执行，而强制命令只放行那个固定路径，所以从 main 切到 develop 前必须先让磁盘上的脚本变成 develop 版本——在服务器用管理员通道执行 `cd /opt/semanote/source && git fetch origin develop && git checkout -B develop origin/develop`，之后 Actions 触发的自动部署才会通过祖先校验。不要再尝试把脚本通过 `ssh "bash -s"` 内联下发，强制命令会拒绝并输出 `This key only deploys a main revision`。

`deploy/nginx.conf.example` 只是样例，线上反代由 1Panel 管理，站点配置为 `/opt/1panel/www/conf.d/semanote.conf`，不随代码发布。为允许开发者中心同源内嵌，本轮把该文件的 `X-Frame-Options` 从 `DENY` 改为 `SAMEORIGIN`（改前备份 `semanote.conf.bak-20261210`），`docker exec <openresty 容器> nginx -t` 通过后 `nginx -s reload`。修改该文件需要管理员通道，不在 Actions 权限范围内。

首次部署及后续运维凭据保存在本地受忽略资料中，不放入本文件。服务器开放自助注册，注册者直接加入共享团队并可读写全部文本及调用模型。公网实例只能放可公开数据。没有邮件找回密码或组织隔离。

## 测试和恢复

`tools/verify-collaboration.mjs` 仅允许带 `SEMANOTE_ISOLATED_TEST=true` 的隔离环境执行。它会创建合成文本和测试账号，因此不得指向实际工作数据库。可选 `--remote` 仅发送脚本内原创合成文本。

本机开发依赖恢复：`npm ci --prefix frontend`。构建后保留 `frontend/dist`、后端 JAR、锁文件与许可，再执行 `npm prune --omit=dev --prefix frontend`。服务器用已保留镜像回退应用；源码恢复使用现有 Git 基线与提交，先检查新改动，不使用硬重置。

## UIE Mini 候选侧车

`deploy/compose.uie.yaml` 启用同一 Web 网络命名空间中的 UIE Mini，仅监听回环 8089，不发布端口，不挂数据库、项目运行资料或供应商密钥。每次替换 Web 后重建侧车，避免进程留在旧容器的网络命名空间。权重在服务器构建时从官方地址下载并逐个校验，不随源代码分发；运行期不出网取权重。

发布先检查可用内存与 Docker 磁盘，构建不会先停旧应用。UIE 使用[兼容 CPU 的推理实现](../tools/uie/README.md)，不再复用旧 Paddle 镜像。部署仅记录 CPU 是否报告支持 AVX，不把它当作准入条件。镜像构建断网测试通过后，还须在独立网络命名空间内完成真实推理；失败不切换 Web。

健康检查同时核对 Web 数据库入口及 Web 容器经固定回环对合成时间、金额进行一次真实本地推理。侧车探针失败则恢复前一个 Web 镜像，数据库及持久卷不回退。运行期间侧车忙碌或超时自动使用原标注链路。只给请求实体且不超过 1,280 码点的文本提供时间和金额候选。每窗最多 480 码点，重叠 50 码点，最多三窗串行共用 4.5 秒超时，任一窗失败则整篇退回原链路，不直接保存结果，不替换标注供应商。
