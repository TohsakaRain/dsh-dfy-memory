# M9 开发计划 v1 · 独处会话、摘要称呼与状态总览

这是 DeepSeek 的唯一入口。先读本页第 1–3 节和 [验收用例及命令](TEST-CASES.md)，按任务链接执行，更新 [PROGRESS.md](PROGRESS.md)。v1 首次规划，仅完成静态核对，未开发、未跑业务验证。M9 独立编号，不改变 [M8 的执行记录](../m8-remaining/PROGRESS.md)。以后修订递增版本，写明原因、受影响的 T 和重验的 C，保留原编号与证据。

## 1. 任务顺序

| 编号 | 目标 | 对应需求 | 前置任务 | 任务位置 | 验收用例 | 初始状态 |
| --- | --- | --- | --- | --- | --- | --- |
| T01 | 复现独处创建失败，细分失败位置 | R01、R02 | 无 | [独处诊断](#t01) | C01–C04 | TODO |
| T02 | 按证据修正私有会话构造，保护日记与额度 | R02、R03 | T01 | [兼容与恢复](#t02) | C05–C09 | TODO |
| T03 | 解除日、周、月摘要的固定称呼 | R05、R06 | 无 | [摘要](#t03) | C10–C14 | TODO |
| T04 | 将分散状态投影为可读的 Markdown | R07、R08 | 无 | [内容与口径](#t04) | C15–C19 | TODO |
| T05 | 接入状态刷新，保护已有文件和目录切换 | R08、R09 | T04 | [导出与恢复](#t05) | C20–C24 | TODO |
| T06 | 双版本 Web、桌面和实际加载路径隔离复核 | R01、R02、R03、R04 | T01、可丢弃程序副本 | [宿主矩阵](#t06) | C25–C27 | BLOCKED |
| T07 | 合并验证、交接与回退说明 | R10 | T01、T03、T04、T05，汇总 T02、T06 已取得的证据 | [收尾](#t07) | C28、C29 | TODO |

先做 T01。T03 和 T04 可独立开工。T06 取得任一套合规环境即可开始其基线验证，把首个失败证据交给 T02，候选实现完成后用同一环境复测。T02 不等待 T06 整项完成。缺副本时允许先完成 T07 的离线部分并列明缺口，不能宣称独处已修复或 M9 全部通过。

## 2. 基线、边界与阅读顺序

所有代码路径相对插件仓库根。先在此运行以下命令，保存两仓现状摘要，确认未意外丢失新增文件。禁止用重置、切分支或覆盖整个文件的方式恢复基线。

```powershell
git status --short
git branch --show-current
git rev-parse HEAD
git -C ../qq-bridge status --short --branch
git -C ../qq-bridge rev-parse HEAD
```

| 工作树 | 规划时分支与 HEAD | 相关未提交内容与影响 |
| --- | --- | --- |
| `.` | `0.16.0` · `3b2bf6838be97874cbb588f6ff356a0f0d21138d` | `lib/reflection-request.js` 已有双版构造改动，HEAD 仅用旧路径。`index.js`、`lib/memory-facade.js`、`lib/maintenance.js`、`lib/runtime-log.mjs`、`lib/webapi.mjs`、宿主脚本、README 与交接文档均有在途修改。`scripts/verify-solitude-profile.mjs`、`scripts/verify-a2-desktop.mjs`、归档模块与多项测试、`docs/features/` 尚未跟踪。保留角色卡、作品、主题、模型选择删除等现状 |
| `../qq-bridge` | `plus-v0.1.0` · `024a8e866bb33ba44be40939531cf3a6bc00e932` | 领先跟踪分支 4 个提交。`src/bridge.js`、`src/mcp-snowluma-safe.js`、`bridge-plugins/_host/`、控制台与测试已改，`src/chat-outbox.js`、`src/role-self.js` 及对应测试未跟踪。仅作配套离线验证，M9 不改 Bridge |

- 公共必读 [根指南](../../../AGENTS.md)、[后端指南](../../../lib/AGENTS.md)、[项目说明](../../../README.md)、[脚本与引擎](../../../package.json)、[加载配置](../../../cordis.patch.yml)、[会话隔离](../../session-binding.md)、[M8 交接](../../m8-handoff.md)。用 `git diff -- lib/reflection-request.js` 核对差异。保留未跟踪文件，给拟改文件在临时目录做只含源码的起始快照，按实际工作树开发。发生漂移先在进度中说明。
- 仅在工作区和独立临时目录开发，所有运行数据、profile、模型流、账号、会话和 OneBot 都用虚构夹具。禁止读取真实 profile、配置、聊天、角色卡、手记或日志，禁止访问正式实例、发 QQ、调用付费服务、部署、重启正式进程、暂存、提交、推送。报告不含个人路径、凭据、标识、异常原文或私人正文。生产版本和部署内容均未知。
- M9 不改面板样式、权限、既有 API、工具签名、默认配置、依赖、数据库、归档模式与额度，不迁数据、不合库、不授权、不回填历史。保留 P5 和 DSH 选模型、思考强度的行为。M8 的 Q1=A 及角色页审查、手机验证另行跟进。真实写满和断电仍属已接受的未验证风险，禁止开展。没有删除文件任务。
- 本计划中“新增”符号均为拟实现，其他入口按当前代码列出。现有状态接口、UI 和日志是观察点。没有新增用户操作、路由、鉴权、错误码或数据库迁移。开发批准后只修改任务允许的文件，测试和开发记录如实区分旧证据与本轮结果。

## 3. 业务交付与优先级

用户报告 2026-12-27 两次、12-31 三次出现“中断 · 创建独处会话失败”，同时显示“技术故障，本次未占用独处额度”。“当时的建议”是领取时的建议，不能据此判断失败原因。另有其他角色被要求称用户为“老大”，以及用户只能方便地看见 `emotion.md`，希望查看分散的当前状态。

| 需求 | 依据 | 触发、输入、期望输出 | 失败及保留规则 |
| --- | --- | --- | --- |
| R01 | 故障报告，诊断方式为设计 | 已授权独处在模型调用前创建会话失败，能区分宿主能力、模块解析、构造和隔离校验。保留用户看到的中断类别 | 不从历史时间、建议、次数推断故障原因，不输出敏感信息 |
| R02 | 保持 | 仅有效绑定、已明确授权且符合执行条件时领取。技术故障按已有退避恢复，独处和自动日记共用私有请求但分别计数 | 不改规则、不补扣、不清除失败记录。被打断和输出非法不伪装成免费故障 |
| R03 | 保持及修复 | 支持 `0.2.1-rc.3` 和 `0.4.0-rc.1` 的私有会话，成功时只向模拟流交付本次材料，取合法结果 | 构造不可用则安全中止，不能借聊天会话、持久化、注册 Agent、调用聊天工具或写聊天归档 |
| R04 | 验收 | 在临时宿主验证已加载与卸载后的聊天路由、私有会话隔离和桌面入口差异 | 单元测试或旧验收不可代替本轮宿主证据。环境缺失不改变运行时权限 |
| R05 | 用户要求 | 生成日摘要、周月摘要草稿或提交修订时，提示统一用“我”和有依据的对方称呼，未知用“对方”，其他人物按原记录区分 | 没有固定昵称、角色名或性别要求，不从 ID、角色正文或代词统计推断身份 |
| R06 | 保持 | 保存摘要需要满足既有读取条件。正常保存保留参与者、引语与真实旧称呼，搜索仍可命中 | 旧稿不批改，不另起模型调用，不放宽原文完整性、版本和权限校验 |
| R07 | 用户确认 | 在实际 `stateDir` 下提供一份 `state.md`。承诺和未完事项显示数量、进度、可用的最近到期时间、相对原文件入口 | 只汇总，未设到期时间须明确显示，不复制任务内容或把已提醒当作已完成 |
| R08 | 设计及隔离约束 | 总览另含心情与关系概况、独处和兴趣、日记队列、维护状态。按白名单输出本地可读信息，区分无记录、零、不可用 | 不暴露私有字段、授权或作用域，不遍历状态目录，不读取聊天库，不为统计改业务数据 |
| R09 | 设计 | 可写插件运行时启动和定时刷新总览，失效时下轮重算。保留既有 `emotion.md` 和分散文件 | 只读、禁用、目录搬迁、目标不安全时不写。失败保留可用版本，不影响主操作 |
| R10 | 交付 | 逐项复测并交接，分别记录当前工作树、测试副本、未验证与回退条件 | 不将临时通过写成正式问题已消失 |

优先顺序为权限与隔离、原始数据和配额、事实准确性、可用性与展示。R07 的范围已确认。文件刷新时间、汇总栏目、未知称呼的措辞与诊断粒度是本版技术选择。不存在待决定的产品授权。若新证据要求改变持久化、权限或新增可见正文，停该变更，记录证据并另行确认。

## 4. 任务详单

每项验证引用 [TEST-CASES.md](TEST-CASES.md) 的 C 与 V 编号，均从插件根开始，先执行 V0。

<a id="t01"></a>
### 【T01 复现并定位创建失败】

- **目标及依赖**　R01、R02，无前置。用正常调用链证明失败发生在哪一步。已知 [双版历史验证](../../m8-a2-qq.md) 曾在临时环境复现旧实现失败，工作树修复后通过，[当时未部署](../../m8-handoff.md)。五条提示不能证明运行的就是当前代码，也无法排除入口、API 或隔离校验差异。
- **阅读入口**　[独处执行与重试](../../m6-solitude.md)、[独处协议](../../autonomy-contracts.md)、[兴趣](../../r6.md)、[成长](../../r7.md)、[反思](../../r8.md)。`index.js:apply` 注入 `agents/sessions/llm` → `lib/solitude.js:createSolitude.tick` → `lib/autonomy.js:executor/status/claim` → `lib/reflection-request.js:requestReflection → requestPrivate → privateSession`。异常由 `lib/reflection-failure.js:ReflectionFailure` 包装，经 `tick` 调 `autonomy.abort(body,detail)` → `lib/autonomy-store.js:createStore.write`。`lib/web-sessions.mjs:handleAutonomy` 组合 `overview().history` 和 `worker.info()`，`ui/pages/autonomy/history.js:History` 和 `executor.js:reasons` 显示相同的 `session-prepare`。历史仅取最近五条，不能由其推算所有尝试。
- **修改边界**　新增 `test/private-session.test.mjs`，扩展 `test/solitude.test.mjs` 和 `test/runtime-log.test.mjs`。仅为诊断修改 `lib/reflection-request.js`、`lib/reflection-failure.js`、`lib/solitude.js` 和 `lib/runtime-log.mjs`。不改 UI、`failureKinds` 集合、HTTP 字段、存储和扣费策略。
- **实现步骤**
  1. 先用现有 `setup`、`adapterFixture`、`unloaded`，显式注入真实 `requestReflection` 和假 `llm.stream`。`setup` 默认请求直接返回休息，不能覆盖构造。模拟旧版 prepare 抛错、新版加载失败、错误 header、已登记会话，证明同一历史原因可对应多个故障且流调用为零。保存脱敏的失败断言。
  2. 在 `privateSession(host,id)` 内部分步包裹创建及校验，使用拟增 `preparePart(step,fn) → fn() 的同步结果`。固定枚举 `service`（获取能力）、`legacy`（旧版 prepare）、`resolve`（定位包）、`load`（加载及导出检查）、`header`、`data`、`construct`、`isolation`。可将现有创建后校验移入最后一步。每步抛错时仅构造 `new ReflectionFailure('session-prepare')` 并携带经白名单过滤的内部 `prepareStep`。不能把异常对象、消息、栈、路径或模块内容串入代码值。固定错误优先于底层异常碰巧同名的模型错误。进入 `session-input`、模型阶段后保持原分类，取消仍按信号优先处理。
  3. 仅在本次 `tick` 的局部变量接收该枚举，最终 `trace('autonomy', …)` 使用已有 `reason:'session-prepare'` 和可选 `prepareStep`。`createRuntimeLog` 再核验事件、来源 `reflect`、结果 `error`、原因和枚举，其他情况省略。与 `routeSource` 一样仅在本地日志保存，不加入 `lib/log-view.js`、`worker.info()`、`attempts` 或 Bridge。原有日志关闭时不强制开启。示意片段 `{"event":"autonomy","source":"reflect","result":"error","reason":"session-prepare","prepareStep":"resolve","routeSource":"stored"}`。旧日志没有这个字段仍能读取。
  4. 仿照 `test/solitude.test.mjs` 将时钟和输入固定，逐步注入假宿主故障。分包夹具在独立临时 Node 子进程入口旁建最小假包，或用只在内部构造函数参数传入的测试加载器，优先前者以测到真实 `createRequire`。不得在主测试进程改全局模块搜索路径。另以 T06 的未替换入口验证根因。对比运行代码时只记录版本、入口类型、是否含两条分支、模块可用性和首个失败步骤。
- **验证**　V1，C01–C04。检查原用户提示对应的历史结构、日志枚举和流调用数。没有 T06 环境仍可完成故障注入，不能据此认定用户遇到了同一根因。
- **完成条件**
  - [ ] 人工制造的各类失败有可区分的脱敏证据，未知字段和下一次成功不携带上次原因。
  - [ ] 能读回旧历史，失败不泄露材料，不改变计数和授权。列出仍待实测的原因。

<a id="t02"></a>
### 【T02 私有会话构造与故障恢复】

- **目标及依赖**　R02、R03，先有 T01 的故障分类和失败样例。先验证当前工作树，再决定是否需要改构造。未证明实际回归时不以扩大加载范围或绕开隔离作为修复。
- **阅读入口**　T01 所列执行链及 [每日记录](../../daily-records.md)。`lib/solitude-route.js:canUseStoredSession/storedRoute` 管卸载后的路由。`lib/daily-diary.js:createDailyDiary.tick` 也直接用 `requestPrivate`。`scripts/verify-dsh-scope.mjs` 会临时更换 `process.argv[1]`，`scripts/verify-stored-route.mjs:probe` 中允许持久化的是虚构主聊天。两者都不能照搬到私有请求。
- **修改边界**　优先在 `lib/reflection-request.js:privateSession` 局部修正，仅已证实能力门槛不匹配时联动 `lib/solitude.js:snapshot`。扩展 `test/private-session.test.mjs`、`test/solitude.test.mjs`、`test/daily-diary.test.mjs`。保留现有 `requestReflection(host,route,offer,signal,role)`、`requestPrivate(host,route,signal,system,input,validate)` 的异步返回和异常契约。禁止改主聊天、日记协议、`autonomy.abort`、模型选择或新增用户配置。
- **实现步骤**
  1. `snapshot` 先核对授权、只读、空闲和有效路由。已加载取 `requestHeader().config`，已卸载只取保存的 `modelSelection.lastUsed`，不恢复 Agent。确认 `host.sessions.get` 可用。现有入口还检查 `sessions.prepare`，缺它会在领取前显示 `host-unavailable`，与本次已领取的失败分开。只有真实新版证明没有 prepare 但提供完整私有能力时才拆分旧版能力判断。
  2. 按下列顺序对命中的首个失败步骤作最小修正。各阶段失败立即停止，不在同一次请求尝试第二种构造或再次派发。构造始终同步，`id` 为本次生成的 `reflect-` 加 UUID。

```text
signal 已取消 → 立即退出
安全读取 host.get?.('sessionData')，访问抛错 → service 失败
旧版无此服务且有旧能力 → sessions.prepare(id,{meta:{agentPreset:'dfy-reflect'}})
有服务 → 用正在运行的宿主模块构造
    buildSessionHeader(id,{agentPreset:'dfy-reflect'})
    new ArraySessionData({header,events:[],inheritedEventCount:0},dataService)
    Session.fromData(data,{mode:'create'})
检查返回 id、header.agentPreset、host.sessions.get(id) 为空、append/deriveMessages 可用
    不满足 → isolation 失败，禁止追加
仅向私有会话 append turn/start 和本次 user/message，deriveMessages 只得一条 user
    不满足 → session-input 失败
llm.stream({provider,model,system,messages,tools:[],maxTokens:4096,signal})
    单次、仅接受正常 stop 的合法 JSON；校验后交回原调用方
```

  3. `resolve/load` 命中时，先分别在原始 Web、桌面入口记录 `createRequire` 的解析成功与否。所需导出依次来自 `@deepseek-ai/dsh-session`、`@deepseek-ai/dsh-session-data`、`@deepseek-ai/dsh-session-store`。正常绝对宿主入口继续使用，不能选聊天 cwd、个人目录、任意环境变量、全局同名包或测试路径。若已证实桌面启动器与宿主包分离，才增加内部 `resolveSessionModules(host,entry)`：只以本进程中**已加载且导出的 SessionStore 实例类型与当前 sessions 服务匹配**的唯一宿主模块文件作第二解析锚点，先校验来源与三个导出，再构造。无匹配、多个来源、包装器无法证明身份或导出不兼容就中止，不尝试猜路径。仅在解析阶段换锚点，构造失败不重试。用夹具证明能识别唯一来源后才保留此分支。不得依赖测试脚本临时替换 argv 作为产品修复。
  4. `service/legacy/header/data/construct` 命中时对照对应**临时程序副本**的实际导出和参数，只改已观测到的能力识别或参数差异。已识别为新版而服务异常时拒绝退回旧路径。`isolation` 命中时保留拒绝，追踪为何出现共享对象。禁止 `sessionData.create`、`sessions.enter/announce`、持久写入器、主会话借用和临时挂工具。没有匹配副本或只有 HEAD 失败而工作树成功，记录“基线差异，运行版本未核实”，保留已有兼容分支和回归测试，不能把额外猜测写入生产路径。
  5. 沿用 `tick` 的租期、取消与提交前校验。`unavailable + session-prepare` 经内部第二参数进入 `abort`。同日首次技术失败 10:00 结束，最早 10:05 重试，若当次立即又失败最早 10:20，第三次失败当天停止，普通用量仍为 0。条件变化可使执行更晚。重启重算空闲，失败上限不清零。合法休息占一次，成功不清当天技术故障数。日记仍按日期最多三次、前两次至少等 5 和 10 分钟，不能套用独处重试。
- **验证**　V1、可用时 V4，C05–C09。求证工作树的实际修复需联看 T06。未复现用户运行环境只报告已覆盖分支，缺程序时保留对应 UNVERIFIED。
- **完成条件**
  - [ ] 成功路径每次新建独立对象，失败不派发，错误流不提交，跨绑定和暂停后的晚结果被丢弃。
  - [ ] 有修复前失败与修复后同夹具证据，或明确记录现有实现已覆盖、无需重复修改的依据。实际原因仍不明时保留缺口。

<a id="t03"></a>
### 【T03 摘要按材料称呼各方】

- **目标及依赖**　R05、R06，独立。用户要求去除摘要中强制称呼。采用角色无关的统一写作规则，不加昵称配置或身份推断。只约束插件发给模型的提示和反馈，不能保证模型永远不会自行写出某个词。
- **阅读入口**　[运行规则](../../daily-records.md)、[早期写作说明](../../record-writing-plan.md)、[注入优先级](../../injection-priority.md)。`index.js:apply` → `lib/register-tools.js:registerTools` → `lib/tools-context.js:registerContextTools`，`lib/toolkit.mjs:createToolRegistrar` 把参数表变成 JSON Schema 并封装 `{message}`。日摘要经 `lib/memory-facade.js:window.summarize` → `lib/window.js:summarizeDay/writeWindowFile`，周月稿由 `dfy_context_digest` 直接读写。Bridge 的 `../qq-bridge/bridge-plugins/summary-nudge/plugin.mjs` 提醒分页补摘，不负责决定称呼。
- **修改边界**　改 `lib/tools-context.js`、`selfcheck.mjs`、`test/backend-contract.test.mjs`、`docs/daily-records.md`，新增 `test/summary-address.test.mjs`。在 `docs/record-writing-plan.md` 的旧示例旁注明新规则。`scripts/audit-summaries.mjs` 是旧离线审计，不是运行入口，默认指向外部目录，禁止直接运行。本轮不扩展其打分功能。不全仓替换历史注释、角色提示、用户原话、承诺识别词或试图重写历史摘要。
- **实现步骤**
  1. 捕获 `registerTools` 注册的实际说明和 `parameters.properties.text.description`，用代词重复及非默认称呼复现。现状日摘要说明、周月说明及参数都强制指定称呼，`povWarn` 在保存后以“她/圆子”和“他/老大”的频次提醒。它并未自动替换磁盘正文。
  2. 在 `registerContextTools` 内共用一段静态规则，日、周、月一致。“用第一人称‘我’写自己的行动。对话对象沿用本次材料明确使用的称呼，未明确时写‘对方’。其他人按原文区分，无法确认时保留不确定性。引语按原话。”日摘要材料为核对过的当天原文，周月为相应日摘要。遇到改称呼，按发生时的材料写清变化，不将过去称呼推为当前首选。不读档案、ownerId、绑定提示或其他会话。
  3. 删除 `povWarn` 及其拼接和过时注释。词频不能判定说话人，第一人称要求保留在说明里。成功回执保留日期、字数、超长说明及下一待摘日，不因未出现特定称呼报警。保留 `dfy_context_raw` 的挂载级连续读取、`fingerprint`、`incompleteArchive`、`force` 不越权、日摘要 trim 和 6000 字符上限。周月未传正文时只读草稿或已有稿，显式正文仍按原 key 覆盖。保留人工稿保护。
  4. 例：当天记录有“叫我阿岚”，另一个人被称为“小林”。输入 `{"day":"2031-05-04","text":"我和阿岚决定借工具。小林说他下周带来，他会先检查，他还要确认时间。"}`，完整读过后返回 `{"message":"压好了 ✓ …"}`（省略动态部分），原句中的称呼和第三方代词保留，不建议改称。若原话就是“老大”，按原话保留。未知时提示“对方”，不要求程序篡改用户提交的文本。
  5. 同步替换 `selfcheck.mjs` 中 `povBad/povGood/povHe` 的旧断言，覆盖上例和“她”多次指他人。复用 `test/daily-diary.test.mjs` 与 `test/partial-archive.test.mjs` 的临时归档。按 `test/backend-contract.test.mjs` 的 `tools(readOnly)` 在修改前后序列化比较工具定义，允许差异仅为两项工具的说明及其 text 说明。核对后更新实际变化的普通模式摘要值，保留 53/19、只读摘要、顺序和参数结构，禁止跳过契约断言。
- **验证**　V2，C10–C14。检验注册结果、执行回执与文件内容，不能仅靠全仓关键词搜索。
- **完成条件**
  - [ ] 三种周期不强制昵称、性别或角色，真实引语和旧称呼仍可检索。
  - [ ] 旧自检有等价的新行为断言，原文守卫、只读及人工稿保护均未退化。

<a id="t04"></a>
### 【T04 当前状态的只读汇总】

- **目标及依赖**　R07、R08，独立。把当前 `stateDir` 中的基础状态做成一份容易阅读的中文 Markdown，原有 JSON 继续分开保存。数量、进度、最近到期时间和原文件入口已获用户确认，禁止再存一份事项正文。
- **阅读入口**　[每日记录](../../daily-records.md)、[独处协议](../../autonomy-contracts.md)、[独处调度](../../m6-solitude.md)、[维护](../../m5-maintenance.md)、[兴趣](../../r6.md)、[成长](../../r7.md)、[反思](../../r8.md)。`lib/data-paths.js:resolvePaths` → `lib/memory-facade.js:createMemoryFacade`。现有 `lib/emotion.js:saveEmotion/renderEmotionMarkdown` 只随心情写入生成 `emotion.md`。`lib/web-state.mjs:collectState` 可对照统计口径，含绝对路径和正文等，不能直接导出。`lib/unfinished.js:load` 会把坏文件当空，不能直接用它证明空列表。
- **修改边界**　新增 `lib/state-overview.js`、`test/state-overview.test.mjs`，本任务只做读取和纯渲染。采用已存在的只读计算函数，不改原文件读写格式、现有导出、工具和 HTTP。不调用可能更新状态的 `unfinishedNotice`、注入、领取、维护或模型入口。
- **实现步骤**
  1. 新增内部 `collectStateOverview({stateDir,binding,emotionMode,now}) → snapshot` 和 `renderStateOverview(snapshot) → string`。`stateDir` 仅允许已解析绝对路径，`binding` 为当前插件的绑定对象，`now` 为同一次采样的有效 Unix 毫秒。`snapshot` 为 `{asOf,emotion,promises,unfinished,autonomy,diary,maintenance}`。各节用 `{status:'ok',values:…}` 或 `{status:'missing'/'invalid'/'unscoped'}`，值域按下表。缺文件显示“暂无记录”，合法空数组显示 0，损坏、越界、读取失败显示“暂不可用”，绑定不匹配显示“当前绑定无可用记录”。不把缺失转成虚构的默认活动，不显示错误文本。
  2. 固定文件白名单如下。读前用 `lstatSync` 拒绝链接、非普通文件和多硬链接。先判断 ENOENT，再用现有读取器，避免默认值制造数据。使用当前源格式，数字须有限，计数为非负安全整数，时间合法才按本地日历展示。只取下表字段，禁止对象展开、动态文件名和把原始对象交给渲染层。

| 来源与复用点 | `values` 的允许信息和口径 |
| --- | --- |
| `emotion.json` · `lib/emotion.js:loadEmotion/currentMood`、`lib/feelings.js:feelingSnapshot` | 当前有效分值、底色、是否已散、关系对象数量。没有心情显示“暂无当前心情”。仅 multi 且有对应数据时展示最多 3 个当前感受的固定类型中文名和权重、已有精力的衰减值。无精力记录不把默认 0.6 当实测。关系详情只链接 `emotion.md`，不复制人名、备注、自由文本、原因、事件 ID |
| `commitments.json` · `lib/commitments.js:loadCommitments/isCurrentPromise/dayKey` | `items` 总数、当前应做数、到点待提醒数、最近待提醒时间、分项进度。`history` 不混入活跃列表。每条按文件顺序用临时序号、类型中文映射（缺 kind 沿用一次性）、每日或每周的 `completed`（缺省 0）与可选 `total`、下次执行日 `nextDay`、提醒状态和时间。无目标仅列已完成次数。禁止文本、触发词、键、ID |
| `unfinished.json` · `lib/unfinished.js:addUnfinished/closeUnfinished` | 兼容当前 `active/history` 数组，统计暂停中、历史中 done 和 dropped 各多少，注明历史仅为文件保留范围。活跃项仅按序号显示暂停和 `touchedAt`，无进度百分比、无到期字段，显示“未设置到期时间”。`what/why/where/resume/note` 全部排除 |
| `autonomy.json` · `lib/autonomy-store.js:createStore(stateDir,personaId).read`、`lib/autonomy.js:status/overview/executor` 的口径 | 仅限人格匹配。列暂停、执行方设置（bridge/observe/run）、兴趣数、open 与 deferred 念头总数、今日普通领取数与技术中断数、近况同步/成长/反思/主动分享开关。按本地零点统计 `attempts.startedAt`，`technical===true` 分列。同步默认开，其余三个开关仅 true 算开。执行方设置不能声称已获本次授权或正在运行。不输出建议、观察、手记、标题、分享或尝试细节 |
| `daily-diary.json` · `lib/checkpoint.js:read`、`lib/daily-diary.js:createDailyDiary` | 当前绑定的 `pending` 总数、其中 `attempts>=3` 需人工核对数、最早待写日。不要把 `lastDay` 称为最后写成时间，也不把 pending 当作一定缺日记 |
| `maintenance.json` · `lib/checkpoint.js:read`、`lib/maintenance.js:createMaintenance` | 有效 `at` 仅说明本目录上次记忆维护时间。`day` 和 `mode` 仅在 scope 匹配时说明旧窗口滚动检查点。缺失显示“暂无记录”，不推断新归档启用、完整或异常 |

  3. 日记和滚窗只在存在有效绑定且 `scope===createHash('sha256').update(current.grant).digest('hex')` 时显示对应信息，与两个写入端一致。绑定错误或人格不符不展示相关节。目录级情绪、承诺和未完事项沿用当前数据根，换绑不清库。不得将 `grant`、摘要、personaId、sessionId、绝对路径、原始错误、日志、模型设置、角色正文、卡库、聊天库、备份或任意未知 JSON 放进文件。固定同目录链接仅指上表源文件及 `emotion.md`，存在且安全才链接，标明打开原件可能含私人内容。不要扫描目录，不生成外部 URL 或可执行链接。
  4. 到期演算。先过滤历史，仅从 `items` 按 `isCurrentPromise` 计算当前应做。另按面板口径，合法正数 `dueAt` 且未 `notifiedAt` 才参与提醒统计。`dueAt<=now` 为到点，最近待提醒为其中最早时间（含已到点），另列最早未来提醒。无有效时间显示“未设置”或“无待提醒”，保留已提醒项的活跃身份。例：本地 12:00 有每日计划 2/5、11:00 已提醒，普通承诺 12:00 未提醒，每周计划 1/3、15:00 未提醒，历史另有已取消一项。得到活跃 3、已到点待提醒 1、最近 12:00、下次 15:00。未完事项两条暂停、一条历史完成，显示暂停 2、保留历史完成 1，不能把最后编辑时间当作到期。
  5. 输出固定顺序、UTF-8、LF、末尾换行。首行 `<!-- dfy-state-overview:v1 -->`，标题“当前状态”，列“内容更新于（本地时间）”、由插件生成、修改原数据需走已有入口、仅含汇总。每节有中文标题和相对链接，如 `[查看承诺原文件](./commitments.json)`。时间显示到分钟，数值按来源精度，未知枚举显示“未知”，不得拼入未校验字符串。原始数据不进 Markdown 注释。
- **验证**　V3 首组，C15–C19。用同一时刻构造合法、缺失、损坏、换绑及含虚构敏感标记的数据，比较完整输出和输入字节。
- **完成条件**
  - [ ] 用户可从同一文件查到六类状态和可用原件，承诺、未完成事项与独处念头分别统计。
  - [ ] 结果只含白名单值，单个源坏掉不影响其他节，原始数据、提醒和授权均不变。

<a id="t05"></a>
### 【T05 刷新、并发与写入恢复】

- **目标及依赖**　R08、R09，依赖 T04。提供无需模型、Bridge、面板访问或 M5 接管的本地派生文件。刷新为周期性快照，非实时数据库视图。
- **阅读入口**　`lib/data-paths.js:resolvePaths`、`index.js:apply` 的 `ctx.effect?.(maintenance.start)`、`lib/session-binding.js:subscribe/change`、`lib/maintenance.js:start/tick`、`lib/checkpoint.js:acquire/save`、`lib/autonomy-store.js:createStore.write`、`lib/runtime-log.mjs:size`。搬迁入口 `lib/webapi.mjs:handleApi` → `lib/web-paths.mjs:handlePostPaths` → `lib/web-storage.mjs:moveDataRoot`，已含 `state` 子目录。
- **修改边界**　新增 `lib/state-overview-writer.js`、`test/state-overview-writer.test.mjs`，修改 `index.js:apply` 和 `lib/web-paths.mjs:handlePostPaths` 的内部暂停接线、`README.md` 的数据目录说明。保持 `index.js` 导出、`const hub = {` 和宿主脚本依赖的注入标记。无需修改 `SUBDIRS`、Bridge、`maintenance.json`、原业务写方法或根目录生成物。
- **实现步骤**
  1. 新增 `createStateOverviewWriter({stateDir,binding,emotionMode,readOnly,clock=Date.now,log}) → {start,tick,pause}`。禁用分支返回后才创建。`ctx.effect?.(writer.start)` 注册一次，`start()` 立即尝试一次，此后每 30 秒调 `tick()` 并 `unref`，绑定变更用 `subscribe` 提前刷新。卸载取消监听和定时器，旧回调失效。`readOnlyTools===true` 不启动、不创建任何导出物。仅对 `paths.stateDir` 生效，优先级 `DFY_STATE_DIR`、`config.stateDir`、默认目录。它不存在时等现有业务首次建目录，不因轮询重建旧根；已存在空目录可写空态。
  2. `tick()` 同步返回固定结果 `written/unchanged/skipped/error` 供测试，内部单飞。用设备号、文件号、大小及高精度修改时间捕捉六个源和目标变化，按分钟重算时间相关结果，即使文件未变也能更新衰减、跨日和到期。内容更新于只随可见内容改变。除时间标签外相同且目标完好时不改文件时间。删除生成文件或重启后能重建。不可仅靠进程内缓存判断目标存在。任务只做固定数量本地文件读取，大文件先检查大小，按源每个至多 4 MiB（沿用自主状态容量作为本版导出预算），超过则仅该节不可用，不改变源上限或裁剪原件。
  3. 提交算法如下。只有整个 Markdown 是一次提交，源文件各自的事务或改名先独立完成。沿用仓库单数据根单调度实例假设，导出器之间互斥。没有跨文件事务，读到变动的源就放弃本次。

```text
已暂停/已停止/只读/重入/根不存在或为链接 → skipped
检查专用锁 state.md.lock 是安全文件或不存在，acquire 失败 → skipped
持锁重取本轮时刻、绑定代次、目录及源指纹，核对目标
    已有目标只接受普通单链接、小于等于 256 KiB、首行标记正确且校验一致的自有文件
    已有用户文件、未知格式、人工编辑、链接、目录 → 保留并限频提示
采集 → 渲染 → 比较正文（忽略更新时刻及校验尾注）
    内容一致 → unchanged；过大或渲染错误 → error
在同目录以随机后缀、wx、0600 写完整临时文件
    重新检查绑定、暂停状态、目录、源和目标指纹，变动即放弃，下一轮重读
    首次发布用同目录 linkSync(tmp,target) 排他建立后解除临时名，EEXIST 时保留竞争者
    更新已验证的自有文件用 renameSync(tmp,target)，不先删除旧文件
finally 只回收本次已创建的临时文件和自己持有的锁，清除运行标记
```

  4. 尾注为 `<!-- dfy-state-sha256:HEX -->`，HEX 是该注释前全部 UTF-8 字节（含时间和末换行）的 SHA-256 小写十六进制。用途为识别手工修改，不能作为授权凭证。链接发布后同步去掉临时名，只有普通单链接成品才可更新。若文件系统不支持硬链接则首次发布改用排他创建占位文件（`wx`，0600），确认仍是本次空占位后用完整临时文件改名替换，失败只清理能确认属于本次的占位；无法保证安全就停止写入。目标占用、权限错误、锁异常均不向主业务抛错，不打印路径和原因文本，按类别至少 60 秒限频，下一轮重试。崩溃遗留不明文件不自动删除。
  5. `pause(boolean)` 是搬迁保护，和独处暂停互不影响。`index.js` 在 `hub` 内部传入可选 `pauseStateOverview`，`handlePostPaths` 在搬迁前与现有 `personal?.pause(true)` 一起暂停，搬迁异常或保存失败且原目录可用时对应恢复。成功后旧实例保持停止，重载用新 `resolvePaths` 重新建更新器。保留原回滚条件，不修改 POST 请求与响应；不把显式外置 `stateDir` 默认为跟着根迁移。
  6. README 说明第一份文件出现条件、30 秒轮询、快照时间、保护标记和隐私。恢复更新前由数据所有者另存冲突的同名文件，插件不擅自覆盖。回退只撤本任务接线，旧版可忽略派生文件，留存副本须按本地敏感资料保管；不反向导入、回填或删除原件。
- **验证**　V3 全组，C20–C24。使用可控时钟和临时目录，两次独立实例、搬迁失败、模拟写入失败与恢复均须验文件字节和副作用。
- **完成条件**
  - [ ] 可用目录启动和后续变更都可得到总览，未变化不重写，目标冲突不覆盖。
  - [ ] 禁用、只读、卸载及搬迁时无额外写入，失败不影响原数据和任务结果。

<a id="t06"></a>
### 【T06 临时宿主矩阵与同条件复验】

- **目标及依赖**　R01–R04。T01 后先跑可用版本。规划时 `TEST_DSH_MODULES` 和 `FIXTURE_DESKTOP` 均未设置，上轮记录缺临时副本。需已校验的临时程序文件，禁止从正式实例取证。
- **阅读入口**　[历史环境和桌面准备](../../m8-a2-qq.md)、[验证约定](../../m6-solitude.md)。`scripts/verify-dsh-profile.mjs` 复制临时插件，`scripts/verify-solitude-profile.mjs:observeSolitude` 验已加载路径，`scripts/verify-stored-route.mjs:probe` 验已卸载路径，`scripts/verify-a2-desktop.mjs` 运行真实桌面宿主的独处探针。`scripts/verify-dsh-scope.mjs` 只补作用域证据。
- **修改边界**　优先复用现有脚本。仅为断言、失败分步报告或消除夹具遮盖可改以上五个脚本。复制到临时 profile 后的探针不得写回产品。禁止实际模型、QQ、同机正式程序、修改用户安装包或正式 profile。
- **实现步骤**
  1. 每套程序使用独立新 profile，以当前工作树快照为对照。记录宿主版本、入口类型、是否能获取 sessionData、是否使用工作树双版逻辑、是否改写 argv。脚本缺少安全前提即跳过该格并明确说明。用真实 Web 与桌面子进程入口复核，不能仅跑替换 argv 的作用域脚本。未取得实际已部署代码版本时不臆测其版本。
  2. 成功报告维持现有严格断言和字段。若失败只带 T01 枚举及安全阶段；一道断言失败不应在后续报告中变成成功。探针中的 `sessions.prepare.bind` 若因新版缺方法提前抛错，先证明这一点，然后使用可选转发，禁止在夹具里实现另一套私有构造。核对在临时混合聊天之后的基线已非空，模拟一次合法休息和一次工具调用拒绝。日记调度必须指向虚构模型或在夹具里关闭，不能回落到任何外部服务。
  3. 用同版本、同入口、全新临时数据复测 T02 的候选。遇到失败记录第一处分歧，将失败输入缩成 T01/T02 离线夹具再修复。已验证两版都通过且没有新复现时，交接中分开列“当前工作树通过”和“反馈环境未确认”。不以部署为本任务的一步。
- **验证**　V4，C25–C27。分别记录两个 Web 版本与一个桌面版本。缺一格时仅该格保留阻塞，已有实现未验完标 UNVERIFIED。
- **完成条件**
  - [ ] 已加载、未加载、作用域和桌面均有本轮结果，独处无会话/Agent 注册、落库、聊天事件、工具与聊天归档变化。
  - [ ] 无把模型故障、用户打断或旧版差异冒充构造故障的结论。

<a id="t07"></a>
### 【T07 综合回归、交接与回退】

- **目标及依赖**　R10，按任务表汇总。T02/T06 有缺口可先完成离线回归，不能用它替代宿主证据。
- **阅读入口**　[进度](PROGRESS.md)、[验证命令](TEST-CASES.md)、[项目说明](../../../README.md)、[独处兼容约定](../../m6-solitude.md)。
- **修改边界**　更新本目录 `PROGRESS.md`，实现后按实测同步 `docs/m6-solitude.md`、`docs/daily-records.md` 和 `README.md`，不改 M8 历史记录、不发布。若设计修订，按入口版本规则处理。
- **实现步骤**　核对起始快照，逐项记录修改、未跟踪文件、用例结果、缺环境与回退。失败按责任任务修正再复跑。回退顺序为先停止本轮临时刷新器与探针，撤销本任务新增接线，再还原本次局部修改与相应契约断言，保留原有双版路径和既有工作树。历史摘要、日记、额度、归档、情绪与状态源文件都不回写。记录程序副本与模拟数据的清理范围。
- **验证**　V5，C28、C29。没有环境的检查不得填通过。
- **完成条件**
  - [ ] 每个 T 有 C 对应结果、命令、受影响文件和未决项，两仓差异已核对。
  - [ ] 报告区分故障注入、宿主复现、实际反馈与未验证部分；无额外数据迁移或外部操作。
