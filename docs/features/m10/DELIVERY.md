# 公共执行约束、验证与交付

[计划](PLAN.md) · [验收矩阵](TEST-CASES.md) · [进度](PROGRESS.md)

## D01 开发和数据边界

命令均供下一轮开发使用。开工复核 PLAN 的两个工作树，新增内容叠加在现状上。若某文件有冲突，只阻塞该文件影响的任务。插件根下执行 PowerShell，Bridge 命令另标。使用 Node.js ≥22 且能加载 `node:sqlite` 的版本，规划环境为 Node v24.22.1、npm 11.19.1。仅用锁文件规定的现有依赖，无需新增包。未安装时先在隔离开发工作区用 `npm.cmd ci`，不得覆盖用户正在使用的依赖。运行时保持惰性加载，缺 SQLite 时新功能明确不可用，不能回落到旧侧写同一天。

只允许临时数据根、测试绑定、假模型流、模拟 OneBot 和隔离宿主。禁读写正式聊天、真实账号、个人档案、生产令牌，禁真实计费、发信和部署。测试断言可用虚构字符串，工作区文档和证据不留个人路径、会话标识、真实正文、凭据、原始异常或截图隐私。跟踪只记录白名单事件、原因枚举、计数和耗时。保留工具名、参数、注册顺序、只读过滤和执行时授权。不得在办公、全局或私有模型会话挂载工具和人格。依照现有绑定撤销机制，在进入、异步返回和持久化前重新核验。所有示例路径相对仓库或临时根，日期沿用本地日界，不信任用户提供的任意路径。

## D02 HTTP 共同约定

沿用 `lib/webapi.mjs:handleApi` 与 `lib/web-http.mjs:readBody`。面板须 loopback、真实 `/api/dfy-memory/panel/` 前缀、`panelAdmission(req,peer)==='accepted'`、当前有效绑定，`x-dfy-panel: settings` 仅用于标识。管理员 key、Bridge grant 或前端自报身份不能替代面板准入。读完 body 后核对 grant、revision、personaId、chatSessionId，写前再核验。GET 不产生写副作用。面板响应 `Cache-Control: no-store`，POST 只接受 `application/json`，chat-settings 4 KiB、roles 512 KiB。HTTP 200 成功，401 登录失效，403 非本机、来源不符、越权、只读写操作或绑定过期，415 内容类型不符，503 宿主未就绪。角色 GET 沿用 403。格式或超限 400，若现有解析器先断开，前端按请求失败处理。沿用 `{ok:false,error:"绑定已变更"}`，新设置业务错误额外带 code，详见 A4。不得回显输入或凭据。

Bridge 只走既有非面板路由，沿用 `x-dfy-session`、`x-dfy-grant`、`x-dfy-revision` 三项实时校验及各路由体积和来源限制。入站 QQ 还须核对 owner peer。面板与 Bridge 不得互相代发授权请求。原有不属于本次修改的接口保持行为。

## D03 UI 和异步约定

沿用宿主 React、`ui/api/settings.js:settingsApi` 的 jget/jpost 和拒绝重定向策略。只改 `ui/` 再构建根 `client.js`。请求记录 generation、递增 sequence、绑定快照，角色写再带卡 id 和版本。组件卸载、换绑、切卡或后发请求使前一次失效。旧请求的成功、异常及 finally 均不得改新数据、错误和 busy。写请求先同步置 inFlight，再禁用冲突按钮，完成后只释放自己的锁。切页保留同绑定未保存输入。绑定失效先清除内存、取消请求和预览，不把草稿、凭据和角色内容放进持久浏览器存储。加载、未配置、已暂停、只读、失败、重试有可识别的中文提示。

<a id="d04"></a>
## D04 证据规则

[PROGRESS](PROGRESS.md) 每次只更新对应行并追加历史，记录计划版本、实际短提交、修改的相对文件、C 编号、命令、环境、结果、跳过与恢复路径。红灯用例先在基线复现并记录可观察差异，再修复。不能把模拟流、历史报告或脚本退出 0 当成全部验收。每项须有 C 行的结果与副作用断言。宿主不可用只影响 T15 和对应交付声明。开发完成且必要验证未跑标 UNVERIFIED，未能开工标 BLOCKED。T16 可完成离线交接，T15 未通过时不得标记整体可上线。

## 验证命令

### V0 每次开始

在不继承正式凭据、代理、`DFY_*`、`NODE_OPTIONS`、`NODE_PATH`、`TEST_DSH_ELECTRON`、`A5_SOAK` 和 `A5_REAL_TIMER` 的新 PowerShell 进程中执行。若检测到覆盖环境先换隔离进程，勿打印值。缺配套仓时暂不设其变量，条件测试列为未验证。

