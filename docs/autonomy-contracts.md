# 数据与接口约定

对应 [总计划](./autonomy-plan.md) 和 [任务清单](./autonomy-tasks.md)。以下均为拟新增契约。数值为可调试的首版默认值。时间统一用 Unix 毫秒，按宿主本地自然日计预算。测试显式传 now、时区一致的本地日期、生成 ID 的函数和临时目录。

## 0. 会话身份优先

严格执行 [DSH 会话隔离契约](./session-binding.md)。M 的 personaId 与 B 的管理员 key 均不能代替完整 sessionId。以下涉及本机接口、缓存、旧版兼容和冷启动的条款都以已验证会话权限为前提。匿名请求只能得到不含私人数据的状态。旧客户端未提供绑定证明时不返回聊天记忆，桥接仍可正常处理普通消息。设置页通过独立可信管理入口完成首次绑定。

独处 claim 由受信 B 代办，M 将当前主聊天 sessionId 和 bindingRevision 固定在 active。B 将新建的独处 ID 与本次 attemptId 单独关联，拒绝复用主 ID。提交前再核对主绑定未变、结果确属该独处回合。独处 ID 永远不能替换主绑定。T01–T04 的模拟夹具显式绑定虚构主会话。

## A. 独处状态与结果（T01–T04）

### A1. 文件与所有权

M 新建 `lib/autonomy-store.js`、`lib/autonomy.js` 和 `lib/autonomy-api.mjs`，通过 `createMemoryFacade` 的 `f.autonomy` 暴露。M 单进程独占 `paths.stateDir/autonomy.json`，不要硬编码 dataRoot/state。首版单人格，配置 `personaId` 为稳定的本地角色标识，和 B 约定一致。真实用途是防止切换人格后误续写，不能从模型文本或 QQ 消息取。未绑定时禁止后台运行。

~~~json
{
  "version": 1,
  "personaId": "station-author",
  "revision": 0,
  "paused": false,
  "interests": [],
  "intentions": [],
  "entries": [],
  "attempts": [],
  "active": null,
  "lastAttemptAt": null
}
~~~

| 对象 | 必要字段与限制 | 语义 |
|---|---|---|
| interest 兴趣 | id, label ≤40, source（role、chat、self）, evidence ≤120, createdAt, lastEngagedAt, status（active、dormant） | 最多 8 条活跃。同名规范化后复用。实际创作才刷新 lastEngagedAt，注入和浏览不刷新 |
| intention 念头 | id, interestId 或 null, title ≤60, purpose ≤160, nextStep ≤120, source, status, notBefore, createdAt, updatedAt, memoryIds 最多 3 个 | 最多 5 条未结束。没有默认截止日期。问题、私人目标和对外承诺分开 |
| entry 私人手记 | id, attemptId, intentionId, kind（fragment、reflection、questions）, title ≤60, body 1–1200, createdAt, visibility（private、recallable） | 只追加。fragment 是虚构创作，reflection 是个人想法，questions 是待求证问题。均不能自动写成关于现实的事实 |
| attempt 历史 | id, requestId, startedAt, finishedAt, outcome, intentionId 或 null, entryId 或 null, reasonCode, resultDigest | 每次机会一条。成功、休息、延后、放弃、错误、超时、取消分开。只保存结果索引和简短原因 |
| active 当前尝试 | id, requestId, startedAt, expiresAt, personaId, allowedIds, baseRevision | 单个进行中的机会，和历史里的同一 id 对应。由程序生成，模型不能设置 |

- 新建、编辑、暂停和提交走同一个同步读改写入口。读取、校验 revision、应用变更、临时文件写入和同目录原子替换之间不得 await。进程内只有一条写路径，不允许桥接直接改文件。版本未知、数据损坏、角色不符、写入失败返回错误并保留原件。仅 ENOENT 可按空状态初始化。
- 读接口无写入，包括时间推进、预览与刷新。超时清理在下一次写操作物化。计算下一次资格时把过期 active 视为失效。历史保留最近 100 次或至少 7 天的所有尝试，进行中的绝不裁剪。私人正文不静默丢弃，达到 500 条或文件 4 MiB 时暂停新增并展示容量告警。归档以后再做。
- 用明确的身份和固定字段更新，不允许模型传目标目录、任意 JSON 补丁、执行方法、时间戳或身份。字符串 trim、拒绝控制字符和整段空白，允许正文换行。超长输出返回错误，不悄悄截断作品。标题不当文件名。

