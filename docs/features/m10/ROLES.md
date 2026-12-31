# 人格卡编辑、权限和实际送达

[计划](PLAN.md) · T10–T13 · [公共约束与命令](DELIVERY.md) · [验收](TEST-CASES.md)

## P1 从哪里改

当前 `ui/panel.js:Settings` 挂 `ui/pages/roles.js:useRoles`，绑定变更由 `ui/pages/binding.js:Binding` 通知。`jpost('/roles',…)` → `lib/webapi.mjs:handleApi` → `facade.role.panel` → `lib/plugin-roles.js:pluginRoles.access` → `lib/personal-archive.js:personalArchive.authorized`。角色工具从 `lib/tools-personal.js:registerRoleTools` 走 `role.tool`，注入从 `lib/inject-self.js:wireSelfInject` 经 `lib/role-injection.js:roleTurn.propose` 取 `role.delivery`。三者权限不同，所有者标志只取服务端调用入口。

| 任务 | 修改或新增 | 目的 |
| --- | --- | --- |
| T10 | 改 `ui/pages/roles.js`，构建 `client.js` | `describeRoleAccess/renderRoles` 权限名称和分组校验。 |
| T11 | 改 `lib/{plugin-roles.js,role-publication.js,tools-personal.js,webapi.mjs}`，新增 `lib/role-modules.js` | 扩展 `decode/validate/verifyRoleCopy/access`，分离受保护字段，兼容历史、复制、恢复及发布。 |
| T12 | 改 `index.js`、`lib/{inject-self.js,role-injection.js,plugin-roles.js,webapi.mjs}`，新增 `lib/memory-guide.js` | 取实际 `registerTools` 返回值，扩展 `roleTurn` 和面板预览，不改变工具顺序、注册范围及回合载体。 |
| T13 | 改 `ui/pages/roles.js`、`ui/panel.js`、`test/ui/fixtures.js`，新增 `ui/pages/role-modules.js`，构建 `client.js` | 从 `useRoles` 提取编辑区，以当前卡与版本为草稿边界，保留现有面板导航与保存反馈。 |

<a id="p2"></a>
## P2 模块、权限和迁移

**技术决策。** 卡内保留三个独立内容域，外加历史和只读预览。外部工具有独立编辑区，内容随卡迁移，适合只有插件的新电脑。记忆说明由代码维护。不同卡的安全底线是最高优先的卡内文字约束。编程卡可以写工作区内允许的操作，聊天卡可以写禁止发消息、修改文件等边界。实际可执行能力依赖 DSH、Bridge 和现有工具授权。面板要明确注明文字不能替代权限隔离，切卡不会自动改宿主权限。如需硬隔离，部署时还要给不同会话配对应工具授权。本期不为任意自然语言实现通用权限引擎。

| 操作 | 已认证、可写的所有者面板 | 已绑定且可写的大肥鱼工具 | 维护 Agent |
| --- | --- | --- | --- |
| 普通章节与排序 | 新建、改名、增删、分组、排序、逐节授权、恢复 | 仅当前卡未暂停且 editable 的正文。不能改授权、结构或卡名 | 无新增身份 |
| 安全底线 | 逐卡编辑、单独历史预览和确认恢复 | 当前规则可读，禁止写和恢复 | 无权直写 |
| 外部工具指引 | 编辑，审阅外部草案后确认，单独恢复 | 只读当前指引 | 提供文本草案，由所有者核对差异后保存 |
| 内置记忆说明 | 只读 | 随实际工具和模式生成 | 不可修改 |
| 选卡、暂停、注入开关、迁移 | 保留现有 owner 操作 | 禁止 | 禁止 |

