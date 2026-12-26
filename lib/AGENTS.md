# 后端与数据层

本指南也适用于根目录 index.js 的后端改动。命令在仓库根目录运行。

## 代码定位

- index.js 保留 DSH 生命周期与公开导出。data-paths.js 解析目录，memory-facade.js 汇总业务能力。
- plugin-settings.js 管理 profile 绑定路径和本地调参。修改前阅读 [独立模式与旧参数迁移](../docs/m3-settings.md)，保留显式绑定及仅导入白名单参数的约束。
- register-tools.js 控制工具顺序、只读过滤和执行守卫。具体工具在 tools-*.js，toolkit.mjs 提供宿主适配。
- webapi.mjs 集中完成 HTTP 授权和分发。web-*.mjs 分别处理业务请求、响应和存储。session-binding.js 管理会话身份、版本与权限撤销。
- inject-self.js 挂载系统快照与按回合注入，inject-parts.js 组合提示块。injection-plan.js 生成共用计划，turn-injection.js 处理回合、去重和确认。修改前核对 [M4](../docs/m4-injection.md) 与 Bridge 路径。
- memory-store.js 管理记忆读写，window.js 管理上下文窗口。maintenance.js 负责本地调度，修改前核对 [M5 执行方与归档范围](../docs/m5-maintenance.md)。autonomy.js、autonomy-store.js 和 self-review.js 涉及独处状态、持久化与反思。
- solitude.js 管理本地独处资格、中断和租期，reflection-request.js 使用未发布会话和独立模型流。见 [M6](../docs/m6-solitude.md)，测试只提供模拟流。
- web-qq.mjs 处理 [M7 可选 QQ 接口](../docs/m7-qq-link.md)。变更时同时验证配套 Bridge 的加载器、授权和断连回退，覆盖 test/qq-link.test.mjs。
- 后端结构调整保持公开导出、工具名与参数、接口响应、存储格式和前端产物稳定。涉及行为变化时单独补充验证。

## 关键边界

- 只有已绑定的聊天会话应获得记忆工具和自注入。办公、独处和全局作用域不得意外挂载。只读工具模式只放行明确标记为只读的工具。
- 换绑和解绑后，旧会话与旧凭证必须失效。不能只在注册时检查权限。保持面板、管理端与 Bridge 的鉴权路径分离。
- 区分角色卡、记忆和近况。按 [维护计划](../docs/maintenance-plan.md) 核对当前执行方，避免同时注入、重复写入或双重调度。
- 独处的私人正文与可进入聊天的摘要分开处理。检查运行日志和接口返回值是否泄露敏感内容。
- 测试显式传入临时数据根目录、绑定文件和桥接配置。注意 DFY_ 环境变量可能覆盖配置，参考现有测试的隔离方式。

## 验证

- 入口导出、工具定义和路由回归运行 `node --test test/backend-contract.test.mjs`。工具契约有意变更时先核对差异，再更新测试基线。模块布局与配套脚本限制见 [M2 记录](../docs/m2-backend.md)。

- 绑定和接口可先跑 `node --test test/session-binding.test.mjs test/session-http.test.mjs`，再跑 `npm test`。
- 按变更范围选用 test/autonomy.test.mjs、test/injection-priority.test.mjs、test/runtime-log.test.mjs 和情绪兼容测试。
- 涉及宿主挂载、权限或系统提示词时跑 `npm run test:dsh`。涉及完整宿主认证和会话流程时补跑 `npm run test:profile`。
- 配套源码和宿主模块位置见 [README](../README.md)。未配置 Bridge 条件测试或缺少 DSH 时，明确说明覆盖缺口。
