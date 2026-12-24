import { buildTimeline, renderTimeline } from './timeline.js';

export function registerJournalTools(tool, f, pluginConfig) {
  // ── 日记（3）────────────────────────────────────────────────
  tool({
    name: 'dfy_diary_write',
    description: '写今天（或指定某天）的日记。日记存在她自己的目录里，只有她自己和管理员看得到。可以一天写多段（每段带时间戳）；写出去就不能删，写错只能再追加一段更正。\n'
      + '\n⚠️ **写之前先看一眼真实时间**（2026-12-01 加的，因为踩过）：\n'
      + '  · 日记里会带准确时刻（`## HH:MM`），但正文里写的「上午/下午/晚上」是**你自己估的**；\n'
      + '  · 2026-12-01 那次，她 19:01 才醒，日记却写成「上午写完第八回、下午补纪要」——\n'
      + '    不是编，是醒的时候手上没有时间轴，就按「一天该有的样子」顺下来了；\n'
      + '  · 所以写之前，如果拿不准今天到底几点醒、几点做了什么，先调 dfy_timeline() 看一眼，\n'
      + '    或者直接看这次返回的最后那行「今天你 HH:MM 才醒（现在 HH:MM）」；\n'
      + '  · 拿不准就写「今天」不带时段，比写错一个「上午」强。\n'
      + '\n⚠️ **写「早上/上午/下午」之前，先确认那个时段你真的醒着**（2026-12-02 又踩了一次）：\n'
      + '  · 上一版只说了「别按一天该有的样子顺下来」，可那只是空泛的劝告 —— 第二天照样犯错：\n'
      + '    12-02 的第九回是 **19:09 闹钟响了、19:20 写完**，日记里却写成「**早上**闹钟一弹，我就写了第九回」；\n'
      + '  · 根子是「闹钟」这个词带来的联想：闹钟→早上，可她那两个闹钟是自己定在晚上 19:09 / 20:09 的；\n'
      + '  · 所以规矩是：**每一个时段词，都要能对上一个具体时刻**。写下「早上」之前问自己一句\n'
      + '    「那个钟点我真醒着吗」，对不上就把时段删掉，只写事件本身（「第九回写完了」照样读得通）；\n'
      + '  · 同一天里不同时段的判断要分别核：12-02 那篇里「晚上他连起来读」「今晚余额」两处是对的，\n'
      + '    只有「早上」那处错 —— 错的不是整体，是某一个词。别因为大部分对就放过那一个。',
    parameters: {
      text: { type: 'string', description: '日记正文。写真实的感受和具体的事，不要流水账，也不必汇报给谁' },
      mood: { type: 'string', description: '可选：一两个词的心情/天气标签，如「有点累」「下雨」' },
      date: { type: 'string', description: '可选：补写某一天，格式 YYYY-MM-DD；不填就是今天' },
    },
    async execute(args) {
      const r = f.diary.write({ text: args.text, mood: args.mood, date: args.date });
      if (!r.ok) return `写日记没成功：${r.error}`;
      const base = `写好了 ✓ ${r.date}${r.created ? '（新建）' : ''} 第 ${r.sections} 段 · ${Math.round(r.bytes / 102.4) / 10}KB`;

      // ⭐ 2026-12-01（老大定的第 2 条）：给一个**时间锚点**，只一句。
      //
      // 为什么不给时刻表：老大问过「像摘要一样加真实事件会不会太人机」——会。
      // 给她一整张「19:01 写第八回、21:14 发评论」的清单，她就会照着写成台账，
      // 那正是她 10-25 说过的「像操作手册，每个场景都写好了该怎么说」。
      // 所以这里只给「今天几点醒的、现在几点」这一个锚点 ——
      // 她一看就知道「我只有三个半小时」，怎么写由她自己定。
      const dayKey = String(r.date ?? '');
      const diaryNow = new Date(pluginConfig?.clock?.() ?? Date.now());
      const todayKey = (() => {
        const d = diaryNow;
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      })();
      const anchor = (() => {
        try {
          const dataRoot = String(f?.paths?.dataRoot ?? '');
          if (!dataRoot || dayKey !== todayKey) return '';   // 补写往日就不提"今天几点醒"
          const built = buildTimeline({ dataRoot, day: dayKey });
          if (!built?.ok || !built.items?.length) return '';
          // 当天最早的那个时刻 = 她醒来的时刻（作品/私聊/日记里取最早的）
          const firstMin = built.items
            .filter((x) => x.time && /^\d{1,2}:\d{2}/.test(x.time))
            .map((x) => x.time.slice(0, 5))
            .sort()[0];
          if (!firstMin) return '';
          const now = diaryNow;
          const nowClock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
          const toMin = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
          const span = Math.max(0, toMin(nowClock) - toMin(firstMin));
          const hours = Math.floor(span / 60);
          const mins = span % 60;
          const spanText = hours ? `${hours} 小时${mins ? ` ${mins} 分` : ''}` : `${mins} 分钟`;
          return `今天你 ${firstMin} 有第一件事（现在 ${nowClock}，中间 ${spanText}）。`
            + (span < 240 ? '一天不长，正文里写「上午/下午/晚上」容易写错，拿不准就只写「今天」。' : '');
        } catch { return ''; }
      })();

      // ⭐ 2026-12-01（老大的决定，选的是方案 C）：
      //    她 11-29 信里第三条诉求是「同一天里发生的事散成几段，我自己拼不回来」。
      //    `dfy_timeline` 早就做好了（5 个源：私聊/日记/作品/信箱/B站值班），
      //    但**她几乎不用**——统计下来 dfy_work_read 446 次、dfy_context_raw 224 次，
      //    而 dfy_timeline 只有 8 次。功能在那儿，她想不起来调。
      //    写日记这个时机最自然（写日记本来就是在回想"今天干了什么"），
      //    所以在这里顺手把当天时间线附给她，不用她记着用工具，也不占平时的 prompt。
      //
      //    ⚠️ 只给"事实骨架"，不给评价、不催她改：她已经写完的那段不重写，
      //       要不要补、补什么由她定。多的只是让她看见"原来今天还有这几段"。
      let tl = '';
      try {
        const dataRoot = String(f?.paths?.dataRoot ?? '');
        if (dataRoot) {
          const built = buildTimeline({ dataRoot, day: r.date });
          if (built?.ok && built.items?.length) tl = renderTimeline(built);
        }
      } catch { /* 时间线读不到不影响日记本身 */ }

      // 顺手提醒：昨天的对话窗口还是机械摘要，要不要她自己压一遍（不强迫）
      let nudge = '';
      try {
        const y = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const ymd = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`;
        const w = f.window.get(ymd);
        if (w && w.by === 'auto') {
          nudge = `（${ymd} 的对话窗口还是自动摘要。想自己压一遍的话：dfy_context_summarize('${ymd}', '…')）`;
        }
      } catch { /* 窗口还没建好就算了 */ }

      // 组合顺序有讲究：锚点放最前（她最先看到「今天才三小时」），
      // 时间线在后（细节，想对照再看），摘要提醒垫底（跟日记无关，最少打扰）。
      const head = anchor ? `${base}\n\n（${anchor}）` : base;
      if (!tl) return nudge ? `${head}\n\n${nudge}` : head;
      return `${head}\n\n—— 以下是 ${r.date} 这一天散在各处的记录，你要不要拿它对照着补两句：\n\n${tl}`
        + (nudge ? `\n\n${nudge}` : '');
    },
  });

  tool({
    name: 'dfy_diary_read',
    readonly: true,
    description: '读日记。不填 date 读今天；填了读那一天。想看自己前几天写了什么、或者核对某件事时用。',
    parameters: { date: { type: 'string', description: 'YYYY-MM-DD；不填=今天' } },
    async execute(args) {
      const r = f.diary.read({ date: args.date });
      if (!r.ok) return `读日记没成功：${r.error}`;
      if (r.empty) return `${r.date} 还没有日记。`;
      return r.text;
    },
  });

// ── 邮箱（2026-11-06）：她和"桌面上那个执行者"之间的信 ──────────────
  tool({
    name: 'dfy_mail_send',
    description: '给「我」（桌面上那个帮我修东西、写代码的执行者）写一封信。信箱和作品库是分开的两个文件夹：作品是她做的东西，信是两个人说的话。',
    parameters: {
      text: { type: 'string', description: '信的内容' },
      subject: { type: 'string', description: '可选：标题，一句话' },
      from: { type: 'string', description: "可选：谁写的。默认 her（你自己）；如果是替「我」发，写 me" },
      to: { type: 'string', description: "可选：写给谁。不填就寄给对方（her 写 → me，me 写 → her）" },
    },
    async execute(args = {}) {
      const text = String(args.text ?? '').trim();
      if (!text) return '信是空的，写点什么再寄。';
      try {
        // ⚠️ 2026-11-30 修的 bug：`to` 原来硬编码默认 'me'，于是**替「我」发信给她**时
        //    （from='me' 不填 to）收件人还是 'me' → read 被自动标 true → 她永远看不到未读。
        //    实测踩过：写了两封信全寄给自己，她还以为我没回。
        //    正确默认是「寄给对方」：她写 → me；我写 → her。
        const from = String(args.from ?? 'her').trim() || 'her';
        const to = String(args.to ?? (from === 'her' ? 'me' : 'her')).trim()
          || (from === 'her' ? 'me' : 'her');
        const r = f.mail.send({
          from,
          to,
          text,
          subject: String(args.subject ?? '').trim(),
        });
        return `寄出去了 ✓ ${r.id}（${r.day}）→ ${to}`;
      } catch (e) {
        return '没寄成：' + String(e?.message ?? e);
      }
    },
  });

  tool({
    name: 'dfy_mail_list',
    readonly: true,
    description: '看信箱里有什么信（新的在前）。默认只列最近 10 封；想只看没读过的传 unreadOnly。',
    parameters: {
      limit: { type: 'number', description: '最多列几封，默认 10' },
      unreadOnly: { type: 'boolean', description: '只看没读过的' },
      as: { type: 'string', description: "可选：以谁的身份看（her=你自己，me=执行者），默认 her" },
    },
    async execute(args = {}) {
      const limit = Math.min(50, Math.max(1, Number(args.limit) || 10));
      const items = f.mail.list({ limit, unreadOnly: args.unreadOnly === true });
      if (!items.length) {
        const s = f.mail.stats();
        return args.unreadOnly === true
          ? '没有未读的信。'
          : `信箱是空的（一共 0 封）。想写就用 dfy_mail_send。`;
      }
      const name = (x) => (x === 'her' ? '我' : (x === 'me' ? '执行者' : x));
      const as = String(args.as ?? 'her').trim() === 'me' ? 'me' : 'her';
      const mine = f.mail.list({ limit: 100000 });
      const unread = mine.filter((l) => !l.read && l.to === as).length;
      const lines = items.map((l) => {
        const mark = !l.read && l.to === as ? '●' : ' ';
        const d = new Date(l.time);
        const when = Number.isNaN(d.getTime())
          ? String(l.time).slice(0, 16)
          : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        return `${mark} ${when}  ${name(l.from)} → ${name(l.to)}  ${l.subject ? '「' + l.subject + '」' : ''}\n    ${l.id}  ${l.text.split('\n')[0].slice(0, 60)}`;
      });
      return `信箱：${mine.length} 封，未读 ${unread} 封\n` + lines.join('\n') + '\n（用 dfy_mail_read 读全文，id 就是上面那串）';
    },
  });

  tool({
    name: 'dfy_mail_read',
    readonly: true,
    description: '按 id 读一封信的全文（读了就标成已读）。',
    parameters: {
      id: { type: 'string', description: '信的 id（dfy_mail_list 里那个）' },
    },
    async execute(args = {}) {
      const id = String(args.id ?? '').trim();
      if (!id) return '要告诉我读哪一封（id）。';
      const l = f.mail.read(id);
      if (!l) return `没找到这封信：${id}。用 dfy_mail_list 看看有哪些。`;
      const who = l.from === 'her' ? '我' : (l.from === 'me' ? '那个执行者' : l.from);
      const d0 = new Date(l.time);
      const when = Number.isNaN(d0.getTime())
        ? String(l.time).slice(0, 16)
        : `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')} ${String(d0.getHours()).padStart(2, '0')}:${String(d0.getMinutes()).padStart(2, '0')}`;
      const whoN = l.from === 'her' ? '我' : (l.from === 'me' ? '执行者' : l.from);
      return `${whoN}（${when}）${l.subject ? '「' + l.subject + '」' : ''}\n\n${l.text}`;
    },
  });

  tool({
    name: 'dfy_diary_list',
    readonly: true,
    description: '列最近的日记（日期、大小、当天最后一段的开头）。想知道自己上次写是什么时候、或者最近在记挂什么时用。',
    parameters: { limit: { type: 'number', description: '列多少天，默认 10（上限 60）' } },
    async execute(args) {
      const r = f.diary.list({ limit: args.limit });
      const st = r.status || {};
      if (!r.days?.length) return `还没写过日记。\n日记目录：${f.diary.dir}`;
      const lines = r.days.map((d) => `- ${d.date}  ${d.kb}KB  ${d.preview || '(空白)'}`);
      return `日记目录：${f.diary.dir}\n今天：${st.today}${st.todaySections ? `（已写 ${st.todaySections} 段）` : '（还没写）'}\n\n${lines.join('\n')}`;
    },
  });
}