```powershell
git status --short
git branch --show-current
git rev-parse HEAD
git -C ../qq-bridge status -sb
git -C ../qq-bridge rev-parse HEAD
node --version
npm.cmd --version
node --input-type=module -e "import {DatabaseSync} from 'node:sqlite'; console.log(typeof DatabaseSync)"
$env:DSH_HOME = (New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ('dfy-m10-' + [guid]::NewGuid().ToString('N')))).FullName
$env:TEST_QQ_BRIDGE = (Resolve-Path ../qq-bridge).Path
$env:TEST_DSH_DESKTOP = (Get-Location).Path
$env:TEST_BROWSER_CHANNEL = 'msedge'
```

`TEST_DSH_DESKTOP` 仅用于解析仓内 Playwright。测试自行创建子目录与虚构夹具。以下 V1–V7 都是已有入口，任务注明“新增”的测试文件在该任务创建后才可执行。逐命令检查退出码与测试断言，任何失败单独记录。

### V1 上下文组与采集组

```powershell
node --test test/summary-address.test.mjs test/partial-archive.test.mjs test/backend-contract.test.mjs
node --test test/chat-sources.test.mjs test/chat-restore.test.mjs test/chat-observer.test.mjs test/chat-origin.test.mjs test/chat-qq.test.mjs test/chat-recovery.test.mjs test/runtime-log.test.mjs
```

### V2 归档及隔离

```powershell
node --test test/maintenance.test.mjs test/partial-archive.test.mjs test/qq-link.test.mjs test/session-binding.test.mjs test/session-http.test.mjs test/daily-diary.test.mjs test/solitude.test.mjs
```

### V3 情绪与总览

```powershell
node --test test/emotion-compat.test.mjs test/feelings.test.mjs test/commitments.test.mjs test/state-overview.test.mjs test/state-overview-writer.test.mjs test/autonomy.test.mjs test/personality.test.mjs test/works-categories.test.mjs
```

### V4 编辑器

本机已有 Edge 和项目 Playwright。先构建后核对。需要手动查看时在另一隔离窗口执行 `npm.cmd run preview:ui`，只开脚本显示的本机虚构预览地址。以 1280 和 390 像素宽分别做相关 C 行，完成后停止预览。

```powershell
npm.cmd run build:ui
npm.cmd run check:ui
npm.cmd run test:ui
```

### V5 Bridge 配套

从插件根进入配套仓，结束后返回。只用本地依赖与脚本自建的测试数据。

```powershell
Push-Location ../qq-bridge
try {
  node scripts/test-chat-outbox.mjs
  node scripts/test-delivery-regressions.mjs
  node scripts/test-role-self.mjs
  npm.cmd run test:bridge-plugins
  npm.cmd run test:audit
} finally { Pop-Location }
```

### V6 角色与送达

```powershell
node --test test/plugin-roles.test.mjs test/role-panel.test.mjs test/role-injection.test.mjs test/personal.test.mjs test/injection-priority.test.mjs test/turn-injection.test.mjs test/backend-contract.test.mjs test/session-http.test.mjs
```

### V7 最终离线回归

V0 后在插件根执行。另跑 V5、T14 专项。`npm.cmd test` 包含自检、功能和角色套件及 `test/*.test.mjs`，不覆盖浏览器。`git diff --check` 不覆盖未跟踪文件，新增文件另查内容与尾空格。无独立 lint/typecheck 脚本。

```powershell
npm.cmd test
npm.cmd run check:ui
npm.cmd run test:ui
git diff --check
git status --short
git -C ../qq-bridge diff --check
git -C ../qq-bridge status --short
```

<a id="t14"></a>
## 【T14 接管和回退的离线演练】

- **目标及依赖** R03、R16，依赖 T04、T05、T06。真实切换另行授权。
- **阅读入口** [A5](../../m8-a5.md)、`scripts/a5-schedule.mjs:rehearsalSchedule`、`lib/chat-comparison.js:compareArchiveDay`、`test/chat-a5.test.mjs`、`test/chat-cutover.test.mjs`、[归档设计](ARCHIVE.md)。
- **修改边界** 新增 `test/chat-handoff.test.mjs`，可补上述两个测试文件和 `docs/m8-handoff.md` 的 M10 补充说明。旧演练结果留存，禁止把模拟签发端接到生产、删除正式旧档、修改实例或默认启用。
- **实现步骤**
  1. 临时旧版先产生日文件和手写摘要，记录范围、日期、计数、散列、队列及执行方。用相同虚构输入在隔离副本演练新链，逐条比方向、时间、来源和终态，列出真实差异及未决项。两侧不得对同一正式目录写入。
  2. **拟定上线顺序** 为先备份和验证可恢复性，再准备配套队列和兼容版本，确认绑定、旧档可见范围与切换日。选本地零点边界，暂停旧滚动、核对最后成功水位和未投递事件，在临时副本显式启用插件采集和唯一维护方，QQ 路径再启用 Bridge 投递。新日从确认边界开始，旧日只读保留。若 journal 含早于边界的既有数据，先列出差异，在隔离副本验证范围，未确认不切。禁用默认付费。持续入站只能由一侧持有投递责任，不得将旧队列重新标成新授权。
  3. 模拟中途撤权、回执乱序、提交丢确认和积压。未确认的来源、未知发送、过期缺口、容量冲突和平台更正缺证据均阻止正式验收。临时演练可保留失败现场和恢复报告，不推断平台已提供更正凭据。真实写满、断电不在本期。
  4. **回退演练** 先停后台和新写入，记录边界，保留队列和 SQLite、Markdown、卡库快照。核对新侧独有记录是否可恢复后才让旧侧从明确边界单写；若仍有无法归属事件保持暂停。旧版本不会理解新范围、副本、background 和 schema 2，禁止直接降级覆写。每次重新演练校验新旧目录和审计计数，禁止重复发送。
