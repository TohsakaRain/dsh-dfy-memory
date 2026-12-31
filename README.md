# dsh-dfy-memory

**0.17.0 开发中** · 给长期陪伴人格使用的本地记忆与成长数据层 · DeepSeek Harness（DSH）插件

`dsh-dfy-memory` 为一个明确绑定的 DSH 聊天会话提供有寿命的长期记忆、心情与好感、承诺、日记、对话归档、作品库、个人档案库、信箱、角色卡、未完事项和兴趣。它也可以接管提示词注入、自动维护，并在授权的独处时间里产生自己的想法。

数据全部保存在本机文件中，不使用数据库或向量索引。插件本体只负责数据和能力，QQ 收发由宿主或配套 QQ Bridge 负责。

- **53 个 `dfy_*` 工具**：读写记忆与日常记录；`readOnlyTools: true` 时只注册其中的 19 个只读工具
- **DSH 设置页**：「大肥鱼记忆」提供会话绑定、状态、注入、调参、独处、运行日志和数据目录管理
- **会话隔离**：只有当前绑定的聊天会话能看到工具和注入内容
- **可独立运行**：没有 Bridge 也能绑定会话、自注入、维护记忆和执行独处
- **可选协作**：与配套 QQ Bridge 共用时，可选择由哪一端负责注入、维护和独处

当前开发分支开始验证[成长人格分区](docs/personality-plan.md)，沿用原卡和已有成长记录。

## 环境要求

- Node.js **22 及以上**
- DSH 版本满足 `package.json` 的 `engines.dsh`（当前为 `>=0.1.7-rc.1`）
- 可选：配套 QQ Bridge，用于 QQ 消息收发、桥接注入和 QQ 风格独处调度

## 安装

插件由 DSH 加载，没有独立后端进程。将本目录安装为 DSH profile 的插件 bundle，并在该 profile 的 `package.json` 中登记依赖和 bundle：

```jsonc
// <DSH profile>/package.json
{
  "dependencies": {
    "dsh-dfy-memory": "link:<本仓库路径>"
  },
  "dsh": {
    "profile": {
      "bundles": ["dsh-dfy-memory"]
    }
  }
}
```

`package.json` 已经声明了 `dsh.bundle.patch` 和 `dsh.client`，对应的入口是 `cordis.patch.yml` 与 `client.js`。安装后重启 DSH 或重新加载插件。也可以按所用 DSH 版本的插件管理方式安装已发布包。

开发时先安装依赖：

```powershell
npm ci
npm run build:ui    # 修改 ui/ 后重新生成 client.js
```

## 快速开始

1. 打开 DSH 的「设置 → 大肥鱼记忆」。初次使用处于未绑定状态，人格工具不会注册到任何会话。
2. 在「选择会话」中按标题或完整会话 ID 搜索，核对 ID 后绑定目标聊天会话。重新加载目标会话后，53 个工具才会挂载到它。
3. 需要插件自己把记忆等内容送给模型时，在「注入」页打开自注入，并在高级参数选择投递方式。只使用 DSH 时通常选择「按回合注入」；配套 Bridge 时默认由 Bridge 负责注入，避免双份注入。
4. 希望自动淡忘、按天归档或独处时，在「记忆参数 → 维护」和「独处与兴趣」中选择执行方。插件执行独处会调用模型，需要单独明确授权。

## 切换对话模型

在 DSH 的聊天界面选择模型和思考强度。直聊和 QQ 指向同一个会话时共用该选择。配套新版 Bridge 不再给新建或恢复的会话指定模型。独处和日记仍使用上次实际请求所用的模型。

## 会话绑定与权限

一个绑定对应一个 DSH 会话 ID 和一份人格数据。同一人格继续使用时可以复用已有数据目录，无需复制数据。

- **绑定位置**：默认保存在当前 DSH profile 的 `.dfy-memory/binding.json`，不随记忆数据目录迁移；也可以通过 `bindingFile` 指定独立文件。`personaId` 区分人格，默认 `default`。
- **授权范围**：只有绑定 ID 对应的聊天 Agent 会得到 `dfy_*` 工具和自注入。其他办公会话、同 preset 或同工作目录的新会话、`dfy-reflect` 临时独处会话以及子代理都不会继承授权。
- **动态撤销**：换绑、解绑、绑定文件损坏、会话归档或被宿主删除后，旧授权立即失效；旧请求、待发送文本和在途独处结果也要重新核对绑定。A → B → A 会生成新的授权代次，不复用第一次 A 的凭据。
- **执行时复核**：工具清单在会话级别挂载，工具执行入口再次读取可信 Agent 身份。换绑不会把旧会话的记忆、工具或待处理结果交给新会话。
- **重新加载**：插件重载时会为仍然存在的已绑定 Agent 重新挂载工具并恢复自注入接线，不需要重建会话或重新绑定。会话标题只用于选择，授权只认完整会话 ID。
- **只读工具模式**：`readOnlyTools: true` 只注册 `dfy_archive_get`、`dfy_archive_search`、`dfy_archive_stats`、`dfy_diary_list`、`dfy_diary_read`、`dfy_mail_list`、`dfy_mail_read`、`dfy_memory_recall`、`dfy_memory_stats`、`dfy_personal_list`、`dfy_personal_read`、`dfy_promises`、`dfy_role_diff`、`dfy_role_read`、`dfy_task_list`、`dfy_timeline`、`dfy_work_drafts`、`dfy_work_read`、`dfy_work_versions`。
- **边界**：绑定保护的是插件在 DSH 内的行为和自动归档来源；拥有本机磁盘读取权限的其他程序仍可直接读取文件。

