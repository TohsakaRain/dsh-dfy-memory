# R4c 试运行日志

在设置页打开「运行日志」，点击追踪编号查看相同请求。每端最多显示 100 条。复盘几天的数据时直接读取记忆数据目录和 Bridge 目录各自的 state/logs。当前文件分别为 memory.jsonl 和 bridge.jsonl，默认每个文件 4 MiB，另保留四份轮转文件，.1 最新。日志按容量轮转，不保证固定天数。时间戳为 UTC。

## 怎么判断发生了什么

在记忆插件仓库执行 `node scripts/trial-report.mjs <记忆数据根目录> <Bridge根目录> 7` 可只读汇总过去七天。acceptedWithInjection 仅统计两端请求、注入和投递成功都能对上的编号。skipReports 是跳过报告条数，sampledTokens 是日志中的实时采样总和。旧版没有对应字段，升级前的样本可能不完整。

1. 看 start、binding、mount，再按 runId 区分重启。进程被强制关闭时可能没有 stop。写盘异常后暂停写入 60 秒，故障期间不补写。
2. 按 traceId 对照绑定聊天的 prompt-block 请求、injection、wake、prompt、usage、turn 和行为结果。预热请求不计聊天次数。prompt 成功表示宿主接受，reply 才是 Bridge 发送成功记录。主动检查 decision 记录概率和是否入选，不能直接当成已主动联系。
3. 注入记录里 variant 为 state、small 或 full。score 是心情记录分数，energyPct 是当时精力百分比，affinity 为关系分数，feelings 最多两种。只凭同时出现不能证明因果。refs 按入选顺序最多记录 128 条，首字母 c/i/n 表示核心、重要、普通，第二个字母 b/s 表示正文、摘要，后缀为记忆 ID 的 SHA-256 前 12 个十六进制字符。层级计数包括超出指纹上限的条目。状态块不含长期记忆。
4. 独处按 traceId 对照 autonomy、status、claim、commit、abort。只统计保存成功的 action，重复提交不要重复计算。rest 是主动休息。quiet-hours 表示不在时段内，idle-short 表示空闲不足，unread、busy、pending-wake 分别表示未读、忙碌、待唤醒。未变的本地跳过原因约每 15 分钟再记一次，events 是本次合并检查数。停机、全局暂停、调度冷却期间可能没有检查记录。
5. 来源 reflect 代表独处，private 代表私聊触发，timeout 是聊天闹钟，proactiveCheck 是随机主动检查，online 是上线问候。usage 来自实时用量事件，totalTokens 已包含缓存。按追踪编号、turn、step 检查重复采样，账单以提供方为准。断线、离线重放、同会话并发和迟到回复可能无法完整对应，缺失数据不能按零计算。

新增结构化字段不记录聊天、手记正文、角色、授权或完整会话 ID。日志仍含个人情绪和行为元数据，建议只在本机分析。R4c 不改变模型调用次数、触发概率或每日限额。
