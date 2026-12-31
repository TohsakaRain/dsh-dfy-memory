# M9 执行记录

[计划入口 v1](PLAN.md) · [验收用例](TEST-CASES.md)

- 执行计划版本：v1；插件基准 `0.16.0` · `3b2bf6838be97874cbb588f6ff356a0f0d21138d`（分支与 HEAD 未变）。
- Bridge 基准：`plus-v0.1.0` · `024a8e866bb33ba44be40939531cf3a6bc00e932`（M9 不改 Bridge）。
- 环境：Windows，Node v24.22.1，npm 11.19.1，PowerShell 7；两仓均保留既有未提交与未跟踪内容。
- 文档缺口：`TEST-CASES.md` 只有业务用例 C01–C29，没有写入 PLAN 提到的 V0–V5 命令/环境节；本轮按仓库现有脚本与 M8 的 V0 约定执行并在本文件记录实际命令。
- 只在工作区与临时目录验证；未提交、未推送、未部署、未改正式实例或数据。

## 任务状态

| 任务 | 状态 | 变更文件 | 用例与验证结果 | 阻塞或偏差 | 下一步 |
| --- | --- | --- | --- | --- | --- |
| T01 | DONE | `lib/reflection-failure.js`、`lib/reflection-request.js`、`lib/solitude.js`、`lib/runtime-log.mjs`；`test/private-session.test.mjs`（新增）、`test/solitude.test.mjs`、`test/runtime-log.test.mjs` | C01–C04 通过；71/71 | 真实宿主复现缺 T06 环境 | 已完成 |
| T02 | DONE | `lib/solitude.js`（snapshot 能力门槛）；`test/private-session.test.mjs`、`test/daily-diary.test.mjs`、`test/solitude.test.mjs` | C05–C09 通过；114/114（5 个测试文件） | 与宿主分离的启动器未证实，未加第二解析锚点；宿主矩阵仍缺 | 交给 T06 实测 |
| T03 | DONE | `lib/tools-context.js`、`selfcheck.mjs`、`test/backend-contract.test.mjs`、`docs/daily-records.md`、`docs/record-writing-plan.md`、`test/summary-address.test.mjs`（新增） | C10–C14 通过；自检 537/0；契约 53/19 | 无 | 已完成 |
| T04 | DONE | `lib/state-overview.js`、`test/state-overview.test.mjs` | C15–C19 通过；6/6 | 无 | 已完成 |
| T05 | DONE | `lib/state-overview-writer.js`、`test/state-overview-writer.test.mjs`、`index.js`、`lib/web-paths.mjs`、`README.md` | C20–C24 通过；6/6 | 无 | 已完成 |
| T06 | BLOCKED | — | C25–C27 未运行 | 无临时宿主程序副本（`TEST_DSH_MODULES`/`FIXTURE_DESKTOP` 均为空，临时目录无 `dfy-a2-desktop-*`） | 取得可丢弃副本后跑 V4 |
| T07 | DONE | `docs/m6-solitude.md`、`docs/daily-records.md`、`README.md`、本目录 `PROGRESS.md` | C28、C29 离线部分通过；`npm.cmd test` 301 项（300 通过、1 跳过、0 失败）；`check:ui` 与 `git diff --check` 通过 | T06 宿主证据缺失，C25–C27 未验证 | 待提供临时宿主副本后补 V4 |

状态只用 `TODO`、`DOING`、`DONE`、`BLOCKED`、`UNVERIFIED`。

## 执行历史

- 2026-12-31 初始化。新增本文件；尚未开工。
- 2026-12-31 T01 → DONE（计划 v1，基准 `3b2bf68`）。
  - 实现：`lib/reflection-failure.js` 新增 `prepareSteps` 白名单与 `ReflectionFailure(stage,failure,prepareStep)` 过滤；`lib/reflection-request.js` 以 `preparePart(step,fn)` 分步包裹 `service/legacy/resolve/load/header/data/construct/isolation`，任何底层异常只转成 `session-prepare` + 固定步骤；`resolve` 为 `createRequire(运行入口).resolve` 三个宿主包，`load` 加载并校验导出，`header/data/construct` 分步，`isolation` 校验返回身份/预设/未注册/append/deriveMessages；`lib/solitude.js` 仅在本轮 tick 的局部变量接收 `prepareStep` 并于 finally 传入 `trace('autonomy',…)`；`lib/runtime-log.mjs` 仅对 `autonomy/source=reflect/result=error/reason=session-prepare` + 白名单步骤写 `prepareStep`。
  - 测试：新增 `test/private-session.test.mjs`（C01–C04：旧 prepare 失败→legacy、新版拆分包不可解析→resolve，两次同刻 tick 只一次尝试；service/legacy/isolation/session-input 及子进程假包 resolve/load/header/data/construct；日志/历史/面板不泄露原始异常与步骤；旧历史重启、成功与模型流错误不携带旧步骤）；扩展 `test/solitude.test.mjs`（worker trace 仅构造失败带步骤）与 `test/runtime-log.test.mjs`（白名单、非目标事件、关闭日志）。
  - 命令（插件根）：`node --test --test-isolation=none test/private-session.test.mjs test/solitude.test.mjs test/runtime-log.test.mjs` → 71/71，0 跳过。子进程假包由 `spawnSync(process.execPath,[script])` 在临时目录运行，未改主进程模块搜索路径。
  - 未验证：真实 T06 宿主环境与用户反馈的运行时版本未知；真实原因仍待 T06 证据。
