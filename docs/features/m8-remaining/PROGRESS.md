# M8 剩余工作执行记录

[计划入口 v1](PLAN.md) · [用例和命令](TEST-CASES.md)

## 本轮执行环境

- 执行计划版本：v1；插件基准 `0.16.0` · `3b2bf6838be97874cbb588f6ff356a0f0d21138d`（执行时 HEAD、分支未变）。
- Bridge 基准：`plus-v0.1.0` · `024a8e866bb33ba44be40939531cf3a6bc00e932`（仅追加测试断言，业务代码未改）。
- Q1：2026-12-31 用户答复 **A** —— 只在现有正式卡页解释授权与投递状态，不开放自述卡概况（T04 未获批准，保持 BLOCKED）。
- Windows，Node v24.22.1，npm 11.19.1；PowerShell 7。
- 只在工作区与临时目录开发验证；未提交、未推送、未部署、未改正式实例或数据。
- 沙箱内 `node --test` 默认隔离模式无法 spawn 子进程；本轮统一用 `node --test --test-isolation=none` 运行同组用例（等价的本进程执行），需要子进程或 junction 的既有用例另以完全权限运行核对。

## v1 初始基线

- 插件 `0.16.0`，`3b2bf6838be97874cbb588f6ff356a0f0d21138d`。
- `../qq-bridge` 的 `plus-v0.1.0`，`024a8e866bb33ba44be40939531cf3a6bc00e932`。
- 两仓均有既有未提交及未跟踪文件。以 PLAN 第 2 节工作树为基线。此次仅规划、静态阅读与计划文件校对，未运行开发、构建、基准、宿主或业务测试。既往 A5 结案、P6 门面和 P5 离线记录不计入本表。

## 任务状态

| 任务 | 状态 | 变更文件 | 用例与验证结果 | 阻塞或偏差 | 下一步 |
| --- | --- | --- | --- | --- | --- |
| T01 | DONE | `test/role-panel.test.mjs`（新增） | C01–C05 通过；V1 首行 27/27、次行 17/17 | V5 未运行：无临时宿主副本 | 已完成 |
| T02 | DONE | `ui/pages/roles.js`、`ui/panel.js`、`ui/pages/binding.js`、`test/ui/role-panel.test.mjs`（新增）、`client.js`（构建生成） | C06–C08 通过；V2 全套 7/7 | V5 未运行：无临时宿主副本 | 已完成 |
| T03 | DONE | `ui/pages/roles.js`、`test/ui/role-panel.test.mjs`、`client.js`（构建生成） | C09、C10 通过；V1 27/27 + 17/17、V2 10/10 | V5 未运行：无临时宿主副本 | 已完成 |
| T04 | BLOCKED | — | C11–C13 未运行 | Q1=A，未批准读取自述卡概况（B 未选） | 只有升级为 B 才实施 |
| T05 | DONE | `test/works-categories.test.mjs`、`../qq-bridge/scripts/test-delivery-regressions.mjs`（仅补断言） | C14–C16 通过；V3 19/19、V4 交付回归+角色自测+审计 61/61 | 部署后的真实自然回合证据仍 UNVERIFIED（本轮不接触线上） | 已完成 |
| T06 | BLOCKED | — | C17 未运行 | 无已确认可用的目标手机隔离测试环境 | 环境具备后执行 V6 |
| T07 | DONE | `scripts/bench-m8.mjs`、`scripts/bench-chat-journal.mjs` | C18、C19 采样通过（V7 三批见下）；16 MiB 用例三次通过 | V5 桌面/面板样本未运行：无临时宿主副本 | 已具备 T08 两种规模基线与内存轮门槛 |
| T08 | DONE | `lib/works.js`（仅 `listProjects`）、`test/works-categories.test.mjs` | C16、C19、C20 通过；V3 20/20；V7 终测达标 | 无 | 保留候选实现 |
| T09 | DONE | `docs/m8-handoff.md`、`docs/m8-start.md`、`docs/features/m8-remaining/PROGRESS.md` | C21、C22 通过（V8、V2、V1、V3、V4、V7 见下） | T03/T04/T06 仍阻塞；V5 未运行 | 已完成本轮收尾 |