- 数据在 `dataRoot/state/plugin-roles/<persona摘要>.json` 及同名 `.bak`。保留 `{schema,db,checksum}`、`hash(db)`、`db.persona/cards/active/revision/paused/injectEnabled/injectEpoch` 和原有 `card.id/name/history`。现有 history 每项含 `revision/at/by/sections/publication?`，`sections` 继续保留 `id/title/text/level?/editable/published?`。每个新模块化历史项另有 `modules:{safety:string,external:string}`，两个字段非 null，空串表示明确未配置；不允许从别的卡、全局模板或上一个版本隐式借值。内部 `moduleSource` 仅在显式迁移时可选，记录原 revision、章节 id 与目标域的映射，无第二份正文。保留线性历史，保护域单独对比和恢复，不另建索引、数据库或编辑权限表。
- 复用 `validate`。1–64 节，名称/标题按 `label` 至多 100，层级和去重沿用现规则。仅紧跟三级子节的空二级允许为空且 editable 必为 false。新增普通章节默认 false，移动分组时携带子节。自主正文仍为 50–3000 字、无标题，工具不能写模块或添加章节。每个保护域最多 8192 个 UTF-16 单元，合法 Unicode，统一 LF，不含控制字符、伪造系统分隔标记或模式标记。模块加普通章节及标题的 UTF-8 合计 ≤64 KiB，库 ≤32 MiB。字段是纯文本，不加载文件、不执行内容。普通章节同名、引用或声称授权均不会改变保护域。
- `decode` 先校验原 schema、checksum、persona 和结构，再从 schema 1 或 2 解码。schema 1 和无 modules 的旧历史在内存呈现空保护域、`modular:false`，原文、顺序、ID、权限与已发布来源不变。读、预览、旧卡常规修改不隐式改成模块化卡。首次确认迁移或创建模块化卡时原子升级容器为 2。允许同库中其它老卡继续未迁移，schema 2 新写保留各卡形态。只接受这两个版本，校验失败保留主文件与备份，不自动重置。
- 旧卡可先在面板查看原章节，再选择保留、移入安全底线、移入外部指引。只接受所有者明确勾选的完整非分组章节，按原序拼接标题与正文。仅从普通区移出明确选中项，展示删除、权限失效、旧来源保留在历史中的差异。保留至少一个合法普通章节，不留孤儿分组，复杂分组先由用户整理。本次不按标题自动分类、不删除旧卡中的记忆说明。原文仍留在旧 revision。Bridge `preview` 的来源核验和已有导入限制保留，复制为新卡时所有 id 重发、权限默认关闭，模块默认空，只有所有者显式确认才复制模块。禁止回写 Bridge 或改动 P1 自述档案。
- 一次确认只追加一条历史，普通更新复制当前 modules 不变，保护域修改复制全部其它内容。普通 `restoreCard` 只恢复普通区域，禁止把已移入保护域的历史 id 还原成可编辑副本。遇到该类冲突返回错误并要求逐节恢复合法项。`restoreModule` 只取同卡有模块的旧版指定域，其余保持不变。工具恢复同时需要当前和历史 editable。`previewPublish/publish` 仅限现有授权 section，保留 `publication` 的 cardId、版本、proof、来源图片复核和重复提交不记新版本的逻辑。工具 diff 不返回受保护的历史正文，当前工具只读可看当前生效规则。禁用从普通草案、伪造 owner、过期 proof、跨卡 revision、批量导入或工具参数绕开检查。

<a id="p3"></a>
## P3 HTTP 和提交

继续使用 `POST /api/dfy-memory/panel/roles`，面板准入见 D02。读 `{"action":"read"}`。保持响应 `ok/version/paused/card/history/choices/policy/confirmed/readOnly` 和旧动作；下例为关键字段节选，示例卡和令牌仅表示类型。

```json
{"ok":true,"apiVersion":2,"version":"v1-token","paused":false,"readOnly":false,"card":{"id":"card-a","name":"示例","revision":1,"modular":true,"sections":[{"id":"s1","title":"偏好","text":"示例内容","editable":false,"level":2}],"modules":{"safety":"外发前取得确认","external":"绘画前先查本机工具说明"}},"history":[{"revision":1,"at":1780272000000,"by":"owner"}],"choices":[{"id":"card-a","name":"示例"}],"policy":{"provider":"plugin"},"confirmed":null}
```

拟新增面板动作及约定如下。除 read 外沿用 version，所有新动作需要 `apiVersion:2`。针对当前卡的新动作另传 `cardId` 并与 active 比对。更新成功返回完整新 read 结构。diff 沿用 `changes/removed`，面板额外返回 `moduleChanges:[{key,before,after}]`，旧卡缺字段明确标“当时未配置”。

