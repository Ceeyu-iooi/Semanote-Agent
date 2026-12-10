# JavaScript 智能体

先读根 AGENTS.md 与 docs/annotation-contract.md。本目录是 0.1.1 起活动智能体，Node.js 24 原生 ESM，无运行时第三方依赖；Java 后端通过固定的本地 Node.js 进程调用。

- 独立运行通过 JSON/NDJSON 管道收发，不执行原文或模型输出；凭据来自本地配置，不写命令行或回执。
- 所有位置为 Unicode 码点，原文无损；模型候选经本地转换和依赖校验后才可保存。缺失信息不虚构。
- 合并推理、分块和缓存均需保留出处；缓存隔离供应商/端点/凭据摘要/模型/规则/参数/任务/文本。缓存文件只放 profile，不公开。
- 日志只记元数据和实际 usage，缓存缺失值是未知；失败不自动重试或切换供应商。
- 本轮百炼仅发送原创合成文本。旧 DeepSeek 真实样本授权不扩展；无人工标准不报告真实语料准确率。

- 自动情感/意图/语义必须完整覆盖非空白原文，人工局部标注不受此覆盖约束。损坏缓存按未命中处理，不自动重试。词性重试固定已保留的分词，实体按具体出现语境定位。

- 远程前缀缓存（`prompts.js` 2.8.0 起）：`systemPrompt` 必须与任务选择无关，`promptForTasks()` 恒返回同一文本；任务选择只放在 user 消息末尾，user JSON 字段顺序固定为 `text → sentences → semanticSegments → segmentation → tasks`，改序会破坏供应商前缀复用。`chunkLimit` 只由 `tokenBudget` 决定（`tokensPerChar` 固定 10），不同任务选择对同一原文必须产生相同分块边界。新增或修改 prompt 内容后必须升 `promptVersion`，并同步 `cacheIdentity` 里的规则版本；命中率口径为 `cachedTokens / promptTokens`（`cache: "local"` 不计入分母），`stablePrefixTokensEstimate` 只是估算，不能当计费或验收数字。

- 原文分段（`paragraphs`）规则：强边界只有换行（`\n`、`\r\n`、`\r` 一律视为换行）和句末标点（`。！？!?；;`，其后的 `”’」』）】` 等收尾符号归入本段）；semantic 起点只是弱边界，须与强边界重合或两侧片段分别不短于 60/20 个码点才切分，禁止在句中切断短句。空白区段并入相邻段（文首空白并入首段、文末空白并入末段），输出不得有空段或纯空白段；因此首段可能保留原文前导空白、末段可能以换行结尾，这是无损覆盖的必要例外，其余段落一律不以空白开头。单段超过 800 码点时在其前 320–800 码点区间回退到最近的 `，、：,:` 软切点，全程按码点推进、不用 UTF-16 下标截断。各段保留分隔符（换行符归入其前的段落），保证 `join(itemText) === 原文`；`contract.js` 的逐段码点比对与完整覆盖校验不放宽。前端视觉换行只取 `paragraphs` 边界（`frontend/src/annotationPresentation.js` 的 `visualBreaks`），semantic 层只在段内高亮，不产生换行。
