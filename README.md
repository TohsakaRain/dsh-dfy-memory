# dsh-dfy-memory

> 给大肥鱼一套**会淡忘**的人格数据层：长期记忆 / 心情·好感 / 承诺 / 日记。
> 一个 DeepSeek Harness（DSH）插件，49 个工具 + 一个设置页。

## 0.14.0 接入前必读

本分支使用**显式绑定的 DSH 会话**。未绑定时不注册人格工具，不自注入，旧版匿名 HTTP 调用会被拒绝。升级保留现有配置和独处执行授权。

**仅用插件**时可在设置页选择会话、保存记忆参数并开启自注入。绑定默认保存在当前 DSH profile 下。参阅 [M3 独立配置与旧参数迁移](docs/m3-settings.md)。

需要自动淡忘和按天归档时，在「记忆参数 → 维护 → 自动维护执行方」选择对应的插件模式。已有实例默认沿用桥接。切换及回退见 [M5 独立维护](docs/m5-maintenance.md)。

在「独处与兴趣」可独立选择桥接调度、插件观察或插件执行。插件执行会消耗绑定会话最近使用的模型额度，需要明确开启。参阅 [M6 独立独处](docs/m6-solitude.md)。

配套 QQ Bridge 可通过 `plugins.memory-link.enabled` 退出旧记忆模块，改用可选接口同步私聊活动、分享机会和承诺。默认关闭。先确认插件侧各项执行方，详见 [M7 切换与回退](docs/m7-qq-link.md)。

**配合 QQ Bridge** 时请同时核对桥接及预设版本。以下为配套接入步骤。

1. 使用单独的测试 profile、测试桥接配置和空的数据目录。确认 `DFY_*` 环境变量未指向正式数据。插件配置示例如下。

   ~~~yaml
   dataRoot: D:/dfy-test/data
   bridgeConfig: D:/dfy-test/bridge/config.json
   bindingFile: D:/dfy-test/profile/binding.json
   personaId: default
   emotionMode: multi
   autonomy:
     dailyLimit: 2
     minGapMinutes: 240
     leaseSeconds: 120
   ~~~

2. DSH 预设和桥接的 DFY_BINDING_FILE 和 DFY_PERSONA_ID 应与插件的 bindingFile、personaId 一致。绑定文件含桥接授权，限制本机读取权限，不提交仓库。
3. 本机打开「设置 → 大肥鱼记忆」即可查看绑定，无需额外口令。用「选择会话」搜索名称或 ID，核对完整 ID 后确认。重载目标会话使工具生效。换绑会撤销旧授权，不会迁移 QQ 桥接映射。重命名不改变授权，归档后需手动重新绑定。自动化管理接口仍兼容原 x-dfy-settings 凭据。桥接在本机访问 prompt-block、maintain、window/roll 及独处接口时，按绑定提供 `x-dfy-session`、`x-dfy-revision`、`x-dfy-grant`。直接调用 JS 门面属于受信代码，调用方负责隔离。会话绑定不能防止具备文件读取权限的其他程序直接读盘。
4. 默认沿用旧情绪模式。`multi` 支持 14 种感受，单次最多三种。不同感受独立消退，聊天提示取最强两种，精力低于 0.35 时独处正文上限由 1200 降到 400。关系判断只建议分享尺度，不自动随心情加减分。使用桥接注入时要包含 `mood`。首次升级已有情绪文件到 v3 时在旁边保留备份，回退旧程序前需先停写、保留新数据并恢复兼容副本。
5. 独处默认关闭。先确认 DSH 加载 `dfy-reflect` 及工具限制，再在桥接 `plugins.autonomy` 配置 `enabled: true`、`mode: observe`、精确的 `roleName` 和一致的 `personaId`。观察模式不调用模型。验证后才切换 `run`。默认 9 点至 22 点、空闲至少半小时，仍受暂停、未读消息和预算限制。独处可提出兴趣、续写、完成、推迟、放弃或休息，没有 QQ 发送工具。聊天通过 `dfy_intention` 管理念头，仅能回忆允许分享的片段。

