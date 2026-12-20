# 编码任务清单与交接记录

**首轮源码、离线回归及 0.13.0-r1 正式部署已完成。** 总目标见 [开发计划](./autonomy-plan.md)，字段和规则见 [接口约定](./autonomy-contracts.md)。M 是记忆仓库，B 是桥接仓库。以下保留原验收清单，未勾选项可能已有部分实现，具体差异和接续点见文末。

## 每次接手先执行

~~~powershell
$memoryRoot = 'D:\Workspace\dsh-dfy-memory'
$bridgeRoot = 'D:\Workspace\qq-bridge'
# 以下是本机对照路径。自动化测试另建临时目录，不向这些路径写入。
$installedMemoryPlugin = 'D:\dfy\plugins\dsh-dfy-memory'
$runningBridge = 'D:\dfy\qq-bridge'
$liveMemoryData = 'D:\dfy\dsh-dfy-memory'
git -C $memoryRoot status --short --branch
git -C $bridgeRoot status --short --branch
git -C $memoryRoot log -1 --oneline
git -C $bridgeRoot log -1 --oneline
node --version
~~~

1. 查看文末交接表和第一项未打勾的任务。确认代码实际状态，若用户已完成部分工作，先验证再接续。不要切回旧提交或覆盖现有改动。B 在另一个目录，需要写入时按当前环境的工作区权限处理。
2. 每项先在临时目录建立能失败的用例，记录为什么失败，再写最小实现，跑定向测试和所属里程碑回归。时间、ID、DSH 返回、网络与 QQ 发送均可替换。每次测试结束清理自己创建的临时目录。禁用测试进程继承的 DFY 路径覆盖，显式指定假的配置、状态及数据根目录。
3. 在任务后写实际测试结果与遗留项。完整通过才把 [ ] 改为 [x]。真实环境未验证的内容标「待联调」，不把 mock 当真实成功。当前任务是制定计划，未来编码阶段不默认执行部署、推送、重置会话或迁移真实数据。
4. 工具通过 M 的 `lib/toolkit.mjs` 注册；保持完整 JSON Schema 和对象返回。B 读 `RULES.md`、`bridge-plugins/_host/README.md`，保持原有守卫、角色卡边界和旧测试。不要为凑通过数删除原断言。

## 0 · 绑定 DSH 会话，保护办公环境

### [ ] T00　核实部署差异，建立基线

目录已按 [本机目录对照](./autonomy-plan.md) 核实。先比对差异再编码，不直接从任一仓库整包覆盖实例，也不把运行时配置、备份和数据复制进仓库。以下差异已通过静态检查确认，后续逐项在隔离环境验证。

| 相关任务 | 运行副本已有行为 | 开发时检查 |
|---|---|---|
| T00a–d、T12 | 安装的插件 0.13.0 包含 readOnlyTools、角色卡、未完事项、时间线、压缩检测。桥接配置使用 legacy 会话 | 保护已有会话，核验插件新工具、值班窗口和额外的日志扫描入口，不能只测仓库的 41 个工具 |
| T00d、T11 | `src/bridge.js` 和 `bridge-plugins/memory-injection/plugin.mjs` 均有差异。实例支持 `prompt-block?plan=1`，有 small、full、plan 和降级缓存 | 新旧响应都测，所有文本和缓存都按 ID 与绑定代次隔离。解绑后不得降级复用旧内容 |
| T12 | QQ 预设守卫实现有差异 | 复核实例的记忆来源开关和精确权限，不能从仓库守卫推断实例工具可见性 |
| T16 | 实例 commitments 有投递后 markSent，awakening 有已提醒过滤 | 先核对宿主回调和账本，再复测同文改期、失败与重试。仓库复现结果不直接视作实例故障 |

- 查 M 的 `package.json`、`index.js`、`cordis.patch.yml` 和 `CONTRIBUTING.md`，B 的 `plugins/qq-agent-presets/package.json`、`qq-tool-restrict.mjs`、`dsh/agent-presets/qq-chat-v2/agent.cordis.yml`、`src/bridge.js`。区分仓库文件、生成 patch、实际加载副本。若能只读核实安装路径，记录版本、链接目标和是否匹配，不能确认则列为待联调。不要读取聊天和记忆正文。
- 跑文末基线命令。前次调研 M 自检 469 项通过，B 单跑 memory-injection、emotion、commitments、awakening 共 101 项通过。全量桥接回归在编码时另跑。
- 建 M 的 `test/autonomy-fixture.mjs`，注入固定时钟、顺序 ID、临时根目录和模拟 HTTP 请求。用真实 `registerTools` 和 `handleApi`，避免只测假实现。先断言真实目录未被访问。
- **退出条件**：基线差异可复查，临时夹具可用。明确「当前预设是否允许调用 dfy 工具」与「是否已经验证」两个不同字段。

