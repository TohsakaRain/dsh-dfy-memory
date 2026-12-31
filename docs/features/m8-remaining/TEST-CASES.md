# M8 剩余工作 · v1 验收清单

范围、授权和 D1–D4 契约以 [PLAN.md](PLAN.md) 为准。以下是预期行为和后续命令，规划时均未执行。记录位置为 [PROGRESS.md](PROGRESS.md)。

## 1. 业务用例

所有卡、名称、消息和会话均由测试生成。每个用例新建临时目录。拒绝写入须同时检查返回、持久状态与下一次重读，禁用按钮不能代替服务端拒绝。用例可复用已有测试证明部分断言，新增只补缺口。

| 编号 | 关联 R/T | 前置状态 | 输入或操作 | 预期输出 | 副作用或禁止发生的变化 |
| --- | --- | --- | --- | --- | --- |
| C01 | R01/T01 | 已绑定、无 Bridge、两个库均空 | 面板读，工具读，再创建 D2 的两节卡，保存同名自述 v1 并设首选 | 面板最初无卡，工具明确无卡。建卡后工具只见当前正式卡，两节均未授权 | 空读不建库。设首选前后正式卡字节、令牌、注入开关不变，工具无 choices、policy |
| C02 | R02/T01 | C01 后的临时卡 | 完整执行 D3，分别写 49、50、3000、3001 个非空 BMP 字符及含标题的正文，每次成功后重读 | 未授权和过时版本分别拒绝。已授权、未暂停、合法令牌下允许 50 和 3000，拒绝其余非法正文 | 只改变选中 ID 的正文，失败不增修订。重读无须重启，撤权即阻止后续写 |
| C03 | R01、R02/T01 | A、B 两张正式卡分别有同名节，A 可写 | 用同一令牌提交两个不同 edit，选 B 后用旧令牌、旧节 ID 及本卡最新令牌分别尝试，暂停再写 | 两次并发仅一份成功。过期令牌、跨卡节 ID、暂停期间的工具写均失败。暂停不等于删除授权 | 核对输家未落库，备份保留替换前的有效库。无按标题匹配，未切 Bridge |
| C04 | R01、R02/T01 | 准备正常、只读、撤权三种上下文 | 对 D2 路由测试无准入、非本机、非面板、错误类型、损坏 JSON、只读 edit。读体途中换绑。执行旧工具，检查办公与独处会话 | 按 D2 精确断言 401/403/503、415、400。只读 read/diff 可用，写工具不注册。退役工具不可用 | 失败不返回旧卡、候选卡或私有凭据。没有副本或额外注入，日志只含允许的状态 |
| C05 | R01、R02/T01 | P1 有自述 v1/v2、图，不同于当前正式卡 | 预览并发布 v1，重放同一请求。改首选、撤权、换图、误用其他卡 ID、换 proof。分别恢复 P1 旧稿、正式卡单节和整卡 | 仅明确发布版本进入目标节。刚完成的相同发布幂等。非法/失效证明拒绝。恢复单节保留当前权限，整卡按明确确认恢复历史权限 | 其他节、Bridge 文件和投递开关不变。图片、路径和图注不进入提示，两个库可分别回退 |
| C06 | R03/T02 | 角色页展示 A 的卡、历史比较或编辑稿。夹具可在页面外改变绑定 | 先从另一个虚构客户端把绑定改到 B，原页面点“刷新会话”。另测页面内直接换绑和先解绑再绑回同一 ID | 修复前核对旧展示是否残留或页面是否停空。修复后已知代次变化立即清旧视图，当前有效新绑定自动读一次，解绑不读取 | 不提交旧稿，测试用 B 快照与 A 可区分。不能因同人格跨会话保留正式卡而错误要求删除磁盘卡片 |
| C07 | R03/T02 | 有两个可控响应、同一页面 Hook 常驻 | 暂挂旧 read，通过测试事件或回调触发新代次，发起新请求。分别在新请求前后释放旧成功、旧失败。模拟双击保存 | 旧结果、错误、成功提示无效，旧 finally 不解锁当前请求。双击一个写请求 | 无额外历史、串卡或多余重连。仅验证能发生的事件，不把强行点击真实禁用按钮当复现 |
| C08 | R03/T02 | 已绑定，首读失败后成功 | 点重试、切标签、刷新同一绑定、编辑时令牌失效，模拟服务器已写但响应断开 | 无无限请求。原绑定不变时未保存输入保留，失败时提示核对，取消并重读能见最新数据 | 不复用新令牌重放旧稿。其他页的目录、注入、调参草稿及忙态不被释放或清空 |
| C09 | R04/T03 | Q1=A/B，虚构两节卡 | 遍历 readOnly、paused、editable 的组合，含只读与暂停同时成立、所有节关闭和缺字段 | 依 D3、T03 展示存储授权和限制原因。可编辑时显示对应节，无卡有空态 | 无隐式授权，原编辑、暂停、历史恢复流程仍可用，只读不能发写请求 |
| C10 | R04/T03 | 同卡有新旧修订，另一张卡修订号相同 | 依次设 plugin/bridge/none/blocked，双开冲突，confirmed 为空、不同 ID、旧修订、当前修订。1000 和 360 CSS 像素宽切换系统深浅色 | 仅 ID 和修订都匹配才标明当前版最近已确认。缺确认不显示已生效。长标题、提示和按钮不溢出 | 无回执伪造，不改变记忆周期、卡投递、工具权限、字体或模型选择 |
| C11 | R05/T04 | Q1=B，空库、无首选、自述 v1/v2、另一条自述和其他三个分类 | 点开概况。改首选并手动重新查。令同一条有多版，首选为第二版 | 分别得到 0/null、非零/null、2/首选 v2。字段严格等于 D4，不按版本数计数 | 不读正文文件或复制资料。正式卡的已发布 v1 仍为 v1，两个库与备份查询前后字节相同 |
| C12 | R05/T04 | Q1=B，授权边界与异常库 | 只读请求、普通路径、工具直调、读体换绑、过时令牌、坏索引和模拟旧后端 | 按 D2/D4 拒绝或降级，失败不得显示旧概况，正式卡原有功能可继续使用 | 无私密标题、ID 或任意正文泄露到错误、日志、工具、浏览器存储。无修复或隐式建库 |
| C13 | R05/T04 | Q1=B，打开正式卡后一次查询被延迟 | 首读、双击概况、折叠、切标签、刷新正式卡、换绑，再放回旧响应。查询失败后重试 | 首读零次概况请求。显式查询每次最多一个，失效响应不显示，失败可重试 | 不替换正式卡快照，不影响未保存编辑内容，不投递、不改首选 |
| C14 | R06/T05 | Bridge 离线夹具 reserved2，自定义条件，无行动计数 2 | 用 wakeFixture 分别结束 error（模拟 429）、aborted，提前唤醒含未到期、已到期和新配置。再测正常完成、提醒失败、分批部分成功 | 失败不追加提醒、不累计，释放租约和标记。仅配置未变且截止时间仍有效时恢复原定时器，正常遗漏保留原兜底。成功只计真实模拟回执 | 自定义条件不被错误重置。无真实消息，归档失败不触发重发。仓库缺少修复部署后自然回合记录时单列缺口 |
| C15 | R07/T05 | 六类库及虚构旧稿、项目与私人档案 | 全局浏览、定向创建、旧稿发布和回读、注册表文件冲突。执行 personal/import 的 sources → preview → apply，测试同批重试、源变化及撤权 | 空库只生成 text/image，按需补指定分类。旧稿字节和扩展名保留。异常注册表、源变化和旧授权拒绝。重试不重复复制 | 不动源作品、既有注册表或正式卡。不把同名文件自动导入其他分类 |
| C16 | R07、R10/T05、T08 | 两类均有 shared 项目，另有未登记目录、缺失项目 | 执行 T08 示例，删除一份作品，修改另一分类的注册表再查 | 两类计数分别为 (0,0,1) 与 (0,1,0)，未登记/缺目录标志、子目录和顺序与基线一致 | 无跨分类串计，无残留缓存，不补写未注册项目或丢历史 |
| C17 | R08/T06 | 真实目标手机隔离运行时、临时根及其两个子路径 | 同根、父到子、子到父、兄弟、同前缀但非子级五组 | 按顺序 same、inside、contains、other、other | 不执行目录迁移或文件管理器。无实机时 BLOCKED，桌面窄屏通过不替代 |
| C18 | R09/T07 | 同一 Node、隔离宿主、无并发基准任务 | V7 直聊 50,000 事件、长回合、16 MiB 和 QQ 1,024 条，分别统计 | 直聊无来源证据写入 0，不跳游标。合法大消息按原测试重开核对。QQ 16 批后存储 1,024 条且队列 0。分别有同步、进程与可用的面板样本 | 不靠缩小数据或放宽持久化换性能，不混入模型耗时。宿主缺失时单标面板样本未验证 |
| C19 | R09、R10/T07、T08 | 冻结 T07 基准和同一运行环境 | V7 两种规模分别预热、三批采样，若实施候选重复完全相同输入 | 100/500 项目，2,000/10,000 行，每项目仅 1 件作品。p50、p95、最大、总时长、内存、错误数可追溯 | 每次请求重读索引，保留缺文件判断。历史报告仅作参考，不与当轮样本混算 |
| C20 | R10/T08 | T07 的工作树快照和候选实现分别载入独立同构夹具 | 比较空、仅默认、六类、同名、错误 flags、缺件、重复索引、未登记、子目录、坏行及磁盘变更。按 V7 复测 | 比较完整对象数组含顺序。v1 保留候选的工程门槛为大集至少 2/3 批 p95 同时降低超过 10% 和 5 ms，默认集无连续两批 p95 同时升逾 10% 和 5 ms，稳态 RSS 不增逾 10% | 任何语义不同、额外写入、明显内存恶化或收益不足都不留候选。测量不稳定先重测，不把门槛说成用户 SLA |
| C21 | R11/T09 | 实际改动已完成 | V8 核对构建、后端、宿主工具、设置、Bridge 与真实参与的 UI 场景 | 报告总数、失败、跳过和未跑原因。旧工具名与路由不漂移，绑定、只读、独处隔离、发布和单一投递保持 | 不恢复已删模型入口，不改变 Bridge 模型或思考强度，不打开 chatJournal 或正式调度 |
| C22 | R11/T09 | 有两仓初始清单、进度和复测记录 | 比较前后状态和所有新增文件，人工检查交接、日志与产物 | 每个改动可追到 R/T/C，结论区分历史与本次、模拟与实机、通过与阻塞 | 无生产配置、原文、凭据、个人路径、破坏性命令或提交。A5 仍是隔离结案 |