- 2026-12-31 T02 → DONE（计划 v1，基准 `3b2bf68`）。工作树已含双版私有构造（旧 `sessions.prepare` / 新版 `ArraySessionData + Session.fromData`），本轮未发现需改的构造分支，未新增解析锚点（无真实分离入口证据，避免猜测）。
  - 修改：`lib/solitude.js:snapshot` 的能力门槛补 `host.sessions?.get`（缺它会在领取后 isolation 失败，现于领取前显示 `host-unavailable`）；其余沿用现有双版构造与租期/取消/提交前校验。测试夹具补 `get`。
  - 测试：`test/private-session.test.mjs` 新增 C05（旧宿主各两次独立请求、新宿主假包子进程两次独立 `reflect-` ID、单条 user、`tools:[]`、不调用 `sessionData.create`/`sessions.prepare`）、C07（构造失败后 5/15 分钟边界、第三次 retry-limit、重启保留、次日复位且只计一次普通）、C08（构造失败→恢复 rest，普通冷却与历史技术标记保留）；`test/daily-diary.test.mjs` 新增 C09（构造失败/流失败的 5、10 分钟重试、每日期三次上限、人工写入手稿优先且取消重试）。
  - 命令（插件根）：`node --test --test-isolation=none test/private-session.test.mjs test/solitude.test.mjs test/daily-diary.test.mjs test/runtime-log.test.mjs test/autonomy.test.mjs` → 114/114，0 失败、0 跳过。
  - 未验证/偏差：`TEST_DSH_MODULES`/`FIXTURE_DESKTOP` 未设置，V4 宿主矩阵与 T06 未运行；与宿主入口分离的桌面启动器未复现，因此未添加第二解析锚点，真实故障根因仍待 T06。
- 2026-12-31 T03 → DONE（计划 v1，基准 `3b2bf68`）。
  - 实现：`lib/tools-context.js` 新增日/周/月共用的 `addressRule`（第一人称「我」；对话对象沿用材料称呼、未明确写「对方」；其他人按原文区分、不确定保留；引语按原话；改称呼按发生时的材料写清变化），替换 `dfy_context_summarize`、`dfy_context_digest` 说明及两者的 `text` 参数说明；删除 `povWarn` 词频提醒与旧注释。保持原文核对/`force` 不越权/6000 字符上限/人工稿保护/只读过滤不变。
  - 同步：`selfcheck.mjs` 旧 `povBad/povGood/povHe` 断言改为三类样本保存成功且无称呼提醒；`test/backend-contract.test.mjs` 普通模式摘要哈希更新为 `ee708278…`（53 个工具，仅两项说明及其 `text` 说明变化），只读 19 个及其哈希 `c7f1fd7b…` 未变；`docs/daily-records.md` 写入称呼规则，`docs/record-writing-plan.md` 旧示例旁注明新规则。
  - 测试：新增 `test/summary-address.test.mjs`（C10–C14：规则片段与无固定称呼、53/19 与只读隐藏、保存回执无提醒且不改进称呼与原件/日记/承诺、旧稿保留且 summary/raw 双来源可检索、周月草稿不写文件/显式保存读回/改称呼/空周期、从 500 开始/漏尾页/`force`/原文改变/旧挂载/只读拒绝、完整重读 6001 字截断为前 6000 字与下一待摘进度）。
  - 命令（插件根）：`node --test --test-isolation=none test/summary-address.test.mjs test/backend-contract.test.mjs` → 10/10；`node selfcheck.mjs` → 537 通过、0 失败；`node --test --test-isolation=none test/daily-diary.test.mjs test/partial-archive.test.mjs` → 15/15。无新增依赖、路由、配置或数据格式。
