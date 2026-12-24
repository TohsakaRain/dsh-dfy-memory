# M2 后端拆分与验收

以 76d2cfc 为拆分前版本，保留插件和 HTTP 两个公开入口。未改变设置页、数据格式、Bridge 的职责或注入开关。

## 模块定位

| 入口或模块 | 责任 |
| --- | --- |
| index.js | DSH 生命周期、服务挂载和历史导出。桥接配置定位仍相对插件根目录计算 |
| lib/data-paths.js、memory-facade.js | 目录解析和业务对象组装 |
| lib/register-tools.js | 统一工具顺序、只读过滤、执行时授权和追踪 |
| lib/tools-*.js、work-projects.js | 九组工具与作品项目校验。窗口原文阅读记录只在单次注册内共享 |
| lib/webapi.mjs | 本机检查、面板准入、管理和桥接鉴权、路由分发与日志 |
| lib/web-sessions.mjs | 绑定及独处操作，异步读取请求体后保留原有权限复核 |
| lib/web-settings.mjs、web-prompt.mjs、web-maintenance.mjs | 设置、注入计划和维护 |
| lib/web-paths.mjs、web-storage.mjs、web-state.mjs、web-http.mjs | 目录操作、文件与配置、状态汇总、请求响应辅助函数 |

新增模块放在 lib/ 直属目录，适配现有同步与配对构建脚本。同步时须同时携带入口与所有依赖。旧版 prepare-injection-update.mjs 针对特定历史差量，文件清单不包含 M2 新模块，不能用于交付这一版。未运行部署脚本。

## 验证

- index.js 缩至 263 行，lib/webapi.mjs 缩至 128 行。拆出的文件最大 297 行。前端文件与起始版本一致。
- 使用配套 Bridge 源码运行 npm test，57 项通过。新增 test/backend-contract.test.mjs 覆盖入口导出、49 个普通及 17 个只读工具的定义摘要、念头日志与面板拒绝路径。
- test:dsh、test:settings、临时 profile 的 --m0 --ui 联合测试通过。5 个显式释放的独处会话均未残留。控制器归档后仍可见 Agent，与 M0 一致。
- check:ui 通过。npm pack --dry-run 检查包含所有 lib/ 运行模块。
- 额外使用本机 TypeScript 的 checkJs 检查，项目未配置后端类型检查，未通过。拆分前后诊断总数为 239 和 249，增加的诊断均为已有的 node:fs、node:path 类型声明缺失在多个文件中重复出现。未在结构调整中加入类型依赖。

## 性能

用 node scripts/m0-baseline.mjs 重放 [M0](m0-baseline.md)，每批预热 10 次、采样 100 次，共 3 批。[本次原始样本](m2-backend.json) 使用 Node 24.22.1。下表为合并 p95，单位毫秒。

| 场景 | 典型 M0 | 典型 M2 | 五倍 M0 | 五倍 M2 |
| --- | ---: | ---: | ---: | ---: |
| 检索 | 0.54 | 0.81 | 2.17 | 2.55 |
| 自注入重算 | 4.10 | 4.78 | 7.84 | 6.86 |
| 状态往返 | 7.20 | 7.66 | 11.06 | 12.80 |
| 注入计划往返 | 7.22 | 9.76 | 15.75 | 14.41 |
| 领取并提交休息 | 15.89 | 12.79 | 13.76 | 14.42 |

典型库注入计划 p95 上升 2.54 毫秒，五倍库下降 1.34 毫秒。没有连续两批同时增加超过 10% 和 5 毫秒。机器负载没有严格固定，不能从单次差异判断原因。未执行真实模型调用。