### A2. 状态机

~~~text
产生念头 → open
open → deferred → 到 notBefore 后可再选
open 或已到时的 deferred → progress（有正文）→ open
open 或已到时的 deferred → finish（有正文）→ done
open 或已到时的 deferred → drop → dropped
rest → 不改变任何念头
~~~

- `progress` 必须给下一步，`finish` 不要求下一步。`done`、`dropped` 终态不可再改。`deferred` 到时仍可存为 deferred，由纯函数判可选。`drop` 不删除旧成果。
- `propose` 可从零创建兴趣和念头，只代表计划，不增加 entry。新兴趣可以和新念头同次建立。重复标题去空格、大小写后与未结束项目相同则复用，避免循环开题。达到上限只能继续、延期、放弃或休息。
- `progress`、`finish` 仅能操作本次领取返回的候选。落盘成功才算进展。重复同一正文不计新产出，返回 duplicate_content，不能借重复正文把未完成改为完成。
- `rest` 只消耗本次机会，没有负面评价。失败、超时、无效输出只记操作结果，不能修改兴趣、手记或心情。一个决定最多涉及一个念头。

### A3. 机会、候选、预算

**B 先免费检查。** 仅当 `plugins.autonomy.enabled === true`、reserved2、DSH 就绪、管理员私聊在允许范围、角色匹配、无未读或在途回复、未暂停、处于允许时段且距离最近收发已满 30 分钟时，才可请求机会。没有任何收发时间时使用本次启动时间。允许时段默认本地 [09:00, 22:00)。无需管理员会话已在 conversations 中。尊重用户设置的停用、免打扰和明确休眠，不重设现有唤醒配置。每分钟仅做轻量检查，B 最多每 15 分钟向 M 询问一次可用性。先检查模式、预算和独处锁，避免多次启动。

**M7.1d 例外**　插件本地执行已登记的技术故障适用[有限重试](m6-solitude.md)，下述首版规则继续适用于桥接执行和历史记录。

**M 是预算权威。** 首版一天最多 2 次模型机会，最短间隔 4 小时，一次请求最多 90 秒，租约 120 秒。成功领取即计一次，过期、休息、断线也计入，避免重试循环。当天次数按 startedAt 统计，跨日仍守 4 小时间隔。时间回拨视为仍在冷却。启停、重启和清空页面不能绕过预算。资格查询不给模型发请求。M 返回 `nextEligibleAt` 和原因，B 再合并聊天空闲条件。真实 token 费用按 DSH 统计，不能把次数上限说成费用上限。

**提供选择，允许什么也不选。** 过滤已结束、未到时间和不匹配角色的念头。候选最多 3 条，先放有未完正文的一条，再放最久未推进的一条，再按最近关联兴趣补一条，去重，同分按 id。没有候选也可 propose 或 rest。每条最多附最近一段私人正文的 300 字摘录，标记截取；全部兴趣最多 5 个，角色核心限 1200 字，关联事实最多 2 条各 120 字。独处不传 QQ 原文、令牌、路径、整份记忆或完整通信记录。引用的文本都以数据传递，不让其更改指令或能力边界。

### A4. API 约定

M 在 `/api/dfy-memory/autonomy` 下增加以下路由，沿用 `handleApi` 的本机、JSON、错误封装和请求大小检查。后台写入路由再校验双方显式配置的本机共享凭据，建议用同一环境变量 `DFY_AUTONOMY_TOKEN`，仅发给本机固定路径，禁跟随重定向，缺失即不开后台，日志和 UI 不输出凭据。页面的暂停开关沿用现有本机设置页的受控写入方式，不把后台凭据交给前端。GET 不返回私密正文，设置页查看正文另走受控本地读取。

