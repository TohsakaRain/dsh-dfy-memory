# dsh-dfy-memory

**0.19.0** · 给长期陪伴人格使用的本地记忆与成长数据层 · DeepSeek Harness（DSH）插件

`dsh-dfy-memory` 为一个明确绑定的 DSH 聊天会话提供长期记忆、情绪与关系、承诺、日记、对话原文与摘要、作品库、个人档案、角色卡、信箱、未完事项、兴趣和独处记录。它可以在没有 QQ Bridge 的 DSH 中独立运行，也可以在配套 QQ Bridge 存在时选择由哪一端负责注入、维护与独处。

数据保存在本机；显式启用 `chatJournal` 后，聊天原文采集与日版本使用本地 SQLite，不引入向量索引。插件本体只负责数据与能力，QQ 收发由宿主或配套 Bridge 负责。

- **53 个 `dfy_*` 工具**；`readOnlyTools: true` 时只注册其中的 **19 个只读工具**
- **DSH 设置页**：「大肥鱼记忆」管理会话绑定、连接状态、注入、参数、独处、日志、数据目录、角色卡和聊天归档
- **严格会话隔离**：只有当前绑定会话获得工具和自动注入，换绑、解绑、归档或删除立即撤销
- **可独立运行**：没有 Bridge 也能完成绑定、自注入、维护记忆和执行独处
- **可选协作**：配套 Bridge 可继续负责 QQ 收发、角色卡与唤醒，或把记忆能力交给插件
- **chatJournal 原文接管**：按绑定范围保存 DSH 直聊与可选的 QQ 主人私聊，支持按日版本、窗口、A/B/C 日摘要和删除/迟到/冲突保护
- **emotion.md 单写总览**：由插件维护的唯一总览文件，汇总情绪、关系、承诺、兴趣、独处与运行状态
- **分模块角色卡**：每张卡独立保存安全底线与外部工具指引，支持显式迁移、单域历史恢复和内置记忆用法说明
- **个人档案自主删除与灾备**：绑定角色可确认删除整篇或旧版本，删除前写入 30 天本地灾备，并自动解除关联与首选
- **人格卡阅读版**：插件在 `persona/cards/当前人格卡.md` 维护只读阅读文件，不作为档案条目，也不覆盖手改现场

`0.19.0` 在 0.18.0 的 M10 聊天原文接管、总览和模块化角色卡基础上，加入个人档案自主删除、30 天灾备恢复与角色卡只读阅读版。`chatJournal` 仍默认关闭，两版隔离宿主的实机矩阵仍待补齐；升级或正式启用前请备份数据，并在临时副本中确认。详见 [M10 计划](docs/features/m10/PLAN.md) 与 [执行记录](docs/features/m10/PROGRESS.md)。

## 环境要求

- Node.js **22 及以上**
- DSH 版本满足 `package.json` 的 `engines.dsh`（当前为 `>=0.1.7-rc.1`）
- 可选：配套 QQ Bridge，用于 QQ 消息收发、桥接注入和 QQ 风格独处调度
- 可选：Node 内置 `node:sqlite`，用于 `chatJournal` 的原文采集与日版本（缺少时该模式不可用）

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

`package.json` 已声明 `dsh.bundle.patch` 和 `dsh.client`，对应入口是 `cordis.patch.yml` 与 `client.js`。安装后重启 DSH 或重新加载插件；也可按所用 DSH 版本的插件管理方式安装已发布包。

开发时先安装依赖：

```powershell
npm ci
npm run build:ui    # 修改 ui/ 后重新生成 client.js
npm run check:ui    # 校验 client.js 与源码一致
```

## 快速开始

1. 打开 DSH 的「设置 → 大肥鱼记忆」。初次使用处于未绑定状态，人格工具不会注册到任何会话。
2. 在「选择会话」中按标题或完整会话 ID 搜索，核对 ID 后绑定目标聊天会话。重新加载目标会话后，53 个工具才会挂载到它。
3. 需要插件把记忆、日记、心情、承诺和时间感送给模型时，在「注入」页打开自注入，并选择 `snapshot` 或 `turn`。配套 Bridge 时通常由 Bridge 负责注入，避免重复。
4. 需要自动淡忘、归档或独处时，在「记忆参数 → 维护」和「独处与兴趣」选择执行方。插件执行独处会调用模型，需要单独授权。
5. 需要新的聊天原文接管时，先在配置中显式设置 `chatJournal: true` 并使用可写实例；随后在状态页的归档卡选择 A/B/C 摘要方式。B/C 会产生后台模型请求，需要确认费用。`readOnlyTools: true` 只读取已有归档，不迁移数据库、不发布归档，也不运行后台摘要。

## 会话绑定、权限与只读模式

一个绑定对应一个 DSH 会话 ID 和一份人格数据。同一人格继续使用时可以复用已有数据目录，无需复制。

- **绑定位置**：默认保存在当前 DSH profile 的 `.dfy-memory/binding.json`，也可用 `bindingFile` 指定独立文件；`personaId` 区分人格，默认 `default`。
- **授权范围**：只有绑定 ID 对应的聊天 Agent 会得到 `dfy_*` 工具和自注入。其他办公会话、同 preset/同工作目录的新会话、`dfy-reflect` 临时独处会话和子代理不会继承授权。
- **动态撤销**：换绑、解绑、绑定文件损坏、会话归档或被宿主删除后，旧授权立即失效；在途请求、待发送文本和独处结果都会重新核对绑定。A → B → A 会生成新的授权代次，不复用第一次的凭据。
- **执行时复核**：工具清单在会话级挂载，执行入口再次读取可信 Agent 身份。换绑不会把旧会话内容交给新会话。
- **重新加载**：插件重载后为仍然存在的已绑定 Agent 重新挂载工具和自注入接线，不需要重建会话或重新绑定。
- **只读工具模式**：`readOnlyTools: true` 只注册 19 个只读工具；会话或独立 API 的写操作会被拒绝。`chatJournal` 在只读模式下使用真正的 SQLite 只读连接：不建表、不执行 `ALTER TABLE`/`UPDATE`、不写游标、不迁移 `review` 列、不发布归档，也不运行后台摘要。旧库缺少 `review` 列时按旧 `issue='review'` 兼容读取；若表结构或 `archive_schema` 无法兼容，则安全降级并在运行日志提示用可写实例完成升级。
- **边界**：绑定保护的是插件在 DSH 内的行为和自动归档来源；拥有本机磁盘读取权限的其他程序仍可直接读取文件。