状态只用 `TODO`、`DOING`、`DONE`、`BLOCKED`、`UNVERIFIED`。实现完成但缺必要验证为 UNVERIFIED。未获批、未取得必要环境时为 BLOCKED。若用户明确排除候选，更新计划版本注明范围变更，保留原编号与原因，不能把未实施项记为已验收。每次更新保留前次证据并在下方追加历史，不存私有内容。

## 执行历史

- v1 初始化。新增本目录三份文档。没有开发任务已开工。后续每次执行追加版本、任务及用例号、基准与差异、实际命令、结果及未验证范围、下一步。
- 2026-12-31 T01 → DONE（计划 v1，基准 `3b2bf68`）。新增 `test/role-panel.test.mjs`（仅新增测试，未改库格式、授权判定、P6 断言或 Bridge）。
  - 工作目录插件根：`node --test --test-isolation=none test/role-panel.test.mjs` → 5/5，覆盖 C01–C05：面板 `POST /api/dfy-memory/panel/roles` 经 `handleApi`，工具按 `watchBoundAgent`/`binding.authorize` 捕获的已注册 `execute`；并发 edit 仅一胜，输家与旧令牌/跨卡节 ID/暂停均拒绝，库字节与历史数核对。
  - `node --test --test-isolation=none test/plugin-roles.test.mjs test/role-injection.test.mjs test/session-binding.test.mjs test/session-http.test.mjs` → 27/27（`TEST_QQ_BRIDGE=../qq-bridge`）。
  - `node --test test/role-panel.test.mjs test/backend-contract.test.mjs test/personal.test.mjs`（完全权限运行以允许 junction/子进程）→ 17/17；同组在受限沙箱内会因既有 personal 用例的 junction 与 `spawnSync` 被拦而报环境错误，与本次改动无关。
  - V5 未运行：`FIXTURE_DESKTOP` 为空，临时目录无 `dfy-a2-desktop-*` 副本。
- 2026-12-31 T02 → DONE（计划 v1，基准 `3b2bf68`）。
  - `ui/pages/roles.js`：`useRoles` 返回 `{renderRoles,onBindingSnapshot}`；按 `revision/bound/id/error` 比较绑定快照，变化时同步自增代次、废弃在途请求令牌并清空 `data/draft/diff`、错误、消息，更新 `epoch/bound`；`[tab,epoch]` 效果仅在本页、绑定有效、无快照、无在途请求时读一次；请求用同步 ref 防双击，成功/失败/finally 都核对代次与请求号，卸载使请求失效。
  - `ui/panel.js`：单独持有 `rolesBusy`，与既有 `busy` 组成组合忙态传给 Header、Binding、目录和角色按钮；把 `initial` 与 `setRolesBusy` 交给 `useRoles`，把 `onBindingSnapshot` 交给 `Binding`。
  - `ui/pages/binding.js`：GET 刷新成功与 POST 绑定成功都用服务端 `next` 调 `onBindingSnapshot`；保留 POST 的 `dfy-binding-change` 给聊天观察器，GET 不派发事件。
  - `node scripts/build-ui.mjs && node scripts/build-ui.mjs --check` → 通过（`client.js` 118,853 bytes）。
  - `TEST_BROWSER_CHANNEL=msedge node --test --test-isolation=none test/ui/role-panel.test.mjs test/ui/panel.test.mjs` → 5/5，C06–C08 覆盖：外部换绑刷新、页面内换绑、解绑不读、绑回同 ID 再读一次；可控 Promise 分别释放旧成功/旧失败与旧写成功，验证按钮忙态、错误、数据、提示均不回退；双击保存只发一个请求；首读失败不循环、同绑定草稿与旧令牌保留、响应断开后取消重读能见服务端已写内容、其他页草稿保留、角色在途时 Header 刷新禁用。
  - `TEST_BROWSER_CHANNEL=msedge TEST_QQ_BRIDGE=../qq-bridge npm.cmd run test:ui` → check:ui 通过，7/7 通过，0 跳过。
  - V5 未运行：`TEST_DSH_MODULES` 未指向临时宿主副本，按 V0 不得回落到用户 `.dsh`。
