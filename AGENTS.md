# dsh-dfy-memory 协作指南

这是 DSH 的记忆与人格数据插件。后端采用 Node.js ESM，设置页使用宿主提供的 React。QQ Bridge 是独立的配套项目。

## 开始工作

- 从仓库根目录执行命令。先看 `git status --short`，保留已有改动和未跟踪文件。
- 以 `package.json`、`cordis.patch.yml` 和当前代码确认实际行为。阶段计划、旧版发布说明中的目标可能尚未落地。
- 区分源码仓库、运行实例和个人数据目录。开发和测试默认用临时目录与虚构数据，避免读取真实聊天、写入正式记忆、发送 QQ 消息或触发计费请求。
- 不将账号、会话标识、凭据、角色正文、私人手记或个人绝对路径写入仓库。报告和截图同样适用。
- 开发、部署、重启和发布分别处理。普通开发任务只改工作区。重构、功能变化和性能优化分开验证。

## 常用命令

要求 Node.js 22 及以上，DSH 版本范围见 `package.json` 的 `engines`。Windows PowerShell 中可用 `npm.cmd`。

| 命令 | 用途 |
| --- | --- |
| `npm ci` | 按锁文件安装开发依赖 |
| `npm run preview:ui` | 在本机独立预览虚构数据，刷新页面重新构建 |
| `npm run build:ui` | 从 ui/ 生成根目录 client.js |
| `npm run check:ui` | 校验生成文件与源码一致 |
| `npm test` | 运行自检、功能套件和 test/ 顶层测试，不包含浏览器回归 |
| `npm run test:ui` | 构建校验及独立浏览器回归 |
| `npm run test:dsh` | 验证本机 DSH 会话作用域 |
| `npm run test:settings` | 使用本机 DSH WebServer 和 React 验证设置页 |
| `npm run test:profile` | 使用临时 DSH Web profile 验证完整集成 |

插件由 DSH 加载，无独立后端启动脚本。当前未配置独立 lint 或 typecheck 脚本。
按实际改动选择检查，说明已跑项目和未验证范围。涉及 Bridge 时将 `TEST_QQ_BRIDGE` 指向配套源码目录，避免遗漏条件测试。

## 按需阅读

修改以下范围前，必须先读取对应文档

| 涉及范围 / 任务 | 先阅读的文档 |
| --- | --- |
| 设置页、前端构建、预览和浏览器测试 | [ui/AGENTS.md](ui/AGENTS.md) |
| index.js、lib/、工具、HTTP 接口和数据存储 | [lib/AGENTS.md](lib/AGENTS.md) |
| 会话绑定、鉴权和隔离 | [docs/session-binding.md](docs/session-binding.md) |
| 提示词组成和注入优先级 | [docs/injection-priority.md](docs/injection-priority.md) |
| 独处、兴趣、成长和反思 | [docs/autonomy-contracts.md](docs/autonomy-contracts.md)、[docs/r6.md](docs/r6.md)、[docs/r7.md](docs/r7.md)、[docs/r8.md](docs/r8.md) |
| 分阶段重构和性能对比 | [docs/maintenance-plan.md](docs/maintenance-plan.md)、[docs/m0-baseline.md](docs/m0-baseline.md) |
| 同步实例、打包与回退 | [CONTRIBUTING.md](CONTRIBUTING.md)、[docs/deployment.md](docs/deployment.md) |

部署说明针对特定配对版本，执行前核对目标和脚本适用范围。不要把升级包中的命令直接当成仓库根目录命令。