### [ ] T00a–T00d　逐项执行 [会话隔离清单](./session-binding.md)

先做可信会话身份和绑定设置，再做工具、注入、日志采集、桥接投递。逐项在专页勾选。本机 desktop 的插件链接指向 0.13.0，M 工作区是 0.12.9。先记录差异，不要把仓库副本直接覆盖到已安装目录。真实会话隔离未验证时只继续离线开发。

## A · 先让本地行动成立

### [ ] T01　存储和读写边界

- 新增 M `lib/autonomy-store.js` 与 `test/autonomy-store.test.mjs`。按约定 A1 实现 `emptyState`、`validateState`、`readState`、`mutateState`。写入集中在 mutateState，路径来自 `paths.stateDir`，目录不存在只在首次写时建立。
- 在 `index.js/createMemoryFacade` 加 `autonomy` 门面。只读初始化不创建文件，未知版本、损坏 JSON、角色不符不能按空状态覆盖。模拟 rename 失败、并发提交与 stale revision。
- **退出条件**：空目录可读、一次写入后重建门面可读、旧版本冲突不会丢数据，失败时原文件字节一致。

### [ ] T02　兴趣、念头和实际成果

- 新增 M `lib/autonomy.js` 与 `test/autonomy.test.mjs`。先实现不读文件的 `validateDecision`、`selectCandidates`、`applyDecision`。按 A2 和 B 中六个 JSON 样例逐项实现。JS 调用只传入 now 和受控 ID，不依赖系统当前时间。
- 同一个操作只产生一个新状态，成功后由 T01 一次替换。验证来源、上限、关联 ID、正文非空、不可操作终态、不得覆盖旧稿。模型无权将 private 历史改成 recallable。
- **退出条件**：冷启动提出念头、生成片段、重启后继续、结束、延期到时、休息、放弃均有测试。单独提议时 entries.length 为 0。

### [ ] T03　领取、限额、幂等与 HTTP

- 在 M 实现 `eligibility`、`claim`、`commit`、`abort`、`setPaused`。按 A3/A4 写预算和租约，新增 `lib/autonomy-api.mjs` 从 `lib/webapi.mjs/handleApi` 分派。补 `test/autonomy-api.test.mjs`。
- M 从插件配置读取 personaId 与预算，B 使用同一 personaId 并绑定当前角色名。缺绑定/凭据只显示不可运行，页面其他部分和旧接口正常。`status`、`entry`、`pause` 分别按读、私密读和写校验。状态页不提供随意写入入口。
- **退出条件**：未授权请求、非本机、坏 JSON、超长请求、重复 claim、并发 claim、重复 commit、错误身份、途中暂停、超时迟到、跨午夜、时钟回拨和重启全部覆盖。一次决定只写一份正文，未产生动作的检查不扣次数。

### [ ] T04　离线端到端样例与第一个演示

- 新增 M `scripts/demo-autonomy.mjs`，完全使用临时根目录和可控时间，经真实接口模拟以下情景。输出仅用虚构样本，脚本退出前断言预期结果。
- 第一天 09:00 提议夜班车站；13:00 写第一段；17:00 达到当日上限。第二天 09:00 重启后补完片段，重放相同提交；13:00 休息。另一个独立夹具验证取消、搁置和放弃。所有请求只走本机内存适配器。
- **退出条件**：结果恰为 1 个已完成念头、2 段不同正文、4 次已领取机会、0 次真实模型请求和 QQ 发送。保存可重复运行的命令与样例输出。到这里可独立交付里程碑 A。

## B · 让模型在没有消息时做选择

### [ ] T05　隔离的独处预设

