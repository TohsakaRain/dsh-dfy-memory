# 以 emotion.md 为唯一在用的本地总览

[计划](PLAN.md) · T08–T09 · [公共约束与命令](DELIVERY.md) · [用例](TEST-CASES.md)

## E1 当前入口与变更清单

当前 `lib/emotion.js:saveEmotion` 保存 JSON 后直接写 `emotion.md`，公开的 `writeEmotionMarkdown` 也会直接写。`index.js:apply` 另起 `lib/state-overview-writer.js:createStateOverviewWriter`，调用 `lib/state-overview.js:collectStateOverview → renderStateOverview` 生成 `state.md`。只改 TARGET 会使两条路径互相覆盖。拟作以下调整。

| 任务 | 操作 | 目的 |
| --- | --- | --- |
| T08 | 修改 `lib/emotion.js`、`lib/state-overview.js`，新增 `lib/overview-format.js` | `currentMood` 修回退，`renderEmotionMarkdown` 与总览共用纯渲染片段，保留 v1/v2/v3 读兼容。 |
| T08 | 修改 `lib/autonomy.js`、`lib/works.js`、`lib/memory-store.js` | 提取只读 `interestTimeline` 和无建目录、无补索引的统计查询，复用既有口径。 |
| T09 | 修改 `index.js`、`lib/{emotion.js,state-overview-writer.js,web-paths.mjs}`，新增 `lib/overview-publish.js` | 统一同步发布、定时刷新、显式导出与迁移暂停。删除旧文件名的定时写入和两处直接覆写操作，消除竞争。磁盘上的 `state.md` 不删、不改、不留自动跳转。 |

<a id="e2"></a>
## E2 可显示内容与页面组织

拟扩展 `collectStateOverview({stateDir,binding,emotionMode,now,paths,readHealth}) → snapshot`，`paths` 与 `readHealth` 为可选、只读依赖。保留各节 `{status,values?,link?}` 格式，`ok/missing/invalid/unscoped` 分别展示有效数据、未记录、暂不可用、当前绑定不可见。空列表明确显示“暂无”，未知绝不显示为 0。所有时间按同一个 now 和本地时区计算。

`renderStateOverview(snapshot) → string` 生成一页。固定一级标题、更新时刻、目录，以下按顺序展示。标题附近设固定 ASCII 锚点，每节有“返回顶部”。链接只用程序内固定片段或同目录已检查的普通文件。若阅读器不支持 HTML 锚点，标题仍能顺序阅读。移除旧的 `./emotion.md` 自链接。