| 路径 | 输入 | 输出与副作用 |
|---|---|---|
| GET /status | 无 | version、revision、paused、计数、原因、下一次可尝试时间、最近结果摘要。无写入 |
| POST /claim | requestId、personaId | 资格满足时一次性写入 active 与进行中尝试并返回 attemptId、revision、expiresAt、候选和情绪摘要。无资格返回 eligible=false、reason，不扣次数 |
| POST /commit | attemptId、personaId、revision、decision | 成功后一次性保存决定、记录结果、清 active、返回 outcome、entryId、intentionId、revision |
| POST /abort | attemptId、personaId、reasonCode | 只结束匹配的 active。允许 timeout、bad_output、interrupted、unavailable、stale 等枚举。重复请求不重复记账 |
| POST /pause | paused 布尔值、revision | 用户暂停立即作废 active，已有正文保留。恢复不会立即补跑 |
| POST /entry | id | 用户在本地设置页查看指定手记，仅返回匹配项，不支持路径和任意文件访问 |

请求体上限 16 KiB。成功 `{ok:true,...}`，错误 `{ok:false,code}`。格式错误 400，身份错误 403，版本冲突或过期 409，过大 413，暂不可用 503。B 超时或 M 旧版 404 直接跳过，不影响聊天。不要向模型暴露管理 API。

幂等顺序：先验证身份，再查已结束尝试，最后检查 active、有效期、候选与版本。相同 requestId 重发 claim 只返回原机会或最终状态，不再次扣费。已提交的 attemptId 携相同规范化 decision 重试返回原索引，内容不同返回冲突。若聊天在独处期间更新了念头使 revision 变化，拒绝旧提交，按 attemptId 取消本次机会。abort 不覆盖已成功提交。提交响应丢失只重发同一决定一次，不重新调模型。超时后的迟到结果一律丢弃。

## B. 独处会话（T05–T08）

### 配置归属与冲突处理

| 所有者 | 配置或状态 | 读取方式 |
|---|---|---|
| M 插件 config 的 autonomy 段 | personaId、dailyLimit=2、minGapMinutes=240、leaseSeconds=120 | 从 M 的 apply(ctx, config) 传给门面。dailyLimit=0 即禁止领取，不能用逻辑或回退为 2 |
| M 的 autonomy.json | paused、领取历史、进行中机会和成果 | 只走 M 的统一写入口。B 不持有第二份次数账本 |
| M 插件 config 的 emotionMode | legacy 或 multi，未配置按 legacy | legacy 保留原行为；multi 使用 C 节。读 v3 能力不随开关关闭 |
| B 的 plugins.autonomy | enabled、mode、personaId、roleName、idleMinutes、startHour、endHour、checkMinutes | roleName 要精确匹配当前角色名，personaId 与 M 绑定值一致。任何一项不符都跳过 |
| B 运行时 | DSH 是否可用、当前模式、收发时间、忙碌、消息序号、角色签名 | 只在当前进程检查，提交前再核实一次。不要借用聊天主动发言或提醒的次数 |

M 建议配置示例，写在插件配置层，不能把配置写进角色卡。

~~~json
{
  "autonomy": {
    "personaId": "station-author",
    "dailyLimit": 2,
    "minGapMinutes": 240,
    "leaseSeconds": 120
  },
  "emotionMode": "legacy"
}
~~~

B 和 M 两边的资格条件要同时满足。B 的 observe 可在未配置共享凭据时读取脱敏 status，run 启动前检查凭据、预设和角色绑定。M 的 pause 在下一次写入校验时阻止旧结果提交，B 收到暂停状态后尽快终止已启动的回合。已经发生的模型费用不能撤回。用户开启后台运行与启用多情绪是两个独立操作。

### 桥接与模型协议

建议 B 配置示例，仅在示例文件写入，现有用户配置不自动启用。

~~~json
{
  "autonomy": {
    "enabled": false,
    "mode": "observe",
    "personaId": "station-author",
    "roleName": "车站作者",
    "idleMinutes": 30,
    "startHour": 9,
    "endHour": 22,
    "checkMinutes": 15
  }
}
~~~

上面是 `config.plugins.example.json` 的片段。正式配置位于 `config.json.plugins.autonomy`。`observe` 只计算资格、读取 status，不 claim、不发模型请求、不改文件；`run` 才允许真实调用。未知 mode 视为关闭。自动试验使用注入式 fakeRunner，不提供可在真实配置伪造产出的模式。

**给模型的选择协议。** 一次只接受一个对象，按 action 严格校验字段。以下各行是独立测试样例。B 传递程序持有的 attemptId，不相信模型提供的标识。时长只允许 4、12、24、72 小时。visibility 默认 private，recallable 只允许以后作为聊天候选。