## 功能

### 长期记忆

长期记忆保存在 `memory/memory.json`，以 `core`、`important`、`normal` 分层。默认半衰期分别为永不过期、14 天和 7 天；分层决定优先顺序和生命周期，可在「记忆参数」中调整。

- 久未提起的非核心记忆会**模糊成一句事实**：优先使用保存时写的 `hook`，没有时从句读边界生成摘要。原文保留在 `textBefore`，不会因为模糊而丢失。
- 默认情况下，`important` 记忆模糊后仍保留活跃摘要；`normal` 记忆继续经过保留期后进入归档。`core` 永不自动淡忘或归档。
- `dfy_memory_recall` 按关键词做 OR 检索，命中越多排序越前；检索范围包括正文、原文、标签和人物。有效命中会记一次“想起来”，有留存原文的模糊条目会当场恢复原文并返回。`dfy_memory_touch` 可主动强化或恢复一条记忆。
- `dfy_memory_settle` 表示“这段已经过了”：不删除、不改存储层级，只按 `normal` 参与排序和生命周期，并重新计时；可撤销，`core` 不参与。可用项目、标签、ID 或关键词选择条目。
- 记忆支持 `until`（到期自动按 `normal` 计算）和 `project`（关联作品项目）。作品定稿时，插件会提示该项目仍有挂在 `important` 的记忆。
- 淡出活跃记忆的条目进入可搜索的归档：先用 `dfy_archive_search` 查索引，再用 `dfy_archive_get` 读全文。归档是追加式记录，不是物理删除。
- `memory/memory.md` 是供人阅读的导出视图；手改不会回写存储。写入和完整维护由 `memory.json` 驱动。

### 心情、感受与好感

- `dfy_mood` 记录或查询当前心情，`dfy_mood_trend` 看按天走势，`dfy_mood_search` 按关键词或时间回查当时记录。
- `emotionMode: "legacy"`（默认）使用单一心情；`emotionMode: "multi"` 支持 **14 种感受**：开心、兴奋、满足、好奇、期待、惊讶、放松、感激、窘迫、挫败、生气、难过、焦虑、失落。一次最多记录三种，每种按自己的半衰期独立消退；也可以记录 0–1 的精力，精力同样会衰减。
- 表达提示取当时最强的两种感受；精力偏低时倾向简短表达，独处单次正文上限由 1200 字降为 400 字。状态页展示精力、感受条和占比，可展开查看原因、表达提示与单次手记上限。
- `dfy_affinity` 查询好感度和维护关系备注。两种情绪模式都只根据 `dfy_mood` 明确记录的相处事件调整已有关系。每人 24 小时最多变动 0.1 分，30 天内同一原因去重。心情、精力本身不调分。详见[工具核对和关系规则](docs/tool-audit-015.md)。
- 情绪与关系数据位于 `state/emotion.json`，同时导出供人阅读的 `state/emotion.md`。已有情绪文件可用 `scripts/migrate-emotion.mjs` 做离线检查、备份和格式转换。

### 承诺、日记与信箱

[每日记录、回忆与旧记忆复核](docs/daily-records.md)说明后台日记的模型费用、设置、检索方式和离线操作。