<a id="env"></a>
## 2. 命令及环境

### V0 统一准备

以下默认从插件根目录的独立 PowerShell 进程执行，先按 PLAN 第 2 节核对工作树。`package.json` 为 Node ESM，插件声明 Node ≥22、DSH ≥0.1.7-rc.1，Bridge 声明 Node ≥22.13。配套验证优先同环境 Node 24.9+，核对 `node:sqlite`、`node:zlib` 的 zstd 能力。检查现有锁文件和依赖，缺依赖时记录，不在当前共享工作树运行会清空依赖的命令。没有独立 lint/typecheck。UI 使用已有 `esbuild`、`playwright-core` 和宿主 React。

```powershell
node --version
npm.cmd --version
Get-ChildItem Env:DFY_* | Remove-Item
$env:TEST_QQ_BRIDGE = (Resolve-Path ../qq-bridge).Path
$env:TEST_DSH_DESKTOP = (Get-Location).Path
$env:TEST_BROWSER_CHANNEL = 'msedge'
$env:DSH_HOME = Join-Path ([IO.Path]::GetTempPath()) ('m8-plan-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $env:DSH_HOME
```

本窗口不继承正式模型密钥、代理、`NODE_OPTIONS`、`NODE_PATH`、`TEST_DSH_ELECTRON`、`A5_SOAK`、`A5_REAL_TIMER` 等覆盖项。`TEST_DSH_DESKTOP` 指向插件源码仅用于解析仓内 Playwright。宿主测试必须显式指定临时模块，不得让脚本回落到用户 .dsh。此前临时副本已清理，不假定还存在。按 [临时桌面准备](../../m8-a2-qq.md) 使用可丢弃、校验过的 0.4.0-rc.1 程序副本，外部预置 `FIXTURE_DESKTOP`，禁止指向安装目录或正式 profile。缺环境时可继续无需宿主的专项，记录相应 UNVERIFIED。以下仅在临时程序副本确认无误后运行。

