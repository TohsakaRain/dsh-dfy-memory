# 后端与数据层

本指南也适用于根目录 index.js 的后端改动。命令在仓库根目录运行。

## 代码定位

- index.js 的 apply 负责 DSH 生命周期，resolvePaths 解析数据目录，createMemoryFacade 汇总业务能力，registerTools 注册工具。
- webapi.mjs 处理 HTTP 路由及授权。session-binding.js 管理会话身份、版本与权限撤销。toolkit.mjs 提供工具注册适配。
- inject-self.js 接入 DSH 系统提示词，inject-parts.js 负责提示块组合。修改一条路径时核对另一条路径的实际覆盖范围。
- memory-store.js 管理记忆读写，window.js 管理上下文窗口。autonomy.js、autonomy-store.js 和 self-review.js 涉及独处状态、持久化与反思。
- 后端结构调整保持公开导出、工具名与参数、接口响应、存储格式和前端产物稳定。涉及行为变化时单独补充验证。

## 关键边界

- 只有已绑定的聊天会话应获得记忆工具和自注入。办公、独处和全局作用域不得意外挂载。只读工具模式只放行明确标记为只读的工具。
- 换绑和解绑后，旧会话与旧凭证必须失效。不能只在注册时检查权限。保持面板、管理端与 Bridge 的鉴权路径分离。
- 区分角色卡、记忆和近况。按 [维护计划](../docs/maintenance-plan.md) 核对当前执行方，避免同时注入、重复写入或双重调度。
- 独处的私人正文与可进入聊天的摘要分开处理。检查运行日志和接口返回值是否泄露敏感内容。
- 测试显式传入临时数据根目录、绑定文件和桥接配置。注意 DFY_ 环境变量可能覆盖配置，参考现有测试的隔离方式。

## 验证

- 绑定和接口可先跑 `node --test test/session-binding.test.mjs test/session-http.test.mjs`，再跑 `npm test`。
- 按变更范围选用 test/autonomy.test.mjs、test/injection-priority.test.mjs、test/runtime-log.test.mjs 和情绪兼容测试。
- 涉及宿主挂载、权限或系统提示词时跑 `npm run test:dsh`。涉及完整宿主认证和会话流程时补跑 `npm run test:profile`。
- 配套源码和宿主模块位置见 [README](../README.md)。未配置 Bridge 条件测试或缺少 DSH 时，明确说明覆盖缺口。