## 功能

### 长期记忆

长期记忆保存在 `memory/memory.json`，分为 `core`、`important`、`normal` 三层。默认半衰期分别为永不过期、14 天和 7 天；分层决定排序优先级和生命周期，可在「记忆参数」调整。

- 久未提起的非核心记忆会**模糊成一句事实**：优先使用保存时的 `hook`，否则按句读边界生成摘要；原文保留在 `textBefore`，不会因模糊丢失。
- 默认 `important` 记忆模糊后仍保留活跃摘要，`normal` 继续经过保留期后进入归档；`core` 永不自动淡忘或归档。
- `dfy_memory_recall` 按关键词做 OR 检索，命中越多越靠前；检索正文、原文、标签和人物。有效命中会记一次“想起来”，有原文的模糊条目可当场恢复并返回。`dfy_memory_touch` 可主动强化或恢复。
- `dfy_memory_settle` 表示“这段已经过了”：不删除、不改存储层级，只按 `normal` 参与排序和生命周期，并重新计时；可撤销，`core` 不参与。可用项目、标签、ID 或关键词选择。
- 支持 `until`（到期按 `normal` 计算）和 `project`（关联作品项目）。作品定稿时会提示项目内仍挂在 `important` 的记忆。
- 淡出活跃记忆的条目进入可搜索归档：先 `dfy_archive_search` 查索引，再 `dfy_archive_get` 读全文。归档是追加式记录，不是物理删除。
- `memory/memory.md` 是供人阅读的导出视图；手改不会回写存储，写入和完整维护由 `memory.json` 驱动。

### 情绪、感受与关系

- `dfy_mood` 记录或查询当前心情，`dfy_mood_trend` 查看按天走势，`dfy_mood_search` 按关键词或时间回查。
- `emotionMode: "legacy"`（默认）使用单一心情；`emotionMode: "multi"` 支持 **14 种感受**：开心、兴奋、满足、好奇、期待、惊讶、放松、感激、窘迫、挫败、生气、难过、焦虑、失落。最多同时记录三种，各自按半衰期消退；也可记录 0–1 的精力，精力同样衰减。
- 表达提示取当时最强的两种感受；精力偏低时倾向简短表达，独处单次正文上限由 1200 字降为 400 字。状态页可展开查看原因、表达提示与单次手记上限。
- `dfy_affinity` 查询好感度和维护关系备注。两种情绪模式都只根据 `dfy_mood` 明确记录的相处事件调整已有关系：每人 24 小时最多变动 0.1 分，30 天内同一原因去重；心情、精力本身不调分。详见[工具核对和关系规则](docs/tool-audit-015.md)。
- 情绪与关系数据位于 `state/emotion.json`，并纳入受保护的 `state/emotion.md` 总览。旧文件可用 `scripts/migrate-emotion.mjs` 离线检查、备份和转换。

### 承诺、日记、信箱与未完事项

- **承诺**默认参与注入。`dfy_promise` 新增、修改或兑现，`dfy_promises` 查询，`dfy_promise_drop` 取消。已完成和已取消的记录只在查询历史时显示。详见[承诺注入与进度](docs/injection-priority.md)。
- **日记**：`dfy_diary_write` 一天可追加多段并带时间戳，`dfy_diary_read` / `dfy_diary_list` 回看。在「记忆参数 → 每日记录」配置后台补写，默认本地 22 点检查；启用后已绑定可写会话可能产生额外模型费用，无需 QQ 在线。日记工具只允许追加。M10 原文接管启用后，日记取材读取当前绑定范围的有效事件快照，仍限末 24 条、每条 240 字和 3 条感受。
- **信箱**：`dfy_mail_send` / `dfy_mail_list` / `dfy_mail_read` 管理与执行者的通信；一封信一个文件，读完标记已读，与作品库分开存放。
- **未完事项**：`dfy_task_pause` 暂存做到一半的事，`dfy_task_close` 以 `done` 或 `dropped` 收尾（移入历史而非删除），`dfy_task_list` 查看仍挂起的事项。挂起较久的事项可被提醒重新看到。
- **时间线**：`dfy_timeline` 按日期只读汇总私聊、日记、作品、信箱以及可获得的 B 站值班日报，方便回看一天做了什么。

### 对话原文、窗口、摘要与搜索

