import {createWritingCheck,writingFields} from './memory-writing.js';
import { isVague, tierOf, isSettled } from './memory-store.js';
import {pendingReview,recordOpinion} from './memory-review.js';

export function registerMemoryTools(tool, f) {
  const check = createWritingCheck(f);
  // ── 长期记忆（6）─────────────────────────────────────────────
  tool({
    name: 'dfy_memory_save',
    description: '先想一个月后还想记住哪一点。保存稳定事实、关系、成长或珍贵经历，没有就不写。先查重，同一主题有修正用 dfy_memory_update。允许感情和珍贵原话，不把一时情绪、一次选择或推测写成稳定事实。重读往事后形成的新理解可以另存，明确“当时发生了什么”和“我后来怎样理解”，保留旧经历，用 refs 标明事件和理解日期。短期任务和约定用 dfy_promise，过程交给摘要，心情细节写日记。',
    parameters: {
      ...writingFields,
      tier: {type:'string',description:'core 身份、根本关系、不可替代的经历或长期原则；important 稳定偏好、重要共同经历和成长；normal 允许淡忘的体验。临时计划不用 core。'},
      who: { type: 'string', description: '和谁有关（QQ 号或昵称）' },
      tags: { type: 'string', description: '标签，逗号分隔，如「约定,游戏」' },
      quote: { type: 'string', description: '可选：核实过的一句原话，拿不准就省略' },
      hook: {
        type: 'string',
        description: '可选的检索线索，24 字内，写独立可读的事实，不写评价。',
      },
      refs: { type: 'string', description: '逗号分隔的来源，如 事件:YYYY-MM-DD,理解:YYYY-MM-DD,记忆ID。保存时间自动记录。' },
      project: { type: 'string', description: '可选：这件事属于哪个作品/项目（如「白饭派」）。填了才能用 dfy_memory_settle 按项目一次性降级' },
      until: { type: 'string', description: '可选：这件事重要到什么时候，YYYY-MM-DD。过了这天自动按日常琐事淡忘（「这段时间重要」）。不填 = 没有期限' },
    },
    async execute(args,exec) {
      const {error,note=""} = check("save",args,exec?.agent);
      if (error) return error;
      const tags = String(args.tags ?? '').split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      const refs = String(args.refs ?? '').split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      const r = f.memory.add({
        text: args.text, tier: args.tier, who: args.who, tags, quote: args.quote, hook: args.hook, refs,
        project: args.project, until: args.until,
      });
      if (!r?.entry) return '没存成：记忆内容是空的。';
      const warned = !String(r.entry.hook ?? '').trim() && String(args.text ?? '').trim().length > 24
        ? '\n（没写钩子，淡忘后正文会退化成从开头截的一句——想让它以后还好翻的话，用 dfy_memory_update 补一个 hook）'
        : '';
      const timeboxed = r.entry.until ? `\n（这段重要到 ${r.entry.until}，过了按日常琐事淡忘）` : '';
      if (r.duplicate) return `这条已经记过了（${r.entry.id}），我把它更新了一下。${warned}${note}${timeboxed}`;
      return `记住了 ✓ ${r.entry.id} ［${r.entry.tier}］${r.entry.text}${warned}${note}${timeboxed}`;
    },
  });

  tool({
    name: 'dfy_memory_recall',
    readonly: true,
    description: '查身份、偏好、关系和长期经历。按问题直接选来源，无固定顺序：查当天经过用 dfy_context_get，原话或时间用 dfy_context_search 定位再用 dfy_context_raw 核实，感受查日记和情绪，履约查 dfy_promises，创作查作品库，淡忘的经历查 dfy_archive_search。命中相关记忆不等于核实细节，找不到原话只说大意。'
      + '不填 query 就按「最近+最重要」给你几条；填了 query 就按关键词找——命中任意一个词就算（OR），'
      + '命中越多排越前，每条还会带一句命中的原文。一个都没命中时会退化成按重要度给你三条，并标注「没有真正命中」。'
      + '⚠️ 查到就算想起来了：有效命中会记一次「想起来」，有留存原文的模糊条目会当场恢复并返回原文。',
    parameters: {
      review: {type:'boolean',description:'仅在受托整理旧记忆时设为 true，分批看待复核项，不增加召回次数。标记只供参考，尊重重要经历和情感。用 dfy_memory_update 的 review 提交意见。'},
      query: { type: 'string', description: '关键词，多个用空格分隔（OR 匹配：命中任意一个就出来，命中越多排越前）' },
      tier: { type: 'string', description: '只看某一层：core / important / normal' },
      limit: { type: 'number', description: '最多几条，普通查询默认 8，上限 50。review 默认 5，上限 10' },
    },
    async execute(args) {
      if(args.review===true) return JSON.stringify(pendingReview(f.paths,args.limit));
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
      + '仅在自行想起时使用，刚用 recall 有效命中的不用再强化。',
    parameters: { id: { type: 'string', description: '记忆 ID（dfy_memory_recall 返回行首的标识）' } },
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
    description: '沿用新增记忆的写法，有依据时修订同一主题。保留值得记住的事实和感情，省去逐步经过。保留历史事实和来源。观点变化要区分过去和现在，不将推测当事实。',
    parameters: {
      review: {type:'string',enum:['keep','revise','defer'],description:'整理旧记忆时必填。保留、建议修订或暂缓，仅提交意见，不改原文。修订可传 text 或 tier。不确定和有争议的内容留待核实。'},
      version: {type:'string',description:'提交复核意见须原样传入候选的 version。'},
      id: { type: 'string', description: '记忆 ID' },
      ...writingFields,
      tier: { type: 'string', description: 'core 身份与长期原则，important 稳定认识与重要经历，normal 可淡忘的体验' },
      tags: { type: 'string', description: '替换标签，逗号分隔' },
      quote: { type: 'string', description: '可选：换成另一句原话' },
      hook: { type: 'string', description: '可选：换一个钩子（≤24 字，淡忘后正文就只剩这一句）' },
      refs: { type: 'string', description: '可选：替换出处，逗号分隔' },
    },
    async execute(args,exec) {
      if(args.review!==undefined || args.version!==undefined) return recordOpinion(f.paths,args);
      const {error,note=""} = check("update",args,exec?.agent);
      if (error) return error;
      const tags = args.tags === undefined ? undefined : String(args.tags).split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      const refs = args.refs === undefined ? undefined : String(args.refs).split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      const r = f.memory.update(args.id, { text: args.text, tier: args.tier, tags, quote: args.quote, hook: args.hook, refs });
      if (!r) return `没找到这条记忆（${args.id}）。`;
      return `改好了：［${r.tier}］${r.text}${note}`;
    },
  });

  tool({
    name: 'dfy_memory_settle',
    description: '阶段结束后将匹配的非核心记忆按 normal 规则淡忘，保留正文和原等级。时长取决于当前配置。用 action=unsettle 撤销。作品设定保存在作品库，新认识按稳定性选择等级。',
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
        const shown = body.length > 300 ? `${body.slice(0, 300)}…（还有 ${body.length - 300} 字，本工具仅显示前 300 字）` : body;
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