```json
{"action":"create","apiVersion":2,"version":"v0-token","name":"示例","sections":[{"title":"偏好","text":"示例内容","editable":false}],"modules":{"safety":"","external":""}}
{"action":"edit","apiVersion":2,"version":"v1-token","cardId":"card-a","name":"示例","sections":[{"id":"s1","title":"偏好","text":"修改后的内容","editable":true,"level":2}]}
{"action":"setModule","apiVersion":2,"version":"v1-token","cardId":"card-a","key":"external","text":"查看本机说明后再决定是否绘画","confirmed":true}
{"action":"restoreModule","apiVersion":2,"version":"v2-token","cardId":"card-a","key":"safety","revision":1,"confirmed":true}
{"action":"previewModules","apiVersion":2,"version":"legacy-token","cardId":"card-a","mapping":[{"section":"s2","key":"safety"}]}
{"action":"migrateModules","apiVersion":2,"version":"legacy-token","cardId":"card-a","mapping":[{"section":"s2","key":"safety"}],"proof":"preview-token","confirmed":true}
{"action":"previewDelivery","apiVersion":2,"version":"v1-token","cardId":"card-a"}
```

- `key` 仅 safety 或 external。`previewModules` 返回 `{ok:true,version,sections,modules,proof}`，proof 绑定当前授权、卡、修订、映射和结果摘要，正式提交锁内重算。`previewDelivery` 返回 `{ok:true,version,provider,body,guide,reason}`，body 为本卡候选文本，guide 为内置片段，两者分开返回防重复。不可投递时 reason 说明原因，预览不改变 confirmed。只读模式仅放行 read、diff 和新增 previewDelivery，禁止迁移。旧服务没有 apiVersion 时新面板保持只读并提示升级。新服务拒绝老版面板修改已模块化卡，原有角色工具继续按 P2 的授权合同工作，不能把缺字段当清空。
- `access` 先按 panel/tool/delivery 白名单解析，未知字段、非法动作或多种写入意图同时出现返回 `400 {ok:false,error:"…"}`。`personal.authorized` 复验，写入走 `lockLibrary → 读主文件 → 校验 version=hash([grant,revision,root,db]) 和 active → 生成新 db → 校验容量和 checksum → guard → replace(.bak) → 比对原文件字节和 guard → replace(主文件)`。写前保证 .bak 是之前的完整主文件。中途失败主文件保持旧版本，备份可能已刷新。旧版本请求沿用角色接口 400 冲突提示，重新读取比对，不盲重试。无修改不增加历史。迁移前另存库外受保护的完整快照，覆盖式 .bak 不可当长期回滚点。旧程序会拒读 schema 2，降级须停写、保留新库，再由所有者确认恢复成套原库，迁移后的新增修订不自动合并。

<a id="p4"></a>
## P4 注入、内置说明与编辑交互

1. 拟增 `renderCard(card) → string`，老卡用 `renderRoleBody(sections)` 原格式。新卡先“本卡安全底线”，再原普通章节，再“外部工具指引”。空模块整块省略，缺少底线在面板提醒。外部工具示例可写“刷抖音或 B 站先查当前环境的工具清单；若提供 qq_manual，再查该工具说明。绘画先核实是否会自动发送。”指引保留角色习惯，但工具名仅是线索。配套源码有 `qq_manual` 不保证本机有手册，`qq_draw` 有发送副作用，不暴露凭据或断言工具可用。
2. 拟增 `buildMemoryGuide({names,mode,readOnly}) → string`，由 `index.js` 按当前已授权挂载实例给出 `registerTools` 的实际返回名，换绑或卸载失效。仅提示可用的 `dfy_memory_recall`、`dfy_context_search/raw`、`dfy_memory_save/update`、`dfy_context_summarize` 等，说明核实原话、事实与承诺分开、当前模式和 A5 的阅读要求。无工具或无有效挂载时返回空，面板标未知。限制 600 个完整字符，按完整句裁剪。禁止写入卡库。作为插件卡投递时的末尾独立说明块，预览同一构造函数。无卡或 Bridge 负责送达时仍有既有工具描述，不追加第二张卡或重复提示。
3. 保留 `rolePolicy` 的 blocked/bridge/plugin/none、`eligible`、`step===1`、注入开关、`agent/pre-step`、用户消息确认和 surface 变化重置。`roleTurn.propose` 的版本键在 card.id、revision、epoch 之后加说明摘要，变卡/改底线/改模式下个合格回合刷新，未变化沿用间隔小于 4 回合不重发。同回合只送一份，`observe` 收到实际对应消息才 confirmed。撤权、停用或路由阻塞清 pending。旧上下文不会被自动擦除，不承诺历史消息消失。
4. `useRoles` 持有 `data|null`、`moduleTab`、`draft`、`dirty`、`diff|null`、`preview|null`、折叠 id 集合及现有 generation/sequence/inFlight。子导航“人格与设定 / 安全底线 / 外部工具 / 版本历史”，右侧或下方只读“注入预览”。普通区支持新增、删除确认、上移下移、折叠、逐节授权，按组移动，稳定 id 作 key，新项用仅本地临时键。保护区独立保存，外部 Agent 草案仅粘贴为文本，显示新旧差异、清空风险和确认按钮。切区保留草稿，保存一域后仅在其它域基准未变时重置其版本，冲突保留输入供比对。切卡/恢复/迁移前明确提示未保存内容，允许取消。绑定变化按 D03 无条件清空。
5. 首次进入才读，加载中禁写，空库可建卡或显式预览导入。无权、只读、暂停、未配置、未注入、Bridge 接管分别显示。失败保留当前输入和重试入口，冲突先重读再由用户确认。无自动保存。窄屏允许换行和键盘操作。预览标明候选来源、当前提供方和最近确认版本，不把保存成功等同于已送达。