- B 新增 `dsh/agent-presets/dfy-reflect/agent.cordis.yml`。只保留必要人格提示、模型上下文和禁用工具守卫。新增 `plugins/qq-agent-presets/reflect-tool-restrict.mjs`，执行期拒绝全部工具；避免挂载 QQ MCP、文件、命令、联网、调度和问用户工具。M 的 `lib/inject-self.js` 要显式排除该 preset，防止空过滤条件注入整块私聊记忆。
- B 在 `scripts/build-agent-preset-patches.mjs` 分开维护聊天预设和全部打包预设，增加新守卫的相对路径映射。更新 bundle 的 `package.json`、`scripts/setup-dsh.mjs` 和 `scripts/test-agent-preset-patches.mjs`。仅构建生成物，不运行真实安装脚本。保持旧聊天守卫断言，对新预设单独断言拒绝能力。
- **退出条件**：生成 patch 可复现；工具执行测试含 QQ 发送、QQ 已读、dfy_*、命令、MCP、未知工具，全部拒绝。缺预设时关闭独处，不回落到默认或聊天预设。真实 DSH 运行前须核实预设确实被加载并具备隔离效果。

### [ ] T06　独处请求与回合结果

- B 新增 `src/core/autonomy-runner.mjs` 和 `src/core/autonomy-runner.test.mjs`。构造函数注入 DSH 客户端、角色摘要、事件订阅、时钟和清理函数。参考 B 的 `ensureSlangLearnerSession` 和事件分流。工作区与 QQ 会话分离。使用 `roleRawContent` 和现有模式过滤提取人格，排除 QQ 行为协议，禁止调用会改变注入计数的 `roleForWake`。
- 在 `src/bridge.js` 的事件总入口先分流独处 session。先安装等待器再 `api.sessions.prompt`，只解析匹配的新回合最终文本。独处异常、审批、问题、断线、超时只在该通道结束；不走 QQ 转发或错误通知。复用已验证的终止、取消订阅和归档方法，不调用绑定 QQ key 的 `retireSession`。
- **退出条件**：模拟瞬时先到的 turn/end、重复事件、旧快照、断线、拒绝、格式错误、超时、暂停和取消。每条分支等待器、订阅和计时器清零，聊天 session、标记和消息数不变。

### [ ] T07　桥接低优先级调度

- 新增 B `bridge-plugins/autonomy/plugin.mjs`、`test.mjs` 及 `config.plugins.example.json` 示例。通过宿主 `api.provide` 提供 `autonomy.check`、`autonomy.interrupt`，在调用时检查 enabled 和 mode。M 的 `status/claim/commit/abort` 使用受限的本机 HTTP 客户端，基址取运行时 `api.resolveBase()`。
- B `runPluginTicksOnce` 在原有会话循环外每轮至多调用一次 check。读取现有管理员状态，不能为检查而新建 QQ 会话。已有更高优先级候选或未读先退出。长任务单独保存单个进行中 Promise，必须处理 catch/finally。不能让 90 秒模型回合阻塞插件 tick、QQ 消息或其他插件。调用前检查宿主插件 applied/disabled 状态。
- 角色变化、暂停、新消息到达、重启和退出接入 interrupt。提交前复核是否中断。`observe` 只读，`run` 执行 claim → runner → commit/abort；维护同一个 requestId 的重试。不要把后台任务放进普通离线 QQ 队列。
- **退出条件**：零会话也能检查。多个会话只检查一次。慢模型不阻塞第二次 tick。五次并发 tick 最多领取一次。收到新消息正常回复，独处不补发。

### [ ] T08　两仓联测和第一轮真实模型验收

- 新增 B `scripts/test-autonomy-integration.mjs`。通过显式 M 路径载入测试门面，复用 `scripts/audit-bridge-harness.mjs` 的桥接夹具。隔离测试对外部服务的访问，QQ 发送函数设为被调用即失败。单仓 CI 跑固定 HTTP 契约夹具，双仓本地验收必须使用真实 M 路由。
- 覆盖 M 旧版 404、DSH 更换端口、领取后断线、提交响应丢失、手记已保存但清理失败、未知枚举、角色变更、管理员刚好发来消息、无聊天状态冷启动。
- 经明确启用的隔离 DSH 测试 profile，先核实工具守卫，再用虚构角色做 3 次独立回放。分别允许提议、继续、休息，不规定模型每次选择。记录返回是否合法、有没有捏造已完成的行为和实际耗用；不用生产 QQ。不可用时标记「离线通过，真实回合待联调」，继续 C。
- **退出条件**：能从实际保存结果反查一次尝试。观测模式模型调用为零。自动化证明测试期间 QQ 发送、水位更新、聊天唤醒额度变化均为零。