```powershell
if (-not $env:FIXTURE_DESKTOP) { throw '缺少临时程序副本' }
$app = Get-Item -LiteralPath $env:FIXTURE_DESKTOP
if ($app.LinkType -or $app.Parent.FullName -ne (Get-Item -LiteralPath $env:TEMP).FullName -or $app.Name -notmatch '^dfy-a2-desktop-\w+$') { throw '不是本轮临时副本' }
$env:TEST_DSH_MODULES = (Resolve-Path (Join-Path $app.FullName 'dsh/node_modules')).Path
```

每组检查有效退出码和断言。PowerShell 连续命令中有一项非零须先记录，不能只报最后一项。仅清理自己创建且已核对的临时目录，保留匿名摘要。

### V1 后端与角色最小验证

先跑首行现状基线，新增文件完成后再跑第二行。不得将空选择或条件跳过作为通过。

```powershell
node --test test/plugin-roles.test.mjs test/role-injection.test.mjs test/session-binding.test.mjs test/session-http.test.mjs
node --test test/role-panel.test.mjs test/backend-contract.test.mjs test/personal.test.mjs
```

### V2 面板

先确认现有 `ui/`、`client.js` 工作树更改均保留并留存起始副本。只在实际 UI 开发后构建。新增 `test/ui/role-panel.test.mjs` 后才可运行其命令。测试通过 `scripts/preview-ui.mjs:preview` 使用临时浏览器，不连接正式 DSH。

```powershell
npm.cmd run build:ui
npm.cmd run check:ui
node --test test/ui/role-panel.test.mjs test/ui/panel.test.mjs
npm.cmd run test:ui
```