- 2026-12-31 T04 → DONE（计划 v1，基准 `3b2bf68`）。
  - 新增 `lib/state-overview.js`：`collectStateOverview({stateDir,binding,emotionMode,now})`（仅接受绝对 stateDir 与有效 now）按固定白名单读 `emotion.json/commitments.json/unfinished.json/autonomy.json/daily-diary.json/maintenance.json`，每节 `ok/missing/invalid/unscoped`；读前 `lstatSync` 拒绝链接、非普通文件、多硬链接和 >4 MiB 源；复用 `loadEmotion/currentMood/feelingSnapshot/loadCommitments/isCurrentPromise/createStore/checkpoint.read` 口径，`unfinished.json` 自行严格解析（坏文件不当空）；`diary/maintenance` 仅当有效绑定且 `scope===sha256(grant)` 时展示绑定相关字段（换绑走 `unscoped`），维护 `at` 为目录级；`renderStateOverview(snapshot)` 纯函数输出固定顺序 UTF-8/LF/末尾换行的 Markdown：首行 `<!-- dfy-state-overview:v1 -->`、标题“当前状态”、本地时间、固定六节与相对链接（仅 `ok` 且有安全源时给 `./文件名` 链接；emotion.md 存在且安全才附链接），不含任何自由文本、ID、路径、授权或错误原文。
  - 口径：承诺活跃/当前应做/到点待提醒/最近待提醒/下一未来提醒/逐项 `completed[/total]`/nextDay/提醒状态与时间、历史仅计数；未完事项暂停/历史完成/放弃计数、活跃项仅序号+暂停+touchedAt+“未设置到期时间”；独处执行方设置（不等于已授权/运行）、暂停、兴趣数、open+deferred 念头、当地零点普通/技术尝试、近况同步默认开与成长/反思/分享仅 true 为开；日记 pending 总数、attempts>=3 数、最早待写日；情绪有效分值/底色/已散、关系数、仅 multi 且 v3 才展示最多 3 个感受与已记录精力的衰减值（未记录显示“未记录”，默认 0.6 不冒充实测）；无心情显示“暂无当前心情”。
  - 测试：`test/state-overview.test.mjs`（C15–C19：六节可读/链接可达/私有标记与绝对路径不泄漏/文件字节不变；12:00 算例与到期前后 1ms、已提醒仍活跃、取消/完结/今日完成/跨日；未完事项与独处念头独立、损坏不可用且不写通知文件、零点技术计数归零；v1/v2/v3、legacy/multi、无心情/已散/无精力、衰减与不写回；日记与维护 scope、换绑/解绑/人格不符、缺失/损坏区分、4 MiB 恰等可读与超限、目录/硬链接/符号链接拒绝、未知枚举显示未知）。
  - 命令（插件根）：`node --test --test-isolation=none test/state-overview.test.mjs` → 6/6，0 跳过。无新增依赖、路由或数据写入。
- 2026-12-31 T05 → DONE（计划 v1，基准 `3b2bf68`）。
  - 新增 `lib/state-overview-writer.js`：`createStateOverviewWriter({stateDir,binding,emotionMode,readOnly,clock,log}) → {start,tick,pause}`；`readOnly===true` 或非法 stateDir 返回空操作。`start()` 立即 tick、每 30 秒（unref）刷新并订阅绑定变化；`stop` 取消定时器与订阅；`tick()` 同步返回 `written/unchanged/skipped/error`，单飞标记防重入；目录不存在/是链接直接跳过，不创建目录；锁 `state.md.lock` 用既有 `acquire`（先确认锁为普通单链接文件），只删自己的锁；`state.md` 目标只接受普通单链接、≤256 KiB、首行 v1 标记、尾注 `<!-- dfy-state-sha256:HEX -->` 与 SHA-256 一致的自有文件，冲突/人工编辑/链接/目录保留并限频告警；比较正文忽略“内容更新于”行与尾注，可见内容未变返回 `unchanged` 且不改文件时间；变化时以同目录随机 `.tmp`（wx,0600）写入并回读校验，写入后复核绑定、暂停、目录、六个源与目标指纹，变动即丢弃；首次发布用 `linkSync` 排他，EEXIST 保留竞争者，不支持硬链接时用 `wx` 空占位确认仍是本次占位后 `renameSync` 替换；更新自有文件直接 `renameSync`；异常不抛出，只记录不含路径/原因文本的限频告警；临时文件/占位/锁在 finally 只清理本次拥有的。
  - 接线：`index.js:apply` 仅在非只读时创建并在 `ctx.effect` 启动刷新器，`hub.pauseStateOverview` 暴露暂停；`lib/web-paths.mjs:handlePostPaths` 在搬迁前与 `personal.pause(true)` 一起暂停刷新器，搬迁抛错或保存配置失败且原目录可用时恢复，成功后旧实例保持暂停；`README.md` 数据目录节说明 `state.md` 生成条件、30 秒轮询、时间标签、标记/校验、冲突保护、隐私、外置 stateDir 与回退说明。
  - 测试：`test/state-overview-writer.test.mjs`（C20–C24：启动即写/30 秒定时/业务新增与删除重建/缺目录等待/默认·config·env 三种 stateDir；活锁跳过且不清别人锁、失效锁回收、无变化不改 mtime、到点变化重写、临时文件写入后改源或换绑均丢弃旧结果且无半篇或重复尾注；用户文件/人工编辑/未知标记/大目标/目录/链接保留、首次发布被抢占保留竞争者、写入与改名失败保留旧文件并可恢复、告警限频且不含路径或原文；只读/暂停/恢复/卸载无残留写入或定时器、绑定变化经 subscribe 刷新且不触碰 autonomy 源；`handlePostPaths` 搬迁抛错与保存失败恢复暂停、成功搬迁后旧根不复活且新实例读新路径、外置 stateDir 不被复制；`plugin.apply` 非只读创建且卸载后不再写）。
  - 命令（插件根）：`node --test --test-isolation=none test/state-overview-writer.test.mjs` → 6/6，0 跳过；`node --test --test-isolation=none test/state-overview.test.mjs test/state-overview-writer.test.mjs` → 11/11。