- 2026-12-31 T05 → DONE（计划 v1，基准 `3b2bf68` / Bridge `024a8e8`）。先零改动回归，再只补缺失断言，未改 Bridge 收尾或发布/注入逻辑。
  - 插件根 V3：`TEST_QQ_BRIDGE=../qq-bridge node --test --test-isolation=none test/works-categories.test.mjs test/personal.test.mjs test/chat-qq.test.mjs test/chat-restore.test.mjs` → 19/19。新增 C16 断言：`text/shared` 正文+归档、`code/shared` 同名同文草稿、误标 flags 与同一现存文件重复索引行按路径逐行计数（3/0/1 与 0/1/0）、缺失已登记项目、未登记子目录、字段顺序与 `subdirs`、删文件与清注册表后再查的磁盘变化且不补写注册表。
  - Bridge 根 V4：`node scripts/test-delivery-regressions.mjs`（含新增“提醒投递失败释放租约与标记，保留自定义条件且不发送消息”）、`node scripts/test-role-self.mjs`、`npm.cmd run test:audit` → 全部通过，审计 61/61。既有 `wakeFixture` 断言已覆盖 error(429)/aborted 不追加提醒不累计、未到期/已到期/新配置/提醒后原定时器恢复、正常遗漏与提醒上限、失败后下一轮；A4 用例覆盖分批部分成功只计真实回执。
  - C15 既有证据：`global views initialize only defaults…`（空库只建 text/image、按需单分类、保留注册表）、`all allowed extensions…`（六类旧稿字节/扩展名/草稿→发布→归档）、`reject unknown categories…`（projects.json 保留名冲突）、`P1 panel-only import…`（sources→preview→apply、重试、源变化、撤权、读体换绑）均通过。
  - 真实自然回合（部署后）仍缺证据：未读取正式聊天、未触发真实模型或 QQ，只按仓库文档记录缺口为 UNVERIFIED。
