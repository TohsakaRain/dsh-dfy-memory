# 0.15.0 工具核对与相处事件

核对注册后的名称、参数、描述和实现，兼顾旧版与多情绪两种模式。完整聊天权限有 49 个工具，只读配置开放 17 个。表中省略共同前缀 dfy_。静态核对覆盖全部工具，自动测试使用虚构数据，不代表真实模型已逐一调用。

| 分组 | 工具 | 核对重点 |
| --- | --- | --- |
| 念头 1 | intention | 区分想法、计划、已发生的经历和分享确认。主动分享仍需有效票据 |
| 日记与信件 6 | diary_write、diary_read、diary_list、mail_send、mail_list、mail_read | 日记按运行日写。信件留在本地，未读筛选先按接收人过滤再截取，读信会标记已读 |
| 记忆与归档 10 | memory_save、memory_recall、memory_touch、memory_update、memory_settle、memory_forget、memory_stats、archive_search、archive_get、archive_stats | 普通查询上限 50，复核上限 10。召回命中已强化。降级遵循当前参数。归档正文单条最多返回 300 字 |
| 对话 6 | context_list、context_get、context_summarize、context_digest、context_raw、context_search | 每日纪要检查完整原文和版本，周月摘要取每日材料。窗口展示上限 3000 字，核对原话使用 raw |
| 情绪与承诺 7 | mood、mood_trend、mood_search、affinity、promise、promises、promise_drop | 感受可无评分。关系事件按对象计算。周期完成、整项结束与取消分开 |
| 作品 12 | work_save、work_archive、work_versions、work_restore、work_draft、work_drafts、work_finalize、work_image、works、work_read、work_project、work_move | 子目录参数为 sub，图片来源用 path。列表上限 200，文字预览上限 4000。区分当前稿、草稿、归档及修复索引 |
| 个人工具 7 | role_read、role_diff、role_write、task_pause、task_close、task_list、timeline | 读取当前卡会标记已读，差异无法证明编辑者。写卡只限指定章节。未完事项记录续做线索，时间线仅供核对 |

## 好感度

两种模式都从 dfy_mood 接受可选的 interaction。示例使用虚构对象，须先有对应的关系记录。

```json
{"feelings":[{"type":"gratitude","weight":0.6}],"cause":"对方按约归还借走的书","interaction":{"who":"A","type":"kept_promise"}}
```

多情绪模式允许只填感受。旧版需同时填写心情分或描述。模型判断是否有实际相处事实，系统决定是否调整和具体分值，不从聊天文本自动推断。未指定对象、类型无效或缺少具体原因的事件不能写入。普通心情照常记录，省略 interaction 即可。

- 兑现承诺、尊重边界、修复信任各加 0.1。明确失信、越界各减 0.1。范围 1～10。情绪好坏、精力、权重和强度不参与。
- 每人滚动 24 小时最多一次实际变分。30 天内按同一对象和规范化后的原因去重，改述同一事件仍可能漏判。沿用心情每日三次的写入配额，达到配额不追加关系变化。
- 实际变分才更新分数时间。旧备注保留原记录日期，可按长期认识更新一次。不得通过备注改分。旧记录不补算。
- 验证覆盖多人、重启、冷却、跨日、相同原因、上下文无关的低分、上限、未评分感受和非法参数。上线后还需观察真实模型是否恰当地识别事件。
