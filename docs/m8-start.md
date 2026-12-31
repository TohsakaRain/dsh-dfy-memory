# 新窗口提示词

## 当前提示词（2026-12-31，计划 v1 收尾）

```text
请接手 dsh-dfy-memory 的 0.16.0 分支，按 docs/features/m8-remaining/PLAN.md（v1）继续。先在插件仓库执行 git status --short，核对两仓分支、HEAD 和工作区；配套 QQ Bridge 在 ../qq-bridge，保留所有既有修改和未跟踪文件。先读 AGENTS.md、docs/features/m8-remaining/PLAN.md、同目录 PROGRESS.md 与 TEST-CASES.md，再按范围读 ui/AGENTS.md、lib/AGENTS.md、docs/session-binding.md 与 docs/m8-handoff.md 顶部交接。

插件 HEAD 3b2bf68，Bridge HEAD 024a8e8。已执行 T01、T02、T03、T05、T07、T08、T09（证据见 PROGRESS.md）；不要重复实现。Q1 已答复 A：T03 只解释正式卡授权与投递状态；T04 未批准（B 未选）仍 BLOCKED；T06 等待目标手机隔离环境仍 BLOCKED。V5 宿主验证因缺少可丢弃的临时 0.4.0-rc.1 程序副本未运行，需先准备临时模块再跑 test:dsh、test:settings、verify-dsh-profile --ui --p3 与桌面面板样本。

仅使用工作区、临时目录和虚构数据。不得读取私人聊天、卡片、手记、配置或凭据，不得发送真实 QQ、调用付费模型、改正式数据或配置、部署、重启、提交或推送。开发、验证、部署分别处理；回退只撤本轮补丁，不要恢复整个工作区或用旧库覆盖历史。
```

## 上一版提示词（2026-12-30，留档）

```text
请接手 dsh-dfy-memory 的 0.16.0 分支，按 docs/m8-2026-12-30.md 开始开发。首先在插件仓库执行 git status --short，再核对两仓分支、HEAD 和工作区。配套 QQ Bridge 在 ../qq-bridge，保留已有修改和新增文件。先读 AGENTS.md、docs/m8-handoff.md、docs/m8-2026-12-30.md，再按改动范围读两仓协作指南和相关文档。

插件 HEAD 3b2bf68，Bridge HEAD 024a8e8。两仓均有未提交修改。补读 docs/m8-a2-qq.md，优先核对现有实现与未完成验收，勿重复开发。正式环境仍为 P5 仅插件注入，不要重复迁卡。A2 默认关闭，未部署，用户已接受两项未验证风险，A2 结案。

M8.A5 隔离验收已结案，真实平台更正凭据与正式切换留到上线前。先读 docs/m8-a5.md 和 docs/m8-a4.md。读 docs/m8-chat-archive.md、docs/m8-a1.md、docs/m8-a2.md 和 docs/session-binding.md。双渠道已接通，0.2 和 0.4 临时 Web profile 已通过 --ui --a1 --qq --outage --backlog。保留直聊断线补登、换绑隔离、QQ 未唤醒采集、逐条回执、暂存和幂等补交。禁止通过正文猜来源，禁止新旧双写。0.4.0-rc.1 临时桌面交互、120 秒归档链路断网和崩溃恢复已通过。

A3 已在临时桌面通过媒体归档、分批引用、逐条回执、迟到更新和换绑隔离，详见 docs/m8-a3.md。真实磁盘写满和断电未验证，不再阻塞 A2。不要执行破坏性测试。A4 已通过隔离联调与临时桌面复核。A5 已在临时环境完成新旧提取对照、跨月补摘、持续入站、跨界回执、异常恢复与回退演练。旧侧使用独立兼容暂存，协调逻辑仅限演练，已验单条冲突隔离、签名更正、未决缺口复核、容量暂缓、旧侧清理、归属封存回退、14 个模拟日持续积压及自动维护调度。禁止用正文猜来源或从旧快照补写原文，不切正式归档，不将直接关闭开关当作回退。

接着推进独立的 M8.P6、遗留 bug、性能和 UI。P6 先读 docs/m8-role-cards.md 和 docs/m8-p1.md，复现章节未授权问题，核对自述卡与正式卡的管理边界。P6 具体范围和 UI 细节待确认，不自行合库、迁卡或给正式卡授权。保留 P5 限流修复，勿重复已完成的工作。

仅使用工作区、临时目录和虚构数据。不得读取私人聊天、发送真实 QQ 消息、调用付费模型、改正式配置或数据、部署、重启或提交。分阶段汇报两仓改动、测试结果、未验证项与下一步，更新交接文档。
```