- 2026-12-31 T07 → DONE（计划 v1，基准 `3b2bf68`）。扩展 `scripts/bench-chat-journal.mjs` 与 `scripts/bench-m8.mjs`：保留原字段，新增 `samples/p50Ms/p95Ms/maxMs/totalMs/rssStartMiB/rssEndMiB`（排序用副本，分位 `ceil(p*n)-1`，空样本报错，RSS 为轮末值）；`bench-m8` 默认项目分支新增 `--large-projects`（500 项目、10,000 行、每项目 20 行同一现存文件），生成时间单列；另加仅内存分类/项目名匹配的 3 批轮（无文件访问、逐项目命中数断言），与正式计时分轮；诊断轮临时计数 `fs.lstatSync` 并在 finally 恢复；`--qq` 用既有 `TEST_QQ_BRIDGE`，未改数据集与断言。
  - 环境：Windows，Node v24.22.1，npm 11.19.1；未做并发基准；原始报告在系统临时目录（`m8-v7-…`）。无临时宿主副本，V5 的进程级（桌面子进程）样本、桌面空闲/补录/大消息面板延迟样本未运行，均记为未验证（C18 的面板与进程样本缺口）。
  - V7 实际命令（插件根）：`node scripts/bench-chat-journal.mjs` ×3；`node --test --test-name-pattern="16 MiB" test/chat-restore.test.mjs` ×3；`TEST_QQ_BRIDGE=../qq-bridge node scripts/bench-m8.mjs --qq` ×3；`node scripts/bench-m8.mjs`；`node scripts/bench-m8.mjs --large-projects`；另烟测 `node scripts/bench-m8.mjs --a4`。全部退出码 0。
  - 直聊首次补录 50,000 事件/49 批（冷进程）：p95 16.18/15.98/16.06 ms，max 16.55/19.15/242.58 ms（第 3 次离群），total 606.07/618.17/869.55 ms，末值 RSS 82.07/80.82/81.58 MiB；长回合 20,005 事件/100 批：p95 0.49/0.48/0.51 ms，max 4.57/4.26/4.58 ms。
  - 16 MiB 单条消息：3 次各 1 用例通过、0 跳过；同步 flush 102/78/82 ms，整用例 333/304/308 ms。仅单样本，不代表面板阻塞。
  - QQ 队列 1,024 条入队（同步）：p95 4.28/4.29/4.33 ms，max 369.69/272.17/342.53 ms（fsync 离群），total 4946.16/5084.37/4961.57 ms，末值 RSS 约 61.2–61.5 MiB；16 批恢复（await）：p95 16.49/13.31/13.43 ms，total 192.38/189.56/190.12 ms，队列清零、1,024 条落库。
  - 作品列表默认 100 项目/2,000 行（同进程 3 批，每批预热 10+测 100）：p95 44.96/42.94/42.22 ms，max 46.12/44.25/43.25 ms，total 4339.39/4179.35/4148.92 ms，末值 RSS 91.12/118.52/124.30 MiB；内存匹配轮 p95 2.20/1.44/1.34 ms。诊断单轮：索引解析 0.07 ms、行筛选 2.27 ms、hasFile 29.40 ms、listProjects 52.05 ms、2,008 次 lstat。
  - 大库 500 项目/10,000 行：p95 263.32/233.12/231.60 ms，max 284.56/258.20/246.03 ms，total 23478.73/22927.29/22876.83 ms，末值 RSS 211.96/214.24/216.22 MiB；生成 282.21 ms。内存匹配轮 p95 47.54/27.17/26.98 ms（三批均 ≥5 ms，T08 门槛未命中“至少两批 <5 ms”，可进入候选试验）。诊断单轮：索引解析 0.14 ms、行筛选 46.46 ms、hasFile 137.90 ms、listProjects 457.18 ms、10,008 次 lstat。
  - 现状确认：`lib/works.js:listProjects` 每次调用 `readIndex` 一次（同次调用的分类共享该快照），无跨请求缓存；每个项目各用 `rows.filter` 全量扫描，二次过滤算三类计数。`--a4` 烟测 50k 对账 362/339/328 ms（非本轮指标）。
- 2026-12-31 T08 → DONE（计划 v1，基准 `3b2bf68`）。
  - 门槛：T07 内存匹配轮大集 p95 47.54/27.17/26.98 ms，不满足“至少两批 <5 ms”，按计划试验候选。
  - 实现：`lib/works.js:listProjects` 保持 `ensureDir → normalizeCategory → readIndex(dir)`；每个分类先按原规则组装登记项目（含缺失目录）与未登记目录，记录下标区间，用 `Map<项目名,{works,drafts,archives}>` 初始化后跳过空 Map；一次遍历已读 `rows`，只处理 `e.category===cat`，按 `e.project||''` 取计数、缺项目或 `!hasFile` 跳过，按 `rowKind` 累计；再复制回原条目。字段顺序、分类顺序、登记表顺序、`readdir` 顺序均未改；无跨调用缓存、无新增写入。
  - C20 语义对照：`test/works-categories.test.mjs` 新增冻结基线 `baselineListProjects`（逐字复制旧实现+本地私有辅助），在两份同构夹具上比较完整对象数组（含顺序）及文件清单：空库（只建 text/image）、仅默认、六类同名同文、子目录、错误 flags、同一现存文件重复索引行、坏索引行、未登记目录、缺失文件、已登记但目录缺失、损坏注册表、删文件后的磁盘再查；`undefined/text/code/audio/video` 五种过滤参数均一致。
  - 复测（插件根，V7，同脚本串行）：默认 100/2,000 三批 p95 41.45/39.53/40.48 ms（基线 44.96/42.94/42.22，均未升），total 4009/3911.66/3914.88 ms（基线 4339.39/4179.35/4148.92），末值 RSS 91.41/93.29/127.35 MiB（基线 91.12/118.52/124.30，末批 +2.45%）；大集 500/10,000 三批 p95 194.94/194.58/195.14 ms（基线 263.32/233.12/231.60，降 25.97%/16.53%/15.74%，均 >10% 且 >5 ms），total 19065.89/18996.87/19047.56 ms（基线 23478.73/22927.29/22876.83），末值 RSS 213.14/213.43/215.52 MiB（不高于基线 211.96/214.24/216.22）。诊断单轮 lstat 次数不变（2,008 / 10,008），内存匹配轮 p95 不变（默认 2.28/1.34/1.45；大集 47.58/27.40/27.52）。
  - 回归：`TEST_QQ_BRIDGE=../qq-bridge node --test --test-isolation=none test/works-categories.test.mjs test/personal.test.mjs test/chat-qq.test.mjs test/chat-restore.test.mjs` → 20/20。按门槛保留候选实现。