- **验证** C64–C67，V0、V5 及下列插件根命令。A5 专项只证明原有演练，新文件必须直接走 T03–T06 服务。长测单列耗时，未完成报告未验证。

```powershell
node --test test/chat-handoff.test.mjs test/chat-a5.test.mjs test/chat-cutover.test.mjs
$env:A5_SOAK = '1'
try { node --test --test-name-pattern="A5 sustained" test/chat-cutover.test.mjs } finally { Remove-Item Env:A5_SOAK }
$env:A5_REAL_TIMER = '1'
try { node --test --test-name-pattern="A5 scheduled" test/chat-cutover.test.mjs } finally { Remove-Item Env:A5_REAL_TIMER }
node --test --test-name-pattern="A5 scheduled month" test/chat-a5.test.mjs
```

- **完成条件**
  - [ ] 离线接管与回退均有可重放证据，未决项不会静默转成功，生产开关未动。

<a id="t15"></a>
## 【T15 宿主矩阵与 M9 复验】

- **目标及依赖** R17，依赖 T07、T09、T13、T14。规划时 `TEST_DSH_MODULES`、`FIXTURE_DESKTOP` 未提供，BLOCKED。可继续 T16。
- **阅读入口** [M9 C25–C27](../m9/TEST-CASES.md)、[临时桌面](../../m8-a2-qq.md)、`scripts/verify-dsh-profile.mjs`、`scripts/verify-a2-desktop.mjs`、`scripts/verify-solitude-profile.mjs`。
- **修改边界** 只补上述脚本的隔离断言、必要的 `scripts/verify-chat-profile.mjs` 与 PROGRESS。失败按来源退回对应任务，M9 宿主构造缺陷需先记录实际失败步骤。禁止对安装目录试错或放宽隔离。
- **实现步骤** ① 为 `0.2.1-rc.3` 和 `0.4.0-rc.1` 分别准备临时空 profile 和已核对版本的程序副本。外部显式设 `TEST_DSH_MODULES` 指向对应副本 `dsh/node_modules`。绝不让脚本回落到用户目录。② 两版各运行以下 Web 组，区分已加载/已卸载，模拟成功、忙碌及非法工具流。③ 在 0.4.0-rc.1 额外设置 `FIXTURE_DESKTOP` 为系统临时目录直接子目录、名字符合 `^dfy-a2-desktop-\w+$` 的可丢弃解包副本，按脚本检查包版本、electron 和无 app.asar 条件。只在该副本执行桌面组。④ 补实际设置页保存、角色预览及跨日读取探针，按版本分列结果。
- **验证** C68–C70，V0 后插件根。以下命令均须确认上述对应环境，不满足则跳过并记录。

```powershell
# 两版各一次
npm.cmd run test:dsh
npm.cmd run test:settings
npm.cmd run test:profile
node scripts/verify-dsh-profile.mjs --ui --a1 --qq --solitude
node scripts/verify-dsh-profile.mjs --stored
node scripts/verify-dsh-profile.mjs --ui --p3
node scripts/verify-dsh-profile.mjs --ui --standalone
# 仅隔离桌面 0.4.0-rc.1
node scripts/verify-a2-desktop.mjs
node scripts/verify-a2-desktop.mjs --a5
```

- **完成条件**
  - [ ] 两版 Web 及指定桌面证据齐备。任一缺失不得把 M9 遗留或 T15 记为通过。

<a id="t16"></a>
## 【T16 离线交接】

- **目标及依赖** R18，依赖 T07、T09、T13、T14。T15 只影响宿主及上线结论。
- **阅读入口** PLAN、D01–D04、`README.md`、`docs/daily-records.md`、`docs/m8-role-cards.md`、`docs/m5-maintenance.md` 和两仓状态。
- **修改边界** 更新上述使用说明、`docs/m8-handoff.md` 及 PROGRESS。业务修正退回原任务。禁止改版本号、锁文件、实例、打包或提交。
- **实现步骤** 先对照 A4/A5、E2/E4、P2/P4 更新启用条件、费用、旧档访问、升级回退、隐私和维护者政策。然后执行 V7，核对配套与长测记录。逐项汇总未验证、偏差、风险及重试条件。
- **验证** C71–C72，V7 及 V5，比较工作树与 PLAN 初始清单，手查旧路径、开关、称呼与实际 UI 说明。
- **完成条件**
  - [ ] 所有离线结果和未验证项可追踪，保留用户已有改动，文档没有误称正式启用或已完成宿主验证。
