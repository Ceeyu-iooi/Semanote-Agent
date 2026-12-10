# 协作技能与工具

本目录收录本轮明确调用、用户指定或可由项目资料核实的 24 个技能包，资源摘要见 [manifest.json](manifest.json)。它是项目级资源目录；Codex 自动发现目录仍为用户安装目录。协作者可先读各包 `SKILL.md`，按自己的 Agent 安装方式引用。`tools/vendor-skills.mjs` 只从列出的安装位置更新文本与源码，不扫描账号配置、语料或凭据。

| 用途 | 技能 |
| --- | --- |
| 需求与表达 | vibehub、oil-tone、grill-me |
| 前端工程与审美 | oil-frontend、ui-ux-pro-max、impeccable、unslop |
| 服务器、域名与 Git | 1panel-skills、cloudflare、git-repo-beginner-guide |
| 浏览器、图像与架构 | ego-browser、webapp-testing、imagegen、archify、visualize |
| 安装 | skill-installer |
| BugHunter 检查 | hunt-springboot、hunt-idor、hunt-session、hunt-race-condition、hunt-llm-ai、hunt-cicd、triage-validation、evidence-hygiene |

BugHunter 来源为 [Claude-BugHunter](https://github.com/elementalsouls/Claude-BugHunter)，固定上游提交 `d4a12c91b4b9dc0026747212e355a226a00500db`；[许可与声明](bughunter-licenses/NOTICE) 同时保留。Unslop 由 Damir Sokolovsky（[@heydamir](https://x.com/heydamir)）创作，使用 CC BY 4.0。其他包保留自身许可或许可字段；项目 MIT 许可不替代第三方许可。未附明确再分发许可的包请协作者核对其上游条款，不作重新授权。

未打包二进制启动器、缓存、依赖环境、全局配置和凭据；需要运行时按各包说明从上游安装。第三方技能中的 Python 脚本用于维护技能本身，不是项目业务后端的兼容实现。

`grill-me` 当前只是转调 `grilling` 的入口，本环境没有该执行工具，不能宣称已完成该技能的问询。GitHub、Cloudflare 和图像连接器由宿主提供，不能随 Git 复制登录状态或连接权限。此前聊天的全部技能调用记录未包含在仓库中，因此本目录不声称覆盖无法核实的历史调用。

## 项目工具

| 类别 | 实际工具与入口 |
| --- | --- |
| 前端 | Node.js 24、npm、Vue 3、JavaScript、Bootstrap 5、Vite；`frontend/package-lock.json` |
| 后端与存储 | JDK 21、Maven、Spring Boot 3.5、JDBC、HikariCP、MySQL 8.4；`backend/pom.xml` |
| 智能体 | Node 原生 ESM、JSON/NDJSON 子进程、模型供应商适配、本地契约校验与缓存；`agent/` |
| 本地运行 | `tools/setup.mjs`、`build-web.mjs`、`local-web.mjs`、`download-web-tools.mjs`、`start.bat` |
| 自动检查 | JUnit/Mockito、Node test runner、`verify-web.mjs`、`verify-collaboration.mjs`、`sync-workflow.mjs`、`verify-initialization.mjs` |
| 性能与模型评估 | `benchmark-agent.mjs`、`evaluate-agent.mjs`；仅合成文本，质量需独立金标准 |
| 可视化 | 本地 Archify CLI、`generate-architecture.mjs`、共享设计预览；ego lite 浏览器 |
| 服务器 | Docker Compose、OpenResty、1Panel API、SSH/SFTP、Certbot、Cloudflare DNS |
| 协作与部署 | Git、GitHub PR、GitHub Actions、`deploy/Dockerfile`、`compose.yaml`、`deploy.sh` |

开发依赖使用 `npm ci --prefix frontend` 恢复；交付构建完成后使用 `npm prune --omit=dev --prefix frontend`，保留静态成品、锁文件与许可证。服务器运行镜像不包含 Maven、前端构建依赖或技能包。