- 2026-12-31 T09 → DONE（计划 v1，基准 `3b2bf68` / Bridge `024a8e8`）。范围：T01、T02、T05、T07、T08、T09；T03/T04 等待 Q1，T06 等待目标手机隔离环境，均未实施。
  - 最终回归（插件根，Node v24.22.1，Windows，`TEST_QQ_BRIDGE=../qq-bridge`）：`npm.cmd test` → 通过（依次执行 `selfcheck.mjs`、`test-1129-features.mjs`、`test-role-card-suite.mjs` 与 `node --test test/*.test.mjs`）；`node --test` 268 项：267 通过、1 跳过、0 失败；唯一跳过为 `test/chat-sources.test.mjs` 既有的 `installed DSH client, Session and V4 codec preserve request and message identities`（条件 `skip:!TEST_DSH_MODULES`）。
  - `TEST_BROWSER_CHANNEL=msedge TEST_QQ_BRIDGE=../qq-bridge npm.cmd run test:ui` → `check:ui` 通过（`client.js` 118,853 bytes），7/7 通过、0 跳过（含 bridge-roles、panel、personal-import、C06–C08）。
  - V1：首行 `node --test --test-isolation=none test/plugin-roles.test.mjs test/role-injection.test.mjs test/session-binding.test.mjs test/session-http.test.mjs` 27/27；次行 `node --test test/role-panel.test.mjs test/backend-contract.test.mjs test/personal.test.mjs` 17/17（C01–C05）。
  - V3：`node --test --test-isolation=none test/works-categories.test.mjs test/personal.test.mjs test/chat-qq.test.mjs test/chat-restore.test.mjs` 20/20（C14–C16、C20）。
  - V4（`../qq-bridge`）：`node scripts/test-delivery-regressions.mjs`、`node scripts/test-role-self.mjs`、`npm.cmd run test:audit` 全部通过，审计 61/61。
  - V7：本轮全部命令退出码 0（三轮直聊/16 MiB/QQ、默认与大集列表各含 3 批）；数值见 T07/T08 记录。
  - `git diff --check` 与 `git -C ../qq-bridge diff --check` 均通过；两仓未提交、未推送、未部署、未改正式实例。
  - 更新 `docs/m8-handoff.md`（新增本轮交接、验证、未验证/待决、回退限制）与 `docs/m8-start.md`（新增当前提示词，旧提示词留档）；本目录 `PROGRESS.md` 记录全部任务状态与证据。
  - 未验证/阻塞：T03/T04（Q1 未答复）、T06（无手机隔离运行时）、V5 宿主/桌面样本（无临时宿主副本，`TEST_DSH_MODULES` 未指向临时模块，不回落用户 `.dsh`）、部署后真实自然回合证据。
  - 改动边界核对：插件新增 `test/role-panel.test.mjs`、`test/ui/role-panel.test.mjs`；修改 `ui/pages/roles.js`、`ui/panel.js`、`ui/pages/binding.js`、构建产物 `client.js`、`lib/works.js`（仅 `listProjects`）、`scripts/bench-m8.mjs`、`scripts/bench-chat-journal.mjs`、`test/works-categories.test.mjs`、`docs/m8-handoff.md`、`docs/m8-start.md`、本目录 `PROGRESS.md`；Bridge 仅改 `scripts/test-delivery-regressions.mjs`（追加一条提醒失败用例）。未改依赖、配置、库格式、授权判定、发布/注入、正式数据或 Bridge 业务代码；两仓既有未提交/未跟踪文件保留。
  - 回退限制：T02 回退后重新 `node scripts/build-ui.mjs`；T08 回退仅撤 `listProjects` 聚合，保留索引复用与测试对照；不得恢复整个工作区或用旧库覆盖历史；部署、重启与正式切换另行授权。