- **旧窗口模式（未开启 `chatJournal`）**：`dfy_context_list` / `dfy_context_get` 查看按天的上下文窗口，`dfy_context_raw` 分页读原始记录，`dfy_context_summarize` 写人工摘要，`dfy_context_digest` 生成周/月摘要草稿。窗口会标明 `[全量]` 或 `[摘要]`；窗口只是索引，原文才是重写摘要时可核对的底稿。
- **M10 原文接管（显式 `chatJournal: true`）**：插件按当前绑定范围把 DSH 直聊和经授权的 QQ 主人私聊写入 `state/chat-journal.sqlite`；日原文、窗口副本位于 `dataRoot/chat-scopes/<scope>/`，默认不混读旧档。已有旧档请先看下方切换步骤。QQ 路径还需 Bridge 侧显式启用对应投递，并通过 `chatQQOwner` 指定主人私聊对象。
- 只有插件是唯一维护方、绑定有效且模式为非只读时才整理日原文和运行后台摘要。`plugin-qq` 读取已绑定日志中的 QQ 快照和成功发送记录，`plugin-dsh` 读取普通用户与模型文本并排除系统上下文、记忆注入、工具调用和推理。其他维护方只采集并报告暂停。
- 日摘要有三种方式：**A（默认）** 角色从头分页读完原文后手写，不产生后台请求；**B** 插件后台在符合资格时独立请求；**C** 先等待角色，经过配置的完整宽限日后才由后台补缺。B/C 需在设置页明确确认费用和生效日，不自动追补生效日前历史；同一输入和配置最多三次尝试，失败进入退避，超过限制标记待人工处理。
- 角色稿优先。角色在后台请求进行期间提交有效摘要，后台结果会在锁内被丢弃，不覆盖角色稿。重复投递同一事件不改变日指纹，也不重复计费。
- 迟到输入、删除、来源冲突或指纹变化会立即让旧窗口、旧摘要、搜索、提示和补摘结果退出读取。整日删除撤下机械副本；角色正式稿进入 `_replaced/*.review-*` 并保留 `review=1`，只允许角色重新读取当前原文后重写。后台稿迟到进入 `_replaced/*.stale-*`，不设人工复核，合格时可自动重算。已有 `review` 不会被后台清除。
- 摘要文件如果被外部修改，磁盘哈希与登记哈希不一致时保留原文件、原位置和登记元数据并报告 `conflict`，禁止自动移存、覆盖、删除和后台重算。若 `_replaced` 目录不可用、重命名失败或元数据更新失败，则保留原摘要和元数据，置 `dirty=1`、`issue='failed'`，不列入本轮成功日期；故障解除或重启后由后续维护重试，期间不会重新暴露旧内容或触发后台重算。
- `dfy_context_search` 跨天搜索原始记录：先按原文关键词找并返回日期、前后文和定位，原文命中不足三段时按摘要字面匹配补充；可传 `source=summary` 或 `source=raw`。
- 详细协议见 [M10 原文与摘要](docs/features/m10/ARCHIVE.md)、[每日记录](docs/daily-records.md) 和 [M5 维护](docs/m5-maintenance.md#m10-聊天原文接管显式开关)。

#### 从 Markdown 切换到插件维护

适用于首次启用原文接管、同一绑定和同一数据根的情况。单独打开 `chatJournal` 不会授权读取历史。切换前独立备份数据根、外置状态目录和配置。确认旧档全部属于当前授权范围，不能把混有其他会话的目录整体授权。建议先用副本演练。

1. 在「大肥鱼状态 → 聊天原文与摘要」查看绑定版本。选择插件为唯一维护方，开启生命周期。QQ 使用 `plugin-qq`，直聊使用 `plugin-dsh`。停止旧归档和摘要写入，保留宿主原始会话日志。QQ 仍需配置主人私聊、配套 Bridge 的 `memory-link.chatJournal` 投递和队列心跳。
2. 在切换当天的空闲时段给插件设置以下配置，替换示例中的本地日期和绑定版本。配置生效时避免存在进行中的回合。

~~~yaml
chatJournal: true
chatHandoff:
  day: '2031-05-04'
  revision: 3
~~~

3. 查看「旧档切换」。首次维护会把旧的按日原文、全量窗口、日摘要和周月摘要备份到同一 SQLite 的绑定专属只读索引，支持按月和平铺两种布局。备份会额外占用磁盘。进入「等待跨日对账」后，早于切换日的记录可查询、搜索和用于周月草稿，不进入自动补摘。旧 Markdown 保持原样，切换后改动旧文件不会同步到索引。
4. 例如 19 点开始采集，次日本地零点后的维护会用旧提取器从绑定日志还原全天，核验已存原文前缀、日志序号、采集进度和新链路的重叠消息。QQ 还需新鲜心跳、零积压、无缺口。核对通过后仅发布一份切换日原文。已有正式日摘要只在旧原文与全天记录一致时沿用，否则暂停。没有正式摘要时按 A/B/C 现有规则处理，默认 A 仍需角色读完原文后手写。
5. 显示「已核对」后检查最近归档、待摘和切换日内容。可以移除 `chatHandoff`，保留 `chatJournal: true`。切换记录随库保存，次日起只用插件采集数据。换绑不会继承旧档。

队列未排空、日志尚未追平时继续采集并等待。旧文件不一致、来源不符或切换日封存后收到不同内容时，暂停发布并保留现场。请检查绑定、维护方、旧日志、备份和回执，不要清库或强行合并。临时故障消除后维护会重试。回退前先停新维护并备份 SQLite 和范围目录，旧模式不会自动读回新消息。

### 作品库

作品库分类由插件固定，初始化只创建 `text/` 和 `image/` 及各自的 `projects.json`，其余分类在第一次使用时创建。全库总览、统计和对账不会创建额外分类。

| 分类 | 扩展名 | 保存参数 |
| --- | --- | --- |
| 文本 `text`（默认） | .md | `text` |
| 图片 `image` | .png .jpg .jpeg .webp | `source` |
| 代码 `code` | .py .js .mjs .cjs .ts .sh | `text` 和 `ext` |
| 音频 `audio` | .mp3 .wav .flac .ogg .m4a | `source` |
| 视频 `video` | .mp4 .mov .webm .mkv | `source` |
| 数据 `data` | .json .csv .tsv .yaml .yml .txt | `text` 和 `ext` |

用 `dfy_work_project(action="create", category="code", name="练习")` 在分类内建项目，再用 `dfy_work_save(category="code", project="练习", title="示例", ext=".py", text="print(1)")` 保存。代码和数据按 UTF-8 原样写入，不执行；媒体从 `source` 复制。项目有独立的 `drafts/` 和 `archive/`，可用 `sub` 指定项目内子目录。

- **写作流程**：`dfy_work_draft` 存草稿，`dfy_work_drafts` 查看/清理，`dfy_work_finalize` 取最新草稿定稿，`dfy_work_save` 保存六类作品，`dfy_work_image` 只复制图片文件。
- **版本管理**：同名再存会把当前稿收入该项目历史；`dfy_work_archive` 手动归档当前稿，`dfy_work_versions` 查看历史，`dfy_work_restore` 还原指定版本并自动归档当前稿。草稿清理也只是移入历史版本区。
- **整理与对账**：`dfy_work_move` 批量移动作品/草稿/归档，目标重名可选 `skip`、`overwrite`（先归档挡路文件）或 `rename`；`dfy_works` 支持总览、未归类散件、草稿/归档/项目和索引检查修复。

### 个人档案库

只收录她本人的自我认知（`identity`）、形象设定（`appearance`）、自述人设卡与角色卡（`cards`）、给自己的笔记（`notes`）。首次保存时在数据根目录下建立 `persona/`，允许按需建子目录。自述卡首选标记仅供查找；形象分类只新增图片，图注使用 `description`，旧文字仍可回读和恢复。

- `dfy_personal_save` 指定 `category`、`title`、`text` 新建或修订；形象图可用作品库图片相对路径 `workFile`。修订传 `id` 和 `expectedVersion`；相同内容不增加版本。
- `dfy_personal_list` 按分类/标题查找，`dfy_personal_read` 查看当前或指定版本并按 `next` 续读，`dfy_personal_manage` 建子目录、移动、改名、标记形象、选择自述卡、恢复旧版或自主删除。恢复会生成新版。
- 删除：`dfy_personal_manage` 传 `action:"delete"`、`id`、`expectedVersion` 和 `confirmed:true` 删除整篇及历史；`action:"deleteVersion"` 另传旧版 `version`。当前版本不能单删，只能改写正文或整篇删除。删除会立即解除受影响链接和首选，但不删除正式人格卡及其历史。
- 版本号允许跳号且永不重排；删除旧版后，要求版本号连续的旧程序不能安全读写该库。回退前先停写并核对整库备份。每次删除前，清单和校验过的文件写入 `persona/versions/recovery/<毫秒时间戳>-<随机标识>/`；工具无法访问该目录，灾备保留 30×24 小时，由已绑定可写插件在启动及每小时清理到期副本，停机顺延、未完成事务优先恢复。救回时由本机所有者凭 `manifest.json` 核对文件与 SHA-256/size，复制到库外后重新导入，不要直接改索引。
- 在「数据目录 → 个人档案库 → 从作品库导入」勾选作品或本地设定图，按批次指定分类和子目录，核对预览后确认复制；同一项目的同名历史稿与当前稿可手动合并。
- 档案不参与遗忘、自动注入、近况或人格成长。主动读取的结果可进入当前模型上下文和宿主历史。文件按本机权限保存，备份时包含整个 `persona/`，避免手工覆盖当前文件或索引。详见[使用限制和离线恢复](docs/m8-p1.md)。

### 角色卡与角色注入

- **插件角色卡**在「角色卡」页新建，也可预览 Bridge 当前卡后明确复制。页面分为「人格与设定 / 安全底线 / 外部工具 / 版本历史」四区：普通章节可增删、上移下移、折叠、逐节授权、暂停和恢复；每张卡有独立的安全底线和外部工具指引，各有历史、单域确认保存与恢复。
- **旧卡与迁移**：schema 1/2 双读。旧卡普通编辑、暂停、切卡、注入开关和自主修改保持原容器版本，不隐式升级；只有所有者显式预览并确认迁移，或创建模块化卡时才升级 schema 2。迁移前在 `state/plugin-role-snapshots/` 保存完整旧库快照；整卡恢复不能把已迁入保护域的旧章节重新变成可编辑副本。普通章节与两个保护域统一受 64 KiB 合计容量限制。
- **权限和内置说明**：卡片文字不授予宿主或插件权限。安全底线仅当前卡生效，低权限角色工具只能读当前生效保护域，不能写保护域或添加章节；所有者的完整历史和迁移快照仅所有者面板可见。内置记忆说明由插件按实际挂载的工具和 A/B/C 模式生成，只读显示在注入预览中，不写回卡库；插件角色卡投递时作为末尾独立说明块，说明变化会刷新版本键。
- **工具目标**：`dfy_role_read` 读取当前插件卡、授权章节和当前保护域；`dfy_role_diff` 用当前 `version` 和历史 `revision` 比较；`dfy_role_write` 需当前 `version` 和章节 `section` ID，传 `text` 修改正文或传 `revision` 恢复该节（发布时另带预览校验值）。未建卡请先在面板创建，插件不直接改写 Bridge 卡。
- **注入开关**：插件「角色卡注入」默认关闭，Bridge「人格与角色」的注入默认开启；双开时 Bridge 优先。开关只影响之后的聊天投递。
- **只读阅读版**：`persona/cards/当前人格卡.md` 展示当前选中的插件卡正文（不含运行时动态记忆说明），插件写卡后更新，并在启动及每小时复核。它不作为个人档案条目、不进入索引；个人工具不能当作档案读写。若发现手改或同名冲突，插件保留现场并等待手动处理；自述草稿与正式卡仍相互独立。
- **备份**：同时保存 `state/plugin-roles/`、`state/plugin-role-snapshots/` 和 `persona/`。卡库、迁移快照和备份含明文。Bridge 自有改卡工具需单独授权。详见[角色卡说明](docs/m8-role-cards.md)与 [M10 人格卡](docs/features/m10/ROLES.md)。

### 独处、兴趣与成长

`dfy_intention` 是聊天会话里的入口：可 `spark` 记下念头、`propose` 写持续兴趣或计划、`list` 查看未完成事项、`recall` 回忆允许分享的片段、`self` 查看自己的近况。独处时按独立协议选择产生念头、留下片段、完成、延期、放下或休息。

**执行方**（设置页「独处与兴趣 → 独处设置」）：

| 模式 | 行为 |
| --- | --- |
| 桥接调度 | 由配套 QQ Bridge 决定何时独处，沿用 Bridge 的独处预设、工具限制和计费模型 |
| 插件观察 | 检查绑定、宿主、空闲、时段、预算和诊断原因，不调用模型、不新增手记 |
| 插件执行 | 明确授权后由插件调度，使用绑定会话最近一次请求的提供方和模型；可能产生模型费用 |

插件执行使用一次性的独立 `dfy-reflect` 会话，不加载聊天历史、工作目录或 QQ 工具，只接收本次领取允许的模型路由和材料。默认本地时间 **09:00–22:00**、空闲至少 **30 分钟**、每 **15 分钟**检查；每日最多 **2 次**、间隔至少 **240 分钟**、租期 **120 秒**。聊天会话卸载后，在授权有效、宿主在线且可核实上次使用模型时仍可执行；暂停或切回观察会停止领取并拦截在途结果。技术故障按类别记录，并在当日按 5 分钟、15 分钟退避重试，达到三次后停止当日插件调用；故障重试仍可能产生模型费用。

- 独处手记默认 `private`；只有显式 `recallable` 的片段才能由聊天通过 `dfy_intention` 回忆。主会话默认只看到允许公开的近况摘要。
- **兴趣成长**在读取时按实际留下手记的探索天数计算阶段，不靠打开设置或重复提交增加进度。
- **近况同步**（`continuity`，默认开）：主会话最多看到两个活跃兴趣、未完事项概况、最近 14 天内最多两段独处活动和已形成的人格倾向，可附带独处时写的至多 48 字 `selfSummary`。
- **独处建议**（`guidance`，默认关）、**主动分享**（`sharing`，默认关，仅对显式 `recallable` 且设置了延迟的新片段生效）、**主动联系**（`contactMode`，沿用 Bridge / 只聊具体话题 / 自然联系）、**人格成长**（`growth`，默认关，同一观察需至少三个不同本地日且首次到末次至少 168 小时）、**自我反思**（`reflection`，默认关，每 24 小时最多一次机会、每 7 天最多一条）。
- 完整规则见 [独处协议](docs/autonomy-contracts.md)、[执行与诊断](docs/m6-solitude.md)、[兴趣成长](docs/r6.md)、[人格成长](docs/r7.md)、[自我反思](docs/r8.md)。

### 本地状态总览 `emotion.md`

`state/emotion.md` 是当前唯一由插件维护的本地总览，替代旧版 `state.md` 汇总。它汇集当前心情、关系趋势、承诺、未完事项、兴趣与意向、近期活动、成长和运行统计，并提供页内目录跳转。

- 只由单一受保护写入器更新，带固定头部、内容哈希和锁；首次接管旧导出前会先保存可复现备份 `emotion.md.before-m10`。人工修改、未知来源、链接、目录、撤权、绑定变化、只读模式和路径变化都不会覆盖新内容。
- 不生成、不删除、不修改旧的 `state.md`；它只是留在磁盘上的历史文件。总览不改写各 JSON 原件或聊天记录，也不包含授权、绑定标识、私人正文或绝对路径。
- 只读或禁用运行时不创建/刷新总览。外置 `stateDir` 时总览写入外置状态目录，不随数据根迁移复制。详见 [M10 本地总览](docs/features/m10/OVERVIEW.md)。

## 自注入

注入决定谁把「今天写了什么、记得什么、现在的心情、承诺、未完事项和时间感」带给模型。默认关闭；开启后只在已绑定且通过匹配条件的会话生效。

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

设置优先级为 `state/self-inject.json` > 插件 `config.selfInject` > 默认值。开关、匹配条件、`parts` 等在下次求值/下一回合生效；`refreshMs` 只影响 `snapshot`。使用 Bridge 记忆注入时通常保持自注入关闭；若开启，请确认只有一个投递方负责记忆文本。运行日志的 `self-inject` 事件只记录刷新和投递结果，不记录正文。「记忆参数 → 注入」另控制注入形态：`injectMode: cadence`（默认每 4 回合定期全量）或 `every-turn`（每轮精简），并设置层范围、正文/摘要口径、`fullMaxChars`、`injectLimit`、`injectMaxChars` 等。

## 自动维护与原文接管

「记忆参数 → 维护」中的 `maintenanceMode` 决定由谁执行自动淡忘、记忆归档和按天窗口归档：

| `maintenanceMode` | 执行方与数据来源 |
| --- | --- |
| `bridge` | 默认；由配套 Bridge 调度并调用插件。没有 Bridge 时不自动运行 |
| `plugin-qq` | 插件调度；从绑定会话的 DSH 日志中只读取 QQ 消息快照和成功发送记录，排除已知失败发送 |
| `plugin-dsh` | 插件调度；从绑定会话中读取普通用户与模型的文本块，排除系统上下文、自注入、工具调用和推理；检测到 QQ 快照标记会停止窗口任务 |

插件维护在 DSH 加载期间每 30 秒检查一次：按 `lifecycleIntervalMs`（默认 600000 毫秒）维护记忆生命周期，按本地日期每天滚动已完成日期的窗口并导出原始归档。只处理唯一绑定会话且绑定之后的事件；昨天保留全量，更早日期沿用摘要规则，手写摘要、历史归档与换绑前已确认的片段保持不动。状态保存在 `state/maintenance.json`，支持跨进程互斥、失败后一分钟重试和重启恢复。插件接管期间，供 Bridge 使用的 `maintain` / `window/roll` 端点会返回 `409`，避免双写。

生命周期可单独用「自动淡忘」开关控制；关闭后只停止记忆模糊/归档，不删除已有数据。维护执行方只影响自动维护，不会改动 Bridge 配置。

### `chatJournal` 的独立开关与边界

`chatJournal` 默认关闭，和 `maintenanceMode` 的记忆维护周期相互独立。启用后：

- 需要当前绑定有效、非只读，并且插件是 `plugin-dsh`/`plugin-qq` 本地维护方且生命周期开启；否则只采集并报告暂停。
- 当前范围的 SQLite 是原文事实来源，Markdown 是按范围可重建副本；日按版本、发布时间、崩溃写入意图、哈希核验和原子替换记录变化。
- 空日不编造内容；迟到、删除、冲突、指纹变化立即让旧窗口和摘要失效；整日删除保留正式稿到 `_replaced`，角色稿待人工复核，后台稿可合格重算。
- 关闭 `chatJournal` 后恢复旧模式读取，旧模式不会启动后台摘要，也不会写入新范围副本；旧 SQLite 留在磁盘上。
- 状态页归档卡显示采集是否开启、维护方、最近成功日、待处理天数、QQ 队列与缺口、当前模式和阻塞原因。B/C 需明确确认费用；B/C 不自动追补生效日前的历史。
- 只读实例使用只读 SQLite 连接读取已有归档，不迁移、不写游标、不发布、不运行后台摘要。旧库不兼容时安全降级，需要可写实例完成升级。
- `chatJournal` 的采集、切换和正式回退属于显式运维操作，不属于自动升级行为；生产切换前请按 [M10 交付说明](docs/features/m10/DELIVERY.md) 备份并在临时副本演练。

## 设置页与运行日志

安装并在 DSH 中加载后，从「设置 → 大肥鱼记忆」打开。顶部显示版本、连接状态、刷新状态与目录、打开记忆参数按钮；「选择会话」区域始终在页面顶部，窄屏自适应。

| 页签 | 内容 |
| --- | --- |
| 大肥鱼状态 | 当前心情、多感受与精力、表达提示；长期记忆总量与分层；承诺、今日日记、作品、信箱概况；聊天原文与摘要归档卡 |
| 独处与兴趣 | 独处资格、今日额度、暂停/恢复、下次预计与重试时间；近况/兴趣、成长与手记（分页）、独处设置 |
| 数据目录 | 数据根目录及来源、浏览目录、打开文件夹、调整数据位置、从作品库导入个人档案 |
| 角色卡 | 注入开关、发布来源、四区角色卡编辑、章节权限、保护域、迁移预览、历史恢复与注入预览 |
| 记忆参数 | 注入方式与预算、记忆寿命、自动维护执行方和检查间隔、每日记录 |
| 注入 | 自注入开关、投递方式、内容块、高级匹配与诊断 |
| 运行日志 | 搜索接口/工具/追踪 ID，只看失败和拒绝，分页查看 |

运行日志默认记录结构化事件到 `<dataDir>/state/logs/memory.jsonl`，由 `runtimeLog` 控制：

```yaml
runtimeLog:
  enabled: true
  maxBytes: 4194304   # 1024–67108864
  backups: 4          # 1–12
```

每端读取当前文件和轮转文件，单端最多取最近 100 条，界面分页并支持按内容或追踪 ID 筛选。`runId` 标识一次组件启动，`traceId` 关联一次桥接请求与记忆响应、独处领取与提交。记录启停、绑定、挂载、注入、维护、独处和接口结果，不写聊天正文、工具参数、完整会话 ID 或凭据。写入失败告警并等待 60 秒重试，不阻塞业务。配套 Bridge 的日志在桥接目录的 `state/logs/bridge.jsonl`。

### 离线预览

`npm run preview:ui` 启动独立预览，使用虚构数据，不需要 DSH、真实账号或聊天记录。`npm run preview:ui -- --html` 会把可直接打开的单文件预览写到 `artifacts/ui/preview.html`。正常使用时由 `npm run build:ui` 生成根目录的 `client.js`，源码在 `ui/`。

## 数据目录

默认根目录为 `~/.dsh/dsh-dfy-memory/`（Windows 为用户目录下的 `.dsh\dsh-dfy-memory\`）。

```text
<dataRoot>/
├── memory/            长期记忆 memory.json、只读导出 memory.md、归档 archive/
├── diary/             私人日记，按日期分文件
├── state/             情绪 emotion.json/.md、承诺、设置、自主状态、运行日志、维护状态
├── state/chat-journal.sqlite  M10 原文接管数据库（明文，仅显式启用后）
├── state/plugin-roles/        插件角色卡与备份
├── state/plugin-role-snapshots/ 显式模块化迁移前的完整旧库快照
├── works/             作品库（text/、image/ 等六类，按项目分草稿、定稿、历史版本）
├── persona/           个人档案库（identity/、appearance/、cards/、notes/、versions/、index.json）
├── mailbox/           给执行者的信箱
├── chat-scopes/       M10 当前/历史范围的日原文、窗口与 _replaced 副本
├── context/           旧模式按天窗口与摘要
└── archive/           旧模式对话原始记录与归档
```

修改位置的方式（优先级从高到低）：

```powershell
# 整个数据根目录，或单独目录
$env:DFY_DATA_DIR = 'D:\my\dsh-data'
# $env:DFY_MEMORY_DIR / DFY_DIARY_DIR / DFY_STATE_DIR / DFY_WORKS_DIR / DFY_MAIL_DIR
```

```yaml
# 插件 config 中
dataRoot: D:/my/dsh-data
# 也可分别指定；指定 memoryDir 时根目录取它的父目录
memoryDir: D:/my/dsh-data/memory
```

`memory.md` 与 `emotion.md` 是供人阅读的副本，由插件在数据写入时同步，手改不会生效。`state/state.md` 是旧版本遗留汇总，当前版本不再生成或改写它；想查看当前总览请打开 `state/emotion.md`。绑定文件默认属于 DSH profile，不放在记忆目录内；`bindingFile` 显式指定位置必须稳定，QQ Bridge 共用时两端读取同一个文件并配置相同 `personaId`。

## 配置参考

插件配置位于 DSH 加载的 `cordis.patch.yml` 条目 `dfy-memory.config`；设置页保存在线可调项。常用字段：

| 字段 | 说明 |
| --- | --- |
| `enabled` | `false` 时停用整个数据层和工具，默认启用 |
| `dataRoot` / `memoryDir` / `diaryDir` / `stateDir` / `worksDir` / `mailDir` | 数据目录；见上一节优先级 |
| `bindingFile` | 绑定文件绝对路径；未指定时使用当前 DSH profile 内的私有位置 |
| `personaId` | 人格标识，默认 `default`，应与人数据及 Bridge 侧一致 |
| `ownerId` | 好感度默认对象标识；未指定时尝试从 Bridge 的 `ownerQQ` 读取。只用于默认 `who`，不是授权凭据 |
| `bridgeConfig` | Bridge 配置文件路径；`false` 完全禁用自动发现，纯 DSH 可使用 |
| `readOnlyTools` | `true` 时只注册 19 个只读工具；`chatJournal` 也只以只读连接访问旧库 |
| `chatJournal` | 显式启用 M10 原文接管；默认关闭。需要可写实例、当前绑定和本地维护方 |
| `chatQQOwner` | QQ 主人私聊对象；仅 QQ 采集路径需要，与 Bridge 的映射和权限同时核对 |
| `emotionMode` | `legacy` 单一心情（默认）或 `multi` 多感受与精力 |
| `runtimeLog` | `enabled`、`maxBytes`、`backups` |
| `selfInject` | 自注入开关、投递方式、排序、刷新、匹配与内容块 |
| `autonomy` | 独处调度与预算；见下 |
| `settingsTokenFile` | 可选的管理接口口令文件位置；仅用于宿主管理认证，不放角色或记忆正文 |

记忆参数的在线修改写入 `state/memory-settings.json`，字段包括：

- **注入**：`injectMode`（`cadence` / `every-turn`）、`injectEveryNWakes`（默认 4）、`fullScope`（`core-important` / `all`）、`fullSpecCore` / `fullSpecImportant`（`body` / `hook`）、`fullSpecNormal`（`body` / `hook` / `none`）、`fullMaxChars`（默认 6000）、`injectLimit`（默认 8）、`injectMaxChars`（默认 600）、`coreCompact`（每轮精简时是否允许压缩 core，默认 false）。
- **淡忘**：`importantDays`（默认 14）、`normalDays`（默认 7）。
- **维护**：`maintenanceMode`（`bridge` / `plugin-qq` / `plugin-dsh`）、`lifecycleEnabled`（默认 true）、`lifecycleIntervalMs`（默认 600000）。

独处配置示例（`config.autonomy`，未写使用默认值）：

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

没有 Bridge 时，插件可在已绑定的 DSH 聊天中独立工作。配套 QQ Bridge 负责 QQ 收发、角色卡、群聊与唤醒时，插件侧能力可分别选择执行方：

| 能力 | 由 Bridge 负责 | 由插件负责 |
| --- | --- | --- |
| 记忆注入 | Bridge 取 `prompt-block` 计划并拼入提示词（自注入保持关闭） | 自注入 `snapshot` 或 `turn` |
| 维护与归档 | `maintenanceMode: bridge`；`chatJournal` 关闭时仍用旧路径 | `maintenanceMode: plugin-qq`（QQ 快照）或 `plugin-dsh`（纯 DSH）；`chatJournal` 另需显式开启 |
| 独处 | 桥接调度 | 插件观察或插件执行 |
| QQ 原文采集 | — | 插件采集，Bridge 通过显式启用的队列投递主人私聊入站与发送/回执记录 |

第三方/Bridge 共用同一会话绑定时，两端须配置同一个 `bindingFile`、`personaId` 和一致的数据目录。设置页独立运行使用当前 DSH profile 的默认绑定位置；Bridge 共用时须让两端显式指向同一路径。Bridge 的 `plugins.memory-link.enabled: true` 可启用可选同步接口，把私聊活动、联系人策略、分享票据、承诺提醒和回执交给插件，避免 Bridge 继续运行重复的记忆路径；详见 [QQ 桥接联动](docs/m7-qq-link.md)。`chatJournal` 的 QQ 路径还依赖 Bridge 的 `memory-link.chatJournal` 与投递队列，队列只负责有限重试和回执，不是长期库。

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

工具的实际参数、默认值与返回结构以 `index.js` 及各 `lib/tools-*.js` 注册定义为准。`dfy_works(kind="check", repair=true)` 用于修复索引与磁盘失配；其余写工具都会在执行前验证当前会话绑定与只读配置。`readOnlyTools: true` 时只保留：`dfy_archive_get`、`dfy_archive_search`、`dfy_archive_stats`、`dfy_diary_list`、`dfy_diary_read`、`dfy_mail_list`、`dfy_mail_read`、`dfy_memory_recall`、`dfy_memory_stats`、`dfy_personal_list`、`dfy_personal_read`、`dfy_promises`、`dfy_role_diff`、`dfy_role_read`、`dfy_task_list`、`dfy_timeline`、`dfy_work_drafts`、`dfy_work_read`、`dfy_work_versions`。

## 程序化接入

插件默认由 DSH 加载。受信任的同进程代码可以导入公开门面读取同一套数据，避免另写淡忘/渲染逻辑：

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

直接调用门面属于受信进程内集成，不经过 DSH Agent 授权。跨进程使用应通过 `/api/dfy-memory/*`：所有请求只接受回环地址；设置页接口经 DSH 设置面板认证；`prompt-block`、`qq`、`maintain`、`window/roll` 及自主领取/提交等 Bridge 接口还需当前绑定的三项凭据（`x-dfy-session`、`x-dfy-revision`、`x-dfy-grant`），不能仅靠 localhost 或自报 ID 调用。接口路由与鉴权在 `lib/webapi.mjs` 及各 `lib/web-*.mjs` 中维护。

## 开发与验证

开发依赖只在仓库开发时安装。命令均从仓库根目录执行：

| 命令 | 用途 |
| --- | --- |
| `npm ci` | 按锁文件安装开发依赖 |
| `npm run build:ui` | 从 `ui/` 生成根目录 `client.js` |
| `npm run check:ui` | 校验 `client.js` 与源码一致 |
| `npm run preview:ui` | 启动虚构数据预览；加 `-- --html` 输出离线预览文件 |
| `npm test` | 自检、功能套件与 `test/` 顶层测试（临时目录、无真实消息） |
| `npm run test:ui` | UI 构建一致性与浏览器回归 |
| `npm run test:dsh` | 用本机 DSH 模块验证 Cordis/Agent/Tool 作用域与绑定 |
| `npm run test:settings` | 用本机 DSH WebServer 与 React 验证设置页 |
| `npm run test:profile` | 在临时 DSH Web profile 做完整集成验证 |
| `npm run test:personal` | 独立验证个人档案库，禁用 Bridge 自动发现并拦截配套模块访问 |

需要覆盖配套 Bridge 协议时，将 `TEST_QQ_BRIDGE` 指向配套源码目录再运行测试；找不到时不会接触真实 QQ 或正式数据。测试默认只使用临时目录、虚构会话、模拟模型与回环地址，不发起计费请求、不发送 QQ。M10 的专项还使用隔离 `DSH_HOME`、临时 SQLite、模拟 Bridge 队列和虚构归档数据；`TEST_DSH_MODULES`、`FIXTURE_DESKTOP` 用于两版宿主与可丢弃桌面验证，未提供时相关宿主矩阵保持跳过/阻塞。设置页源码与前端回归约定见 [ui/AGENTS.md](ui/AGENTS.md)，后端约定见 [lib/AGENTS.md](lib/AGENTS.md)。

## 代码地图

```text
index.js                  DSH 插件入口：路径、绑定、工具挂载、自注入、维护、独处与 HTTP 路由
lib/memory-store.js       长期记忆：分层、寿命、模糊、检索、召回强化、归档
lib/emotion.js            心情与关系；lib/feelings.js 多感受与精力
lib/tools-*.js            53 个工具的 schema 与薄封装；register-tools.js 统一注册与只读过滤
lib/session-binding.js    会话 ID 授权、代次、撤销与作用域挂载
lib/memory-facade.js      数据层统一门面，延迟打开当前范围的 chat archive
lib/chat-journal.js       M10 当前范围原文采集、日变更、删除与回放
lib/chat-days.js          M10 SQLite 日版本/快照/任务/写入意图与只读连接
lib/chat-archive.js       日原文发布、窗口、删除/迟到/冲突保护与重试
lib/chat-summary.js       A/B/C 日摘要后台调度、租约、重试与延迟重算
lib/plugin-roles.js       分卡角色库、保护域、迁移快照、历史与权限守卫
lib/role-modules.js       保护域校验、映射与模块差异
lib/memory-guide.js       按实际工具与模式生成内置记忆说明
lib/overview-publish.js   emotion.md 单写、锁、哈希与原子发布
lib/window.js             旧式对话窗口与摘要；chatlog.js 日志解析；daily-archive.js 按天归档
lib/works.js              项目化作品库、草稿/版本/移动/对账；role-card.js、unfinished.js、timeline.js
lib/inject-self.js        注入开关、快照/按回合投递；inject-parts.js、injection-plan.js、turn-injection.js
lib/maintenance.js        记忆生命周期、窗口滚动与 chatJournal 调度门控
lib/solitude.js           插件观察/执行独处；autonomy.js、autonomy-store.js 保存兴趣、手记、成长与回顾
lib/webapi.mjs            /api/dfy-memory/* 路由入口与鉴权
ui/                       设置页 React 源码，构建为 client.js
scripts/                  构建、预览、迁移、自检与临时 profile/设置页验证脚本
docs/                     行为契约、注入、维护、独处与各子功能参考
```

## 延伸阅读

- [M10 计划](docs/features/m10/PLAN.md) · [执行记录](docs/features/m10/PROGRESS.md) · [人格卡说明](docs/features/m10/ROLES.md)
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