## C · 多种情绪怎样改变表达和选择

### [ ] T09　先兼容旧数据

- 新增 M `test/emotion-compat.test.mjs`，准备 v1、v2、v3、损坏和未来版本样本。改 M `lib/emotion.js` 和 B `bridge-plugins/emotion/lib/emotion-view.js` 的读逻辑，先不启用 v3 写。核对 M 所有保存入口避免丢失字段。修正 B 的 todayMoodCount，优先读取 M 快照，旧版只读回退排除 source=affinity。
- 新增 M `scripts/migrate-emotion.mjs` 默认 dry-run，显式传源、独立备份目录和写入参数才迁移。先备份并校验可读，再写新文件。保留 v2 导出和迁移后回退说明，禁止自动清理原数据。
- **退出条件**：纯读取不写盘，旧样本往返核心字段一致，损坏和未知版本不可被默认值覆盖。仅自动记录的当天，两端统计均为 0。

### [ ] T10　情绪事件和多维表达

- M 新增 `lib/feelings.js` 与 `test/feelings.test.mjs`。按 C2 建数据表、`effectiveFeelings`、`effectiveEnergy`、`expressionHints`。独立衰减、同类取强、冲突共存、解决事件、低精力判断都做成纯函数。
- M 在 `lib/emotion.js`、`index.js` 更新工具、门面、查询、history、Markdown 导出和频率限制。保持旧查询语义，修正省略 who。更改旧联动测试时保留旧模式基线，对新模式增加「工作受挫不扣好感」「提高好感不自动抬心情」断言。明确配置控制旧/新模式，禁止混用。
- **退出条件**：兴奋 0.8 两小时后 0.4；同起点满足两小时后约 0.713；解决兴奋不清除满足。好奇和疲惫能共存。手动记录次数与类型数量无关。跨天、超过上限、沉默数日和时钟回拨均可重放。

### [ ] T11　统一快照并接入两个场景

- M `lib/inject-parts.js`、`lib/inject-self.js`、`lib/webapi.mjs` 共用纯快照和表达渲染。拆出 `nudgeAllowed` 的写入副作用，预览、后台轮询不占四小时提示名额。明确单值 parts，保持旧 memory 响应。
- B `memory-injection/plugin.mjs` 接收可选 snapshot，按运行时地址和会话生命周期作废过期请求。`inject` 保持同步。普通聊天首次/下一轮用有超时的预取，复核 `pluginInjectText` 的 10 秒 memo 与重复 prompt 构建，预览和重试不重复消费提醒。改用 M 手动次数的 B emotion.tick，避免两份情绪文字。
- M claim 使用同一时刻状态给出小步或普通工作量；B 独处提示和 M commit 使用领取时预算。对照精力 0.3 与 0.8，同一 500 字正文前者拒绝、后者可存。普通聊天不受字数上限影响。
- **退出条件**：同样 8 分心情，兴奋与满足产生不同提示。普通模式只出现一份情绪内容。M 暂时不可用时正常聊天可继续。显示过期提示不驱动新行动。

## D · 从经历回到聊天

### [ ] T12　聊天工具和念头来源

- M `index.js/registerTools` 新增 `dfy_intention`，沿用现有注册器，增加全部名字、schema 和对象返回测试。按契约 D 限制可见内容。目的和下一步需具体。相关的工具提示只在具备权限时出现，不能要求每轮建立任务。
- B 核对聊天守卫、`qq-self-key.mjs`、legacy 会话和当前管理员的可信绑定。若运行实例已有允许机制，先保留并验证。需要新增时仅对可信管理员私聊精确放行经审核的工具及操作；不要将 dfy_ 加进通配前缀。身份无法验证保持拒绝，独处和设置页仍能继续。预设只改权威源并重新生成。
- **退出条件**：管理端手动建立、模型聊天提议和独处自发提议均标明来源。伪造身份、任意目录、未知操作被拒，不能靠模型传 owner 或 who 提权。旧会话不强制重置。

### [ ] T13　受限回忆与表达验证