- 2026-12-31 追加（Q1 用户答复选 **A**）：T03 → DONE，T04 保持 BLOCKED（B 未获批准）。
  - `ui/pages/roles.js`：新增页内纯函数 `describeRoleAccess(data,section)`，顺序为只读 → 暂停 → 未授权 → 允许自主修改，缺 `editable` 或 `data` 不作可写推断；保存的授权（`圆子可改（已授权）` / `用户专属（未授权）`）与当前原因分列；主区域标明 `插件正式卡「卡名」 · 修订 N`；无授权节时显示“编辑章节与权限 → 允许圆子修改 → 保存修订 → 重新读取”，不自动勾选；只读隐藏全部写入口（含注入开关）但保留策略文本；投递区单列 `policy.provider`（plugin/bridge/none/blocked）、`policy.conflict` 与 `confirmed` 三态（空 / 不同卡 ID 或旧修订 / 当前卡 ID 与修订同时匹配，仅最后一种说“已被宿主接收”，不称模型使用成功）；`provenance` 沿用并对长标题/提示/按钮加自然换行。
  - `test/ui/role-panel.test.mjs`：新增 `describeRoleAccess` 组合用例（只读×暂停×editable 含缺字段、null、空节）与 C09/C10 浏览器用例：保存授权与当前原因分离、只读优先与写入口隐藏、暂停不清授权、草稿初始不勾选/不隐式授权、手动勾选保存后新快照生效（无重启）、全关提示、缺字段不推断、历史恢复仍可用；四种 provider 文本互不相同、双开冲突单列、confirmed 空/同修订号异 ID/旧修订/当前修订/缺修订号；1000 与 360 像素、light/dark 下无横向溢出且字体统一；只读查看期间无任何写请求、无自动开启开关。
  - `node scripts/build-ui.mjs && node scripts/build-ui.mjs --check` → 通过，`client.js` 121,039 bytes。
  - V1：首行 27/27、次行 17/17；V2：`TEST_BROWSER_CHANNEL=msedge TEST_QQ_BRIDGE=../qq-bridge npm.cmd run test:ui` → check:ui 通过，10/10 通过、0 跳过（含 C06–C10）。V8 复跑：`TEST_QQ_BRIDGE=../qq-bridge npm.cmd test` → 通过，`node --test` 268 项：267 通过、1 跳过（既有 `TEST_DSH_MODULES` 条件用例）、0 失败。
  - 测试数据修正：C20 冻结基线用例首次全量运行时，两套同构夹具跨秒导致 `createdAt` 不同而偶发失败；已在夹具中显式固定 `now`（仅测试数据确定性，不涉及实现或断言放宽），C20 连续 3 次通过，全量复跑通过。
  - 未改后端、数据库、权限、注入、依赖或 Bridge；V5 仍未运行（无临时宿主副本），真实自然回合证据仍缺；T04、T06 仍 BLOCKED；未提交、未部署、未改正式数据。
