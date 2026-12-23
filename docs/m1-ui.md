# M1 设置页开发与验收

2026-12-23。源码在 ui/，DSH 继续加载包根目录的 client.js。构建只写入这个文件。正式运行时由 DSH 提供 React，独立预览用的 React、React DOM、Playwright 和 esbuild 都在开发依赖里。

## 日常开发

在仓库根目录执行，Node 22 或更新版本。首次准备开发环境运行 npm ci。

~~~powershell
npm.cmd run preview:ui
~~~

打开终端打印的 127.0.0.1 地址。修改 ui/ 源码后刷新页面即可重新构建预览，Ctrl+C 停止。预览使用虚构会话、记忆、手记和模拟接口，刷新后恢复初始值。不会打开真实目录或连接 DSH、Bridge。修改预览宿主和模拟数据后需要重新运行预览命令。

| 修改内容 | 源码位置 |
|---|---|
| 设置插槽、宿主 React | ui/entry.js、ui/react.js |
| 请求前缀、面板请求头、错误提示 | ui/api/settings.js |
| 导航、加载、跨页信息 | ui/panel.js、ui/use-overview.js |
| 主题、表单样式、提示、统计卡 | ui/styles/、ui/components/ |
| 绑定、状态、目录、参数、注入、日志、介绍 | ui/pages/ 下各自的文件 |
| 独处近况、建议、联系、分享、兴趣、念头、成长、反思、历史、手记 | ui/pages/autonomy/ |
| 虚构数据、浏览器测试与截图比较 | test/ui/ |

目录、记忆参数和注入的 Hook 始终由面板调用，以保留未保存的输入。切到对应标签才读取参数和注入设置。日志和独处页沿用原有挂载行为。新增接口需先在后端单独定义并测试。页面通过 jget、jpost 访问设置接口。构建器拒绝打包 ui/ 外的模块，React 由 DSH 工厂解析。

## 构建与验证

~~~powershell
npm.cmd run build:ui
npm.cmd run test:ui
npm.cmd run check:ui-only -- f9f7289
node test/ui/compare.mjs f9f7289
~~~

- build:ui 生成 client.js。请把源码与生成文件一起提交。从实例同步后端的脚本已跳过 client.js。
- test:ui 先调用 check:ui，比对内存重建结果和磁盘产物，忽略 CRLF 差异，再使用本机 Edge 测试。测试截图存放在 artifacts/ui/。可用 TEST_BROWSER_CHANNEL 指定已安装的浏览器渠道。
- check:ui-only 比对指定提交的 index.js、lib/、cordis.patch.yml 及包运行配置。省略提交时以 HEAD 为基准。后续 UI 任务请使用各自的起始提交。
- compare.mjs 使用同一浏览器和模拟数据对比指定 Git 提交的 client.js 与当前源码构建，覆盖 1000、390 像素宽度下的七个标签页。只对可信本地提交运行。视觉变更时可检查 artifacts/ui/ 中保存的差异截图。

完整集成测试沿用 README 的 test:settings 和 test:profile。性能回放执行 node scripts/verify-dsh-settings.mjs --m0，结果在仓库根目录 m0-ui.json，重复采样时先保存上一批。

## M1 验收结果

- 26 个前端源文件，最大文件 directory.js 共 226 行。原始 client.js 共 1091 行。构建产物从 62,461 增至 67,403 字节，增加约 7.9%。产物包含构建器生成的模块包装，未压缩。npm pack 预检确认只包含前端产物，不携带前端源码、预览或测试依赖。
- 插件后端文件与运行配置对比 f9f7289 无变化，Bridge 预设对比 d20e976 无变化。52 项原有测试通过。真实 DSH 作用域、设置插槽与完整临时 Web profile 测试通过。
- 14 张模拟页面截图与原版逐字节一致。初次加载错误、重试、目录检查、三种草稿跨页保留、保存时重复点击、日志翻页和查看私人手记通过。模拟环境还校验请求头、路径、读写顺序和写入内容。
- [三批回放记录](m1-ui-samples.json) 使用 [M0](m0-baseline.md) 的工具和口径。真实本机及模拟接口每批各 217 次请求，写入次数及开关请求体与基准一致。每批 50 次重新挂载后，DOM 节点保持 126，监听器保持 148，强制 GC 前后比较采用两次 GC 后的堆读数，净增约 0.39 MiB。

| 本机接口，毫秒 | M0 | M1 第一批 | 第二批 | 第三批 |
|---|---:|---:|---:|---:|
| 导航至可操作中位数 | 132.1 | 127.6 | 137.2 | 127.1 |
| 重新挂载 p95 | 31.2 | 31.3 | 37.6 | 26.0 |
| 开启自注入中位数 | 25.0 | 25.0 | 25.1 | 25.0 |

第二批重新挂载 p95 高出 6.4 ms，第三批回落。开发中的一次首次开启耗时 168.7 ms，最终三批每次开启均不超过 31.3 ms。未观察到连续两批达到 M0 告警线。样本受浏览器帧调度和同机负载影响，不能据此认定性能提升。M0 长测单独跟踪，不纳入上述 UI 验收。