- 在 M 新增 `lib/activity-recall.js` 和测试，按契约 D 只匹配明确相关的可回忆手记。先支持工具主动查询，若 B 可提供真实当前主题，再通过专用本机 POST 获取最短线索。无关话题不插入作品，没有主题不猜。私文不进入普通 prompt-block、日志或默认搜索。
- 对照同一条「车站后来怎么样了」准备仅有意图、已保存私文、可回忆片段和无关片段四种状态。分别断言没有虚构完成、没有私文、出现受限线索、没有无关内容。固定同一人格比较兴奋/满足/挫败/好奇且疲惫，人工检查自然程度，不按标点和固定句式评分。
- **退出条件**：读取前后 memory 的 strength、recallCount、textBefore 与原始手记均不变；没有自动创建承诺或 QQ 消息。

### [ ] T14　让用户看清她在做什么

- M `client.js` 增加「独处与兴趣」「感受」区域。显示进行中的念头、来源、实际手记、休息或失败、各情绪当前强度与衰减、表达提示、精力影响、次数、暂停及恢复。正文按需加载，用纯文本展示。明确提示后台开启会消耗模型用量。
- B 在现有插件状态入口只展示脱敏的最近检查时间、跳过原因、运行模式和最近运行耗时。M 仅展示自己可证实的预算和状态。B 和 M 未联通时显示未知，禁止把 M 下一次预算可用时间说成一定会唤醒。
- **退出条件**：空状态、离线、冷却、暂停、进行中、已保存和错误状态都可区分。连续刷新不影响机会、情绪或提醒次数。窄屏及长中文正文无溢出。

## E · 回归与后续

### [ ] T15　兼容、关停与交付

- 跑下方回归。至少覆盖旧 M＋新 B、新 M＋旧 B、两端新版本但关闭、observe、run。连续模拟 7 天，断言机会不超限、无孤立活动、休息不会补跑、自然跨日续写、角色切换隔离。记录真实模型仍未验证的条目。
- 整理 M README、版本说明、工具数、自检、配置示例；B 更新宿主与插件文档、预设构建说明。按实际发布范围确定版本，不把草案版本号写成已发布。两仓各自运行 git diff --check 和 git status，检查未跟踪新文件，不包含真实状态、凭据和实例路径。
- 回退顺序：先停 B 调度并取消在途机会，再停新情绪写入，保留只读兼容层与手记。必须运行旧读取器时先复制当前数据、验证 v2 导出，再切回旧版。关功能不删个人记录。
- **退出条件**：写明已完成、仅模拟通过、待真实联调、回退验证结果和已知限制。不得把「已编码」写成「已部署」。

### [ ] T16　独立后续版本，不阻塞首版

1. 承诺由 commitments 统一挑选，按 id 与期限版本去重，投递确认后才记账，消除 awakening 重复来源。承诺优先于独处。
2. 邮箱先拆可选工具注册和路径统计，再独立发包。保留 dfy_mail_*、旧文件、已读状态和目录迁移兼容，新旧包只能注册一次。
3. 作品库拆分前为私人手记提供显式「另存为草稿」适配器。复用 `lib/works.js/saveDraft`，用 entryId 去重，失败后可对账。不得自动定稿、覆盖或公开。日记也可按需引用手记。
4. 后台查资料等新能力单独评审工具范围、来源证据、费用与授权。只有确认外部结果后才写「已查到」。无需打开完整聊天工具。

## 可复制的验证命令

在前面的 PowerShell 变量已设置后运行。新增文件需在对应任务完成后再运行。先核对仓库脚本不会指向真实运行目录。

~~~powershell
Set-Location $memoryRoot
$env:TEST_QQ_BRIDGE = $bridgeRoot
npm.cmd test
npm.cmd run test:dsh
npm.cmd run test:settings
npm.cmd run test:profile
node scripts/demo-autonomy.mjs
git diff --check

Set-Location $bridgeRoot
node scripts/test-plugin-wiring.mjs
node scripts/test-tool-restrict-guard.mjs
node scripts/test-agent-preset-patches.mjs
npm run test:bridge-plugins
npm run test:audit
# T05 修改源后先运行一次生成命令，再检查
node scripts/build-agent-preset-patches.mjs --check
# T06–T08
node bridge-plugins/autonomy/test.mjs
git diff --check
~~~