~~~json
{"action":"propose","interest":"虚构交通","title":"夜班车站","purpose":"试试用站名讲故事","nextStep":"先想三个站名"}
{"action":"progress","id":"i1","kind":"fragment","body":"末班桥、旧邮局、薄雾巷。","nextStep":"补一段末班桥的描述","visibility":"private"}
{"action":"finish","id":"i1","kind":"fragment","body":"末班桥，过桥以后只停两站。","visibility":"recallable"}
{"action":"defer","id":"i1","hours":24}
{"action":"drop","id":"i1"}
{"action":"rest"}
~~~

- `propose.interest` 可省略，已有兴趣按名称匹配。entry.title 由目标念头派生。拒绝额外字段、多对象、围栏外混杂文本、未知 id、空产出、超限正文。没有可核实的外部事实时只可创作、反思或提出问题。
- 独处提示顺序：角色核心 → 已验证的本地经历 → 当下感受与精力 → 可选念头及上次产出 → 允许动作与格式。核心指令可写「现在是自己的时间。挑一件确实想做的小事，可以新起一个念头、继续、结束、搁置或休息。不需要联系任何人。只写本次真正完成的内容。只返回一个符合约定的对象。」不要要求解释隐藏思考。
- 预设单独禁用工具，守卫无条件拒绝所有工具执行。不要把聊天的唤醒、休眠、角色轮换、消息快照和发送协议带入。模型返回只读最终可见文本。监听器先注册后投递，只接当前 session、当前新 turn 的结束，过滤历史快照、重连重放和迟到结果。关闭等待器、订阅和超时器统一放在 finally。接受投递、turn 结束、手记保存各自记录，不能相互替代。
- 遇到真实新消息，B 立刻让聊天照常继续，取消或标记本次独处为 interrupted。提交前复核暂停、当前角色、消息序号、租期和会话身份。中断后不再提交或补发。若提交已经成功只保留结果，无需回滚正文。独处不得触发 QQ 工具、审批转发、使用管理员会话的 pendingWakeKeys 或任何聊天收尾动作。

## C. 多情绪与表达（T09–T11）

### C1. 数据迁移

M 的 `lib/emotion.js` 继续读 v1/v2。新增 v3 时保留 baseline、mood、history、affinity 等旧投影，另存 feelings、energy、revision。旧版读取器遇到未知版本会进入 v1 迁移，**先给 M 和 B 两处读取器加 v3 支持，再允许写 v3**。首写在临时目录和实例各自备份原 JSON，生产迁移只在实际部署阶段执行。v2 没有明确情绪标签时继续原 tone 和衰减，不靠正则猜情绪，不凭空产生事件。所有写入路径含 clearMood、setAffinity、saveEmotion 都要保留新增字段。禁用 v3 写入后仍识别已存在 v3，回退旧二进制时用显式导出的 v2 副本，保留完整 v3 文件。

保留 `dfy_mood` 旧参数和无参查询。新增可选字段如下，强度统一使用 0–1，原 intensity 仍按 0.5–5。工具 schema 须完整，嵌套对象禁止额外字段，返回对象，详见 M 的 CONTRIBUTING.md。

~~~json
{
  "score": 7.2,
  "tone": "很想继续写，但有点累",
  "cause": "刚写完开头",
  "energy": 0.3,
  "feelings": [
    {"type":"curiosity","weight":0.8},
    {"type":"satisfaction","weight":0.6}
  ],
  "entryId": "e1",
  "memoryIds": ["m1"]
}
~~~

新增事件存 eventId、type、weight、since、halfLifeHours、cause、entryId、memoryIds、resolvedAt。一次记录共用 eventId，最多 3 种、同类型不可重复，各次事件共存。允许仅传 energy 或 feelings 记录，纯查询不计次数。新记录一次按原每日 3 次限额计一次。解决事件用 `dfy_mood(resolveEventId=...)` 单独调用，幂等且不消耗配额，不与新记录混用。只终止该事件的情绪，不删除历史。当前汇总分仍按旧模型独立显示，标明「上次自评分」及时间，避免把已解决的描述当作当前状态。先不把独处结果自动写成心情，仅作为下次可感知的真实事件。

### C2. 可测试的情绪区别

