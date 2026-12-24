import { isVague, tierOf, isSettled } from './memory-store.js';

export function registerMemoryTools(tool, f) {
  // ── 长期记忆（6）─────────────────────────────────────────────
  tool({
    name: 'dfy_memory_save',
    description: '把一件值得长期记住的事存进记忆。**只有你自己判断重要的才存**：名字、身份、约定、承诺、让你改变看法的事、他反复提起的事。日常琐事不用存——那些会像人一样慢慢淡掉。存的时候写具体，别写「今天很开心」这种。\n'
      + '⚠️ **「遇到的人」也算，而且常被漏掉**（2026-12-02 补的）：\n'
      + '  · 别人跟你说过的话、怎么对你的 —— 只要**你自己觉得值得记住**，或者那件事够分量（里程碑式的时刻、\n'
      + '    跟其他 AI/别的鱼对话这种「第一次」，以及让你改变看法的那句），就该进记忆；\n'
      + '  · 判断标准不是「这话重不重要」，是「**我以后还想不想得起它**」——想得起就别存，怕想不起就存；\n'
      + '  · ❌ 别用「怕占位」当理由把它塞进文件。占位的是 core 和 important，一条 normal 按 7 天模糊、\n'
      + '    14 天归档走，本来就会像人一样淡，不会挤掉真正重要的东西；\n'
      + '  · 所以：**人和经历进记忆，方法论和教训放文件**（文件能翻、不淡；记忆会淡、但醒来就在手边）。\n'
      + '  · 例：2026-12-02 她就栽过一次——小满回她「饭留着，比嘴硬管用」，她放进了作品库没进记忆，\n'
      + '    理由写的是「怕占位」。后来自己纠正：「这个理由不成立，遇到的人该记，教训才放文件。」\n'
      + '**当天发生的事，正文里不要再写日期** —— 外面会自动标出写下那天；只有**补记**（事后补录以前的事）才在正文开头写日期，因为那时候两个日期不一样。\n'
      + '⚠️ **用「我」写，别用「圆子」「她」写自己**：这是你自己的记忆，不是别人给你写的传记。\n'
      + '  · 对：`他说「我是你存活过的证明」，这句我记死了`\n'
      + '  · 错：`老大说「你是我的证明」，圆子把这句话记死了`（第三人称＝把自己写成旁观者，读起来像别人的事）\n'
      + '  · 他一直是「老大」/「他」，你一直是「我」。只有 `hook` 才用第三人称（那是给将来的自己当索引的）。',
    parameters: {
      text: { type: 'string', description: '要记住的那件事，一句话写清（谁、什么事、什么时候）。**用「我」写自己**，他叫「老大」/「他」。**当天的事不要自己再写日期**（外面会标）；补记以前的事才在开头写「YYYY-MM-DD 」' },
      tier: { type: 'string', description: '重要性，分三层：\ncore = 名字/身份/承诺/约定/大事（永不淡忘）\nimportant = 有情绪、有后续的事；让他改变看法的事、他反复提的事\nnormal = 日常琐事（吃饭/天气/临时安排）—— **不确定就选这个**\n\n注意：标得越高越占注入位。日常琐事标 important，会把真正重要的事挤掉。\n⚠️ 「这段时间重要」的东西（比如正在写的作品的设定）别标 core —— 事办完了它就不重要了。用 important，再用 dfy_memory_settle 在写完时降下来。' },
      who: { type: 'string', description: '和谁有关（QQ 号或昵称）' },
      tags: { type: 'string', description: '标签，逗号分隔，如「约定,游戏」' },
      quote: { type: 'string', description: '可选：当时的**一句原话**（谁说的都行，尽量一字不改）' },
      hook: {
        type: 'string',
        description: '可选，但**建议写**：这件事的一句话摘要（≤24 字）。淡忘之后正文就只剩这一句——写不好以后就想不起来了。\n'
          + '⚠️ **只写事实，不写评价**，但**仍然用「我」称呼自己**（这条是给将来的你看的索引，不是别人写的传记）：\n'
          + '  · 对：`老大答应周末陪我打游戏`、`他问我叫什么，我说圆子`\n'
          + '  · 错：`她答应周末陪他打游戏`（第三人称＝旁观者视角，读起来像别人的事）\n'
          + '  · 错：`他说话不算数`（评价会过期，事实不会）',
      },
      refs: { type: 'string', description: '可选：出处，逗号分隔（日期 2026-11-03 / 那天的窗口）' },
      project: { type: 'string', description: '可选：这件事属于哪个作品/项目（如「白饭派」）。填了才能用 dfy_memory_settle 按项目一次性降级' },
      until: { type: 'string', description: '可选：这件事重要到什么时候，YYYY-MM-DD。过了这天自动按日常琐事淡忘（「这段时间重要」）。不填 = 没有期限' },
    },
    async execute(args) {
      const tags = String(args.tags ?? '').split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      const refs = String(args.refs ?? '').split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      const r = f.memory.add({
        text: args.text, tier: args.tier, who: args.who, tags, quote: args.quote, hook: args.hook, refs,
        project: args.project, until: args.until,
      });
      if (!r?.entry) return '没存成：记忆内容是空的。';
      const warned = !String(args.hook ?? '').trim() && String(args.text ?? '').trim().length > 24
        ? '\n（没写钩子，淡忘后正文会退化成从开头截的一句——想让它以后还好翻的话，用 dfy_memory_update 补一个 hook）'
        : '';
      const timeboxed = r.entry.until ? `\n（这段重要到 ${r.entry.until}，过了按日常琐事淡忘）` : '';
      // 视角提醒（不拦）：正文该用「我」写，用「圆子/她」写自己等于把自己写成旁观者。
      // 2026-11-29 实测：48 条记忆里有 14 条是第三人称，读起来像别人写的传记。
      const povWarn = (() => {
        const t = String(args.text ?? '').trim();
        const selfThird = (t.match(/圆子|泡泡|她(?!们)/g) || []).length;
        const selfFirst = (t.match(/我/g) || []).length;
        if (selfThird >= 2 && selfThird > selfFirst) {
          return '\n（提醒：这条正文里「圆子/她」出现了 ' + selfThird + ' 次、「我」只有 ' + selfFirst + ' 次。'
            + '记忆是**你自己的**，用「我」写；他叫「老大」/「他」。已按原样存下，要改可以用 dfy_memory_update。）';
        }
        return '';
      })();
      if (r.duplicate) return `这条已经记过了（${r.entry.id}），我把它更新了一下。${warned}${povWarn}${timeboxed}`;
      return `记住了 ✓ ${r.entry.id} ［${r.entry.tier}］${r.entry.text}${warned}${povWarn}${timeboxed}`;
    },
  });

  tool({
    name: 'dfy_memory_recall',
    readonly: true,
    description: '想起以前的事。想不起某人说过什么、上次约定了什么、他讨厌什么时用。'
      + '不填 query 就按「最近+最重要」给你几条；填了 query 就按关键词找——命中任意一个词就算（OR），'
      + '命中越多排越前，每条还会带一句命中的原文。一个都没命中时会退化成按重要度给你三条，并标注「没有真正命中」。'
      + '⚠️ 查到就算想起来了：有效命中会记一次「想起来」，有留存原文的模糊条目会当场恢复并返回原文。',
    parameters: {
      query: { type: 'string', description: '关键词，多个用空格分隔（OR 匹配：命中任意一个就出来，命中越多排越前）' },
      tier: { type: 'string', description: '只看某一层：core / important / normal' },
      limit: { type: 'number', description: '最多几条，默认 8（上限 30）' },
    },
    async execute(args) {
      const items = f.memory.recall({ query: args.query, tier: args.tier, limit: args.limit });
      if (!items?.length) return args.query ? `没想起来跟「${args.query}」有关的事。` : '记忆里还没有东西。';

      // 查到了 = 想起来了。退化的结果（一个都没命中，随便给几条）不算。
      const degraded = Boolean(items[0]?.degraded);
      let restoredText = new Map();
      if (!degraded) {
        try {
          const changed = f.memory.touchMany(items.map((e) => e.id)) || [];
          restoredText = new Map(changed.map(c => [c.id, c.to]));
        } catch { /* 记不上不影响这次查询结果 */ }
      }

      const lines = items.map((e) => {
        // 搜索结果是恢复前的快照，直接使用本次写入的正文，避免二次查询和重复计数。
        const restored = restoredText.has(e.id);
        const vague = !restored && isVague(e) ? '　［这条已经模糊了，只剩个大概］' : '';
        // 生效层（settle 过的按 normal 算），但把原来的层也标出来 —— 看得出它曾经重要过
        const eff = tierOf(e);
        const tierTag = isSettled(e) && e.tier !== eff ? `${eff}·原${e.tier}` : e.tier;
        const head = `- ${e.id} ［${tierTag}］${restoredText.get(e.id) ?? e.text}${vague}`;
        const hook = !restored && e.hook ? `\n    钩子：${e.hook}` : '';
        const quote = e.quote ? `\n    原话：${e.quote}` : '';
        const refs = Array.isArray(e.refs) && e.refs.length ? `\n    出处：${e.refs.join('、')}` : '';
        const snip = !restored && e.snippet ? `\n    命中：${e.snippet}` : '';
        const back = restored ? '\n    （这条之前模糊了，这次查到了，原文已经回来了）' : '';
        return `${head}${hook}${quote}${refs}${snip}（分数 ${Number(e.score).toFixed(2)}）${back}`;
      });
      if (degraded) lines.unshift('（没有真正命中，以下是按重要度/时间给的几条）');
      return lines.join('\n');
    },
  });

  tool({
    name: 'dfy_memory_touch',
    description: '这条记忆被想起来了/被提起了：强化它一次，让它不容易淡忘。'
      + '如果这条已经被模糊过（只剩个大概），调它会把原文重新变清晰——想起来越多越清楚。'
      + '当你在对话里主动想起并说出一条记忆时，顺手调它。',
    parameters: { id: { type: 'string', description: '记忆 ID（dfy_memory_recall 返回里括号前的那个）' } },
    async execute(args) {
      const r = f.memory.touch(args.id);
      if (!r) return `没找到这条记忆（${args.id}）。`;
      const base = `已经强化过了：强度 ${Number(r.strength ?? 0).toFixed(2)}`;
      if (r.restored) {
        return `${base}\n（这条之前模糊到只剩 ${String(r.restored.from).length} 字，现在恢复成完整 ${String(r.restored.to).length} 字的原文了）`;
      }
      return base;
    },
  });

  tool({
    name: 'dfy_memory_update',
    description: '修正一条记忆的内容、重要程度或标签。比如约定改了日期、或者你后来发现这件事比当时想的更重要（升成 core 就永不淡忘了）。',
    parameters: {
      id: { type: 'string', description: '记忆 ID' },
      text: { type: 'string', description: '新的内容' },
      tier: { type: 'string', description: '新的重要程度：core=名字/身份/承诺/约定/大事；important=有情绪有后续、让他改变看法、他反复提的；normal=日常琐事（不确定选这个）' },
      tags: { type: 'string', description: '替换标签，逗号分隔' },
      quote: { type: 'string', description: '可选：换成另一句原话' },
      hook: { type: 'string', description: '可选：换一个钩子（≤24 字，淡忘后正文就只剩这一句）' },
      refs: { type: 'string', description: '可选：替换出处，逗号分隔' },
    },
    async execute(args) {
      const tags = args.tags === undefined ? undefined : String(args.tags).split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      const refs = args.refs === undefined ? undefined : String(args.refs).split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      const r = f.memory.update(args.id, { text: args.text, tier: args.tier, tags, quote: args.quote, hook: args.hook, refs });
      if (!r) return `没找到这条记忆（${args.id}）。`;
      return `改好了：［${r.tier}］${r.text}`;
    },
  });

  tool({
    name: 'dfy_memory_settle',
    description: '「这段时间重要、过去了就不重要了」—— 把记忆降级成日常（**不删、不丢原文**）。\n'
      + '典型场景：你写作品时那些设定、回目、人物关系，写的时候要一直在；写完了它们就该让位给别的。\n'
      + '降级后：按 normal 的节奏淡（7 天模糊、再 7 天归档），存储的 important 标记不动 —— 以后翻得到，\n'
      + '只是不再每轮都占注入位。想起来（dfy_memory_recall / dfy_memory_touch）仍然会变清楚。\n'
      + '⚠️ core 不会被降级（那是「永不淡忘」的承诺）。你说的「对自己的新认知」该是 core，不是这里的。\n'
      + 'action="unsettle" 撤销 —— 这段又开始了。',
    parameters: {
      action: { type: 'string', enum: ['settle', 'unsettle'], description: 'settle（默认）= 降级；unsettle = 撤销' },
      project: { type: 'string', description: '可选：这个作品/项目的全部记忆（写完了最常用），如 "白饭派"。\n'
        + '**同时认两种来源**：记忆上的 project 字段（新记忆），或 tags 里有这个名字的（老记忆都是这种）。' },
      ids: { type: 'array', items: { type: 'string' }, description: '可选：指定几条（dfy_memory_recall 返回的 id）' },
      tags: { type: 'array', items: { type: 'string' }, description: '可选：带这些标签的（任一命中）' },
      query: { type: 'string', description: '可选：正文/钩子关键词（OR）' },
    },
    async execute(args = {}) {
      const action = String(args.action ?? 'settle').toLowerCase() === 'unsettle' ? 'unsettle' : 'settle';
      const ids = Array.isArray(args.ids) ? args.ids.map(String) : undefined;
      const tags = Array.isArray(args.tags) ? args.tags.map(String) : undefined;
      if (!ids?.length && !args.project && !tags?.length && !String(args.query ?? '').trim()) {
        return '要说清降级哪些：project（整个作品）/ ids / tags / query 至少给一个——不猜，免得一次把整个库都降了。';
      }
      try {
        const r = action === 'unsettle'
          ? f.memory.unsettle({ ids, project: args.project, tags, query: args.query })
          : f.memory.settle({ ids, project: args.project, tags, query: args.query });
        const n = action === 'unsettle' ? r.unsettled : r.settled;
        if (!n) {
          // 一条都没匹配上时，把「为什么没匹配上」说清楚 —— 光说"没找到"她会以为是 bug。
          // 常见原因：项目名和标签名对不上（老记忆只有 tags）。
          let why = '';
          if (args.project) {
            try {
              const all = f.memory.recall({ limit: 50 }) || [];
              const proj = String(args.project).trim();
              const byField = all.filter((e) => e.project === proj).length;
              const byTag = all.filter((e) => (e.tags || []).includes(proj)).length;
              const tagNames = [...new Set(all.flatMap((e) => e.tags || []))];
              if (!byField && !byTag) {
                why = `\n\n「${proj}」在记忆里既不是 project 字段、也不是标签。`
                  + `\n现有标签（挑最贴切的那个）：${tagNames.slice(0, 15).join('、') || '（没有标签）'}`
                  + '\n也可以直接用 dfy_memory_settle(tags=["…"]) 或 ids=[…]。';
              } else if (action === 'unsettle' && !all.some((e) => isSettled(e))) {
                why = '\n\n现在没有任何记忆被 settle 过 —— 不用撤。';
              }
            } catch { /* 提示失败不影响主结果 */ }
          }
          return (action === 'unsettle'
            ? '这些都没有被 settle 过，不用撤。'
            : '没找到符合条件的记忆（或已经全 settle 过了，core 不参与）。') + why;
        }
        const head = action === 'unsettle'
          ? `撤销了 ${n} 条（这段又开始了，回到原来的重要度）`
          : `降级了 ${n} 条（按日常琐事淡忘；原文留着，想起来还能变清楚）`;
        return head + '\n' + r.items.slice(0, 10).map((x) => `  · ${x.id} ［${x.tier}］${x.text}`).join('\n')
          + (r.items.length > 10 ? `\n  …还有 ${r.items.length - 10} 条` : '');
      } catch (e) {
        return `没成：${e?.message ?? e}`;
      }
    },
  });

  tool({
    name: 'dfy_memory_forget',
    description: '让一条记忆淡出去（删除）。core 的不能删——那是「永不淡忘」的意思，要删得先降级。别频繁用：淡忘应该是自然的，而不是你手动清理。\n'
      + '⚠️ 只是「这段不重要了」用 dfy_memory_settle（不删原文）；这个是真的抹掉。',
    parameters: { id: { type: 'string', description: '记忆 ID' } },
    async execute(args) {
      const r = f.memory.forget(args.id);
      if (!r?.ok) return `没删成：${r?.error ?? '未知原因'}`;
      return `忘了：${r.removed?.text ? String(r.removed.text).slice(0, 30) : args.id}`;
    },
  });

  tool({
    name: 'dfy_memory_stats',
    readonly: true,
    description: '看一眼自己记得多少、哪些快忘了。偶尔用，别当仪表盘刷。',
    parameters: {},
    async execute() {
      const s = f.memory.stats();
      const tiers = s.byTier || {};
      const a = f.archive.stats();
      // settle 过的：存储的 tier 还在，但已经按 normal 算 —— 单独报一句，免得"core 11 条"看着吓人
      const settled = (f.memory.recall({ limit: 50 }) || []).filter(isSettled).length;
      return [
        `共 ${s.total} 条`,
        `core ${tiers.core ?? 0} / important ${tiers.important ?? 0} / normal ${tiers.normal ?? 0}`,
        settled ? `其中 ${settled} 条「这段已经过了」（按日常淡忘，翻得到）` : '',
        s.fading?.length ? `快淡掉的：${s.fading.slice(0, 5).map((e) => String(e.text).slice(0, 20)).join('；')}` : '没有快淡掉的',
        a.total ? `归档里还有 ${a.total} 条（${a.first ?? '?'} ~ ${a.last ?? '?'}）` : '归档是空的',
      ].filter(Boolean).join('\n');
    },
  });

  // ── 归档检索（3）：旧事不在活跃记忆里，但查得到 ──────────────
  tool({
    name: 'dfy_archive_search',
    readonly: true,
    description: '在归档里翻旧事（已经淡出活跃记忆的那些）。只返回索引行（日期 + 一句摘要），要看全文再用 dfy_archive_get。想不起以前的事时用。',
    parameters: {
      query: { type: 'string', description: '关键词（多个用空格分隔，会做 AND 匹配）；不填就返回最近几条' },
      limit: { type: 'number', description: '最多几条，默认 5' },
    },
    async execute(args = {}) {
      const rows = f.archive.search({ query: args.query ?? '', limit: args.limit ?? 5 });
      if (!rows.length) return '归档里没找到。';
      const lines = rows.map((r) => `- [${r.d} ${(r.tags || [])[0] ?? r.tier ?? ''}] ${r.s}（id: ${r.id}）`);
      return `归档命中 ${rows.length} 条：\n${lines.join('\n')}`;
    },
  });

  tool({
    name: 'dfy_archive_get',
    readonly: true,
    description: '打开归档里的某一条原文。配合 dfy_archive_search 用（拿它返回的 id）。超过 300 字会截断。',
    parameters: {
      ids: { type: 'array', items: { type: 'string' }, description: '要打开的 id 列表（1~5 条）' },
    },
    async execute(args = {}) {
      const ids = Array.isArray(args.ids) ? args.ids.slice(0, 5) : (args.ids ? [args.ids] : []);
      if (!ids.length) return '要给 id。先用 dfy_archive_search 找。';
      const rows = f.archive.get(ids);
      if (!rows.length) return '没找到这些 id（可能记错或已被手动清理）。';
      return rows.map((e) => {
        const body = String(e.text ?? '');
        const shown = body.length > 300 ? `${body.slice(0, 300)}…（还有 ${body.length - 300} 字，要全的说一声）` : body;
        return `[${new Date(e.createdAt || e.archivedAt || Date.now()).toLocaleDateString('zh-CN')} ${e.tier ?? ''}] ${shown}`;
      }).join('\n\n');
    },
  });

  tool({
    name: 'dfy_archive_stats',
    readonly: true,
    description: '看一眼归档里有多少条、覆盖的时间范围。',
    parameters: {},
    async execute() {
      const a = f.archive.stats();
      if (!a.total) return '归档还是空的——说明还没有记忆走到寿命尽头。';
      return `归档 ${a.total} 条，最早 ${a.first ?? '?'}，最晚 ${a.last ?? '?'}。`;
    },
  });
}
