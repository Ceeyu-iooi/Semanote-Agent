# 多用户协作契约

2026-12-10 用户授权公网服务器、多用户任务分配、提交和验收。技术栈与十一层标注契约不变；此前单人范围记录作为历史保留。

2026-12-11 用户授权统一工作区权限：所有已登录成员均可管理文本、导入、编辑原文、生成候选、保存、查看历史、导出、统计、模型配置与开发者资料。只有账号管理与派发任务保留管理员权限。任务的提交、退回和验收仍由指定参与者执行，不能自行验收自己的提交。浏览器不保存账号凭据；服务端会话通过 HttpOnly、Secure、SameSite=Strict Cookie 传递，有效期 8 小时，注销立即失效。

每份文本当前只有一个协作任务。分配必须选择不同的标注员与验收员，重复分配返回 409；本轮不实现多租户、多项目组织或任意跨任务转派。

| 当前状态 | 操作者 | 动作 | 结果与约束 |
| --- | --- | --- | --- |
| 待标注 assigned | 指定标注员 | 保存、提交 | 提交须存在当前修订的保存快照，转 submitted |
| 待验收 submitted | 指定验收员 | 通过 | 转 accepted，保留提交快照 |
| 待验收 submitted | 指定验收员 | 退回 | 必须填写意见，转 returned |
| 已退回 returned | 指定标注员 | 修正、保存、重提 | 新提交再次固定保存快照 |
| 已通过 accepted | — | 查看、导出 | 提交快照不可变；共享工作区的新保存不改动此快照 |

所有成员均可维护工作区原文；验收入口始终打开任务绑定的提交快照，不以当前工作区内容替代已提交版本。原文变化后的旧标注保持历史身份。

新增接口均位于 `/api/v1`：`auth/me`、`auth/register`、`auth/login`、`auth/logout`；`users`；`assignments`、`assignments/{id}/transition`、`assignments/{id}/events`。成员使用只含供应商 id、名称、模型与密钥是否配置的 `/models`；完整供应商设置（仅返回 hasApiKey，不返回密钥）、调用日志及 Git 信息向所有登录成员开放。

转换请求包含 `rowVersion`、`action` 与可选 `note`；提交并发通过行锁和版本检查，只允许一个请求成功。快照保存也在同一数据库事务内锁定任务，使并发提交与保存按确定顺序固定快照；提交后仍能共享保存新版本，但不能修改任务已固定的旧快照。事件记录包括操作人、前后状态、快照、意见与时间。

数据库增加 `workspaceUser`、`workspaceSession`、`annotationAssignment`、`assignmentEvent`，仅加表，不改写原有修订与快照。密码为独立盐值的 PBKDF2-HMAC-SHA256 摘要，数据库只保存会话令牌摘要。首次服务器启动的管理员密码由 `SEMANOTE_BOOTSTRAP_PASSWORD` 提供，不使用公开默认密码。

## 2026-12-13 成员管理

启用认证时将旧 annotator、reviewer 账户归为 member。admin 与 member 均可通过 GET /api/v1/team 查看在用成员。标注和验收是每项任务的分工，两人必须不同。

管理员通过 POST /api/v1/users/{id} 更新其他成员的 username、role 和可选 password。remove 为 true 时停用账号，保留历史及账号名，有未完成任务时拒绝停用。变更后该成员原会话失效。POST /api/v1/assignments/batch 接受 documentIds、assigneeId、reviewerId，每批 1 至 100 份，任一冲突整批回滚。

自助注册只创建普通成员，直接加入唯一共享工作区。管理员仍独占既有账号管理和任务派发。