`npm.cmd run check:ui-only -- 3b2bf68` 比较整个工作树和 Git 提交，本基线已有后端修改和未跟踪文件，不能作为本轮纯 UI 差异的唯一判定。用每个 UI 任务开始前后的 `index.js`、`lib/`、`package.json` 和 `cordis.patch.yml` 文件清单与字节摘要补证，分离 T04 的后端部分，不清空旧修改来取绿。

### V3 作品、导入与消息回归

```powershell
node --test test/works-categories.test.mjs test/personal.test.mjs test/chat-qq.test.mjs test/chat-restore.test.mjs
```

### V4 Bridge 离线回归

在 `../qq-bridge` 根运行，使用 V0 的临时环境和本地已有依赖。首两行为最小验证，第三行为完整审计。禁止运行需要真实在线服务的自测。

```powershell
node scripts/test-delivery-regressions.mjs
node scripts/test-role-self.mjs
npm.cmd run test:audit
```

### V5 临时宿主及桌面

插件根，V0 宿主部分必需。`test:settings` 检查实际设置流程，`test:dsh` 检查会话挂载，`--p3` 用临时 Bridge 检查角色接收。测 50,000 事件与 16 MiB 面板延迟时运行无参数桌面脚本，`--a5` 会走其他分支。桌面脚本还含断连和故障夹具，只允许影响其自行创建的临时子进程。不具备隔离环境就保留未验证，不能执行物理断电或写满测试。

```powershell
npm.cmd run test:dsh
npm.cmd run test:settings
node scripts/verify-dsh-profile.mjs --ui --p3
node scripts/verify-a2-desktop.mjs
```

若涉及 P1 另跑 `npm.cmd run test:personal`。仅验证模型、思考强度与字体的现有链路可使用 `node scripts/verify-dsh-profile.mjs --ui --a1 --qq --model-switch`。每次创建自己的测试 profile，不手工登录真实服务。

### V6 手机实机

先在目标手机临时源码副本确认 Node 可导入 `lib/web-storage.mjs`，使用该平台自身的临时目录。下述命令在可用 Node CLI 的副本中执行，若目标运行时没有 CLI，仅按 C17 在同平台受控测试入口验证并记录差异。无可用设备/运行时则不执行。

```sh
node --input-type=module -e "import path from 'node:path'; import os from 'node:os'; import assert from 'node:assert/strict'; import {relateDirs} from './lib/web-storage.mjs'; const r=path.join(os.tmpdir(),'fixture'),a=path.join(r,'a'),b=path.join(r,'b'); assert.deepEqual([[r,r],[r,a],[a,r],[a,b],[a,a+'2']].map(([x,y])=>relateDirs(x,y)),['same','inside','contains','other','other']); console.log('5/5')"
```

### V7 性能专项

从插件根执行，关闭并发基准任务。原始报告保留在临时目录，进度只记脱敏数值。先对冻结的原实现采样，再以完全相同脚本测候选，不能用 HEAD 代替当前已有优化。下列每种场景各独立取三批，已有内部分批的项目分支只需调用一次，`--large-projects` 为 T07 拟新增参数，先检查输出规模再采用，旧脚本会忽略未知参数。

```powershell
node scripts/bench-chat-journal.mjs
node --test --test-name-pattern="16 MiB" test/chat-restore.test.mjs
node scripts/bench-m8.mjs --qq
node scripts/bench-m8.mjs
node scripts/bench-m8.mjs --large-projects
```

项目分支每批预热 10 次、测 100 次。QQ 每批 1024 次入队和 16 次 flush，属于本地直连存储，不代表真实网络。补录按脚本实际分批数报告，单条大消息报告单次延迟与多次范围，不把单样本冒充总体 p95。桌面空闲、补录和大消息同时的面板响应从 V5 无参数脚本另取，注明样本数与原脚本口径。比较稳态 RSS 取三批预热后末值中位数，性能门槛按 C20。跨机器、跨数据规模、冷启动与热调用不混算。

<a id="final"></a>
### V8 最终回归与收尾

V0 配齐临时模块与配套仓库后在插件根运行。`npm.cmd test` 不含浏览器回归。T02/T03/T04 改 UI 必跑 V2。T01–T04 涉及宿主入口时跑 V5 对应场景。T05 跑 V3、V4。T07–T08 跑 V7。实际开发中 UI 未变时不为回归而重新生成已有产物。

```powershell
npm.cmd test
npm.cmd run check:ui
git diff --check
git -C ../qq-bridge diff --check
git status --short
git -C ../qq-bridge status --short
```

逐项核对未跟踪文件，`git diff --check` 不涵盖它们。每轮在进度表写入环境摘要、实际命令、用例号、通过/失败/跳过、变更范围和剩余不确定性。阻塞项不能以旧记录、推断、预览模拟或另一个平台替代。
