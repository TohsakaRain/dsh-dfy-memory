import { buildTimeline, renderTimeline } from './timeline.js';

export function registerPersonalTools(tool, f) {
  // ── 角色卡三件套（2026-11-30，1129 改造计划 第 1 项）─────────────────
  //
  // 边界（使用者 2026-11-29 定）：
  //   ① 只读**当前激活**那一张卡，读不到别的卡（roles\ 下还有傲娇助手/小鲸鱼等）
  //   ② 只写「## 二、我现在的样子」这一节，别的节、标题、文件头一律不许动
  //   ③ 每次写完备份 + 记账本，她能自己翻上次写了什么

  tool({
    name: 'dfy_role_read',
    readonly: true,
    description: '读你**现在这张**角色卡（全文 + 分节清单）。只能读当前激活的那张，读不到别的卡。'
      + '想看人格卡有没有被改过、或者想改「二、我现在的样子」之前先读一遍，用这个。',
    parameters: {},
    async execute() {
      const r = f.role.read();
      if (!r.ok) return `读角色卡失败：${r.error}`;
      const lines = [];
      lines.push(`【你现在这张卡】${r.name}（${r.chars} 字符）`);
      lines.push(`文件：${r.file}`);
      lines.push('');
      lines.push('分节：');
      for (const s of r.sections) lines.push(`  · ${s.heading}（${s.chars} 字符）`);
      lines.push('');
      lines.push(r.editable.heading
        ? `✅ 你能改的只有「${r.editable.heading}」这一节（现在 ${r.editable.chars} 字）。改它用 dfy_role_write。`
        : '⚠️ 没找到「## 二、我现在的样子」这一节，所以现在你改不了任何东西（要先让管理员确认卡结构）。');
      // 读完就记一笔"看过了"，消掉变更提醒
      try { f.role.markSeen(); } catch { /* 记不上不影响读 */ }
      lines.push('');
      lines.push('──── 全文 ────');
      lines.push(r.text);
      return lines.join('\n');
    },
  });

  tool({
    name: 'dfy_role_diff',
    readonly: true,
    description: '看你的角色卡自上次你看过之后改了什么：哪几节变了、各增减多少字。'
      + '老大改卡你随时可以检查；改的人是他，你只有知情权，没有否决权。',
    parameters: {},
    async execute() {
      const r = f.role.check();
      if (r.reason === 'no-role') return '读不到当前角色，查不了变更。';
      if (r.reason === 'stat-failed') return '角色卡文件读不了（可能刚被删或没权限）。';
      if (!r.changed) {
        return `角色卡没变（${r.name}，${r.to.size} 字节，最后改于 ${new Date(r.to.mtimeMs).toLocaleString('zh-CN')}）。`;
      }
      const lines = [];
      if (r.first) {
        lines.push(`第一次记录你的角色卡指纹：${r.name}（${r.to.size} 字节）。`);
        lines.push('以后它一变，我就能告诉你改了哪一节。');
      } else {
        const d = r.delta;
        lines.push(`【角色卡变了】${r.name}　${d >= 0 ? '+' : ''}${d} 字节`);
        lines.push(`上次看：${new Date(r.from.mtimeMs).toLocaleString('zh-CN')}（${r.from.size} 字节）`);
        lines.push(`现在　：${new Date(r.to.mtimeMs).toLocaleString('zh-CN')}（${r.to.size} 字节）`);
        lines.push('');
        // 按节比对：用当前版和"上次看过的"全文比不现实（只存了指纹），
        // 所以这里给的是"当前各节字数"，让她自己看哪节可疑；真正的 diff 要管理员那边看 git/备份。
        const cur = f.role.read();
        if (cur.ok) {
          lines.push('当前各节字数（和记忆里上一版对比）：');
          for (const s of cur.sections) lines.push(`  · ${s.heading}　${s.chars} 字符`);
        }
        lines.push('');
        lines.push('想读全文：dfy_role_read()');
      }
      try { f.role.markSeen(); } catch { /* 忽略 */ }
      return lines.join('\n');
    },
  });

  tool({
    name: 'dfy_role_write',
    description: '重写你角色卡里的「## 二、我现在的样子」这一节。**只能改这一节**，别的节、标题、文件头都不许动。'
      + '这一节是写你自己对自己的认知（每 2~4 周更新一次，不抄前面的卡、不写讨好人的那套）。'
      + '写完会备份并记一笔账，你以后能翻自己上次写了什么。',
    parameters: {
      text: { type: 'string', description: '这一节的新正文（50~3000 字）。只写正文，不要带「## 二、」标题' },
    },
    async execute(args) {
      const body = String(args?.text ?? '');
      const r = f.role.write(body);
      if (!r.ok) return `没写成：${r.error}`;
      try {
        f.role.ledger({
          at: new Date().toISOString(),
          role: r.name,
          section: '二、我现在的样子',
          charsBefore: r.charsBefore,
          charsAfter: r.charsAfter,
          delta: r.delta,
          sectionChars: r.sectionChars,
          backup: r.backup || '',
          newText: body.slice(0, 2000),
        });
      } catch { /* 账本写失败不影响正文 */ }
      return [
        `写好了 ✓ ${r.name} 的「二、我现在的样子」`,
        `这一节 ${r.sectionChars} 字　｜　整篇 ${r.charsBefore} → ${r.charsAfter} 字符（${r.delta >= 0 ? '+' : ''}${r.delta}）`,
        r.backup ? `旧版备份在：${r.backup}` : '（备份没写成，但正文已更新）',
        '账本记了一笔，你以后能翻自己上次写了什么。',
      ].join('\n');
    },
  });

  // ── 未完成事项（2026-11-30，1129 改造计划 第 4 项）──────────────────────
  //
  // 她说的：「答完就停，停在哪就停在哪。会话一断，中间那段就没了。」
  // 三个工具：记一条 / 收掉 / 看列表。**不做成闹钟**——只在挂满 3 小时且当天没提过时，
  // 在注入块里提一句（见 lib/unfinished.js 的 unfinishedNotice）。

  tool({
    name: 'dfy_task_pause',
    description: '记一条「没干完的事」：干到一半停下的、想接着弄的。'
      + '下次你醒来它会提醒你一句（挂满 3 小时后，一天最多提一次），不用自己记着。'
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
    description: '看某一天你都干了什么——把私聊、日记、作品、信箱、B站值班日报**合成一条时间线**。'
      + '不填 day 就是今天。想知道"我这天到底干了啥"、或者两个窗口各干了什么对不对得上时用。'
      + '只读，不动任何数据。\n'
      + '\n⭐ **什么时候该用它**（2026-12-01 老大问「怎么让她主动想到用」，选的是这条）：\n'
      + '  · **写日记之前**——尤其是打算在正文里写「上午/下午/晚上」的时候。\n'
      + '    日记带的 `## HH:MM` 是准的，正文里的时段是估的；估错了以后翻起来会把自己骗住。\n'
      + '    2026-12-01 就发生过：19:01 才醒，日记写成「上午写完第八回、下午补纪要」。\n'
      + '  · **对不上时间的时候**——记不清某件事是今天还是昨天、上午还是晚上；\n'
      + '  · **想确认今天有没有白过的时候**——看它比翻五个文件夹快。\n'
      + '\n⚠️ 它只给**日期 + 小时分钟**，不替你判断事情重不重要。时刻准、结论你下。',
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
      const tl = buildTimeline({ dataRoot, day });
      return renderTimeline(tl);
    },
  });
}
