# 0.16.0 · A5 后续开发计划 v1

本文件是 DeepSeek 独立执行的唯一入口。v1 首次规划，依据当前两仓工作树、A5 结案记录和已确认的下一阶段目标。**本轮只编写计划，尚未执行下表任何任务。** 后续接到开发指令后，按下表从 T01 开始。任何实现与验证状态只记在 [PROGRESS.md](PROGRESS.md)。业务验收与命令只维护在 [TEST-CASES.md](TEST-CASES.md)。修订计划递增版本，记录原因、受影响的 T 和须重验的 C，保留旧编号及历史证据，废弃编号不复用。

## 1. 执行顺序

| 编号 | 目标 | 对应需求 | 前置任务 | 任务位置 | 验收用例 | 初始状态 |
| --- | --- | --- | --- | --- | --- | --- |
| T01 | 串起真实面板路由、授权与工具读写 | R01、R02 | 无 | [T01](#t01) | C01–C05 | TODO |
| T02 | 处理绑定变化后的旧卡残留或空页 | R03 | T01 | [T02](#t02) | C06–C08 | TODO |
| T03 | 在现有页区分授权、当前可写和最近投递 | R04 | T02、Q1 选 A 或 B | [T03](#t03) | C09、C10 | BLOCKED |
| T04 | 按需显示自述卡概况，保持两库独立 | R05 | T03、Q1 选 B | [T04](#t04) | C11–C13 | BLOCKED |
| T05 | 核实 P5 与作品、个人档案遗留项 | R06、R07 | 无 | [T05](#t05) | C14–C16 | TODO |
| T06 | 在目标手机平台补验目录关系 | R08 | 获得独立、可丢弃的目标手机测试环境 | [T06](#t06) | C17 | BLOCKED |
| T07 | 补齐同条件性能证据，定位真实瓶颈 | R09 | 无 | [T07](#t07) | C18、C19 | TODO |
| T08 | 按测量结果决定是否保留列表优化 | R10 | T05、T07 | [T08](#t08) | C16、C19、C20 | TODO |
| T09 | 按实际改动回归、整理两仓交接 | R11 | T01、T02、T05、T07、T08 | [T09](#t09) | C21、C22 及已获准任务的用例 | TODO |

无独立任务文件。表中任务位置链接跳到本页专属清单。只受 Q1 影响的任务和手机实机验证可以单独等待。T09 必须列出尚未获准或缺环境的部分，不能据此宣称 P6 整体交付。若 T03、T04、T06 后续解锁，重跑 T09 对应用例。

### 唯一需要产品确认的问题 Q1

角色卡页需要展示到什么程度？**建议 A**。当前已有正式卡编辑、权限、发布来源和历史，自述档案属于私人资料，额外展示需明确批准。

- **A**　限现有插件正式卡页，在现有数据内解释授权与投递状态。执行 T03，不开放档案查询。
- **B**　在 A 上增加用户点开才读取的自述卡数量及首选标题、版号。额外执行 T04。该选择允许这些私有元数据出现在已绑定、可写的设置面板，不含正文、文件位置及历史列表。
- **C**　暂缓两项展示变更，只做已有行为的验证、失效处理及其余独立任务。

未答复按未批准处理。若需面板直接发布、草稿编辑、合库、迁移或改变默认授权，另行确认并升版，不在三个选项之内。无须为本计划回答真实平台凭据或上线方式。

## 2. 基线与剩余工作评估

### 开工约束（所有任务必读）

以插件根目录为工作目录，本文代码路径均相对此根，`../qq-bridge/` 为配套仓库。先看 [根指南](../../../AGENTS.md)、[README](../../../README.md)、[包声明](../../../package.json)、[加载配置](../../../cordis.patch.yml)、[最新交接](../../m8-handoff.md)、[阶段安排](../../m8-2026-12-30.md) 和 [测试环境与命令](TEST-CASES.md#env)。涉及后端读 [后端指南](../../../lib/AGENTS.md) 与 [会话绑定](../../session-binding.md)，前端读 [UI 指南](../../../ui/AGENTS.md) 与 [M1](../../m1-ui.md)。Bridge 从其根读 `CONTRIBUTING.md`、`README.md`、`package.json`，不把 Bridge 的目标分支约定当作切换工作树的指令。

```powershell
git status --short
git branch --show-current
git rev-parse HEAD
git -C ../qq-bridge status --short --branch
git -C ../qq-bridge rev-parse HEAD
```

| 工作树 | v1 核对的分支与 HEAD | 必须保留的未提交状态（相关部分） |
| --- | --- | --- |
| 插件 | `0.16.0` · `3b2bf6838be97874cbb588f6ff356a0f0d21138d` | `index.js`、`lib/chat-*.js`、`lib/maintenance.js`、`lib/memory-facade.js`、`lib/webapi.mjs` 等含归档接线，`lib/works.js` 已复用索引。`test/plugin-roles.test.mjs` 已加 P6 用例，`test/works-categories.test.mjs` 有统计用例。`ui/panel.js`、`ui/pages/binding.js`、主题、构建脚本与 `client.js` 均有在途变更。`lib/web-chat-model.mjs` 与 `ui/pages/chat-model.js` 已删除，不能恢复。未跟踪的 `lib/chat-qq.js`、`lib/chat-reconcile.js`、`lib/chat-comparison.js`、`scripts/a5-*.mjs`、`scripts/bench-m8.mjs`、桌面脚本、测试及 A3–A5 文档均是当前依据 |
| Bridge | `plus-v0.1.0` · `024a8e866bb33ba44be40939531cf3a6bc00e932`，本地领先跟踪分支 4 个提交 | `src/bridge.js`、`src/mcp-snowluma-safe.js`、`bridge-plugins/_host/memory-*.mjs`、`public/console.html`、离线审计及交付测试已改。`src/chat-outbox.js`、`src/role-self.js`、`scripts/test-chat-outbox.mjs`、`scripts/test-role-self.mjs` 未跟踪。缺少它们会破坏配套验证。v1 预计无需改 Bridge 业务代码 |

只检出 HEAD 不能重现基线。历史 `142c223` 是较早快照。若执行时有漂移，先记录两仓差异与对任务的影响。对要改的既有文件在临时目录保留开始时的字节副本和摘要，区分自己的改动，保留所有无关与未跟踪内容。不得重置、清库、批量覆盖、切分支、暂存、提交或推送。

**硬边界**　后续开发仅限工作区源码和临时副本，虚构卡、虚构目录、模拟模型、离线 OneBot。禁止读取真实聊天、卡片、手记、配置或凭据，禁止发 QQ、唤醒真实会话、调用计费模型、连接正式服务、部署、重启正式进程或改正式数据。不要向文档、日志、快照和测试报表输出真实身份、凭据、正文、个人绝对路径。只在临时环境内用虚构卡执行授权/恢复。仓库依赖、清单、默认配置、数据库结构和线上权限不变。没有删除文件或数据迁移任务。

### 哪些不用重做，哪些仍有缺口

| 领域 | 证据与结论 | 处理 |
| --- | --- | --- |
| A1–A5 | [A5](../../m8-a5.md) 隔离验收结案。14 个模拟日、32,592 条记录与定时器数据是既往验收。`scripts/a5-schedule.mjs`、`a5-cutover.mjs`、`a5-retention.mjs` 和 `a5-evidence.mjs` 是临时演练。`index.js` 由 `config.chatJournal===true` 等条件启用，`lib/maintenance.js` 禁止新库启用时旧侧自动滚动 | 不把演练脚本接入运行时。禁止正文猜来源、新旧双写、重发 QQ 补档。真实更正证据、生产调度接线、保留参数和正式切换均留上线前。真实写满与断电已接受未验证风险，明确排除 |
| P1–P5 | [P1](../../m8-p1.md) 和 [P2–P5](../../m8-role-cards.md) 已有分库、授权、指定版本发布、独立回退及投递策略。正式沿用 P5 仅插件注入，此为交接约束，未读正式状态。代码默认值与部署开关是两个概念 | 不重复迁卡、改卡、授权、切投递开关或改限流兜底。修复部署后的自然回合证据仍缺，不能拿部署前记录或模拟回合代替 |
| P6 | `test/plugin-roles.test.mjs` 的 `P6 second section requires a current explicit grant and re-read without restart` 已覆盖门面拒写、授予、重读、撤权、同名首选。`scripts/verify-dsh-settings.mjs` 已做虚构建卡、切注入、暂停、恢复与发布来源，`scripts/verify-dsh-scope.mjs` 已验工具和隔离 | 缺联合验证与界面失效保护。`useRoles` 在暂停或只读时仍按 `s.editable` 显示“圆子可改”。当前页已有正式卡编辑器，不重建。T01–T04 |
| 其他遗留 | [双渠道记录](../../m8-a2-qq.md) 已有模型选择归 DSH、思考强度不被 Bridge 覆盖、跟随系统深浅色、字体统一、独处兼容和作品列表提速证据。手机平台的目录自检只有代码修正与窄屏记录 | T05–T08 补证与条件优化。无依据不重写。自定义主题、归档状态新页、作品分类新界面、手机改版均未定，不列为开发要求 |
| 后续成长线 | [人格计划](../../personality-plan.md) 的 M8.0 已有基础。M8.1 近况与注入预算、M8.2 倾向形成和自然弱化、M8.3 演变与撤回、M8.4 聊天和独处共享仍属另线计划，部分已有能力 | 本阶段没有确认新成长规则，不调整证据阈值、人格、独处、提示预算或后台调用。后续单独立项 |

## 3. 需求和验收规则

已报告的现象是助手读到全部章节不可编辑，提交第二节被拒。以下用虚构场景验证，假设测试用户只开放其中一节，恰有一份同名自述稿。需要知道当前卡、授权和实际可写条件，并在版本、绑定变化后不误改另一张卡。下表“保持”来自现有规则或明确要求，“设计”是 v1 的可逆技术选择，“候选”须先确认。

| 需求 | 性质 | 触发、输入和期望 | 拒绝或保留行为 |
| --- | --- | --- | --- |
| R01 | 保持 | 面板读取当前插件卡，工具仅可见绑定下当前卡。草稿设首选、同名、移动或恢复不改变正式卡。发布限指定版本、授权节与有效预览 | 独立 Bridge 卡无同步和写入。未绑定、只读写入、过期授权均拒绝，不创建额外副本 |
| R02 | 保持 | 用户对当前卡用最新 `version` 显式保存章节权限。工具重读后按 `section` 稳定 ID 修改。撤权、切卡、暂停立即影响后续操作 | 无授权拒写是正确行为。陈旧版本、失效 proof 或并发输家不写、不自动重放，无需重启验证同绑定权限读回 |
| R03 | 设计 | 在设置页确认绑定变化时立即废弃旧卡、历史、编辑稿和在途响应。仍在角色卡页且新绑定有效时重新读取。同绑定切标签保留未保存输入 | 只读、解绑或读失败不得把旧卡当成新卡。拒绝重复提交，写入不确定时只允许主动核对，不自动重试 |
| R04 | 候选 A/B | 在现有页区分逐节授权与当前自主修改能力、当前修订与最近投递确认，给出用户可采取的下一步 | 不用权限勾选推断已投递，不用投递开关推断写权限，不新增授权捷径 |
| R05 | 候选 B | 用户显式查询当前人格自述卡概况，只返回有效卡数与首选标题及当前版号 | 空库和无首选分开，未批准、只读、跨绑定或读取异常不展示，不枚举私人档案 |
| R06 | 保持 | 离线复核 P5 错误、中止、下一正常轮收尾与分段发送 | 不追加错误收尾、不计无行动、不覆盖自定义条件。真实回合证据单列待核实 |
| R07 | 保持 | 复核六类项目、旧稿和 P1 选择性导入 | 不主动建齐六类，不损坏注册表、不改源件、不把私人材料作为发布或注入 |
| R08 | 保持 | 在目标手机平台用临时路径验证 `relateDirs` 四种关系 | 环境缺失标为阻塞。桌面、窄屏或仿真结果不能代替实机 |
| R09 | 设计 | 同环境、统一数据规模量化直聊首次补录、大消息、QQ 入队及恢复、大库列表的耗时、阻塞和内存 | 没有可比较的前后样本就不报告收益。测量与功能验证分开 |
| R10 | 设计 | 只有列表重复扫描被证实有成本时尝试单次聚合，完整兼容原统计、列表顺序和磁盘变化 | 没有明确收益或引入回归，撤掉本次候选实现，保留实验结论。其他热点另开针对性任务 |
| R11 | 保持 | 合并验证当前工作树，给出两仓证据、限制和下一步 | 未执行不记通过，未获准的候选不能随回归上线 |

优先级依次为硬边界与授权隔离、版本与数据完整性、业务行为、展示及性能。任何下游展示或优化不得放松上游拒绝条件。

## 4. 公共契约与设计

### D1　从三个入口追踪同一份正式卡

1. **设置页**　`ui/entry.js` 注册，`ui/panel.js` 的 `Panel` 首读绑定，`Settings` 常驻各页 Hook。`ui/pages/roles.js` 的 `useRoles.request` 经 `ui/api/settings.js` 的 `settingsApi().jpost('/roles',body)` 到 `index.js` 的 `handleApi` 调用。`lib/webapi.mjs` 的 `handleApi` 校验后调用 `facade.role.panel(body)`。`lib/memory-facade.js` 的 `createMemoryFacade` 同时构造 `personalArchive` 和 `pluginRoles`。`lib/plugin-roles.js` 的 `access(input,owner,delivery=false)` 处理用户、工具、投递三种访问。
2. **工具**　`index.js` 按绑定挂载，`lib/register-tools.js` 的 `registerTools` 过滤只读写工具并传入执行守卫，`lib/tools-personal.js` 的 `registerPersonalTools → registerRoleTools` 将 `dfy_role_read/diff/write` 交给 `facade.role.tool`。工具只见当前正式卡，不授予 `choices`、`policy` 或面板权限。P1 经 `lib/tools-personal-archive.js`、`lib/personal-archive.js` 访问 `lib/personal-store.js`，`prefer` 只更新档案首选。Bridge 的 `../qq-bridge/src/role-self.js` 中 `editBridgeRole` 和 `qq_role_*` 使用另一套权限。不可把 Bridge 的唯一第二节规则带入插件。
3. **投递**　`lib/inject-self.js` 挂接 `lib/role-injection.js` 的 `roleTurn`，`propose` 取 `role.delivery()`，`observe` 观察宿主事件，`status()` 返回最近确认或空。`rolePolicy` 给出投递策略。`handleApi` 在有 `policy` 时由 `roleStatus()` 写入 `confirmed`。按 [注入优先级](../../injection-priority.md) 和 [角色卡规则](../../m8-role-cards.md) 保持记忆周期、角色注入、平台指令独立。查看或授权本身不制造投递回执。

### D2　字段、路由、失败与副作用

**现有接口**　仅回环、经 DSH 面板准入的 `POST /api/dfy-memory/panel/roles`。使用现有 `jpost`，JSON、`x-dfy-panel: settings`、`redirect:'error'`。请求头只区分用途，不替代宿主认证。禁止浏览器获取管理密钥或 Bridge grant。读取请求体之前和之后比较绑定的 `chatSessionId/grant/revision/personaId`。响应不缓存。`readOnlyTools` 下角色路由只接受 `read/diff`。普通 `/api/dfy-memory/roles` 不能替代面板路由。

以下依次为读取请求、成功响应和编辑请求。短 ID 与版本均为虚构占位，测试时从上次成功响应取值。

```json
{"action":"read"}
```

```json
{"ok":true,"version":"V1","paused":false,"readOnly":false,"choices":[{"id":"A","name":"样卡"}],"card":{"id":"A","name":"样卡","revision":1,"at":1000,"by":"owner","sections":[{"id":"s1","title":"身份","text":"甲","editable":false},{"id":"s2","title":"近况","text":"乙","editable":false}]},"history":[{"revision":1,"at":1000,"by":"owner"}],"policy":{"enabled":true,"bridge":"off","provider":"plugin","conflict":false},"confirmed":null}
```

```json
{"action":"edit","version":"V1","name":"样卡","sections":[{"id":"s1","title":"身份","text":"甲","editable":false},{"id":"s2","title":"近况","text":"乙","editable":true}]}
```

成功 200 返回同形新快照，示例变为 `version:"V2"`、`card.revision:2`、`s2.editable:true`，历史追加一项，投递确认仍为空。实际编辑发送**完整章节数组**，保留已有 ID、原顺序、标题和可选层级 `level`。不能只发第二节。无正式卡时面板读可返回 `card:null`、`choices:[]`，历史可缺省。工具读无卡则业务拒绝。`pause` 用 `{action:'pause',version,paused:boolean}`，`select` 用 `{action:'select',version,id}`，`diff` 和 `restoreCard` 取 `{action,version,revision:整数}`，`restore` 多传 `section`。这些操作沿用原实现，`diff` 返回差异而非卡片快照。部分设置只改变库令牌，不产生新章节历史。

- `version:string` 是不透明并发令牌，当前包含授权、绑定代次、目录及库内容的摘要。`card.revision:number` 是所选卡的历史修订，`publish.version:number` 是自述稿确切版号，`binding.revision:number` 是会话代次。四者不互换，不推算下一版。
- 403 包括非回环、非面板路径、绑定无效、收包期间换绑、只读写操作。宿主准入会返回 401、403 或 503。面板错误内容类型或不支持的非 GET/POST 方法为 415，角色路径 GET 为 403。JSON 格式错误或超过 512 KiB 走 400，超限也可能先断开连接。业务拒绝沿用 400，如 `{"ok":false,"error":"角色卡或授权已变更，请重新读取"}`。工具失败是 `{ok:false,error}` 或注册层拒绝，无 HTTP 状态。不得把角色冲突改为绑定接口的 409。
- **绑定页**使用 `GET /api/dfy-memory/panel/binding` 刷新、`POST` 同路径且 `{"chatSessionId":null,"revision":3}` 解绑，换绑取宿主会话列表返回的 ID。示例响应节选 `{"ok":true,"bound":false,"revision":4,"id":null,"available":true,"sessions":[]}`。`lib/web-sessions.mjs:handleBinding` 调用 `binding.change`，失败 409 时不得当成成功换绑。T02 不加绑定接口或改变会话选择规则。
- **写保护**沿用 `personal.authorized(write,…)`、`lockLibrary`、`decode`、`validate`、`replace` 和替换前 `guard`。单卡 1–64 节、64 KiB，单人格版本库 32 MiB。正式库 `state/plugin-roles/<人格摘要>.json` 保存 schema 1、db 与 checksum，除首次外先保留上一份 `.bak`。替换前复查旧字节、绑定、导入或发布来源。失败时当前库不发生该次替换，备份可能已刷新。并发同令牌最多一个内容变化成功。确认丢失先重读，不能自动重发。整卡恢复包含历史授权，用户需确认，单节恢复不替换当前权限。工具恢复还要求当时与现在的该节均有授权。
- **发布**仅测试现有工具路径。`dfy_role_diff({version,section,publish:{cardId,id,version}})` 内部 `previewPublish` 调 `lib/role-publication.js:publication`、`store.pin`。`dfy_role_write` 原样附 `proof` 触发 `publish`。`excerpt` 必须为连续原文，按现有 JS 字符串长度判断 50–3000，不能带标题。`images` 省略沿用来源关联、空数组解除、最多 8 张不同图的确切版本。仅选文进入正式节。相同授权范围下最近一次相同发布证明的重试可返回 `unchanged:true`，不得增加修订。普通写入不可套用该特例。版本校验与权限检查的报错次序遵循现有各分支，禁止照普通写入重排发布校验。
- **无迁移**　`persona/cards/`、`persona/index.json`、版本快照与正式卡库仍分离。无需新增字段、索引、表、DDL、迁移或补写操作。若 B 获准，仅加 D4 的只读响应。按后端测试、面板适配、构建产物、隔离回归顺序开发，回退时先撤本次 UI 依赖再撤新增 action。只撤本次补丁，不能恢复整个工作区或用旧库覆盖历史。

### D3　容易误判的授权示例

以 D2 的 A 卡为例，第二节名为“近况”。工具正文取 60 个“甲”，排除过短造成的拒绝。

1. 当前两节均未授权。`dfy_role_write({version:"V1",section:"s2",text:正文})` 拒绝“章节未授权”。同名 P1 自述卡设首选，正式 `version` 仍为 V1。
2. 用户在临时面板发 D2 的 edit。即使第二节现已授权，旧 V1 写仍先因版本失效被拒。重读得到 V2 和稳定 ID，写 s1 拒绝，写 s2 成功一次。再次使用 V2 不能追加相同普通修订。
3. 用户暂停，已授权位仍为 true。面板须区分“已授权”和“当前暂停”。恢复后再次撤销该节，旧令牌失败，重读后仍拒写。若改选同名来源的另一张正式卡，不按标题或序号自动匹配。
4. 投递策略 `provider:'plugin'` 与 `confirmed:null` 可同时成立。刚编辑成新版本不等于宿主已接收新版本。`confirmed:{cardId,revision,at}` 只表示最近确认，必须同时对比卡 ID 与修订，不能宣称模型使用成功。

### D4　仅在 Q1=B 获准后新增的最小接口

复用 D2 路由，新 action 统一叫 `draftSummary`。采用独立请求，现有 `read` 不扩大返回范围。示例为请求和 200 响应。

```json
{"action":"draftSummary","version":"V2"}
```
```json
{"ok":true,"count":2,"preferred":{"title":"示例草稿","version":3},"readOnly":false}
```

`count` 是当前 `category==='cards'` 的条目数，按条目不按历史计数，空库为 0。`preferred` 为 null 或 `{title:string,version:正整数}`。允许有卡而无首选，此时不能选第一条代替。私有标题仅本次成功查询展示，禁止返回或记录草稿正文、历史、目录、文件名、hash、身份信息或其他档案分类。不得把首选解释成发布或生效。`readOnly` 由现有 HTTP 层附加。缺令牌、令牌不匹配、档案损坏沿用 400，非法身份、只读和不匹配绑定按 D2 拒绝。旧后端不支持时显示功能不可用，保留正式卡操作，不能探测其他端点或回退到导入接口。


## 5. 逐项开发

用例及 V 编号见 [验收与命令](TEST-CASES.md)。以下文件清单同时限定允许修改的范围。除明示新增外均为已有文件。无默认删除项。所有 UI 任务的 `client.js` 只能由构建生成。

<a id="t01"></a>
### 【T01 面板到工具的授权闭环】

- **目标及依赖**　R01、R02，无前置。先用既有证据认定默认未授权是预期，排除选卡、暂停、读旧令牌或工具作用域错误。
- **阅读入口**　D1–D3。`test/plugin-roles.test.mjs` 的 `fixture`、P6 和 P2 测试，`test/personal.test.mjs` 的面板请求夹具，`test/session-binding.test.mjs` 的只读过滤，`scripts/verify-dsh-settings.mjs` 的虚构卡片交互。
- **修改边界**　只新增 `test/role-panel.test.mjs`，必要时扩展 `scripts/verify-dsh-settings.mjs` 现有角色卡块。禁止修改库格式、授权判定、已有 P6 测试预期或 Bridge。
- **实现步骤**
  1. 独立临时 `dataRoot`、`bindingFile`，显式构造 `createBinding`、`createMemoryFacade` 和 `registerTools`。复用 `Readable`、`panelAdmission` 和 `handleApi` 构造 `panel(body,options)`，返回状态、头与解析 JSON。模拟准入仅限进程内 fixture，不能给真正服务加测试旁路。按 `index.js` 的 `watchBoundAgent` 分支，用 `binding.authorize(agent)` 取得 `allow`，非空才按 registerTools(ctx,facade,log,config,allow,trace) 注册。以 `spec.execute(args,{agent})` 调用。保留旧 spec 再换绑，`lib/toolkit.mjs` 的 `createToolRegistrar` 应返回 `{ok:false,message:"会话未授权"}`。只测不带 `allow` 的门面无法证明这一点。
  2. 所有用户改动经面板 HTTP，助手动作走捕获的已注册工具 `execute`。逐步跑 D3，夹入暂停、恢复、选卡、同名首选和并发。验证工具看不到候选卡表，拒绝前后比较库字节与历史数。拒绝时不要盲查备份是否修改。
  3. 用分段请求在读体时换绑。分别测未认证、旧会话工具、只读和 Bridge 普通路径。验证指定版本发布及独立回退，借用既有 P4 用例，不重新实现发布。若确定有授权绕过，保留失败用例，阻塞受影响的合并，先记录权限影响与待修边界。
- **验证**　插件根 V0、V1，具备临时宿主时加 V5。C01–C05。既有与新增断言均通过，无额外修订或跨库副作用。
- **完成条件**
  - [ ] 有逐步的预期/实际拒绝原因、版本变化和脱敏计数。确认同绑定重读可生效，换绑重新挂载按原规则。
  - [ ] 能分辨预期拒绝与实际失效，不把已有 P6 用例改名当交付。

<a id="t02"></a>
### 【T02 现有角色卡页绑定失效与异步保护】

- **目标及依赖**　R03，T01 后开工。仅修既有交互，独立于新展示决策。
- **阅读入口**　D1、D2。`ui/pages/binding.js` 的 `Binding.reloadBinding/bind`，`ui/pages/roles.js` 的 `useRoles`、`request`、`generation`，`ui/panel.js:Settings`，`ui/chat-observer.js` 的 `changed`。`test/ui/panel.test.mjs` 的 Playwright 请求拦截及 `test/ui/fixtures.js:mockPanel`。
- **修改边界**　修改上述前三个 UI 源文件，新增 `test/ui/role-panel.test.mjs`，按需扩展 `test/ui/fixtures.js`、`scripts/verify-dsh-settings.mjs`，生成 `client.js`。不改 `chat-observer.js`、HTTP、工具、注入或权限。
- **实现步骤**
  1. 先写 C06。当前 `reloadBinding` 只替换绑定组件状态，已显示卡片没有同步失效。`bind` 成功会发 `dfy-binding-change`，但 `useRoles` 清空后只依赖 `[tab]` 触发加载，停留本页不会自动读新卡。`request` 的旧 `finally` 仍可能释放新请求的忙态。这些是静态风险，先记录复现结果，不声称已实测。
  2. 在 `Settings` 将 `initial` 传给 `useRoles`。拟让 Hook 返回 `{renderRoles,onBindingSnapshot}`，将后者作为回调传给 `Binding`。GET 刷新或 POST 成功均用服务端 `next` 通知。保持现有 POST 事件给聊天观察器，角色页改由单一回调失效，不叠加旧事件监听导致两次请求。不要在 GET 时额外触发聊天观察器重连。失败不假造成功。按 `revision`、`bound`、`id`、`error` 比较，ID 相同代次不同也失效。只留必要的瞬时比较值，绝不落浏览器持久化。
  3. 失效顺序为同步自增 `generation.current`、废弃角色请求令牌、清空 `data/draft/diff` 与本页提示，更新 `scopeEpoch:number` 和 `bound:boolean`。`[tab,scopeEpoch]` effect 仅在本页、绑定有效、无快照和无在途请求时首次读。未绑定/异常不展示卡片，用户走绑定栏处理。失败只显示可手动重新读取的安全提示，不自动循环。已绑定无卡沿用空态。未变化的绑定刷新和普通换页都保留草稿。
  4. `Settings` 单独持有 `rolesBusy:boolean`，给 Header、Binding、目录和角色按钮传组合忙态，角色请求只能释放自身标记。请求用同步 ref 防双击。成功、失败及 finally 都核对当前代次和请求号。组件卸载使请求失效。重读/编辑不得被旧响应吞掉。写入失败保留同绑定草稿和原令牌，提示先核对新版本，不能自动套用新令牌。放弃草稿后沿用重新读取。响应未知先查结果，禁止自动再次写入。
- **验证**　插件根 V0、V2、V5，C06–C08。使用可人工控制完成顺序的两个 Promise，分别释放旧成功和旧失败，验证当前按钮、错误与数据均未回退。
- **完成条件**
  - [ ] 换绑或解绑后旧正文、历史和未保存内容不可见，未跨范围保存。相同范围切页不丢稿。
  - [ ] 重复点击只出一个请求，失败能重试，聊天观察器仍按原规则接收绑定变更。

<a id="t03"></a>
### 【T03 解释正式卡授权和投递】

- **目标及依赖**　R04。T02 且 Q1=A/B，未批准不得实施。
- **阅读入口**　D1–D3，`ui/pages/roles.js:provenance/useRoles`、`lib/role-injection.js:rolePolicy/roleTurn`、`test/role-injection.test.mjs`。
- **修改边界**　`ui/pages/roles.js`、`test/ui/role-panel.test.mjs`、必要的 `test/ui/fixtures.js` 与生成的 `client.js`。只用现有样式和响应，不加新标签页、工具或后端字段。
- **实现步骤**
  1. 增加页内纯函数 `describeRoleAccess(data,section) → string`。无快照时沿用 T02。无卡显示空态。保存的授权状态直接读 `section.editable`。另列当前原因，顺序为只读、暂停、未授权、允许自主修改。保留用户编辑权限与自主权限的区别，暂停不清勾选。缺失布尔值不作可写推断。
  2. 主区域标明插件正式卡名与 `card.revision`。没有授权节时指明“编辑章节与权限 → 允许圆子修改 → 保存修订 → 重新读取”，不得主动勾选。只读模式隐藏写入口。用户成功保存后展示返回快照，不强制重启。
  3. 单列 `policy.provider` 的 plugin、bridge、none、blocked 和 `policy.conflict`。`confirmed` 空、当前版、历史版三态按 D3 区分，缺失时不推测。自述来源沿用 `provenance`，长标题自然换行。不重复实现系统主题与字体控制。
- **验证**　插件根 V1、V2、V5，C09、C10。桌面和窄屏各测，比较显示、实际授权与工具结果。
- **完成条件**
  - [ ] 授权、可写原因、首选、已发布版本和最近投递不会互相冒充。
  - [ ] 网络记录没有新增权限写入或隐式开启开关。

<a id="t04"></a>
### 【T04 只读自述卡概况】

- **目标及依赖**　R05，T03 且 Q1=B。未明确批准前禁止新增读取面。
- **阅读入口**　D2、D4，`lib/personal-store.js:openStore/read/validate`、`lib/personal-archive.js:authorized`、`lib/plugin-roles.js:access`、`lib/webapi.mjs:handleApi`。`store.list` 的现有 metadata 含多余字段，不直接透传。
- **修改边界**　修改 `lib/plugin-roles.js`、`lib/personal-store.js`、`ui/pages/roles.js`、`test/role-panel.test.mjs`、`test/ui/role-panel.test.mjs`、`test/ui/fixtures.js`、`client.js`。沿用现有 roles 分发及 `readOnly` 允许列表，禁止扩大导入、工具或管理员通路。
- **实现步骤**
  1. 在 `openStore` 返回对象新增 `draftSummary()`。一次 `read()` 获取通过 owner 校验的索引快照。遍历 `db.entries`，对每条仅取 `current(entry)`，只数当前 `category==='cards'` 的条目。按 `db.preferred===entry.id` 提取标题和版号。没有首选返回 null，索引损坏沿用 `failure`，不读取或修复正文，不自行根据散文件推断条目。不得按路径或同名推断关系。
  2. 在 `access` 内部把 `draftSummary` 归入非写操作，独立分支要求 owner 且 `input.version===version`，只调上述方法，禁止工具路径。现有路由在 `hub.readOnly` 时先拒绝该 action。无表单写锁、无索引变更、无目录创建。版本只校验该面板卡片与绑定，不代表两个库共享事务。每次查询为一个独立时点。
  3. 先跑接口用例，再在角色页无编辑稿、已读正式快照且非只读时提供“查看自述卡概况”。单独维护 `idle/loading/ready/error` 和 `{count,preferred}|null`，默认折叠，不随首读发请求。点击时 `jpost('/roles',{action:'draftSummary',version:data.version})`。捕获代次、版本和请求号，重复点击、过期响应、切页、折叠和正式卡刷新都按 T02 失效。不得用此结果替换正式快照。空库、无首选、错误重试分别显示，不生成发布、设首选或跳转文件的按钮。
- **验证**　插件根 V1、V2、V5，C11–C13。读前后比对两个库与备份，确认无新增文件。
- **完成条件**
  - [ ] 明确记录 B 的批准范围，响应为 D4 白名单，工具与日志没有新增私人元数据。
  - [ ] 新 UI 配旧后端可保持正式卡功能，旧 UI 仍按旧请求工作。

<a id="t05"></a>
### 【T05 遗留问题证据复核】

- **目标及依赖**　R06、R07，可独立开始。区分既有离线保护与缺失的真实观察。
- **阅读入口**　[角色卡 P5 部署时间线](../../m8-role-cards.md)，Bridge `src/bridge.js` 的 `trackTurnEvent` 返回后 `ended.reason.kind`、`pendingWakeKeys`、`buildWakeReminderPromptV2`、`sendWakePromptV2`，`scripts/test-delivery-regressions.mjs:wakeFixture`。插件 `lib/works.js:ensureDir/ensureCategory/saveDraft/finalizeDraft`、`lib/personal-import.js:importBatch`、`lib/personal-archive.js:panel`、`ui/pages/personal-import.js`。
- **修改边界**　先零改动回归。仅在缺断言时补 `../qq-bridge/scripts/test-delivery-regressions.mjs`、`test/works-categories.test.mjs`、`test/personal.test.mjs`。禁止重复改 Bridge 收尾或改动发布、注入。新失败先记录最小复现及影响，涉及权限、唤醒语义或数据兼容时先修订计划。
- **实现步骤**
  1. 以部署记录划分修复前后。真实自然回合只核对仓库文档。使用虚构事件走 reserved2 错误、中止和正常路径，分别检查提醒、租约、计数、睡眠截止时间与下一轮。通过已有分段回执测试验证不受影响。不得主动获取线上证据。
  2. 复用六类现有用例和 P1 用例。确认旧目录只创建默认分类，按需扩展且保护 `projects.json`。用虚构旧稿试一次预览、复制、重复申请及换绑。核对原件、历史、归属、索引、正式卡均符合 C15、C16。
- **验证**　插件根 V3，Bridge 根 V4，C14–C16。已有断言充分时只记录证据，禁止为制造差异重写测试。
- **完成条件**
  - [ ] 两仓离线结果分别记录，真实自然回合缺口单列 UNVERIFIED。
  - [ ] 六类、注册表保护和导入结果有可定位用例。复现失败不虚报修复。

<a id="t06"></a>
### 【T06 手机平台目录关系验证】

- **目标及依赖**　R08。仅当有目标手机独立测试运行时且可用临时目录时开展。不为取得环境连接私人设备。
- **阅读入口**　`selfcheck.mjs` 的 `relateDirs` 四行自检、`lib/webapi.mjs` 重导出、`lib/web-storage.mjs:relateDirs/moveDataRoot`。
- **修改边界**　只记录结果，必要时新增 `test/path-relations.test.mjs` 仅做内存路径断言。不改迁移、大小写、安全校验或平台路径算法。
- **实现步骤**　在可丢弃平台副本执行 V6。使用平台自带 `path.join`，不硬编码盘符。若出现差异，记录平台、Node 版本、关系名与最小失败输入的结构，不写设备路径。仅验证关系，不调用移动、系统文件管理器或真实目录扫描。
- **验证**　C17。缺环境保持 BLOCKED，可继续 T07–T09。
- **完成条件**
  - [ ] 实机四个关系及同前缀兄弟路径结果正确，明确区别于浏览器窄屏结果。

<a id="t07"></a>
### 【T07 可比较的性能基线】

- **目标及依赖**　R09，可独立开始。在 T08 前固定样本、脚本和基线代码。
- **阅读入口**　[维护计划](../../maintenance-plan.md)、[M0](../../m0-baseline.md)、[双渠道性能样本](../../m8-a2-qq.md)。`index.js → lib/chat-listener.js:listenChat/sync → lib/chat-journal.js:flush/receive`。Bridge `src/bridge.js → src/chat-outbox.js:openOutbox/flush`。`lib/tools-library.js` 的 `dfy_work_project(action='list') → facade.works.projects → lib/works.js:listProjects`。
- **修改边界**　可扩展 `scripts/bench-m8.mjs` 与 `scripts/bench-chat-journal.mjs`，保持原参数、数据集和正确性断言。不得修改生产计时、SQLite 同步、队列确认或测试阈值来取得更好数字。
- **实现步骤**
  1. 现有脚本分别统计耗时，`bench-m8.mjs` 的 RSS 为调用末值。保留原字段，新增一致的 `p50Ms/p95Ms/maxMs/totalMs/rssStartMiB/rssEndMiB` 和样本数。毫秒排序用副本，分位索引 `ceil(p*n)-1`，空样本报错。区分同步调用时间、总墙钟与交互延迟。末值不当做峰值。
  2. 在 `bench-m8.mjs` 现有默认项目分支新增可选 `--large-projects`。沿用每项目 20 行、1 个存在的文件，扩到 500 项目、10,000 行。旧 100/2,000 基准保持原样。单独统计生成时间，不计入查询。用 `test/works-categories.test.mjs` 补齐多分类、缺文件与未注册语义，不让计时测试替代业务断言。
  3. 按 V7 串行采样。记录 Node、临时宿主版本、冷热、批次、数据规模和离群情况。对比 `readIndex`、行筛选、`hasFile` 的成本，可在脚本中临时计数文件查询并于 finally 恢复，统计与正式计时分轮运行。不要把事件补录、入队 fsync、补交和 UI 响应混成一个指标。
- **验证**　C18、C19。大消息与真实面板延迟需 V5 的桌面副本。缺宿主只阻塞相应样本，可凭完整列表基线开展 T08。
- **完成条件**
  - [ ] 四类路径分别有可复测数据或明确缺口。已确认作品库现状为每次调用一次读索引，无跨请求缓存。
  - [ ] T08 具备同工作树、同脚本的两种规模基线及语义对照。

<a id="t08"></a>
### 【T08 有条件的作品项目统计优化】

- **目标及依赖**　R10，T05 的作品回归与 T07 列表基线通过。无可测瓶颈时结束为“保留原实现”，记录依据。
- **阅读入口**　`lib/works.js:listProjects/readProjectsRaw/readIndex/rowKind/hasFile/subdirsOf`、`test/works-categories.test.mjs`、`scripts/bench-m8.mjs`。当前每个项目各过滤完整 rows。历史附加分组表已因内存上涨撤回，不再为每个项目保存原始行数组。
- **修改边界**　仅修改 `lib/works.js:listProjects` 及必要的文件内私有计数辅助函数，扩展 `test/works-categories.test.mjs`。不改变门面、类型表、返回结构、注册表、历史文件、去重规则或跨调用缓存。
- **实现步骤**
  1. 先写 C20。用 T07 脚本在单独的计时轮对内存中的同一批项目名和行仅做现有分类、项目名匹配，返回每项目命中数供断言，不做文件访问。若大集至少两批匹配 p95 都低于 5 ms，记录原因后不改源码。否则仅试以下候选，与原快照逐项比较。
  2. 维持 `ensureDir → normalizeCategory → readIndex`。仍按分类顺序、注册表顺序、原有磁盘枚举顺序组装结果，保留项目缺失目录、未登记目录、描述、子目录和计数字段顺序。计数按需只存每个项目的 3 个数字：

```text
对每个要求的分类 cat
  按原规则列出该分类要返回的条目，记录对应的起止下标
  用本分类 Map<项目名, 三个计数> 初始化零，不收集索引行
  空 Map 跳过本轮扫描
  遍历已读取的 rows 一次
    category !== cat 则跳过
    按 e.project || '' 精确取计数，缺项目或 !hasFile(dir,e) 则跳过
    rowKind(e) 为 draft 加 drafts，为 archive 加 archives，否则加 works
  把计数复制到本分类待返回条目，释放 Map
返回原顺序的 out
```

  3. `text/shared` 正文、归档各一条，`code/shared` 草稿一条，删除 text 正文后结果按 works/drafts/archives 为 `text=(0,0,1)`、`code=(0,1,0)`。勿以同名、相同正文或索引 flags 合并。相同文件有多条合法索引行时保持原先逐行计数。每次调用仍查询磁盘。
  4. V7 重测，用 C20 保留门槛判断。未达标只撤本次列表实现，不恢复 HEAD，保留既有索引复用和有关证据。
- **验证**　插件根 V3、V7，C16、C19、C20。
- **完成条件**
  - [ ] 语义逐项一致且收益达标才保留候选，否则有明确不改或回撤结论。

<a id="t09"></a>
### 【T09 交付门槛与交接】

- **目标及依赖**　R11。按任务表汇总，T03/T04/T06 只在具备条件时纳入。
- **阅读入口**　[当前交接](../../m8-handoff.md)、[A5 结论](../../m8-a5.md)、[状态表](PROGRESS.md)、[最终验证](TEST-CASES.md#final)。
- **修改边界**　后续开发收尾可更新 `docs/m8-handoff.md`、`docs/m8-start.md`、`docs/m8-role-cards.md` 和本目录 `PROGRESS.md`。不在本次规划中改旧文档。无新增部署或正式切换步骤。
- **实现步骤**　汇总实际变更及对应 R/T/C，运行 V8，分开记录两仓工作树、测试环境、通过/失败/跳过及范围。核对 UI 构建产物、私有数据边界和旧改动保留。写清上线前独立事项、待确认范围及回退限制。
- **验证**　C21、C22，插件和 Bridge 各自根目录。未运行的环境验证不得以历史数字抵扣。
- **完成条件**
  - [ ] 每项任务有状态、可复现证据、阻塞与下一步，所有实际变更均有回归结果。
  - [ ] 未改正式实例，无自动切换、迁卡、授权、提交或部署。