T05 的生成命令是 `node scripts/build-agent-preset-patches.mjs`。不要运行安装脚本代替生成命令。若当前 Node 不支持 Windows 通配符，使用 `Get-ChildItem test -Filter '*.test.mjs' | ForEach-Object { node --test $_.FullName; if ($LASTEXITCODE) { throw $_.Name } }`。

## 交接记录

### 2026-12-20 · R4a 独处联调

- R3 HF3 通过真实桌面端绑定页验收，见 [设置说明](settings-r3.md)。当前桌面运行库为 0.3.0-rc.4。使用当前安装包的运行库执行 scope 测试，覆盖会话投影、原生工具注册表、批量工具调用和晚挂载的本地桌面工具。
- 三次隔离模型测试共计 19,619 tokens。首次提出念头成功。第二次缺失 action，严格拒绝。第三次选择 progress，kind 附加中文说明导致原校验失败。Bridge 现在随请求给出必需字段，执行器只归一化预设列出的三个完整中英标签。原始输出离线回放得到一条手记，重复提交不增加条目。
- 归档请求显示旧预设会暴露 cua_run_code 声明。独处作用域现在使用空工具注册表，同时保留继承限制和执行守卫。R4a 更新 Bridge 的 src/core/autonomy-runner.mjs 和 plugins/qq-agent-presets/reflect-tool-restrict.mjs。安装后核对 1028 个状态与配置文件无变化。
- 使用已安装的执行器与独处预设，额外一次虚构角色实测消耗 5,386 tokens。提供合成念头，模型选择 progress，保存 319 字私人片段。实际请求工具列表为空，无工具执行。四个会话已归档。测试没有使用正式角色的聊天数据。计数来自四次主回合的 usage，不含宿主可能单独计费的标题生成。
- 真实模型验证使用 scripts/verify-reflect-live.mjs，限获准额度运行。TEST_QQ_BRIDGE 指向受测 Bridge，DFY_TEST_RUN 为系统临时目录下新建的 dfy-r4- 加 UUID 目录。参数为该批累计回合数（1 至 3），可用 --seed 预置虚构念头。脚本在发请求前持久化轮次，重复运行同一批不会重发已标记回合。默认不进入自动化回归。
- 记忆测试 24 项和 Bridge 插件测试 13 组通过。正式服务重启后绑定正常，prompt-block、window/roll、maintain 均返回 200，追踪 ID 匹配。七天限额和打断有模拟覆盖，正式角色的自然调度和跨天延续仍待实测。

### 2026-12-20 · 正式调度

用户确认启用 run 并关闭静默。管理员与机器人自身 QQ 的白名单不变，群聊关闭。22 时 12 分 Bridge 启动，首轮日志确认 run、绑定正常、三个请求 200 且两端追踪匹配。首轮处于夜间且刚启动，结果为 skipped，未发生正式角色独处调用。

默认按本地时间 09 点至 22 点前、空闲至少 30 分钟、每天最多两次尝试、间隔至少 4 小时执行。可在「独处与兴趣」暂停。下一步核验首个自然触发的 claim、模型结果、commit 或 abort、会话归档和次日候选衔接。不能把跳过记录计作独处成功。

### 既往版本记录

下表保留各个版本交付当时的状态，最新验收以本节上方的记录为准。更新时保留已配置的绑定文件，否则原会话会失去记忆工具。