| 锚点 | 可见字段与来源 |
| --- | --- |
| `mood`、`affinity`、`trend` | 以旧 `renderEmotionMarkdown` 为底稿，保留此刻心情、有效分、底色、原因、残留、冲量、时长、好感度表的称呼/分数/关系备注/日期和 7 日趋势。v3 加当前感受及有效精力、记录值和时间。有 `doc.energy` 才显示百分比，缺失时“未记录”。保留 `feelingSnapshot` 内部 0.6 算法。`currentMood` 依次取非空且有限的 m.baseline、doc.baseline、6.5，再走原 clamp 和衰减。 |
| `promises` | `lib/commitments.js:loadCommitments/isCurrentPromise/dayKey/weeklyLabel`。展示 `text`、类型、进度、下次日、提醒和实际通知时间，分组见 E3。历史只给统计。 |
| `unfinished` | `lib/unfinished.js` 中的 active 目前为暂停事项，按 `state==='paused'` 展示“停在这里”，不推断正在执行。显示 `what/resume/touchedAt`，已完成和放弃只计数。 |
| `interests` | `lib/autonomy-store.js:createStore(...).read()` 经 persona 核验，`interestTimeline(s,now)` 取具体兴趣名、阶段、活跃天数、最近活动时间。按其返回顺序，休眠单列。`intentions` 列出 open 和 deferred 的 `title`、状态、对应兴趣名，延期有 `notBefore` 时展示，失联兴趣标未关联。不输出内部 ID、动机或私人下一步。 |
| `growth` | 保留独处执行方、暂停、今日正常/技术尝试数和各开关。取最近一次 attempts 的开始时间和枚举结果。`lib/personality.js:traitsOf(state,revision,now)` 仅数 established，按当前绑定版本筛 reviews 只给最近创建日期。不读反思正文、手记或证据原句。 |
| `activity` | `daily-diary.json` 队列数与下次重试、最近日记日期（只查合法文件名）、`statsWorks` 同口径的作品/草稿数、`statsMemories` 同口径的记忆数、`maintenance.json` 最近执行日期/时间及 [A4](ARCHIVE.md#a4) 健康摘要。保留各自的绑定校验，日记与维护使用现有 grant 哈希，不套用 journal 的 scope。外置 stateDir 缺上下文就降级，不猜目录。 |

安全边界遵循 D01。只给这份本地文件增加上表明确字段，不向 `/state`、聊天注入、工具或日志复制整页。保留原情绪页公开的关系备注，不引入额外私人笔记。文本统一去控制字符、换行压为单行、转义 Markdown 表格/标题/图片/链接、HTML、自动链接和伪造注释，URL 当纯文本。只链接已核验的 `./emotion.json`、`./commitments.json`、`./unfinished.json`、`./daily-diary.json`、`./maintenance.json`，不链接含私人材料的独处库。单一源仍限 4 MiB，总页限 256 KiB。过长先限新增单字段 300 个完整字符，再按完整行留出剩余条数与页尾，不省略整节标题。旧情绪部分自身超限则沿用保留旧版并报告错误。禁止读取原文、正文片段或触发提醒、晋升、建目录、索引修复、模型调用。

## E3 承诺分组

1. 只遍历活动 items，一项只占一个主分组。未写 kind 按 once。先分离 standing 到“长期约定”并显示 trigger。未知类型或损坏时间保留可见文字，标“待核对”，不推算完成。
2. weekly 的 `nextDay` 早于今天归“进行中·逾期”，等于今天归“进行中·今日”，未来归“接下来”。daily 已有今日 `doneDay` 且仍在活动列表，归“接下来·明天”，其余按 `isCurrentPromise`。显示已完成/目标，无目标只给已完成次数。
3. once 没有专用计划日。未来提醒放“接下来·待提醒”，明确仅为提醒时间，其他活动 once 放“进行中”。不把 `dueAt` 当完成期限。主组内先列逾期，再按下次时间升序、无时间靠后、原序稳定。当前与未来的提醒计数作为附加统计，不重复列表。
4. 有效 `notifiedAt>0` 显示“已提醒”与实际时间，`dueAt` 另标计划时间。未通知且到点标待提醒，不能标完成。例：周计划已做 2/5、今天应做、10:05 计划、10:17 通知、11:00 查看，仍在今日进行中，明确展示两个时刻。完成后由现有业务推进，渲染不得写回。

<a id="e4"></a>
## E4 单写入器与旧文件

- 抽出 `publishOverview({stateDir,render,guard,sourcePrints,clock}) → 'written'|'unchanged'|'skipped'|'error'`。统一使用 `emotion.md.lock` 和新头 `<!-- dfy-emotion-overview:v1 -->`，沿用 `ownMarkdown/compose` 的 SHA-256 尾注和 UTF-8 逐字节验证。固定唯一更新行，比较时仅忽略该行和校验尾注。不要嵌套旧生成时间行。写入前后检查目录身份、源指纹、绑定、目标和内容上限，延用独占临时文件、首次防抢占与原子替换。拓展原 SOURCES 到 E2 的真实输入和只读版本号，禁止把目标文件本身列作数据源。
- `createStateOverviewWriter` 保留 `start/tick/pause` 与清理、订阅和 30 秒轮询。按解析后目录注册受管刷新回调（只读实例也注册禁写标记，不能因当前 index.js 跳过创建而误走独立导出），JSON 保存成功后同步通知，显式 `writeEmotionMarkdown(file,opts)` 也走同一发布器，保留返回目标路径。暂停、只读、解绑及停机时禁止掉到兼容写入路径。读写同路径的实例争用同一把锁，失败下轮重试，不回滚已成功的 JSON。独立使用公开 emotion 模块时无插件依赖，仍可在全新目录同步导出基础情绪页，但经同一锁和保护逻辑，单独标为基础版本，禁止基础版覆盖已接管总览。将回调与发布原语置于独立模块，避免 emotion 与 collector 循环导入。
- 首次目标不存在可创建。已验证本组件标记和哈希才更新。未带标记的旧 `emotion.md`，用旧渲染器和旧显示时间重放，对齐原 JSON 快照，要求完整字节一致。确认前用独占方式备份为 `emotion.md.before-m10` 并核验，存在不同备份、旧时间精度不足无法重现、手改或未知来源一律保留原件，提示用户核对并另存移开后再刷新。仅凭标题或前缀不得接管。升级检查应在首次 JSON 改写前进行。回退先停新写入器，保留新旧文件与 JSON，核对备份再恢复旧导出。不要把 Markdown 反写 JSON。

<a id="t08"></a>
### 【T08 情绪页内容与导航】

- **目标及依赖** R09，无前置。健康项使用注入的虚构 A4 快照。
- **阅读入口** E1 T08、E2 数据表、`lib/feelings.js:feelingSnapshot`、`lib/state-overview.js:inspect/promisesSection/unfinishedSection/autonomySection`。
- **修改边界** E1 T08，补 `test/{state-overview,emotion-compat,feelings,commitments,autonomy,works-categories}.test.mjs`。不动 JSON schema、情绪算法参数、提醒与执行权限。
- **实现步骤** 先补错误时刻、缺值、非法基线样例，抽情绪纯视图，按 E2 给其余来源建立白名单对象，按 E3 分类并稳定排序，最后生成目录和转义后的正文。旧 M9 用例仅放行新增可显示字段，私人材料仍用独立哨兵断言。
- **验证** V3，C34–C38。冻结时钟，比对读取前后目录快照与渲染文本。
- **完成条件**
  - [ ] 原情绪信息保留，承诺能区分当前和以后，兴趣及意向可见，缺失和非法输入均安全降级。

<a id="t09"></a>
### 【T09 单一发布与迁移保护】

- **目标及依赖** R09、R10，依赖 T08、T05。只在新建临时目录验证升级。
- **阅读入口** E1 T09、E4、`lib/state-overview-writer.js:ownMarkdown/compose/tick`、`lib/web-paths.mjs:handlePostPaths`。
- **修改边界** E1 T09 与 `test/{state-overview-writer,state-overview,feelings,emotion-compat}.test.mjs`、`selfcheck.mjs` 对应断言。不改变已有数据和正式目录。
- **实现步骤** 先抽锁与发布原语，接入显式导出与保存回调，再切换生命周期注册和路径暂停，注入真实 A4 数据，删除旧定时目标分支。模拟回调与定时器交错、绑定改变和首次备份失败。
- **验证** V3、`node selfcheck.mjs`，C39–C43。检查文件名、mtime、目标字节、备份及无残留锁。
- **完成条件**
  - [ ] 同步和周期路径不会互相覆盖。旧文件保留，未授权写入为零，单节损坏不影响其它有效数据。