- 2026-12-31 T06 → 保持 BLOCKED（计划 v1，基准 `3b2bf68`）。检查 `TEST_DSH_MODULES`、`FIXTURE_DESKTOP`、`$env:TEMP\dfy-a2-desktop-*`：均为空/不存在；按计划未从正式实例取证、未运行 V4 的 C25–C27，运行时权限与兼容未被本轮宿主证据证明。
- 2026-12-31 T07 → DONE（离线部分；计划 v1，基准 `3b2bf68` / Bridge `024a8e8`）。
  - 文档同步：`docs/m6-solitude.md` 增加 `prepareStep` 八步白名单、仅本地日志、领取前 `sessions.get` 校验、无第二解析锚点与待宿主复核说明；`docs/daily-records.md` 写入共享称呼规则；`README.md` 增加 `state.md` 生成条件、30 秒刷新、校验标记、冲突保留、隐私、外置 stateDir 与回退说明。`docs/features/m9/PROGRESS.md` 记录全部状态。
  - 最终回归（插件根，Node v24.22.1，`TEST_QQ_BRIDGE=../qq-bridge`）：`npm.cmd test` → 通过；`node --test test/*.test.mjs` 301 项：300 通过、1 跳过（既有 `TEST_DSH_MODULES` 条件用例）、0 失败；`node selfcheck.mjs` 537/0；`npm.cmd run check:ui` → 通过（client.js 未变，121,039 bytes）；`git diff --check` 与 `git -C ../qq-bridge diff --check` 均通过。
  - 专项复跑：V1 `node --test --test-isolation=none test/private-session.test.mjs test/solitude.test.mjs test/daily-diary.test.mjs test/runtime-log.test.mjs test/autonomy.test.mjs` → 114/114；T03 `test/summary-address.test.mjs test/backend-contract.test.mjs` → 10/10；T04/T05 `test/state-overview.test.mjs test/state-overview-writer.test.mjs` → 11/11；`test/daily-diary.test.mjs test/partial-archive.test.mjs` → 15/15。两仓未提交、未部署、未改正式实例与数据，Bridge 未改。
  - 缺口与未验证：V4/C25–C27 因无临时 0.4.0-rc.1 宿主副本保持阻塞；真实运行版本与用户反馈根因未知；`state.md` 的宿主实机/旧代码回退仅由单测与代码核对覆盖（未运行旧版本实例）。
  - 回退说明：先停止/撤销 `index.js` 的 `overviewWriter` 接线与 `hub.pauseStateOverview` 的 `handlePostPaths` 暂停调用，再撤 `lib/state-overview-writer.js` 与 `lib/state-overview.js` 相关测试（旧代码会忽略 `state.md`）；`lib/solitude.js` 的 `sessions.get` 门槛、`preparePart` 诊断与 `runtime-log` 白名单可独立撤；`data/state` 下的 JSON、`emotion.md`、历史摘要与日记不回写、不删除；保留的 `state.md` 副本按本地敏感资料保管。不得恢复整个工作区或用旧数据覆盖。