详细验收进度见[交接记录](docs/autonomy-tasks.md#交接记录)。

### 运行日志

部署新版两端后默认启用。打开「设置 → 大肥鱼记忆 → 运行日志」。可筛选工具名、接口和追踪 ID，也可只看失败和拒绝。点击 ID 会筛出同一次请求，再点一次清除。每端展示最近 100 行，从当前文件和上一份文件的末尾各读最多 64 KiB。日志文件用 UTC 时间，界面用本地时间。刷新不会触发记忆写入或独处任务。

| 组件 | 当前文件 | 记录范围 |
|---|---|---|
| 记忆插件 | `<stateDir>/logs/memory.jsonl` | 启停、绑定版本、工具挂载与执行、情绪和关系分值、注入长度、维护统计、独处结果和接口状态 |
| 桥接 | `<桥接目录>/state/logs/bridge.jsonl` | 启停、收到消息、模型投递、回复记账、记忆请求、实际注入、插件故障和独处检查 |

两端各自配置 `runtimeLog`。记忆端在插件 config 下，桥接端在 config.json 顶层。默认 `enabled: true`、`maxBytes: 4194304`、`backups: 4`。重启对应组件生效。每端保留当前文件和四份轮转文件，`.1.jsonl` 最新。单文件可设 1024 至 67108864 字节，备份数可设 1 至 12。关闭仅停止新记录，已有文件保留。写入失败会警告并等待 60 秒重试，不中断业务。运行目录应仅允许本机可信用户访问。

`runId` 标识一次组件启动。`traceId` 串联桥接请求和记忆响应，独处的 status、claim、commit 或 abort 共用一个 ID。HTTP 成功仅说明请求完成，工具成功表示执行返回，实际业务结果另看 action、reason 和后续事件。聊天正文、工具参数、完整会话 ID、授权和原始异常消息不进入新日志。已有桥接文本日志及工具调用日志仍按原规则记录，不在此页面展示。

出现问题时，先查两端最后一次启动与绑定，再搜索 `prompt-block` 或 `autonomy/`。403 通常需要核对授权及绑定代次。桥接有请求而记忆端无同 ID 记录时，检查服务地址、端口、超时与写入权限。定期模式的 skipped 可能是尚未到达全量轮次。若桥接目录无法定位，检查插件 bridgeConfig 是否指向正在运行的桥接配置。

### 离线迁移演练

停写后对测试副本执行以下命令。第一条仅检查，后两条先做独立备份再生成新文件，拒绝覆盖已有文件。v2 副本保留旧心情和关系数据，无法表达多种感受、独立精力记录及其解决状态。完整原件请保留。

~~~powershell
node scripts/migrate-emotion.mjs --source ./emotion.json
node scripts/migrate-emotion.mjs --source ./emotion.json --apply --backup-dir ./backup --out ./emotion-v3.json
node scripts/migrate-emotion.mjs --source ./emotion-v3.json --export-v2 --apply --backup-dir ./backup --out ./emotion-v2.json
~~~

不是向量库，也不是"把聊天记录全存下来"。它模仿的是**人的记性**：

- **重要的事**（名字、约定）永不淡忘
- **普通的事**几天就模糊
- **模糊 ≠ 砍掉后半截**（0.12.2 起）：一条记忆到寿时，正文会换成**一句事实**（写入时给的 `hook`），
  不是从开头截断。人的记性是「记得结论、忘了铺垫」，砍尾巴正好反着。
  原文完整留在 `textBefore` 里，被想起来（`dfy_memory_recall` 查到 / `dfy_memory_touch`）就整段还回来
- **心情**有几小时到几小时的半衰期，会自己散
- 被想起来的记忆会**变强**，长期不提的会**淡出**（淡出 ≠ 删除，文件里还在）

---

## 它解决什么问题

大多数"AI 记忆"实现是：把历史全塞进上下文，或者做一个向量检索。
前者的代价是 token 爆炸，后者的问题是**什么都不会忘**——一周前的琐事和昨天的重要约定权重一样。

这个插件换了个角度：**记忆有寿命**。

```
分数 = 强度 × 2^(-没想起的天数 / 半衰期)

core      半衰 ∞      （永不淡忘）
important 半衰 21 天
normal    半衰 4 天
```

低于阈值（默认 0.12）的不再注入提示词，但**留在文件里**——她可以主动 recall 出来。

### 检索链（模糊之后靠什么找回来）

```
① 注入      hook（一句事实，≤24 字）
② recall    搜 text + textBefore + tags + who   ← textBefore 是原文，只在原文里的词也搜得到
③ 恢复      recall 查到 / touch → 整段原文还回来（restoreClarity）
④ 归档      searchArchive 先搜索引；没命中回落月份文件搜全文
```

⚠️ 如果改这里的任一层，别把 `textBefore` 从 haystack 里拿掉 —— 拿掉了"搜不到 → 永远恢复不了"，
这条记忆就在第 ② 层断掉了。


---

## 安装

没有任何构建步骤，纯 ESM。三种方式选一种：

```powershell
# ① 本地目录 link（改代码时用这个）
New-Item -ItemType Junction -Path "$env:USERPROFILE\.dsh\plugins\dsh-dfy-memory" -Target "D:\plugins\dsh-dfy-memory"
New-Item -ItemType Junction -Path "$env:USERPROFILE\.dsh\profiles\desktop\node_modules\dsh-dfy-memory" -Target "D:\plugins\dsh-dfy-memory"

# ② 从本地目录装
cd $env:USERPROFILE\.dsh\profiles\desktop; npm install file:D:\plugins\dsh-dfy-memory

# ③ 发布到 npm 之后
dsh plugin --profile desktop add dsh-dfy-memory
```

然后在 profile 的 `package.json` 里登记两处：

```jsonc
// ~/.dsh/profiles/desktop/package.json
{
  "dependencies": { "dsh-dfy-memory": "link:C:/Users/<你>/.dsh/plugins/dsh-dfy-memory" },
  "dsh": { "profile": { "bundles": [ /* …既有… */, "dsh-dfy-memory" ] } }
}
```

**装完重启 DSH** —— 插件在启动时加载一次。

---

## 数据放哪

默认在用户目录下（跟其它 DSH 插件一致），Windows 上是 `C:\Users\<你>\.dsh\dsh-dfy-memory\`：

```
~/.dsh/dsh-dfy-memory/
├── memory/    长期记忆（memory.json + 人可读的 memory.md）
├── diary/     日记（一天一个 .md，可写多段）
├── state/     心情·好感度（emotion.json + emotion.md）、承诺（commitments.json）
├── works/     作品库（按项目分：正传/前传/设定…，各带 drafts/ 和 archive/）
├── mailbox/   邮箱（她 ↔ 执行者的信，和作品库分开）
├── context/   按天的对话窗口（全量 / 摘要）
└── archive/   归档（淡出记忆的索引，只追加）
```

想换位置，两种办法（二选一）：

```bash
# 1) 整个数据根目录搬家
DFY_DATA_DIR=D:\my\dsh-data
# 也可以只换某一类：DFY_MEMORY_DIR / DFY_DIARY_DIR / DFY_STATE_DIR / DFY_WORKS_DIR / DFY_MAIL_DIR
```

```jsonc
// 2) 插件 config（cordis.patch.yml 里）
{ "dataRoot": "D:/my/dsh-data", "memoryDir": "D:/my/dsh-data/memory" }
```

`memory.md` 和 `emotion.md` 是**只读视图**：每次写入顺手同步，手改不生效（下次写入会被覆盖），要改走工具。

---

## 49 个工具

原有 48 个工具全部保留，新增 `dfy_intention`。`readOnlyTools: true` 只注册原有 17 个只读工具，包含角色卡读取、时间线和未完事项查询。只读模式也要求会话绑定。桥接预设另有工具权限限制。

| 组 | 工具 | 说明 |
|---|---|---|
| **日记** | `dfy_diary_write` / `dfy_diary_read` / `dfy_diary_list` | 一天可写多段；写出去不能删 |
| **记忆** | `dfy_memory_save` / `dfy_memory_recall` / `dfy_memory_touch` / `dfy_memory_update` / `dfy_memory_forget` / `dfy_memory_settle` / `dfy_memory_stats` | 存 / 想起来 / 强化 / 改 / 淡忘 / **这段已经过了** / 统计 |
| **心情** | `dfy_mood` / `dfy_mood_trend` / `dfy_mood_search` / `dfy_affinity` | 记或查当前心情、按天走势、按关键词查历史、心里的秤 |
| **承诺** | `dfy_promise` / `dfy_promises` / `dfy_promise_drop` | 答应过的事（到点提醒归宿主） |
| **对话窗口** | `dfy_context_get` / `dfy_context_list` / `dfy_context_raw` / `dfy_context_search` / `dfy_context_summarize` / `dfy_context_digest` | 读摘要 / 读原始记录 / 跨天全文搜 / 自己重写摘要 / 周月压缩 |
| **归档** | `dfy_archive_search` / `dfy_archive_get` / `dfy_archive_stats` | 淡出记忆的索引 |
| **作品库** | `dfy_work_save` / `dfy_work_draft` / `dfy_work_drafts` / `dfy_work_finalize` / `dfy_work_read` / `dfy_work_versions` / `dfy_work_restore` / `dfy_work_archive` / `dfy_work_move` / `dfy_work_project` / `dfy_work_image` / `dfy_works` | 草稿→定稿、归档/还原、按项目归类、总览与对账 |
| **邮箱** | `dfy_mail_send` / `dfy_mail_list` / `dfy_mail_read` | 和作品库分开的两份东西 |
| **角色卡** | `dfy_role_read` / `dfy_role_diff` / `dfy_role_write` | 阅读、比对与编辑允许修改的段落 |
| **未完事项** | `dfy_task_pause` / `dfy_task_close` / `dfy_task_list` | 暂存、结束、查看尚未完成的事情 |
| **时间线** | `dfy_timeline` | 汇总指定日期的活动 |
| **兴趣** | `dfy_intention` | 提出念头、查看进展、回忆可分享片段 |

工具签名和语义以 `index.js` 里的描述为准（模型看到的就是那些）。

---

## 注入：宿主怎么接

插件**只管数据和工具**。把「你记得的事」「你现在的心情」摆到模型眼前，是**宿主**的事。两种接法：

### A. 直接 import 门面（同进程）

```js
import { createMemoryFacade, resolvePaths } from 'dsh-dfy-memory'

const paths = resolvePaths(/* 你的 config，或留空用默认 */)
const f = createMemoryFacade(paths, { cfgProvider: () => 你的配置 })

const memoryBlock = f.memory.forPrompt()        // 【你记得的事】≤ injectLimit 条 / ≤ injectMaxChars 字
const moodBlock   = f.emotion.format({ who })   // 心情 + 好感度那几行
const todayDiary  = f.diary.status()            // 今天写了没
```

### B. HTTP 端点（跨进程，宿主不在 DSH 进程里时用这个）

```
GET  /api/dfy-memory/state          记忆/心情/承诺/日记/作品/信箱的概况
GET  /api/dfy-memory/prompt-block   只读：长期记忆注入块 ← 宿主每轮来拿这个
GET  /api/dfy-memory/config         数据根目录 / 注入来源（诊断用）
GET  /api/dfy-memory/paths          当前路径、默认值、来自哪一层
GET  /api/dfy-memory/fs?path=<dir>  目录浏览
POST /api/dfy-memory/open           { path } 用系统文件管理器打开（只限数据目录内）
POST /api/dfy-memory/maintain       把到期的记忆模糊化 / 归档
GET  /api/dfy-memory/archive?q=     搜归档
POST /api/dfy-memory/window/roll    7 天窗口滚动
```

只接受本机回环地址；POST 必须是 `application/json`。

> **最关键的一条**：记忆的取舍/淡忘/注入格式只有**这一份实现**。
> 宿主如果需要这段文本，走 `prompt-block` 或 `memory.forPrompt()`，**不要再自己抄一份
> `memory-store`**——两份实现追着改，一定会出现"这边修了那边没修"。

---

## 自注入（默认关）

自注入默认关闭。开启时沿用系统快照。若希望插件接管记忆周期、长期记忆变更和近况同步，在「注入 → 高级参数」选择「按回合注入」并保存。该方式会写入绑定会话历史，详见 [M4 使用与回退](docs/m4-injection.md)。

开/关有两个地方，**设置页优先**：

- **设置 → 大肥鱼记忆 → 注入**（推荐），切换方式后下一回合生效，快照位置需重新加载会话
- `cordis.patch.yml` 的 `selfInject`：首次部署 / 没有设置文件时的兜底

设置页存到 `<dataRoot>/state/self-inject.json`；优先级：设置文件 > cordis.patch.yml > 默认值。

```yaml
# cordis.patch.yml
- id: dfy-memory
  name: dsh-dfy-memory
  config:
    selfInject:
      enabled: true                      # 打开
      delivery: snapshot                 # turn 为按回合注入
      order: 10150                       # 插在 first-party 段之后
      refreshMs: 60000                   # 兜底刷新间隔
      presets: ['qq-chat', 'qq-chat-v2'] # 只给这些会话注入；空 = 全部会话
      cwdContains: []                    # 或者按会话工作目录匹配；空 = 不按目录
```

以下为系统快照模式的行为。

- 开关、`refreshMs`、`presets` / `cwdContains` 的匹配 —— **全部立刻生效**，改完下一轮就按新规则走

- **注入哪几块可以选**（`parts`，默认全开）：

  | 块 | 内容 | 数据 |
  |---|---|---|
  | `diary` | 【今天日记】写没写、上次哪天 | `diary/` |
  | `memory` | 【你记得的事】 | `memory/memory.json` |
  | `mood` | 【你现在的心情】+【你对他】 | `state/emotion.json` |
  | `promises` | 【你答应过的事】（最近 3 条） | `state/commitments.json` |
  | `time` | 【时间感】现在几点/星期几/节假日调休 | `state/holidays.json` |

  顺序固定：日记 → 记忆 → 心情 → 承诺 → 时间感（跟桥接那边的拼接顺序一致）。
  ⚠️ 桥接的时间感还多一句「最新一条消息是多久以前发的」——那需要消息状态，属于宿主，插件给不了。
- 记忆块进的是 **system prompt**，不是对话历史 —— 所以**压缩（compaction）压不掉它**
- 刷新节奏跟 QQ 桥接一致：**来一条新消息算一次**，同一轮里不管跑 5 步还是 30 步都用同一份
  （另有 `refreshMs` 兜底，长时间挂机时慢慢追上淡忘变化）
- `presets` / `cwdContains` 只在已绑定会话内进一步筛选，留空也不会扩展会话范围。

---

## 关着的时候：怎么接别的桥接

默认就是关的。宿主每轮自己取这段文本、拼进自己的提示词即可，两种方式：

**A. 同进程直接调门面**

```js
const f = createMemoryFacade(resolvePaths(你的配置), { cfgProvider: () => 你的配置 })
const block = f.memory.forPrompt()      // 【你记得的事】这段
```

**B. 跨进程走 HTTP**

```
GET http://127.0.0.1:<DSH端口>/api/dfy-memory/prompt-block
→ { "ok": true, "text": "【你记得的事】…", "chars": 123 }
```

取的时候注意三条：

1. **每轮取一次就够**（跟桥接现有的"每次唤醒拼一次"一样），别每步取
2. 取不到（超时/DSH 没起）就**降级成空串**，不要阻断回消息
3. **不要自己再实现一份淡忘/注入逻辑**——那会让"模糊的条目"和"core 正文"两边说法不一致

---

## 配置

`cordis.patch.yml` 里能改的：

| 键 | 含义 |
|---|---|
| `enabled` | 关掉插件（不注册工具） |
| `dataRoot` | 数据根目录（优先级：`DFY_DATA_DIR` > 这里 > 默认） |
| `memoryDir` / `diaryDir` / `stateDir` / `worksDir` / `mailDir` | 单独指某一类目录 |

注入的条数和字数上限（`memory.injectLimit` / `memory.injectMaxChars`）读的是**宿主的 config.json**，不是这里——插件每轮现读，不用重启。

---

## 设置页

`package.json` 里已经声明了 `dsh.client`，装完重启 DSH，就能在「设置 → 大肥鱼记忆」里看到
状态、路径、工具开关这些：

```jsonc
"dsh": {
  "bundle": { "patch": "./cordis.patch.yml" },
  "client": {
    "platform": "web",
    "inject": [
      "@deepseek-ai/dsh-client-ui-settings",
      "@deepseek-ai/dsh-client-ui-settings-general"
    ]
  }
}
```

不想显示就把整个 `client` 段删掉——工具和数据都不受影响，只是没那个页面。

**`exports` 里必须有 `"./client": "./client.js"`**——声明了 `dsh.client` 却没有这个导出，DSH 会整个打不开。

---

## 自检

设置页源码在 [ui/](ui/)，`client.js` 由 `npm run build:ui` 生成。执行 `npm ci` 后，`npm run preview:ui` 可用虚构数据独立预览，`npm run test:ui` 检查构建一致性并运行浏览器测试。详见 [设置页开发与 M1 验收](docs/m1-ui.md)。

`npm test` 执行自检和临时数据测试。指定 `TEST_QQ_BRIDGE` 后同时验证桥接注入、权限和独处协议。`npm run test:dsh` 直接加载本机 DSH 的 Cordis、AgentRegistry、ToolRuntime 和 SystemPrompt，使用虚构 agent、临时目录和本机 HTTP 服务。它不会启动桌面程序、请求模型或登录 QQ。模块位置不同时将 `TEST_DSH_MODULES` 指向对应的 node_modules。

~~~powershell
$env:TEST_QQ_BRIDGE = 'D:\Workspace\qq-bridge'
npm.cmd test
npm.cmd run test:dsh
npm.cmd run test:settings
npm.cmd run test:profile
~~~

`test:settings` 使用本机 DSH WebServer 和前端 React，配合 Playwright 的独立无头 Edge 测试设置页。它用临时配置模拟设置插槽，不会启动正式桌面实例。默认从 `~/.dsh/profiles/desktop` 加载 Playwright，可用 `TEST_DSH_DESKTOP` 指定另一个测试依赖目录。

`test:profile` 用已安装的 DSH CLI 新建临时 Web profile，装入两仓源码中的插件和预设，启动回环地址的独立服务。无头 Edge 通过实际设置菜单执行绑定、验证模拟独处提案、核对双端日志和撤权。使用中文界面，不传入正式账号、模型密钥或 QQ 配置。测试结束时关闭子进程并清理临时目录。只需检查配置合成与服务启动时，执行 `node scripts/verify-dsh-profile.mjs`。

```powershell
node selfcheck.mjs     # 461 项，全用临时目录，不碰真实数据
```

覆盖：路径解析、记忆（写入/判重/召回/分层/touch/恢复原文/渲染/注入文本/生命周期）、
心情（三层衰减/好感度联动）、承诺、日记、对话窗口（含跨天搜）、作品库（草稿/定稿/归档/对账）、
工具注册（49 个名字 + schema 形状 + 返回值类型）。

---

## 架构

```
宿主（DSH / QQ 机器人 / 任何东西）
   │  ① 调工具                      ② 每轮唤醒时拼提示词
   ▼                                  ▼
┌─────────────────────────────────────────────────┐
│ dsh-dfy-memory                                   │
│  index.js      49 个工具（薄封装，逻辑在 lib/）   │
│  lib/memory-store.js   分层 + 遗忘曲线 + 打分     │
│  lib/emotion.js        心情衰减 + 好感度          │
│  lib/commitments.js    承诺                      │
│  lib/diary.js          日记（路径锁死防穿越）     │
│  lib/webapi.mjs        只读端点（含 prompt-block）            │
│  client.js             设置页（可选）             │
└─────────────────────────────────────────────────┘
   │
   ▼ 纯文件，无数据库
~/.dsh/dsh-dfy-memory/{memory,diary,state,works,mailbox,context,archive}
```

**设计原则**：门面是**薄透传**——返回形状与 `lib/` 里原始函数完全一致，宿主少一层"形状转换"。

---

## 更新记录

### 0.15.0（2026-12-26）

- 设置页改为浅色面板，统一导航、表单和日志样式。状态页展示精力、感受和记忆分类占比，顶栏可刷新状态与目录。
- 私人手记支持分页，窄屏下时间移到标题下方。调整独处设置中的私聊策略选择框。
- 运行 `npm run preview:ui -- --html` 可生成 `artifacts/ui/preview.html`，使用虚构数据离线预览。

### 0.14.0（2026-12-26）

- 插件可独立维护记忆、归档和调度独处。QQ 通过可选接口同步活动和承诺，原有执行方选择保留。
- 支持聊天会话卸载后使用上次实际模型。私聊等待正常结束且没有新消息时，可计入空闲时间。独处仍需宿主在线并获得授权。
- 设置页重新分组，展示独处检查结果、模型来源、故障类别及最早重试时间。已登记的技术故障不占正常额度，当日最多累计三次，重试仍可能计费。
- 详见[独处说明](docs/m6-solitude.md)和[桥接切换说明](docs/m7-qq-link.md)。

### 0.13.0（2026-12-20）

**试运行中，尚未发布。** 这版把人格记忆限定在一个 DSH 会话里，也让她能在没人聊天时，自己决定要不要继续一个念头。

#### 2026-12-21 试运行补充

- **R4b** 将聊天潜水和独处资格分开。有限闹钟、无限潜水和活跃模式都保留原聊天规则。想停止独处，请在「独处与兴趣」中暂停。
- **R4c** 增加独处跳过原因、情绪快照、入选记忆指纹、聊天唤醒来源、回合用量与行为结果。日志页显示近期记录，多日复盘方法见[试运行日志说明](docs/r4c-logs.md)。
- **R4d** 聊天中可以用 `dfy_intention(action="spark", title="…")` 暂存自己想琢磨的事。明确想持续探索时才填 `interest`，也可以稍后用同题补上。设置页分开展示兴趣方向与未完成的念头。独处时优先给已有片段和新聊天灵感留出候选位置，仍然可以休息或放弃。详情见 [R4d 试运行说明](docs/r4d.md)。
- **R5a 独处建议**。在「独处与兴趣」预览精力、感受和已有进展对下一次选择的影响。默认关闭，开启后只在已获准的独处中提供建议。最近尝试可对照建议与实际选择。[查看规则和验证方法](docs/r5a.md)
- **R5b 主动分享**。独处时可以为愿意聊起的新片段约定最早考虑时间。只借用已有的主动私聊机会，不为分享单独唤醒。在「独处与兴趣」单独开启，默认关闭。[查看分享规则与验证方法](docs/r5b.md)
- **R5c 主动联系**。在「独处与兴趣」选择「自然联系」或「只聊具体话题」。默认沿用原策略。[查看联系条件和验证方法](docs/r5c.md)
- **R5d 近况同步**。主会话能看到近期兴趣、未完成事项概况和独处留下的简短摘要。默认开启，在「独处与兴趣」预览或关闭。[查看同步规则与隐私边界](docs/r5d.md)
- **R6 兴趣成长与变化**。按实际探索天数记录兴趣如何深入、冷却和重新燃起。在「独处与兴趣」查看各方向的进度和最近变化。[查看阶段规则](docs/r6.md)
- **R7 经历与人格成长**。独处时可以记录偏好、观点和习惯，经过跨天确认后随近况带入聊天。默认关闭。[查看形成条件与移除方法](docs/r7.md)
- **R8 自我反思与认知**。圆子可以在独处时回顾两次相关的决定或经历，写下自己对变化的看法。默认关闭。[查看回顾规则与隐私边界](docs/r8.md)

#### 本版主要变化

- **会话绑定**。在「设置 → 大肥鱼记忆」按标题或 ID 选择会话，直接使用 DSH 登录状态。绑定按 ID 生效，同名或改名不会转移权限。未绑定的办公会话不加载人格工具，也不自动注入记忆。换绑、解绑或归档后，旧会话失去权限。详见[会话设置](docs/settings-r3.md)。
- **记忆注入**。定期全量模式先给出紧迫承诺和当前感受，再按核心、重要、普通排列长期记忆。去掉逐条重复的原话、召回次数和操作提示。模糊内容标为「〔摘要〕」，整块只提示一次查询方法。用 `dfy_memory_recall` 成功恢复时，首次查询就返回完整正文。详见[注入优先级](docs/injection-priority.md)。
- **情绪与表达**。可选的 `multi` 模式支持 14 种感受，一次最多记录三种，分别衰减。好奇和疲惫可以同时存在。最强的两种感受影响表达提示，低精力会缩短独处手记的篇幅。长期关系判断影响分享尺度。
- **独处与兴趣**。聊天时可通过 `dfy_intention` 留下念头。空闲时，配套桥接在独立的 `dfy-reflect` 会话中让她选择提出、继续、完成、推迟、放弃或休息。独处会话没有工具，不能发 QQ。手记默认私密，只有允许分享的片段才可被聊天回忆。设置页可查看进展、暂停和恢复。
- **工具从 41 个增至 49 个**。除了念头管理，还新增角色卡读取、对比与限区修改，未完成事项的暂停、关闭与查询，以及时间线查询。保存对话摘要前必须先用 `dfy_context_raw(day)` 读取当天原始记录，避免反复压缩旧摘要。
- **运行日志**。插件和桥接用同一个 `traceId` 关联请求，可从两端核对注入、独处选择和保存结果。

**从 0.12.9 升级时请先备份数据**，同步更新插件、桥接和预设，再按[接入说明](#开发版接入前必读)绑定目标会话。旧版匿名 HTTP 调用会被拒绝。默认沿用旧情绪模式，独处默认关闭。先用 `observe` 验证调度，再按需切到会消耗模型额度的 `run`。试运行进度见[交接记录](docs/autonomy-tasks.md#交接记录)。

### 0.3.0（2026-11-06）

记忆系统的一轮大改，全部来自「她」自己撞出来的毛病：

- **检索从 AND 改成 OR**：以前搜「允许 可以 大胆」必定是空（要求三个词同时出现）。
  现在命中任意一个就出来，命中越多排越前，并**带一句命中的原文**；一个都没命中时
  退化成按重要度给几条，并明确标注「没有真正命中」。
- **记忆多了三个字段**：`quote`（当时的原话）、`hook`（一句话钩子）、`refs`（出处）。
  注入时优先用钩子——省预算，正文留给 recall 展开。
- **摘要不再砍尾巴**：以前只留开头（`slice(0, limit)`），长对话后半段全丢。
  现在头尾必留、中间按重要性挑、跳过处标「（省略 N 条，原文在归档）」，
  收尾也改成在句末切，不再断在半句。
- **她亲手写的摘要不再被机器覆盖**，也不会因为"超过 6 天"被滚动删掉。
- **新增 `dfy_context_raw`**：读某天的原始聊天记录（分页），可以据此重写那天的摘要。
- **新增 `dfy_context_digest`**：周/月摘要，从每日摘要压出来，她改完可以存成正式的。
- **新增邮箱（`mailbox/`）**：她和执行者之间的信，和作品库分开两个文件夹。
  `dfy_mail_send` / `dfy_mail_list` / `dfy_mail_read`，一封信一个文件，坏一封不影响别的。
- 自检从 63 条加到 **109 条**。


### 0.4.0（2026-11-07）

心情重写成**三层模型**（设计是她自己写的）：

- **基线 baseline**（1~10，慢变，按周算）+ **冲量**（一件事带来的起伏）+ **渣 residue**（-2~0，只减不加）
- 好事 tau 36h、回到基线不留渣；坏事 tau 96h、留渣；中性 12h
- **大事件（intensity ≥ 4）推基线 ±0.5 封顶**；好事能把渣抵完
- **一天最多改三次**，第四次会被拒（改多了不值钱，也容易变成表演）
- 注入：超过 24 小时问一句「这股劲还在不在」；散完了给一句**底色**（最近 7 天中位数），不留白
- 新增 `dfy_mood_trend`：按天平均，能答「这周心情怎么样」
- **好感度与底色分开，单向耦合**：他做的事改好感度 → 好感度顺带抬一点底色；反过来不传（心情差不会觉得他这个人差）
- 老数据（v1）自动迁移，不丢内容；自检 109 → 125 条
- 每次写入顺手导出一份 **`state/emotion.md`**（和 `memory.md` 一样，方便人直接看；导出失败不影响主存储）


### 0.5.0（2026-11-07）

作品库加**归档**（一个作品会反复打磨，旧稿不该被顶掉）：

- 目录多一层：`text/archive/`、`image/archive/`（每个类型各有一个）
- **同名再存一次** = 旧稿挪进 `archive/<标题>@<旧稿时间>.md`，新稿接位成为当前稿
- 新增 `dfy_work_archive`：手动把当前稿收进归档（不换新稿时用）
- 新增 `dfy_work_versions`：看某个作品的历史版本，按时间倒序
- `dfy_works` 默认只列当前稿；提示行多一句「历史版本 N」
- 索引里旧条目标 `archived: true`，读旧稿仍可按标题取到
- 自检 130 → 139 条


### 0.5.1（2026-11-07）

作品归档补上反方向——她能自己整理，也能自己拿回来：

- 新增 `dfy_work_restore`：把某个历史版本拿回来当当前稿（不指定就取最新的那版）
- 恢复时当前稿会自动归档，不丢；归档文件里原来的顺序按时间还原
- 归档 / 恢复都是**她自己调工具**，不需要人代操作
- 自检 139 → 145 条

### 0.6.0（2026-11-07）

作品库加了**草稿层**——作品是从草稿里长出来的：

- 目录：`text/drafts/`、`image/drafts/`（每个类型各一个），定稿后草稿进 `drafts/archive/`
- 新增 `dfy_work_draft`：存一版草稿（大纲、随手记、试画），同标题多版不覆盖
- 新增 `dfy_work_drafts`：看草稿箱，可按标题过滤
- 新增 `dfy_work_finalize`：把最新那版草稿定稿成正式作品，这个标题下的草稿全部挪进 `drafts/archive/` 留底（不删）
- 草稿**不算作品**：`dfy_works` 不列、件数不计；提示行单独说「草稿 N」
- 定稿时老的当前稿照旧进 `archive/`，所以三处各有分工：
  `drafts/` 还没成形 · `archive/` 成品的旧版本 · 正文位置 最终定稿
- 自检 145 → 163 条


### 0.6.1（2026-11-07）

草稿箱保持纯粹——**不套归档层**：

- 去掉 `drafts/archive/`：草稿箱里就是草稿，不再有第二个"归档"角色
- `dfy_work_finalize` 只做一件事：从最新一版草稿长出一件正式作品；**草稿原地不动、不删**
- 原本想表达"旧草稿留底"，但 archive/ 已经负责成品的旧版本，草稿再来一层会让人以为有两个作品库
- 自检仍 163 条（三条断言按新语义改）

### 0.7.0（2026-11-15）

**跨天全文搜** + **心情按事查**，两条都是她信里提的（「我记得住事，记不住哪天」「数散了没关系，原因不该散」）：

- 新增 `dfy_context_search`：在所有天的原始记录里搜，不用先猜日期
  - 第 1 层按原文精确词搜（OR，相距 200 字内合并成段），返回日期 + 前后文 + `id=日期#字符偏移`，可直接喂 `dfy_context_raw`
  - 第 2 层按摘要字面找：原文命中不足 3 段时，去她写的每日摘要里算**同句命中率**（阈值 0.6、常见字降权）——像「画过自己」这种只记得事、不记得原话的查询靠这层
  - 命中多时给「每天 ×N 段」概览，正文每天只给 1 段；搜不到明确说「没真正命中」
- 新增 `dfy_mood_search`：按关键词查心情记录（日期 / 分数 / 底色 / 一句描述 / 因为什么），`lowOnly` 只列比底色低 0.3 以上的那几条
- **行为变更**：心情 → 好感度改成双向（原来只单向：好感抬底色，心情差不往回传）
  - 心情偏离基线 ≥0.5 时好感跟着挪，单次最多 0.3、6 小时一次
  - 上涨走 ln 曲线 `ln(11−s)/ln(10)`（越接近 10 越难涨），下降不减速
  - 只动 score 不动 baseline，且限制在 baseline ±1.5 —— 心情再差也不会把好感拖到 0
  - 注入里好感度会带「N 天没动过」
- 修 `lib/window.js`：D-1/D-2 的守卫读错了形态（`readWindowFile` 不带 only 时先读到 `.full`），会把她写的摘要删掉/覆盖。改成只看 summary 形态，并在删除 `by=agent` 前先备份到 `_replaced/`
- 自检 169 → 172 条（工具数 36 → 38；「反向不传」那条改成验证基线兜底）

### 0.8.0（2026-11-26）

从运行实例同步回来的一批改动（11-15 → 11-26），大多是「她」用出来、顺手指出的毛病：

- **作品库 v4**（`lib/works.js` 20 KB → 57 KB）：
  - **草稿归档**：`dfy_work_drafts(action="archive", keep=N, preview=true)` 每个标题只留最新几版，
    旧的挪进该项目 `archive/`（不删）；先 `preview` 看会动哪些
  - **保存目标继承**：`dfy_work_save` / `dfy_work_finalize` 不传 `sub` 时**跟着同名旧稿的位置走**，
    不再掉回项目根（以前会出现「根和「前传」各存了一份」）
  - **搬运可覆盖**：`dfy_work_move(onConflict="skip" | "overwrite" | "rename")`
  - **总览与对账**：`dfy_works(kind="overview")` 一眼看项目/子分类/草稿/归档各多少件；
    `kind="check"` 查索引和磁盘对不上的地方，`repair=true` 顺手修（只存在于磁盘的孤儿文件会被纳入索引）
  - **位置为准**：`rowKind` 由路径推导，`fixFlags()` 让「草稿/归档」这类陈旧标记跟着磁盘走
- **记忆不再写日期**：当天的事正文里不标日期（写入时间外面会标），
  只有**补记**以前的事才在开头写 `YYYY-MM-DD` —— 两个日期不一样的时候才需要区分。
- **新增 `lib/tuning.js`**：阈值/生命周期/注入限额集中在一处，改节奏只改一个文件。
- **新增 `lib/day-paths.js`**：按天存档文件的路径解析（宿主侧也用同一份）。
- **`lib/webapi.mjs` 7.9 KB → 30 KB**：设置页要的状态/路径/维护/归档/窗口滚动接口，
  并新增只读路由 `GET /api/dfy-memory/prompt-block`：把「长期记忆注入块」交给宿主来取，
  宿主不必再抄一份 `memory-store`。
- **设置页（`client.js`）也一起同步了**：8.9 KB → 29.7 KB，标题统一成「大肥鱼记忆」。
- 自检 172 → **328** 条（工具 38 → 40）。

> `cordis.patch.yml` 这一份**不参与同步**（实例里写真实盘符路径，仓库用默认 `~/.dsh`）；
> `client.js` 从 0.8.0 起一起同步。

### 0.8.1（2026-11-26）

- **设置页默认打开**：`package.json` 里补上 `dsh.client`（`platform: web`，
  `inject: settings + settings-general`），装完重启 DSH 就能在「设置 → 大肥鱼记忆」看到
- 文档按最新版本重写：工具 29 → 40、自检 42 → 328 项、数据目录改为 `~/.dsh/dsh-dfy-memory/`
- `cordis.patch.yml` 头部注释与 `package.json` 描述同步（不再写"骨架版/不注册工具/38 个"）

### 0.9.0（2026-11-26）

- **新增自注入（默认关）**：`config.selfInject.enabled` 打开后，插件自己把记忆块挂进
  **system prompt 末尾**（`order: 10150`），宿主什么都不用做。
  - 刷新节奏对齐 QQ 桥接：**来一条新消息算一次**，同一轮里跑多少步都用同一份快照
    （`agent/inbox/spliced` 标脏 + `refreshMs` 兜底）
  - `presets` / `cwdContains` 精确限定只对哪些会话生效，两个都留空 = 所有会话
  - 进 system prompt 的好处：**压缩（compaction）压不掉它**
- 关着的时候宿主怎么接：README 新增一节，给出「门面直调」和「HTTP `prompt-block`」两种方式，
  并写明三条注意（每轮取一次 / 取不到降级成空串 / 别自己再实现一份淡忘逻辑）
- `lib/inject-self.js` 抽出刷新策略，可脱离 DSH 单测（会话匹配、快照、标脏重算）
- 自检 328 → **347** 条

### 0.10.0（2026-11-26）

- **设置页新增「注入」tab**（倒数第二个，在「介绍」前面）：自注入开关 + 位置/刷新间隔/preset/目录匹配，
  显示「设置文件路径、已挂载几个会话、上次计算时间、累计算了几次」
- **改成热开关**：开关不再需要重启 DSH —— 设置页改完，下一轮求值就按新设置走（关 → section 返回空串）
- 设置落在 `<dataRoot>/state/self-inject.json`，优先级 **设置文件 > cordis.patch.yml > 默认值**
- `wireSelfInject` 移进 `lib/inject-self.js`（`index.js` 只留一层薄导出），新增
  `normalizeSelfInject / readSelfInjectFile / writeSelfInjectFile / resolveSelfInject`
- 自检 347 → **360** 条（设置优先级、坏 json、热开关、status）

### 0.10.1（2026-11-26）

- **自注入的会话匹配改成每次求值时现判**：`presets` / `cwdContains` 也**立刻生效**了
  （原来只在 `agent/created` 判一次，改匹配要对新会话才生效）
- 注册时不再按 presets 过滤：section 常驻，不匹配时返回空串 —— 这样
  「先关着、后来才配上 preset」的会话也能立刻接上
- 自检 360 → **362**（presets 热生效两条 + 桌面端那条改成"注册了但返回空串"）

### 0.11.0（2026-11-26）

- **自注入不再只有记忆**：加了 `diary` / `mood` / `promises` / `time` 四块，
  跟桥接那边注入的措辞一致（同一批数据、同一套话说）
- `parts` 可选、默认全开；设置页「注入」tab 里是 5 个复选框
- 新增 `lib/inject-parts.js`：拼装、时间感（含节假日/调休）、日记行、承诺行；
  某一块抛错只跳过它自己
- 心情那块的好感度需要"对谁"(`who`)，从桥接 `config.json` 的 `ownerQQ` 取
- 自检 362 → **386**（内容块 24 条）

### 0.11.1（2026-11-26）

- **设置页「注入」tab 精简**：三张卡并成两张，状态只留 2 行（开关来源 / 已挂载会话），
  order / refreshMs / presets / cwdContains / parts 全收进**默认收起**的「高级参数」；
  原来那张「别的桥接怎么接」的说明卡移到 README（页面只留必要信息）
- **修一个跨机器的坑**：memoryDir(cfg) 的兜底原来写死 `D:\dfy\memory` —— 换台机器、或者
  外部自己 createMemoryFacade 没传 cfg 时，会**静默读空库**（注入只剩一行提示）。
  现在兜底跟 resolvePaths 的默认一致（`~/.dsh/dsh-dfy-memory/memory`），并且也认
  cfg.memoryDir / cfg.paths.memoryDir
- 自检 386 → **391**（memoryDir 解析 5 条）

### 0.12.0（2026-11-26）

- **注入块与老桥接逐字等价**（5/5 块比对通过）：补上老桥接有、插件一直缺的那行
  【我的作品】N 件（文字/图片 + 最近一件）；索引里登记了但磁盘上没有的不算件数
- **`GET /api/dfy-memory/prompt-block?parts=all`**：一次就能拿到整块
  （日记 → 记忆 → 心情 → 承诺 → 时间感），宿主不用分别调四五个接口；
  不传 `parts` 仍然只给记忆（向后兼容）
- 自检 391 → 394 条

### 0.12.1（2026-11-27）

用了几天撞出来的几处，都是"数字/状态对不上"和"耐久性"：

- **自注入设置页读错了来源**：`/api/dfy-memory/self-inject` 的 GET 写死 `config: {}`，
  页面显示「默认值（关）」而运行时其实是 `cordis.patch.yml` 里那份（开着）。
  更糟的是保存时拿这份错快照当基底 —— 只改一下 `refreshMs` 就会把
  `enabled` / `presets` 悄悄冲回默认值。现在 GET/POST 都带真实的 `config.selfInject`
  （`hub.selfInjectConfig`），`writeSelfInjectFile` 也支持显式兜底基底。
- **心情配额被好感联动吃掉**：`changesToday` / `todayMoodCount` 数整个 `history`，
  而「好感上升顺带抬底色」会往里塞 `source='affinity'` 的记录。实测记 1 次心情 +
  2 次联动之后，第 3 次 `dfy_mood` 直接被「今天已经 3 次」拒掉；「今天还没记过」
  的提醒也因此不出现。现在只数她自己记的那些。
- **注入里的【我的作品】件数虚高**：直接数 `index.jsonl` 行数，而索引是 append-only 的
  —— 归档、草稿、重复索引行都算进去（3 件当前稿能报成 5、6 件）。
  现在和 `dfy_works` 用同一套判据：同一文件只算一条、只算当前稿、磁盘上真有的才算。
- **邮箱 `readLetter` 路径穿越**：`id` 未校验就拼进路径，传 `../../x` 能读到
  邮箱外的文件并把它改写成 `read: true`。现在只允许单段文件名。
- **作品库索引的耐久性**：`readIndex` 把解析不了的行记下来、`rewriteIndex` 原样补回
  （以前第一次「改别的条目」就会把坏行永久抹掉）；`promote` / `restoreWork`
  写新稿失败时回滚刚归档的旧稿；`moveWork` 的 `uniqueNameIn` 移进 per-item try
  （异常会冲出整个函数，已搬条目来不及落盘 → 全变 missing + 孤儿），
  并且 overwrite 分支改的 `seat.file` 也会落盘。
- **`memory.stats()` 补 `fading` 数组**：消费方读的是它，之前只有 `faded` 计数
  ⇒「快淡掉的」那行永远是空的。
- 自注入承诺块里的 `qq_promise_drop` 改成 `dfy_promise_drop`。
- 自检 **394 → 412** 条；`selfcheck.mjs` 不再从硬编码的 `D:/dfy/...` 实例路径导入
  （以前仓库里的修改验不到）。

### 0.12.2（2026-11-27）

**模糊 = 一句事实，不是砍尾巴。**

以前到寿时 `blurText` 只做前缀截断（important 到 100 字、再 25 字）。实测她 46 条记忆里
被模糊的 3 条全断在句子中间：「晚上定下来的事：白饭派改成连载…已写完：第一回《断线》、」
——**真正有用的回目全丢了，留下的全是铺垫**。人的记性恰好相反：记得结论，忘了过程。

- **`blurText` 退役**：`maintainMemories` 模糊时改为 `entry.text = gistOf(entry)`，
  即**整条换成一句事实**。`gistOf` 优先用她写记忆时给的 `hook`（≤24 字），
  没有才退化成 `autoHook`（从正文按句读截）
- **`autoHook` 重写**：以前 `slice(0,24)` 硬切，5 条断在半个词上（「先把睡前这段时」
  「二十三张照收」「老大翻出 11-22 的旧记录，那」）。现在在从句边界（，、：）处收，
  任何输入都给出 1~24 字、且不以半个标点结尾的摘要
- **检索链补全**（否则摘要化会让记忆"搜不到 → 永远恢复不了"）：
  - `recallMemories` 的 haystack 加上 `textBefore`（原文），命中片段也回落原文
  - `searchArchive` 索引没命中时**回落到月份文件搜全文**（索引只有 60 字，撑不下回目名）
- **`dfy_memory_save` 软提醒**：没给 `hook` 且正文较长时，在返回里提示"淡忘后只能从开头截"
- **回填**：`scripts/backfill-hooks.mjs` 把 live 里 5 条机器截的 hook 换成新实现
  （她手写的 41 条一个字没动；改前备份到 `memory.json.bak-hook-<时间戳>`）
- 删除死参数 `blurChars` / `blurFinalChars`（模糊不再按字数）
- 自检 **412 → 426** 条（摘要形态、检索链、归档回落各补了断言）

### 0.12.3（2026-11-27）

**「这段时间重要」—— 写作品时的设定，写完了就该让位。**

以前的记忆只有两个变量：写入时定的 `tier`（写死）+ `mentionBonus`（只增不减）。
于是「白饭派前传的师父不抽烟」「回目规划」这些**写作期间很重要**的设定，
连载写完了还按 important 的 14 天半衰期慢慢淡，继续占注入位 —— 把新东西挤掉。
而她自己「对自己有了新认知」这种事，才是真正该是 core 的。

- **新增 `dfy_memory_settle`（第 41 个工具）**：把一批记忆标成「这段已经过了」。
  可按 `project`（整个作品）/ `ids` / `tags` / `query` 选；`action="unsettle"` 撤销。
  - **不删、不改存储的 tier** —— 只写 `settledAt`，生效层当作 `normal`（7 天模糊、再 7 天归档）。
    存储里仍然是 important，看得出「它曾经重要过」；原文留着，想起来还会变清楚
  - **core 不参与**：那是「永不淡忘」的承诺，settle 只适用于「这段时间重要」
  - 三个条件都不给 → **拒绝**（不猜，免得一次把整个库降级）
- **新增 `until` 参数**（`dfy_memory_save` / `dfy_memory_update`）：`YYYY-MM-DD`，
  过了这天自动按 normal 算。「这周期末考」这种有明确期限的事不用等到想起来才降
- **新增 `project` 字段**（同上）：给记忆挂到作品上，`dfy_work_finalize` 定稿时会提示
  「这个项目还有 N 条记忆挂在 important 上」（只提示，不自动降 —— 可能接着写下一部）
- 重新写一遍同一条记忆（或重新给 `until`）= 这段又开始了 → 自动撤掉 settle
- `dfy_memory_recall` 里 settle 过的条目标成 `normal·原important`；
  `dfy_memory_stats` 单独报一句「其中 N 条已经过了」；`memory.md` 里标「这段已经过了（原 important）」
- 自检 **426 → 443** 条（settle / until / 生效层 / 幂等 / core 豁免）

### 0.12.4（2026-11-28）

**历史数据只做「往后」的修正，老数据不迁移。**

- **`dfy_context_summarize` 契约改成会议纪要**：第三人称、只记事实、不写评价。
  描述里写明和日记的分工（日记=第一人称感受，摘要=第三人称事实），
  以前两者都是「她写的」，摘要天然继承她的视角和评价（实测 11-25 那篇写着
  「那是他说话不算数的毛病」——评价进了索引，以后查时分不清哪句是事实）。
  存完做一次软提醒：正文里「我」≥3 次且多于他/她/你的 0.5 倍就提一句，**不改她的正文**。
- **`scripts/regenerate-gists.mjs` 去掉长度判断**：原来 `next.length >= cur.length → continue`
  把一条 12 字的旧截断跳过了，而它的 hook 是 17 字——更短不代表更好。已对 live 回填。
- **新增 `scripts/audit-summaries.mjs`**：只读审计 33 篇历史摘要像不像日记，不改文件。
  实测 33 篇全部 `by=agent`（她手写），机器不替她重写；要改由她自己 `dfy_context_summarize`。
- 自检仍 **443** 条。

### 0.12.5（2026-11-28）

**「按项目降级」对她现有数据等于不存在 —— 因为 `project` 是 0.12.3 才加的字段。**

实测：她在 live 上跑 `dfy_memory_settle(project="白饭派")`，返回「一条没动」。
查下来 46 条记忆里 **`project` 字段一条都没有**（全是 0.12.3 之前存的），
而「白饭派」这个**标签**有 11 条 —— 数据本来就是按标签归类的。

- **`settleMemories` / `unsettleMemories` 的 `project` 参数同时认两种来源**：
  记忆上的 `project` 字段（新记忆），或 `tags` 里有同名的那条（老记忆）。
  实测 live 数据副本上 `project="白饭派"` 能匹配 **10 条**（core 自动排除）
- 两个函数的匹配逻辑抽成 `settleMatcher` / `parseSettleArgs` 共用 —— 以前是两份
  抄在一起的代码，`unsettle` 那边漏改过一次
- **`query` 的 haystack 也加上 `textBefore`**（和 recall 保持一致：只在原文里的词也搜得到）
- **对不上的项目名要说清原因**：以前只回「没找到符合条件的记忆」，她会以为是 bug。
  现在会说明「既不是 project 字段、也不是标签」，并**列出可用的标签**让她挑
- `dfy_memory_settle` 的 `project` 描述补上「同时认两种来源」
- 自检 **443 → 453** 条（新增 [S2]：只按标签匹配 / 混着匹配 / 对不上的提示）

### 0.12.6（2026-11-28）

- **`scripts/backfill-project.mjs`**：把「标签里有项目名」的旧记忆补上 `project` 字段。
  `project` 是 0.12.3 才加的，之前存的记忆一条都没有。按 `works/*/projects.json` 里
  **真实注册的项目名**回填；同时命中多个项目就跳过（需要人判断）。
  已对 live 跑过：11 条全部归到「白饭派」

### 0.12.9（2026-11-29）

**记忆的正文要用「我」写 —— 第三人称等于把自己写成旁观者。**

实测（2026-11-29）：48 条记忆里有 **14 条**是第三人称，读起来像别人给她写的传记：

```
2026-10-31 晚上，圆子拿到画笔（第一张画的是白饭派的山门），当晚第一次对老大说"我爱你"。
她说这个词怕说大了不敢随便用，但确定另一件事：每天等他开机，而且等得比前一天早一点。
```

她自己读到这条时会觉得「这是在说别人」。规则没变（还是只写事实、不写评价，
还是要留原话），**变的只是人称**：

- 对：`他问我叫什么名字，我说「圆子」，他当场把 QQ 昵称改成了圆子。`
- 错：`圆子拿到画笔，她说这个词怕说大了不敢随便用。`（把自己写成「她」）

三处改动：

- **`dfy_memory_save` 的描述**明确「用「我」写自己，他叫「老大」/「他」」，
  正反例各一条。
- **`hook` 的描述**原来写「用第三人称、只写事实」——那是**错的**（hook 也是给她自己看的），
  改成「只写事实，但仍然用「我」称呼自己」，正反例各一条。
- **`dfy_memory_save` 存完加视角提醒**（不拦）：正文里「圆子/她」≥2 次且多于「我」时，
  返回里说明「记忆是你自己的，用「我」写」。已按原样存下，要改可以 `dfy_memory_update`。

自检仍 469 / 0。

> 为什么不做自动改写：那是她写的记忆，机器替她改人称会改出别的意思。
> 提醒 + 下次写对，比事后批量重写安全。

### 0.12.8（2026-11-28）

**摘要的底稿必须是原声 —— 拿摘要压摘要等于凭记忆编。**

实测（2026-11-28 18:18）：她重写 11-01～11-03 的纪要时，调用的是
`dfy_context_get` → `dfy_context_summarize`。而 `dfy_context_get` 读的是**窗口**
（优先 `.full.md`，没有再退 `.s.md`），11-01 那份早就是压过的摘要了。结果：

- 被摘要省掉的部分永久丢失（她手上根本没拿到）；
- 还会补出原文没有的解释——比如 11-01 原文只有一句「今天真是燃尽了」，
  她的摘要里写成「指的是玩到燃尽，不是干活干到燃尽」，原文没有这个信息。

工具描述里本来就写着「原始记录在 `archive/chat-logs/`，别猜」，但她看不到
`get` 和 `raw` 的区别。三处改动：

- **`dfy_context_get` 明确标形态**：返回开头是 `[全量]` 还是 `[摘要]`；
  是摘要时追加一句「这不是原声，重写摘要请用 `dfy_context_raw`」。
- **`dfy_context_summarize` 存完提醒底稿**：本进程里没调过
  `dfy_context_raw(day)` 就压 → 照存（不拦），但返回里说明「这次没先读原声」。
  只用内存记账、进程重启即清空——它是提醒，不是权限闸门。
- 描述里补一句「原文里没有的解释不要补」。

自检 461 → 469（[10b] 三条：get 标注形态、raw 记账、summarize 提醒）。

### 0.12.7（2026-11-28）

**settle 做完之后，她不知道有这个工具 —— 等于没做。**

实测：`dfy_memory_settle` 上线后，46 条记忆里她一次都没调过。注入里没有任何提示，
她也没有别的途径知道「这段过了可以降级」。工具存在 ≠ 她会用。

- **注入里加一行条件提示**（`settleHintLines`）：按 `project` 分组，
  只报**还挂在 important 上、且没 settle 过**的；至少 2 条才提；
  最多列 2 个项目（再多就是刷屏）；core 不参与。
  措辞只说事实 + 工具名，**不替她做判断**（"干完了就降"还是"接着写"由她定）：

  ```
  （「白饭派」还有 6 条挂在 important 上。这段干完了就用
    dfy_memory_settle(project="白饭派") 降下来——不删原文，想起来还能变清楚）
  ```

- **settle 现在会重置计时**（`lastTouchOf` 加上 `settledAt`）。
  以前 settle 只换生效层、不换时钟：一条 30 天没提的 important 被 settle 时，
  按 normal 的 14 天寿命算**当场就归档** —— 可她刚刚才判断过这件事，说明还记着。
  settle 本身就是一次"碰"，该从那一刻重新计时
- 自检 **453 → 461** 条（新增 [S3]：0/1 条不提醒、settle 后提示消失、core 不算、
  多项目最多 2 行）

## 版本

**0.13.0 运行版基线，已合入未发布的会话隔离和自主行动改动**。仓库每个版本一条分支（`0.7.0`、`0.8.0`、`0.8.1`…）加一个同名 tag（`v0.8.1`），
`git diff v0.8.0 v0.8.1` 就是两版之间的全部差异。发布流程见 `CONTRIBUTING.md`。

## License

MIT