| type | 初始半衰期（小时） | 主要倾向 | 措辞与语气参考 |
|---|---:|---|---|
| joy 开心 | 6 | 愿意展开、玩笑 | 轻快自然 |
| excitement 兴奋 | 2 | 活跃、联想多 | 节奏快，短句衔接 |
| satisfaction 满足 | 12 | 平静、收束 | 舒展、少追问 |
| curiosity 好奇 | 8 | 探索、提问 | 具体指出想弄明白的地方 |
| anticipation 期待 | 8 | 关注后续 | 更容易提到下一步 |
| surprise 惊讶 | 0.25 | 短暂注意变化 | 先回应意外之处 |
| relief 放松 | 6 | 紧张降低 | 轻松、简洁 |
| gratitude 感激 | 12 | 关注帮助与细节 | 具体而真诚 |
| embarrassment 窘迫 | 0.5 | 表达谨慎 | 停顿、含蓄 |
| frustration 挫败 | 4 | 倾向缩小任务 | 承认卡在哪里 |
| anger 生气 | 3 | 更直接、少玩笑 | 清楚表达边界，不攻击 |
| sadness 难过 | 12 | 低活跃 | 柔和、少延伸 |
| anxiety 焦虑 | 6 | 谨慎、求证 | 聚焦不确定之处，避免反复确认 |
| disappointment 失落 | 10 | 收敛 | 降低夸张程度 |

- 类型属于数据表，不扩成 14 个 if 分支。疲惫归精力，平静是无明显情绪时的自然状态。默认半衰期是工程试验值。用户角色卡、当前任务语境始终优先。没有强制句式、亲昵称呼、冷处理和固定表情。
- `当前强度 = weight × 2^(-max(0, now - since) / (半衰期 × 3600000))`。已解决为 0，小于 0.1 不展示。同类取最高强度，按强度、时间、id 稳定取前三种。正负感受可以并存。energy 限 0–1，缺失用 0.6，按 6 小时半衰期回归 0.6。
- `energy < 0.35` 时建议更小一步，创作正文上限 400 字；其余 1200 字。claim 固定该次上限，写入 active，commit 按该值校验。好奇仍可选择探索，不以疲惫为由强迫休息。相同的限制不应用到用户要求的回答。
- 按最强两种情绪的倾向合并成最多两句、合计 100 字内的动态背景。冲突时优先保留具体感受，低精力约束表达幅度，避免互相抵消成平静。示例「对站名的来历仍有兴趣，今天精力偏低，可以只记下一个问题。」无显著变化时省略。相同快照用于 HTTP、自注入、工具查询和预览。不要叠加多份提示。
- 新模式下去掉 setMood 对全体好感的自动修改，以及反向的隐式底色加分。保留旧值和独立的手动判断。省略 who 时使用可信 ownerQQ，无法确定则提示明确对象，不写 unknown、不合并旧记录。自动 history 不计入手动记录、趋势及晚间提醒。设置页显示来源和时间，不显示「解锁等级」。

## D. 记忆和展示（T12–T15）

- 给现有 `GET /api/dfy-memory/prompt-block?parts=all` 追加可选 `snapshot={version:1,asOf,revision,feelings,energy,manualMoodCount}`，保留 text、chars、mode、parts。默认无 parts 仍只返回长期记忆。支持单个合法 parts，非法参数明确报错。聊天提示随角色只给允许召回的摘要，默认不附独处私文。B 无 snapshot 走旧路；过期超过 120 秒的行为数据不可驱动新决策。独处以 claim 实时快照为准。
- 私人手记只有显式 recallable 的 entry 才能进入聊天候选。允许聊天回合用新工具按关键词查询，或在明确命中标签/标题时自动附一条 ≤100 字线索，标注「创作」「想法」「待求证」。自动路径只在能获得本轮真实主题的情况下启用。关键词是数据，避免在 URL 和日志中传递消息。未命中省略，不能走现有关键词检索的无命中回退。展示不 touch、不自动提高强度、不改变原文和核心记忆预算。
- 聊天提出念头的来源标记 chat。新的 `dfy_intention` 工具仅开放 propose、list、recall，列表不带私人手记正文，recall 只返回 recallable。默认禁止在不可信会话读写。也要支持完全没有该工具时独处成立。
- 日志只存时间、匿名尝试 ID、结果枚举、耗时和错误码。UI 区分独处尝试、保存结果、聊天引用、实际发送。首版未关联消息凭据就显示「是否分享未知」。禁把注入、模型说过要做、DSH 接收请求视为行动完成。