- **承诺**默认持续注入。用 `dfy_promise` 新增、修改或兑现，`dfy_promises` 查询，`dfy_promise_drop` 取消。已完成和已取消的记录只在查询历史时显示。详见[承诺注入与进度](docs/injection-priority.md#承诺注入与进度)。
- **日记**：`dfy_diary_write` 一天可追加多段并带时间戳，`dfy_diary_read` / `dfy_diary_list` 回看。在「记忆参数 → 每日记录」配置后台补写，默认本地 22 点检查。启用后已绑定可写会话可能产生额外模型费用，无需 QQ 在线。日记工具只允许追加。
- **信箱**：`dfy_mail_send` / `dfy_mail_list` / `dfy_mail_read` 管理她与执行者之间的通信。一封信一个文件；读完会标记为已读。信箱与作品库分开存放。

### 对话窗口、原始记录与搜索

- `dfy_context_list` / `dfy_context_get` 查看按天的上下文窗口，返回值会标明当前是 `[全量]` 还是 `[摘要]`。
- `dfy_context_raw` 分页读某天的原始聊天记录。`dfy_context_summarize` 写入当天的人工摘要，覆盖当天的自动摘要；必须在本次工具挂载期间从头分页读完同一版本的原始记录。摘要按第一人称记录事实，引语可选，使用时须核实。`dfy_context_digest` 生成周/月摘要草稿，也可保存改好的版本，之后自动滚动不会覆盖。
- `dfy_context_search` 跨天搜索原始记录：先按原文关键词找并返回日期、前后文和条目定位，原文命中不足三段时按摘要字面匹配补充。传 `source=summary` 或 `source=raw` 可直接选择来源。
- 对话原文与归档按日期保存，窗口摘要只是索引，原始记录才是重写摘要时可核对的底稿。`dfy_context_get` 会明确标注返回的是全量还是压过的摘要。
- 自动窗口滚动和按天归档由「自动维护执行方」负责；未选择插件维护时，由 Bridge 负责或不会在 DSH 内自动运行。

### 作品库

作品库的分类由插件固定。初始化只创建 `text/` 和 `image/` 及各自的 `projects.json`。其余分类第一次建项目、保存或按分类列出时创建。全库总览、统计和对账不会创建额外分类。

| 分类 | 扩展名 | 保存参数 |
| --- | --- | --- |
| 文本 `text`（默认） | .md | `text` |
| 图片 `image` | .png .jpg .jpeg .webp | `source` |
| 代码 `code` | .py .js .mjs .cjs .ts .sh | `text` 和 `ext` |
| 音频 `audio` | .mp3 .wav .flac .ogg .m4a | `source` |
| 视频 `video` | .mp4 .mov .webm .mkv | `source` |
| 数据 `data` | .json .csv .tsv .yaml .yml .txt | `text` 和 `ext` |

用 `dfy_work_project(action="create", category="code", name="练习")` 在分类内自由建项目，再用 `dfy_work_save(category="code", project="练习", title="示例", ext=".py", text="print(1)")` 保存。代码和数据按 UTF-8 原样写入，不执行。省略 `ext` 时从标题后缀推断。媒体从 `source` 指定的文件复制。每个项目有自己的 `drafts/` 和 `archive/`，用 `sub` 指定项目内的子目录。

- **写作流程**：`dfy_work_draft` 存草稿，`dfy_work_drafts` 查看或清理草稿，`dfy_work_finalize` 取最新草稿定稿，`dfy_work_save` 保存六类作品，`dfy_work_image` 收藏图片（只复制文件）。`dfy_work_save` / `dfy_work_finalize` 在指定项目内不传子分类时，沿用同名作品所在位置。
- **版本管理**：同名再存会把当前稿收入该项目的历史版本；`dfy_work_archive` 手动归档当前稿，`dfy_work_versions` 查看历史，`dfy_work_restore` 还原指定版本并自动归档当前稿。草稿清理也只是把旧草稿移入历史版本区。
- **整理**：`dfy_work_move` 批量移动作品/草稿/归档到项目或类型根目录，目标重名可选 `skip`、`overwrite`（先归档挡路文件）或 `rename`。
- **总览与对账**：`dfy_works` 支持当前稿、草稿、归档、未归类散件、项目总览，以及检查索引与磁盘差异并修复。路径是草稿/归档归属的准绳，索引和磁盘失配可被发现和修正。

### 个人档案库

只收录她本人的自我认知（`identity`）、形象设定（`appearance`）、自述人设卡与角色卡（`cards`）、给自己的笔记（`notes`）。首次保存时在数据根目录下建立 `persona/`。允许按需建立子目录。自述卡的首选标记仅供查找。P2 起形象分类只新增图片，图注用 `description`，旧文字可回读、恢复。

- 用 `dfy_personal_save` 指定 `category`、`title` 和 `text` 新建文字。形象图可用作品库的图片相对路径 `workFile`。修改时传 `id` 和 `expectedVersion`，可以单独修订图片说明。重复保存相同内容不增加版本。
- 用 `dfy_personal_list` 按分类或标题查找，传 `id` 列出历史。用 `dfy_personal_read` 查看当前或指定版本，按 `next` 续读。图片返回说明和引用，模型不会收到原图。用 `dfy_personal_manage` 建子目录、移动、改名、标记形象、选择自述卡或恢复旧版。恢复会生成新版。
- 在「数据目录 → 个人档案库 → 从作品库导入」勾选作品或选择本地设定图，按批次指定分类和子目录，核对预览后确认复制。同一项目的同名历史稿与当前稿可手动合并。作品原件仍会按原规则参与统计、最近作品提示和时间线。
- 档案不参与遗忘、自动注入、近况或人格成长。主动读取的工具结果可进入当前模型上下文和宿主历史。文件按本机权限保存，备份时请包含整个 `persona/`，避免手工覆盖当前文件或索引。详见[使用限制和离线恢复](docs/m8-p1.md)。

### 角色卡、未完事项与时间线

- **插件角色卡（P2～P4 开发版）** 在「角色卡」页新建，或预览 Bridge 当前卡后明确复制。各节默认用户专属，可逐节授权、暂停自主修改、比较版本和恢复。插件「角色卡注入」默认关闭，Bridge「人格与角色」的注入默认开启。双开时 Bridge 优先。开关仅影响之后的聊天投递。
- **工具目标已变更**。`dfy_role_read` 读取当前插件卡、授权章节及历史。`dfy_role_diff` 用当前 `version` 和历史 `revision` 比较。`dfy_role_write` 需当前 `version` 和章节 `section` ID，传 `text` 修改正文或传 `revision` 仅恢复该节。未建卡请先在面板创建。插件不再直接改写 Bridge 卡。
- **发布自述卡** 用 `dfy_role_diff` 预览授权章节、指定版本正文和设定图关联。确认后用 `dfy_role_write` 带预览校验值提交。保存草稿、设首选或恢复档案都不会自动发布。详见[操作与回退](docs/m8-role-cards.md)。
- **数据备份** 请一并保存数据根下的 `state/plugin-roles/` 和 `persona/`。卡库与备份含明文。Bridge 自有改卡工具需单独授权，见 [P2 开发与验收](docs/m8-role-cards.md)。
- **未完事项**：`dfy_task_pause` 暂存做到一半的事，`dfy_task_close` 以 `done` 或 `dropped` 收尾（移入历史而非删除），`dfy_task_list` 查看仍挂着的事项。挂起够久的事项可被提醒重新看到。
- **时间线**：`dfy_timeline` 按日期只读汇总私聊活动、日记、作品、信箱以及可获得的 B 站值班日报，方便回看一天做了什么。

### 独处、兴趣与成长

`dfy_intention` 是这条链路在聊天会话里的入口：可以 `spark` 记下一闪而过的念头，`propose` 写持续兴趣或计划，`list` 查看未完成事项，`recall` 回忆允许分享的片段，`self` 查看自己的近况。独处时则按独立协议选择产生念头、留下片段、完成、延期、放下或休息。

**执行方**（设置页「独处与兴趣 → 独处设置」）：

| 模式 | 行为 |
| --- | --- |
| 桥接调度 | 由配套 QQ Bridge 决定何时独处，沿用 Bridge 的独处预设、工具限制和计费模型 |
| 插件观察 | 检查绑定、宿主、空闲、时段、预算和诊断原因，不调用模型、不新增手记 |
| 插件执行 | 明确授权后由插件调度，使用绑定会话最近一次请求的提供方和模型；可能产生模型费用 |

插件执行时使用一次性的独立 `dfy-reflect` 会话，不加载聊天历史、工作目录或 QQ 工具，只接收本次领取允许的模型路由和材料。默认本地时间 **09:00–22:00**、空闲至少 **30 分钟**、每 **15 分钟**检查；每日最多 **2 次**、间隔至少 **240 分钟**、租期 **120 秒**。聊天会话被卸载后，在授权仍有效、宿主在线且可核实上次使用的模型时仍可执行；暂停或切回观察会停止领取并拦截在途结果。技术故障会分类记录，并在当日按 5 分钟、15 分钟退避重试，达到三次后停止当日插件调用；故障重试可能仍会产生模型费用。

**产出与可见性**：

- 独处手记包含片段、随想和待求证的问题，默认 `private`。只有显式设为 `recallable` 的片段才能被聊天通过 `dfy_intention` 回忆。手记正文默认只属于她自己，主会话看到的只是允许公开的近况摘要。
- **兴趣成长**在读取时计算：初识、探索中、深入中、冷却中、已搁置、重新燃起，按实际留下手记的探索天数区分，不靠打开设置或重复提交增加进度。
- **近况同步**（`continuity`，默认开启）：主会话最多看到两个活跃兴趣、未完成事项概况、最近 14 天内最多两段独处活动，以及已经形成的人格倾向；还可带独处时写的至多 48 字的 `selfSummary`。可通过设置页预览或关闭。
- **独处建议**（`guidance`，默认关闭）：根据精力、感受、待做事项和已有进展，在独处时给可选建议，不替她做决定。
- **主动分享**（`sharing`，默认关闭）：仅对显式标记 `recallable` 并设置延迟（0/4/12/24/72 小时）的新片段生效。到期后借用 Bridge 已有的主动私聊机会，先给看一眼的票据，再由她决定聊起、延期或放下；不创建新的唤醒或模型请求。
- **主动联系**（`contactMode`）：默认沿用 Bridge 策略，也可选「只聊具体话题」或「自然联系」。只决定符合条件时是否考虑开口，不新增定时器，也不保证到点发消息。
- **人格成长**（`growth`，默认关闭）：独处中可记录偏好、观点、习惯类观察；同一观察需要至少三个不同本地日、首次到末次至少间隔 168 小时才成立，可在设置页查看证据或移除。不会把聊天里的话直接当作性格证据。
- **自我反思**（`reflection`，默认关闭）：从同一绑定下两次相关的独处决定中取材（至少相隔 24 小时，至少一次留下手记），由独处会话决定是否写回顾；每 24 小时最多一次机会，每 7 天最多一条，可查看证据、日期和正文并移除。

更完整的规则见 [独处协议](docs/autonomy-contracts.md)、[执行与诊断](docs/m6-solitude.md)、[兴趣成长](docs/r6.md)、[人格成长](docs/r7.md)、[自我反思](docs/r8.md)。

## 自注入

注入决定谁把「今天写了什么、记得什么、现在的心情、承诺和时间感」带给模型。默认关闭，由宿主负责；开启后只在已绑定且通过匹配条件的会话生效。

| `delivery` | 位置 | 特点 |
| --- | --- | --- |
| `snapshot` | DSH 系统提示词中的独立 section | 同一轮各步共用快照；按新输入标脏重算，`refreshMs` 兜底；`order` 默认 `10150` |
| `turn` | 本轮输入前的独立上下文消息，进入 DSH 会话历史 | 插件接管周期、完整记忆更新与近况同步；适合纯 DSH 或插件独立运行 |

`turn` 模式按 DSH **回合**工作：首次、长期记忆实际入选文本变化、命中每 N 回合的完整全量、或上下文替换后的首个新回合会补发记忆；两次全量之间按独立设置补充承诺、当前心情和变化过的近况。只有宿主已接受并写入历史才确认，写入失败在下一回合重试。它不创建唤醒；换绑、解绑或卸载后旧作用域失效。

注入内容可由 `parts` 选择，默认五项全开：`diary`、`memory`、`mood`、`promises`、`time`。顺序为日记 → 记忆 → 心情 → 承诺 → 时间感；心情块需要好感对象 `who`，来自 `ownerId` 或 Bridge 的 `ownerQQ`。时间感包含星期、时段与节假日/调休数据。

```yaml
# cordis.patch.yml 的 config 中；设置页保存的 state/self-inject.json 优先于这里
selfInject:
  enabled: true
  delivery: turn               # 或 snapshot
  order: 10150
  refreshMs: 60000            # 系统快照兜底刷新；turn 不使用
  presets: [qq-chat-v2]        # 留空且 cwdContains 也留空 = 不额外筛选
  cwdContains: []
  parts: [diary, memory, mood, promises, time]
```

设置优先级为 `state/self-inject.json` > 插件 `config.selfInject` > 默认值。开关、匹配条件、`parts` 等在下次求值/下一回合生效。`refreshMs` 只影响 `snapshot`。

- 使用 Bridge 记忆注入时通常保持自注入关闭；若开启，请确认只有一个投递方负责记忆文本，避免重复。
- 运行日志的 `self-inject` 事件记录刷新与投递结果，不记录正文。
- 「记忆参数 → 注入」控制的是注入形态：`injectMode: cadence`（定期全量，默认每 4 回合，补充变化）或 `every-turn`（每轮精简），并设置全量的层范围/正文或摘要口径/字数上限，以及每轮条数和字数。

## 自动维护

「记忆参数 → 维护」中的 `maintenanceMode` 决定由谁执行自动淡忘、记忆归档和按天窗口归档：

| `maintenanceMode` | 执行方与数据来源 |
| --- | --- |
| `bridge` | 默认；由配套 Bridge 调度并调用插件。没有 Bridge 时不自动运行 |
| `plugin-qq` | 插件调度；从绑定会话的 DSH 日志中只读取 QQ 消息快照和成功发送记录，排除已知失败发送 |
| `plugin-dsh` | 插件调度；从绑定会话中读取普通用户与模型的文本块，排除系统上下文、自注入、工具调用和推理；检测到 QQ 快照标记会停止窗口任务 |

插件维护在 DSH 加载期间每 30 秒检查一次，按 `lifecycleIntervalMs`（默认 600000 毫秒）维护记忆生命周期，按本地日期每天滚动一次已完成日期的对话窗口并导出原始归档。只处理唯一绑定会话且绑定之后的事件；昨天保留全量，更早日期沿用摘要规则，手写摘要、历史归档与换绑前已确认的片段保持不动。状态保存在 `state/maintenance.json`，支持跨进程互斥、失败后一分钟重试和重启恢复。插件接管期间，供 Bridge 使用的 `maintain` / `window/roll` 端点会返回 `409`，不会双写。

生命周期可单独用「自动淡忘」开关控制；关闭后只停止记忆模糊/归档，不删除已有数据。维护执行方只影响自动维护，不会改动 Bridge 配置。

## 设置页

安装并在 DSH 中加载后，从「设置 → 大肥鱼记忆」打开。界面为浅色面板，顶部显示插件版本、连接状态，并提供刷新状态与目录、打开记忆参数的按钮。

| 页签 | 内容 |
| --- | --- |
| 大肥鱼状态 | 当前心情、多感受与精力、表达提示；长期记忆总量与分层占比、承诺、今日日记、作品库、信箱概况 |
| 独处与兴趣 | 独处资格、今日额度、暂停/恢复、下次预计与重试时间；近况与兴趣、成长与手记（含分页）、独处设置（执行方、联系策略、分享等） |
| 数据目录 | 查看数据根目录及来源，浏览目录、打开文件夹、调整数据位置、选择资料导入个人档案库 |
| 角色卡 | 管理注入开关、发布来源、插件卡、章节授权、版本差异、恢复与一次性复制预览 |
| 记忆参数 | 注入方式与预算、记忆寿命、自动维护执行方和检查间隔 |
| 注入 | 自注入开关、投递方式、内容块与高级匹配参数、状态诊断 |
| 运行日志 | 搜索接口/工具/追踪 ID，只看失败和拒绝，分页查看 |
| 介绍 | 版本、功能入口和项目信息 |

「选择会话」区域始终位于页面顶部。窄屏下布局会自适应，私人手记的时间信息移到标题下方。

### 运行日志

记忆插件默认记录结构化运行日志到 `<dataDir>/state/logs/memory.jsonl`，由插件配置 `runtimeLog` 控制：

```yaml
runtimeLog:
  enabled: true
  maxBytes: 4194304   # 1024–67108864
  backups: 4          # 1–12
```

每端读取当前文件及轮转文件，单端最多取最近 100 条，界面分页展示并支持按内容或追踪 ID 筛选。`runId` 标识一次组件启动，`traceId` 关联一次桥接请求与记忆响应、或一次独处领取及提交。记录启停、绑定变化、工具挂载与执行、注入、维护、独处和接口结果，不写聊天正文、工具参数、完整会话 ID 或凭据。写入失败会告警并等待 60 秒重试，不阻塞业务。配套 Bridge 的日志在桥接目录的 `state/logs/bridge.jsonl`，由 Bridge 的 `runtimeLog` 配置。

### 离线预览

`npm run preview:ui` 启动独立预览，使用虚构数据，不需要 DSH、真实账号或聊天记录。`npm run preview:ui -- --html` 会把可直接打开的单文件预览写到 `artifacts/ui/preview.html`。正常使用时由 `npm run build:ui` 生成根目录的 `client.js`，源码在 `ui/`。

## 数据目录

默认根目录为 `~/.dsh/dsh-dfy-memory/`（Windows 为用户目录下的 `.dsh\dsh-dfy-memory\`）。

```text
<dataRoot>/
├── memory/            长期记忆 memory.json、只读导出 memory.md、归档 archive/
├── diary/             私人日记，按日期分文件
├── state/             情绪 emotion.json/.md、承诺、设置、自主状态、运行日志等
├── works/             作品库（text/、image/，按项目分草稿、定稿与历史版本）
├── persona/          个人档案库（identity/、appearance/、cards/、notes/、versions/、index.json）
├── mailbox/           给执行者的信箱
├── context/           按天的对话窗口与摘要
└── archive/           对话原始记录与归档数据
```

修改位置的方式（优先级从高到低）：

```powershell
# 环境变量：整个数据根目录，或单独目录
$env:DFY_DATA_DIR = 'D:\my\dsh-data'
# $env:DFY_MEMORY_DIR / DFY_DIARY_DIR / DFY_STATE_DIR / DFY_WORKS_DIR / DFY_MAIL_DIR
```

```yaml
# 插件 config 中
dataRoot: D:/my/dsh-data
# 也可分别指定；指定 memoryDir 时根目录取它的父目录
memoryDir: D:/my/dsh-data/memory
```

`memory.md` 与 `emotion.md` 是供人阅读的副本，由插件在数据写入时同步，手改不会生效。绑定文件默认属于 DSH profile，不放在记忆目录内；`bindingFile` 显式指定的位置必须保持稳定，QQ Bridge 共用时两端应读取同一个文件并配置相同的 `personaId`。

`state/state.md` 是当前状态的只读汇总（心情、承诺、未完事项、独处与兴趣、日记队列、维护），由插件读取同目录源文件生成，不替代任何原件。仅当状态目录已存在且插件不是只读运行时才生成和刷新：启动后立即尝试一次，此后每 30 秒及绑定变化时重算；可见内容没有变化时不重写文件，文件里的“内容更新于”只随可见内容变化。首行标记 `<!-- dfy-state-overview:v1 -->`，尾部带 `<!-- dfy-state-sha256:… -->` 校验，仅用于识别手工修改，不是授权凭证。同名文件若被手工编辑、替换成链接/目录或无法确认属于插件，插件会保留它并限频提示，不覆盖；需要恢复自动刷新时，请数据所有者先把该文件另存或改名。总览不改写 `emotion.md`、各 JSON 原件或聊天记录，也不含授权、绑定标识、私有正文或绝对路径；新文件未出现或状态目录未建立时不会为此创建目录。使用 `DFY_STATE_DIR` 或 `config.stateDir` 外置状态目录时，总览只写在该目录，不会随数据根迁移复制。回退只需撤掉本轮接线，旧代码会忽略该文件；留下的副本按本地敏感资料保管。

## 配置参考

插件配置位于 DSH 加载的 `cordis.patch.yml` 条目 `dfy-memory.config`，设置页会保存可在线调整的项。常用字段：

| 字段 | 说明 |
| --- | --- |
| `enabled` | `false` 时停用整个数据层和工具，默认启用 |
| `dataRoot` / `memoryDir` / `diaryDir` / `stateDir` / `worksDir` / `mailDir` | 数据目录；见上一节优先级 |
| `bindingFile` | 绑定文件绝对路径；未指定时使用当前 DSH profile 内的私有位置 |
| `personaId` | 人格标识，默认 `default`，应与人数据及 Bridge 侧一致 |
| `ownerId` | 好感度默认对象标识；未指定时尝试从 Bridge 的 `ownerQQ` 读取。它只用于默认 `who`，不是授权凭据 |
| `bridgeConfig` | Bridge 配置文件路径；`false` 完全禁用自动发现，纯 DSH 可使用 |
| `readOnlyTools` | `true` 时只注册 19 个只读工具，工具隐藏而非仅执行时报错 |
| `emotionMode` | `legacy` 单一心情（默认）或 `multi` 多感受与精力 |
| `runtimeLog` | `enabled`、`maxBytes`、`backups` |
| `selfInject` | 自注入开关、投递方式、排序、刷新、匹配与内容块 |
| `autonomy` | 独处调度与预算；键见下 |

记忆参数的在线修改写入 `state/memory-settings.json`，字段包括：

- **注入**：`injectMode`（`cadence` / `every-turn`）、`injectEveryNWakes`（默认 4）、`fullScope`（`core-important` / `all`）、`fullSpecCore` / `fullSpecImportant`（`body` / `hook`）、`fullSpecNormal`（`body` / `hook` / `none`）、`fullMaxChars`（默认 6000）、`injectLimit`（默认 8）、`injectMaxChars`（默认 600）、`coreCompact`（每轮精简时是否允许压缩 core，默认 false）。
- **淡忘**：`importantDays`（默认 14）、`normalDays`（默认 7）。
- **维护**：`maintenanceMode`（`bridge` / `plugin-qq` / `plugin-dsh`）、`lifecycleEnabled`（默认 true）、`lifecycleIntervalMs`（默认 600000）。

独处配置示例（`config.autonomy`，未写的使用默认值）：

```yaml
autonomy:
  startHour: 9
  endHour: 22          # 时段不跨午夜，结束小时不包含
  idleMinutes: 30
  checkMinutes: 15
  dailyLimit: 2
  minGapMinutes: 240
  leaseSeconds: 120
  roleCore: ''         # 可选的独处角色摘要，最多 1200 字，不读取 Bridge 角色卡
```

`dailyLimit`、`leaseSeconds` 必须为正整数，`minGapMinutes` 必须为非负整数，否则独处执行方显示为停用。运行中的暂停、近况同步、建议、主动分享、联系策略、成长与反思等由设置页写入 `state/autonomy.json`，与静态调度配置分开。

## 与 QQ Bridge 协作

没有 Bridge 时，插件可在已绑定的 DSH 聊天中独立工作。配套 QQ Bridge 负责 QQ 收发、角色卡、群聊与唤醒时，插件侧的三项能力可各自选择执行方：

| 能力 | 由 Bridge 负责 | 由插件负责 |
| --- | --- | --- |
| 记忆注入 | Bridge 取 `prompt-block` 计划并拼入提示词（自注入保持关闭） | 自注入 `snapshot` 或 `turn` |
| 维护与归档 | `maintenanceMode: bridge` | `maintenanceMode: plugin-qq`（QQ 快照）或 `plugin-dsh`（纯 DSH） |
| 独处 | 桥接调度 | 插件观察或插件执行 |

第三方/Bridge 使用同一会话绑定时，两端须配置同一个 `bindingFile`、`personaId` 和一致的数据目录。设置页独立运行使用当前 DSH profile 的默认绑定位置；若 Bridge 要共用，必须让两端显式指向同一可用路径。Bridge 的 `plugins.memory-link.enabled: true` 可启用可选同步接口，将私聊活动、联系人策略、分享票据、承诺提醒与接受回执交给插件，避免 Bridge 继续运行重复的记忆路径；详见 [QQ 桥接联动](docs/m7-qq-link.md)。该开关只配置 Bridge；插件侧仍分别控制注入、维护和独处。

常用切换检查顺序：先停写并备份数据/绑定/配置，确认只有一个维护或独处调度方，切换后查看两端运行日志的 `traceId`、`route=qq` 或 `autonomy` 记录。换绑、回退或暂停时以插件设置页与 Bridge 配置的当前值一起核对。

## 工具一览

| 组 | 工具 | 用途 |
| --- | --- | --- |
| 意图与兴趣 | `dfy_intention` | 留下念头/兴趣、查看进展、回忆可分享片段、处理分享票据 |
| 日记与信箱 | `dfy_diary_write` `dfy_diary_read` `dfy_diary_list` `dfy_mail_send` `dfy_mail_list` `dfy_mail_read` | 日记追加与回看；信箱收发 |
| 长期记忆 | `dfy_memory_save` `dfy_memory_recall` `dfy_memory_touch` `dfy_memory_update` `dfy_memory_settle` `dfy_memory_forget` `dfy_memory_stats` | 保存、检索/恢复原文、强化、修正、降权、主动遗忘（`core` 除外）、统计 |
| 记忆归档 | `dfy_archive_search` `dfy_archive_get` `dfy_archive_stats` | 搜索已淡出的记忆、读取全文、统计 |
| 情绪与关系 | `dfy_mood` `dfy_mood_trend` `dfy_mood_search` `dfy_affinity` `dfy_promise` `dfy_promises` `dfy_promise_drop` | 记录/查询心情与好感，管理承诺与到点提醒 |
| 对话与搜索 | `dfy_context_list` `dfy_context_get` `dfy_context_raw` `dfy_context_search` `dfy_context_summarize` `dfy_context_digest` | 按天窗口、原始记录、跨天搜索、日摘要与周月摘要 |
| 作品库 | `dfy_works` `dfy_work_project` `dfy_work_draft` `dfy_work_drafts` `dfy_work_finalize` `dfy_work_save` `dfy_work_image` `dfy_work_read` `dfy_work_versions` `dfy_work_restore` `dfy_work_archive` `dfy_work_move` | 项目、草稿、定稿、图片、历史版本、还原、移动、总览与对账 |
| 个人档案库 | `dfy_personal_list` `dfy_personal_read` `dfy_personal_save` `dfy_personal_manage` | 本人资料、设定图、自述卡、私人笔记与版本恢复 |
| 个人记录 | `dfy_role_read` `dfy_role_diff` `dfy_role_write` `dfy_task_pause` `dfy_task_close` `dfy_task_list` `dfy_timeline` | 角色卡阅读/变更/限区编辑，未完事项，日程时间线 |

工具的实际参数、默认值与返回结构以 `index.js` 及各 `lib/tools-*.js` 注册的定义为准。`dfy_works(kind="check", repair=true)` 用于修复索引与磁盘的失配；其余写工具都会在执行前验证当前会话绑定与只读配置。

## 程序化接入

插件默认由 DSH 加载。受信任的同进程代码可以导入公开门面读取相同的数据，避免另写一套淡忘/渲染逻辑：

```js
import { createMemoryFacade, resolvePaths } from 'dsh-dfy-memory';

const paths = resolvePaths(/* 插件 config，可省略 */);
const facade = createMemoryFacade(paths, {
  cfgProvider: () => ({ memory: { dir: paths.memoryDir } }),
});

const memoryBlock = facade.memory.forPrompt();   // 长期记忆注入文本
const moodBlock = facade.emotion.format({ who: 'owner-id' });
const todayDiary = facade.diary.status();
```

直接调用门面属于受信进程内集成，不经过 DSH Agent 授权。跨进程使用应通过 `/api/dfy-memory/*`，它使用宿主认证与绑定授权：所有请求只接受回环地址；设置页接口经 DSH 设置面板认证；`prompt-block`、`qq`、`maintain`、`window/roll` 及自主领取/提交等 Bridge 接口还需当前绑定三项凭据（`x-dfy-session`、`x-dfy-revision`、`x-dfy-grant`），不能仅靠 localhost 或自报 ID 调用。接口路由与鉴权在 `lib/webapi.mjs` 及各 `lib/web-*.mjs` 中维护。

## 开发与验证

开发依赖只在仓库开发时安装。下列命令均从仓库根目录执行：

| 命令 | 用途 |
| --- | --- |
| `npm ci` | 按锁文件安装开发依赖 |
| `npm run build:ui` | 从 `ui/` 生成根目录 `client.js` |
| `npm run check:ui` | 校验 `client.js` 与源码一致 |
| `npm run preview:ui` | 启动虚构数据的设置页预览；加 `-- --html` 输出离线预览文件 |
| `npm test` | 自检、功能套件与 `test/` 顶层测试（临时目录、无真实消息） |
| `npm run test:ui` | UI 构建一致性与浏览器回归 |
| `npm run test:dsh` | 用本机 DSH 模块验证真实 Cordis/Agent/Tool 作用域与绑定 |
| `npm run test:settings` | 使用本机 DSH WebServer 与 React 验证设置页 |
| `npm run test:profile` | 在临时 DSH Web profile 中做完整集成验证 |
| `npm run test:personal` | 独立验证个人档案库，禁用 Bridge 自动发现并拦截配套模块访问。使用 Node 22.15+ 或 24、本机 DSH、无头 Edge 和虚构数据，详见 [P1](docs/m8-p1.md) |

需要覆盖配套 Bridge 协议时，将 `TEST_QQ_BRIDGE` 指向配套源码目录再运行测试；找不到时不会接触真实 QQ 或正式数据。测试默认只使用临时目录、虚构会话、模拟模型与回环地址，不发起计费请求，不发送 QQ 消息。设置页源码、样式与前端回归约定见 [ui/AGENTS.md](ui/AGENTS.md)，后端协作约定见 [lib/AGENTS.md](lib/AGENTS.md)。

## 代码地图

```text
index.js                 DSH 插件入口：路径、绑定、工具挂载、自注入、维护、独处与 HTTP 路由
lib/memory-store.js      长期记忆：分层、寿命、模糊、检索、召回强化、归档
lib/emotion.js           心情与关系；lib/feelings.js 多感受与精力快照
lib/tools-*.js           53 个工具的 schema 与薄封装；register-tools.js 统一注册与只读过滤
lib/session-binding.js   会话 ID 授权、代次、撤销与作用域挂载
lib/memory-facade.js     数据层统一门面
lib/window.js           对话窗口与摘要；chatlog.js 日志解析；daily-archive.js 按天归档
lib/works.js             项目化作品库、草稿/版本/移动/对账；role-card.js、unfinished.js、timeline.js
lib/inject-self.js       注入开关、快照/按回合投递；inject-parts.js、injection-plan.js、turn-injection.js
lib/maintenance.js       记忆生命周期与窗口滚动调度
lib/solitude.js          插件观察/执行独处；autonomy.js、autonomy-store.js 保存兴趣、手记、成长与回顾
lib/webapi.mjs           /api/dfy-memory/* 路由入口与鉴权
ui/                      设置页 React 源码，构建为 client.js
scripts/                 构建、预览、迁移、自检与临时 profile/设置页验证脚本
docs/                    行为契约、注入、维护、独处与各子功能参考
```

## 延伸阅读

- [注入优先级与对账](docs/injection-priority.md)
- [按回合注入的使用与回退](docs/m4-injection.md)
- [插件独立维护](docs/m5-maintenance.md)
- [独处执行、等待计时与故障诊断](docs/m6-solitude.md)
- [与 QQ Bridge 的可选接口](docs/m7-qq-link.md)
- [自主行为的数据与接口契约](docs/autonomy-contracts.md)
- [兴趣成长阶段](docs/r6.md)、[人格成长](docs/r7.md)、[自我反思](docs/r8.md)
- [开发与验证说明](AGENTS.md)、[部署说明](CONTRIBUTING.md)

## License

MIT