| 进度 | 已修改文件 | 实际运行与结果 | 未验证及下一步 |
|---|---|---|---|
| 调研和方案 | docs 下的计划、接口与任务文档 | 既有测试结果见 T00；新增功能尚未编码 | T00 核对两个工作区和预设差异 |
| 首轮 T00–T04 | M 的 session-binding、chatlog、webapi、autonomy、autonomy-store、index 和 B 的 bridge、注入与维护插件 | 模拟 agent 换绑、日志隔离、HTTP 鉴权、撤销通过。两天演示四次选择，留下两段文字 | 源码 0.12.9，安装版 0.13.0，运行桥接也有差异。先在独立副本合并差异，检查真实 agent ID、局部工具注册和办公会话零注入 |
| T05–T08 | B 的 dfy-reflect、autonomy-runner、autonomy 插件、预设限制 | B 插件 13/13，审计 60/60。M 的 session-http 测试通过本地 HTTP 接入真实 B 插件，模型返回值为模拟 | 隔离 DSH 验证预设无工具、打断、重启和清理。先 observe，再 run，最后才接管理员 QQ |
| T09–T15 首版 | M 的 feelings、emotion、migrate-emotion、client、dfy_intention，B 的 emotion | 自检 469 项。已验证同分异感、低精力限长、关系边界、手动计数及私密片段不可回忆 | 真实模型措辞、长期运行、设置页交互与停用回退仍待验证。T16 邮箱和作品库拆分留待后续 |
| 运行版对齐 | 以两仓原始提交为共同基线合并运行代码。M 保留 0.13.0 的 48 个工具，加 1 个意图工具。B 合并定期注入、承诺回调、权限、语音及启动清理等变化 | M 自检 533 项、运行版专项 25 和 26 项。B 审计 60/60，插件 13/13，MiMo 模拟 15 项。按 legacy、cadence、parts=all 验证全量文本、情绪、撤销。只读模式仍为 17 个工具 | 未改运行目录。现有配置允许 dfy_ 前缀，仍须验证真实 DSH 会话上下文、设置页、工具守卫和绑定。独立值班会话默认无权访问，保留只读开关不会自动授权第二个会话 |
| DSH 核心组件与七天回放 | M 的 verify-dsh-scope、session-binding、index、inject-self。B 的独处守卫、调度状态与宿主事件授权 | 本机 dsh-agent 0.2.1-rc.3 及 Cordis、ToolRuntime、SystemPrompt、persona，使用虚构会话与临时 HTTP。聊天 49 个 dfy 工具，办公和全局 0 个。独处工具总数 0。测试写入、查看未完事项、多情绪、换绑、解绑、销毁通过。新增测试集 15 项通过，含七天跨日续写与重启、绑定凭据不传给无关插件。桥接独处中断、角色切换、撤权通过 | 未启动正式 DSH 或 QQ。仍需验证完整桌面加载器、实际会话生命周期、设置页、模型输出与消息投递。新旧版匿名接口不互通，必须成对更新。运行前确认备用 profile 和回退副本 |
| 双端日志与独立 Web profile | 两端 runtime-log、M 设置页及日志查询、B 的 HTTP 追踪和调度结果、verify-dsh-settings 和 verify-dsh-profile | 日志轮转、失败降级、敏感内容检查和双端追踪通过。DSH 0.2.1-rc.3 完整 Web profile 成功安装测试副本，Edge 进入真实设置页，绑定后桥接无需浏览器凭据即可取得注入计划，模拟提案显示在兴趣列表，日志两端可查，解绑后请求返回 403 | 未调用真实模型，未连接 QQ。准备隔离的模型测试，核验正式环境实际使用的 profile、绑定路径、管理口令和回退副本，再决定切换时间 |
| 0.13.0-r1 差量部署包 | scripts/prepare-pair.mjs、scripts/install-pair.mjs、[部署与回退说明](deployment.md)。支持本机独立口令文件，桥接与预设未设环境变量时使用 state/dfy-private/binding.json | 预备快照校验 1225 项。dist 内 ZIP 共 36 个文件，含 33 个程序文件。解压后校验、正式目录只读预检、临时目录安装和回退通过 | 用户暂不能退出 DSH，仅准备包，未部署。等用户明确可以切换后，重新检查进程和文件，安装器会生成新的停机备份。启动后先验证原会话与办公会话权限，再联调 QQ。保留静默配置，独处仅观察 |
| 0.13.0-r1 正式部署 | 更新 M、B 及 QQ 预设，沿用管理员原会话，启用多情绪和双端日志 | 停机安装、安装器复核、预设校验通过。备份 dfy-install-20261219192636547-86319e32 共 1014 项校验通过，安装前后原有 993 个状态及记忆文件内容一致 | 启动后检查绑定、办公会话隔离和双端日志，再验证模型表现。保留 silent 和 observe，静默时不会调度独处任务 |
| 正式桌面端启动 | DSH 加载 M，原管理员绑定 revision 1，多情绪模式 | 正式日志 start 和 mount 成功，挂载 49 个工具。使用正式绑定只读检查鉴权，拒绝不同会话及反思预设。另用安装的 DSH 组件、正式桥接守卫和临时数据验证，聊天 49、办公 0、反思 0、全局 0 | 未读取真实办公对话。待检查正式桥接和真实模型交互 |
| 0.13.0-r1 HF1 正式联调 | 桥接初次启动绑定正常，三个记忆请求在宿主层返回 401。更新桥接 6 个文件，复用 DSH 客户端认证，限定地址、方法、路由和当前授权。备份 bridge-hf1-1797709175556 | 重启桥接后 03:40:51 至 03:40:54，prompt-block、window/roll 和 maintain 均返回 200，三组双端追踪 ID 一致。HF1 包校验 36 项通过 | 后续用 HF1 目录校验与回退。尚未验证 QQ 收发及真实模型情绪表现 |
| 正式 QQ 联调 | 解决 OneBot 3000 监听 EACCES，双端改用 3002，保留 WS 3001。详见部署说明 | 03:45:37 完成连接和认证，03:46:48 收到私聊，第 17 轮按节奏跳过全量注入，03:46:57 提交成功，03:47:04 桥接记为已回复 | 此轮无情绪工具写入。若完整回退需先处理端口配置差异 |
| 多情绪正式写入验证 | 第二次私聊收到后，dfy_mood 两次成功，一次 mood 写入，桥接记录已回复 | 自动生成迁移前副本。v3 同时记录三种感受与精力，历史新增一条，关系不变。下一次 prompt-block 刷新双端 200 | 第二条没有新一轮注入事件。未证明全量注入或后续回复措辞变化。第 18 次唤醒和第 18 条消息并不等价 |
| R2 记忆注入优先级 | [规则与对账](injection-priority.md)。用正式代码对比绑定会话最近一次全量块，43 条正文及整块逐字相符，另有桥接旧印象。按当前状态、核心、重要、普通分配，首次和变更时刷新，修订使旧摘要失效 | 533 项自检、22 项 Node 测试、桥接 60 组离线回归及注入插件 35 项通过。R2 包 6 个文件及回退副本，14 项压缩包校验通过 | 尚未部署。正式切换后核对首轮和变更后的实际提示词及跳过全量的状态轮 |
| R2a 注入正文 | 修正 R2 对账只检查包含正文、未核对尾注的遗漏。正式版 43 条中 19 条附带原话、35 条有计数、26 条有模糊提示，三类可重叠。精简和全量共用正文格式，摘要只在前面标识 | 同批数据离线全量 5402 → 3639 字符，去除日期层级和摘要前缀后正文逐条匹配 43/43。自检 533 项、Node 测试 23 项通过 | R2a 包取代 R2，从 HF1 直接升级。未切换运行环境 |
| R2b 单次提示及首次召回 | 只给含摘要的块加一次查询说明，按本次恢复结果直接返回完整正文 | 离线重建 43 条、26 个摘要、1 条说明，共 3664 字符。测试覆盖批量首次恢复、未命中、计数和预算 | R2b 自 HF1 升级，不需先安装 R2 或 R2a。尚未部署 |
| R2b 正式安装 | 停机复核后安装 M 5 项、B 2 项，备份 D:\dfy\backup\dfy-r2b-1797743388740 | 7 项哈希和语法通过，1009 项状态与配置未变。正式目录离线渲染 43 条、3664 字符、1 条说明，临时数据首查返回完整原文 | 后续使用 R2b 清单校验。HF1 安装器不适用于当前文件，回退按 R2b 说明执行 |
| R2b 重启验证 | 13:10 DSH 挂载 49 个工具，Bridge 已连接 SnowLuma，管理员绑定正常 | 13:11 首次 prompt-block、window/roll、maintain 均返回 200，双端追踪匹配 | 自主仍为 observe。未发送 QQ 消息，待下一次实际唤醒验证 |
| R3 会话设置 | [设置说明](settings-r3.md)。本机设置页无额外口令，读取宿主会话列表、显示实际 ID 与桥接映射，支持选择、换绑、解绑及归档撤权 | 独立 DSH Web、无头 Edge、会话隔离 49/0/0/0、533 自检和 24 项 Node 测试通过，8 项压缩包校验通过 | 基于 R2b 的三文件更新包已生成，正式切换需停机 |
| R3 正式安装 | 停机后备份至 D:\dfy\backup\dfy-settings-r3-1797744446322，更新 index.js、client.js、lib/webapi.mjs | 3 项校验及语法通过，1013 项数据和配置未变，原管理员映射与绑定一致 | 本次仅更新插件，不需重新绑定 |
