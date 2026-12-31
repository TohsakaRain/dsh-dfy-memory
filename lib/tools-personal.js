import { buildTimeline, renderTimeline } from './timeline.js';

function registerRoleTools(tool,role){
  const version={type:'string',description:'刚读取的插件卡 version，冲突需重读'};
  const revision={type:'integer',description:'历史版本号'};
  const section={type:'string',description:'当前授权章节 id'};
  const ref={id:{type:'string',description:'个人档案条目 ID'},version:{type:'integer',description:'档案确切版本号'}};
  const publish={type:'object',description:'选取自述卡版本发布到当前卡指定章节',required:['id','version','cardId'],
    properties:{...ref,cardId:{type:'string',description:'当前插件卡 id'},
      excerpt:{type:'string',description:'可选，原文连续片段 50～3000 字，无标题。不填选整篇'},
      images:{type:'array',description:'可选，最多 8 张设定图确切版本，省略沿用单图关联，空数组不关联',
        items:{type:'object',properties:ref,additionalProperties:false,required:['id','version']}}}};
  tool({name:'dfy_role_read',readonly:true,parameters:{},
    description:'只读当前插件角色卡、章节权限和版本历史。不访问 Bridge 卡。',
    execute:()=>role.tool({action:'read'})});
  tool({name:'dfy_role_diff',readonly:true,parameters:{version,revision,section,publish},
    description:'比较插件卡历史 revision。或传 version、section、publish 预览自述卡发布，核对差异及图片，取得 proof。',
    execute:({version,revision,section,publish})=>publish!==undefined&&revision!==undefined?
      {ok:false,error:'请选择历史对比或发布预览'}:
      role.tool({action:publish===undefined?'diff':'previewPublish',version,revision,section,publish})});
  tool({name:'dfy_role_write',parameters:{version,revision,
    section,publish,proof:{type:'string',description:'刚从 dfy_role_diff 获得的发布校验值'},
    text:{type:'string',description:'新正文 50～3000 字，不含标题。恢复时不填'}},
    description:'只改插件卡授权章节。选 text 写入、revision 恢复，或原样提交发布预览的 version、section、publish 和 proof。不会切换注入。',
    execute:({version,section,text,revision,publish,proof})=>{
      if([text,revision,publish].filter(v=>v!==undefined).length!==1 || (publish===undefined)!==(proof===undefined))
        return {ok:false,error:'请选择写入、恢复或带校验值的发布'};
      return role.tool({action:publish!==undefined?'publish':revision===undefined?'write':'restore',
        version,section,text,revision,publish,proof});
    }});
}

export function registerPersonalTools(tool, f) {
  registerRoleTools(tool,f.role);
  // ── 未完成事项（2026-11-30，1129 改造计划 第 4 项）──────────────────────
  //
  // 她说的：「答完就停，停在哪就停在哪。会话一断，中间那段就没了。」
  // 三个工具：记一条 / 收掉 / 看列表。**不做成闹钟**——只在挂满 3 小时且当天没提过时，
  // 在注入块里提一句（见 lib/unfinished.js 的 unfinishedNotice）。

  tool({
    name: 'dfy_task_pause',
    description: '记一条「没干完的事」：干到一半停下的、想接着弄的。'
      + '仅用于中断后的续做线索，不设闹钟。明确约定和周期计划用 dfy_promise。'
      + '做完用 dfy_task_close(id, "done")，不做了用 "dropped"。',
    parameters: {
      what: { type: 'string', description: '哪件事没干完（一句话，200 字以内）' },
      why: { type: 'string', description: '可选：卡在哪了 / 为什么停的' },
      resume: { type: 'string', description: '可选：下次从哪接着弄（写具体点，比如"从 3:00 接着剪"）' },
    },
    async execute(args) {
      const r = f.unfinished.add({ what: args?.what, why: args?.why, resume: args?.resume });
      if (!r.ok) return `没记上：${r.error}`;
      return `记下了 ✓ ${r.item.id}「${r.item.what}」\n现在挂着 ${r.activeCount} 条没干完的。`
        + (r.item.resume ? `\n下次从这儿接着弄：${r.item.resume}` : '');
    },
  });

  tool({
    name: 'dfy_task_close',
    description: '收掉一条没干完的事：做完了传 "done"，不做了传 "dropped"。'
      + '不删——挪进历史，你以后能翻"我推掉过什么"。',
    parameters: {
      id: { type: 'string', description: '事项 id（dfy_task_list 里那个，如 u_1）' },
      outcome: { type: 'string', description: '"done"（做完了）或 "dropped"（不做了）；不填默认 done' },
      note: { type: 'string', description: '可选：一句话交代（比如"推掉了，那天太忙"）' },
    },
    async execute(args) {
      const outcome = String(args?.outcome ?? 'done').trim().toLowerCase() === 'dropped' ? 'dropped' : 'done';
      const r = f.unfinished.close(args?.id, outcome, args?.note);
      if (!r.ok) return `没收成：${r.error}`;
      return `收掉了 ✓「${r.closed.what}」（${outcome === 'done' ? '做完' : '不做了'}，挂了 ${r.closed.days} 天）\n还挂着 ${r.activeCount} 条。`;
    },
  });

  tool({
    name: 'dfy_task_list',
    readonly: true,
    description: '看现在挂着哪些没干完的事（按"停得最久"排，最容易忘的在前）。',
    parameters: {},
    async execute() {
      const r = f.unfinished.list();
      if (!r.active.length) return '现在没有挂着的未完成事项。';
      const lines = [`挂着 ${r.active.length} 条没干完的：`];
      for (const x of r.active) {
        const days = Math.round((Date.now() - Number(x.startedAt || Date.now())) / 86400000 * 10) / 10;
        lines.push(`  · ${x.id}　${x.what}　（停了 ${days} 天${x.why ? `，卡在：${x.why}` : ''}）`);
        if (x.resume) lines.push(`      下次接着：${x.resume}`);
      }
      if (r.historyCount) lines.push(`\n（历史里还有 ${r.historyCount} 条收掉的）`);
      return lines.join('\n');
    },
  });

  // ── 跨会话时间线（2026-11-30，1129 改造计划 第 5 项）─────────────────────
  //
  // 她说的：「同一天里发生的事，散成几段，我自己拼不回来。」
  // 数据本来就共享，这里只是给一个**一次读全**的入口。**只读、按需查、不进注入**。

  tool({
    name: 'dfy_timeline',
    readonly: true,
    description: '按本机日期汇总可用的私聊、日记、作品、信箱和 B 站值班记录，默认今天。写日记或核对时段时参考，记录时间未必等于事件发生时间，缺少记录也不能断言没发生。',
    parameters: {
      day: { type: 'string', description: 'YYYY-MM-DD；不填=今天' },
    },
    async execute(args) {
      const day = String(args?.day ?? '').trim() || undefined;
      // ⚠️ 2026-11-30 修的 bug：这里原来写 `paths.memoryDir`，但 registerTools 的作用域里
      //    没有 `paths`（那是插件入口里的局部变量，只有 facade `f` 能拿到）。
      //    结果是这个工具一调就抛 ReferenceError: paths is not defined —— 自检没测到，
      //    因为它只验证「工具注册了」，没真调过 timeline。现在改成走 facade。
      const dataRoot = String(f?.paths?.dataRoot ?? '');
      if (!dataRoot) return '时间线暂时不可用：拿不到数据根目录（facade.paths.dataRoot 为空）。';
      const tl = buildTimeline({ dataRoot, day,
        chat: f.chatJournal ? (f.chatArchive ?? {journal:true}) : undefined });
      return renderTimeline(tl);
    },
  });
}