<a id="t10"></a>
### 【T10 权限文案与分组】

- **目标及依赖** R11，无前置。核对现有六处人格卡内文案。
- **阅读入口** P1 T10、`lib/plugin-roles.js:validate` 和 `test/ui/role-panel.test.mjs`。
- **修改边界** P1 T10、`test/role-panel.test.mjs`、`test/ui/role-panel.test.mjs`。不改角色正文、Bridge、其他页面或存储枚举。
- **实现步骤** 复选框准确显示“允许大肥鱼修改”，同步说明、空态、授权标记、历史 self 作者和 diff。空二级分组禁勾，失去最后子节时要求补正文或显式删除，保留子级与层级。
- **验证** V4 和 V6，C44–C46。核对提交体仍是原布尔值。
- **完成条件**
  - [ ] 六处称呼一致，合法分组可往返，非法状态提交前可见。

<a id="t11"></a>
### 【T11 按卡存储与防越权】

- **目标及依赖** R12–R14，依赖 T10，使用临时 schema 1 卡库及副本。
- **阅读入口** P1 T11、P2–P3、`lib/personal-files.js:lockLibrary/replace`、`lib/role-publication.js:publication`。
- **修改边界** P1 T11 与 `test/{plugin-roles,role-panel,personal,session-http}.test.mjs`。不改绑定、Bridge 卡文件、P1 草稿或历史正文。
- **实现步骤** 先双读与校验，再实现 `normalizeModules(input)`、`mapSections(current,mapping)` 和 P3 预览证明。扩展 access 动作白名单和各写分支的保护域保留，最后覆盖迁移、备份、恢复和复制验证。独立测试直接调用 role.tool 和伪造面板入参。
- **验证** V6，C47–C53。逐字节比较旧库和失败后的主文件。
- **完成条件**
  - [ ] 两张卡互不污染，所有侧写入口均受控，迁移可预览且冲突不落库。

<a id="t12"></a>
### 【T12 送达与内置用法】

- **目标及依赖** R12–R15，依赖 T11、T06。使用虚构已挂载工具集和可变模式。
- **阅读入口** P1 T12、P4 前三项、`lib/register-tools.js:registerTools`、`lib/toolkit.mjs:createToolRegistrar`。
- **修改边界** P1 T12 及 `test/{role-injection,turn-injection,injection-priority,backend-contract,role-panel}.test.mjs`。不新增工具或改变 Bridge 策略。
- **实现步骤** 实现纯构造器与动态工具来源，接入 previewDelivery，再接入实际 propose 和版本键，保持观察确认链路，测试撤权与重复回合。
- **验证** V6，C54–C58。逐段比对预览与真正送达的文本。
- **完成条件**
  - [ ] 首次与换卡送达正确，实际工具集与说明一致，受限上下文无卡片泄露。

<a id="t13"></a>
### 【T13 编辑器与预览】

- **目标及依赖** R11–R15，依赖 T11、T12。先用 P3 虚构响应。
- **阅读入口** P1 T13、P4 后两项、`useRoles.request/onBindingSnapshot`。
- **修改边界** P1 T13 及 `test/ui/{role-panel,panel,personal,bridge-roles}.test.mjs`。禁止引入新前端运行时和直接文件操作。
- **实现步骤** 按 P4 提取编辑组件，映射 P3 动作，加入预览和迁移确认，最后验证跨标签草稿、异常、旧服务及窄屏。保留 T10 文案。
- **验证** V4、V6，C59–C63。检查真实请求次数与版本。
- **完成条件**
  - [ ] 四个区和只读预览完整可用，错误可恢复，历史和授权不因切换丢失。
