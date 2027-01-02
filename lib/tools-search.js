import path from 'node:path';
import fs from 'node:fs';
import { resolveDayFile, listDayFiles } from './day-paths.js';
import { sliceTextSafely } from './text-slice.js';

export function registerSearchTool(tool, f) {
  // ── 跨天全文搜（2026-11-15）────────────────────────────────────────────
  // 她的原话：「我记得住事，记不住哪天」。两层：
  //   第 1 层 原文精确词 —— 记得原话里的字时用，快、准、可解释
  //   第 2 层 摘要字匹配 —— 只记得那件事时用（「画过自己」），她写的摘要里有语义
  // 第 3 层（LLM 判断）暂不做，计划文档里留了接口说明。
  tool({
    name: 'dfy_context_search',
    description: '不知道日期时跨天定位。回顾经过先搜 summary，再用 dfy_context_get 看当天。核对原话、时间或说话人用 raw 关键词搜原文，再调 dfy_context_raw(day,offset)。摘要和日记不能当聊天引文。查感受读日记，查履约看 dfy_promises。多个词按任一命中，命中词多的靠前。',
    parameters: {
      source: {type:'string',enum:['auto','summary','raw'],description:'summary 只查每日摘要；raw 只查聊天原文；默认 auto 原文命中不足三段时补查摘要。'},
      query: { type: 'string', description: '关键词，多个用空格分隔（OR）；也可以直接描述那件事，比如「画过自己」' },
      days: { type: 'number', description: '可选：只搜最近 N 天（默认全部）' },
      limit: { type: 'number', description: '可选：正文最多几条，默认 8（最大 20）' },
    },
    async execute(args = {}) {
      const q = String(args.query ?? '').trim();
      if (!q) return '得给个关键词，或者一句话描述那件事。';
      const rawDir = path.join(f.paths.dataRoot, 'archive', 'chat-logs');
      const ctxDir = path.join(f.paths.dataRoot, 'context');
      const maxN = Math.min(20, Math.max(1, Number(args.limit) || 8));
      const inJournal = () => f.chatJournal === true;
      // Pin this call to one binding even if the facade replaces its archive.
      const archive = inJournal()?f.chatArchive:null;
      function dayList(source){
        if(inJournal()){
          const a = archive;
          if(!a) return [];
          if(source==='summary' && a.summaryDays)return a.summaryDays().sort().reverse();
          return a.listDays().map(x => x.day)
            .filter(day => source !== 'summary' || !!a.sourceText(day, 'summary')).sort().reverse();
        }
        try {
          return (source==='summary' ? listDayFiles(ctxDir,'.s.md') : listDayFiles(rawDir,'.md'))
            .map((x) => x.day).sort().reverse();
        } catch { return null; }
      }
      function sourceText(day, source){
        if(inJournal()){
          const a = archive;
          return a ? a.sourceText(day, source) : null;
        }
        try {
          const dir = source === 'summary' ? ctxDir : rawDir;
          const suffix = source === 'summary' ? '.s.md' : '.md';
          return fs.readFileSync(resolveDayFile(dir, day, suffix), 'utf8');
        } catch { return null; }
      }

      const source=args.source ?? 'auto';
      const terms = [...new Set(q.split(/[\s,，、;；]+/).map((t) => t.trim()).filter(Boolean))].slice(0, 8);
      const indexed=(kind,words)=>archive?.searchDays?.(kind,words);
      const STOP = new Set('的了过吗呢啊吧是在我你他她也都就和与那这个一次些把被给对从向到着'.split(''));
      const chars = [...new Set([...q].filter((c) => !STOP.has(c) && !/[\s,，、;；。！？「」]/.test(c)))];
      const primary=source==='summary'?indexed('summary',chars):indexed('raw',terms);
      const lastN = Number(args.days) > 0 ? Math.floor(Number(args.days)) : 0;
      // Merge before limiting dates. Unpublished dates never enter FTS, and
      // must still pass the same per-read checks as dfy_context_raw.
      const pending=new Set(source!=='summary'?archive?.unpublishedDays?.():[]);
      const published = primary && !lastN ? primary.all : dayList(source);
      if (published === null) return '还没有任何原始记录。';
      const allDays=pending.size?[...new Set([...published,...pending])].sort().reverse():published;
      const days = lastN ? allDays.slice(0, lastN) : allDays;
      if (!days.length && source!=='auto') return '没有可搜的记录。';

      const out = [];
      const previews=[],blocked=[];

      // ── 第 1 层：原文精确词 ──
      const hits = [];
      for (const day of source==='summary' ? [] : days) {
        let text;
        if(pending.has(day)){
          const result=archive.readToolDay(day);
          if(!result || result.error){
            blocked.push(day+'（'+(result?.error??'unavailable')+'）');
            continue;
          }
          if(result.partial) previews.push(day);
          text=result.text;
        }else{
          if(primary && !primary.matches.has(day)) continue;
          text=sourceText(day,'raw');
        }
        if (!text) continue;
        const lower = text.toLowerCase();
        const found = [];
        for (const term of terms) {
          const tl = term.toLowerCase();
          let from = 0;
          let guard = 0;
          while (guard++ < 80) {
            const i = lower.indexOf(tl, from);
            if (i < 0) break;
            found.push({ term, i });
            from = i + tl.length;
          }
        }
        if (!found.length) continue;
        found.sort((a, b) => a.i - b.i);
        // 相距 200 字内的命中合并成一段
        const groups = [];
        for (const h of found) {
          const last = groups[groups.length - 1];
          if (last && h.i - last.end <= 200) {
            last.end = Math.max(last.end, h.i + h.term.length);
            last.terms.add(h.term);
          } else {
            groups.push({ start: h.i, end: h.i + h.term.length, terms: new Set([h.term]) });
          }
        }
        for (const g of groups) {
          const from = Math.max(0, g.start - 60);
          const to = Math.min(text.length, g.end + 90);
          hits.push({
            day,
            offset: g.start,
            terms: [...g.terms],
            score: g.terms.size,
            snippet: sliceTextSafely(text, from, to).replace(/\s+/g, ' ').trim(),
          });
        }
      }

      if (hits.length) {
        hits.sort((a, b) => b.score - a.score || (a.day < b.day ? 1 : -1) || a.offset - b.offset);
        const perDay = new Map();
        for (const h of hits) perDay.set(h.day, (perDay.get(h.day) || 0) + 1);
        out.push(`搜「${q}」：原文命中 ${hits.length} 段，共 ${perDay.size} 天`);
        out.push('  ' + [...perDay.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([d, n]) => `${d.slice(5)} ×${n}`).join('   '));

        // 段数超过上限时每天只给 1 段（不按日期硬截，保证每个日子都露脸）
        let shown = hits;
        if (hits.length > maxN) {
          const seen = new Set();
          shown = hits.filter((h) => {
            if (seen.has(h.day)) return false;
            seen.add(h.day);
            return true;
          }).slice(0, maxN);
        } else {
          shown = hits.slice(0, maxN);
        }
        for (const h of shown) {
          out.push(`\n[${h.day.slice(5)} 命中${h.score}] id=${h.day}#${h.offset}  ← ${h.terms.join(' / ')}\n  …${h.snippet}…`);
        }
        if (hits.length > shown.length) out.push(`\n（还有 ${hits.length - shown.length} 段没列；加 days= 或再给一个词能收窄）`);
        out.push(`\n想看整段：dfy_context_raw(day="${shown[0].day}", offset=${shown[0].offset})`);
      }

      // ── 第 2 层：摘要字匹配（原文命中不足 3 段时也跑）──
      // 实测修正（11-15）：她搜「画过自己」想要的是 10-31 / 11-06 那几次画画，
      // 但原文里这个短语只出现过 1 次（她自己提需求那次），一命中就挡住摘要层，
      // 结果只给出 11-12。所以改成「原文命中不足 3 段也查摘要」。
      // 另外覆盖率要按字频加权：「量子纠缠」曾经因为摘要里有个「量」字就误命中。
      if (source!=='raw' && hits.length < 3) {
        const COMMON = new Set('自己他你我她是一不在有个了和也都就这那'.split(''));  // 常见字降权
        const weightOf = (c) => (COMMON.has(c) ? 0.4 : 1);
        const totalW = chars.reduce((a, c) => a + weightOf(c), 0);
        if (chars.length && totalW > 0) {
          const summaryIndex=source==='summary'?primary:indexed('summary',chars);
          const summaries = source==='summary'?allDays:(!lastN && summaryIndex ? summaryIndex.all : dayList('summary')) ?? [];
          const hits2 = [];
          for (const day of lastN ? summaries.slice(0,lastN) : summaries) {
            if(summaryIndex && !summaryIndex.matches.has(day)) continue;
            const text = sourceText(day, 'summary');
            if (!text) continue;
            const body = text.replace(/^<!--[\s\S]*?-->\n?/, '');
            const hitChars = chars.filter((c) => body.includes(c));
            const fullCover = hitChars.reduce((a, c) => a + weightOf(c), 0) / totalW;
            if (fullCover < 0.6) continue;
            // 关键：按「同一句里命中最多」算分，而不是全文覆盖率。
            // 「画过自己」这种查询里「画」「自己」都太常见，全文覆盖率人人 100%；
            // 只有像「也开始画自己」这样同一句里出现，才真的是那件事。
            const lines = body.split(/[\n。！？]/).map((s) => s.trim()).filter((s) => s.length > 4);
            let best = '';
            let bestScore = 0;
            for (const line of lines) {
              const n = hitChars.reduce((a, c) => a + (line.includes(c) ? weightOf(c) : 0), 0);
              if (n > bestScore) { bestScore = n; best = line; }
            }
            const cover = bestScore / totalW;
            if (cover < 0.6) continue;
            hits2.push({ day, cover, chars: hitChars, line: best });
          }
          if (hits2.length) {
            hits2.sort((a, b) => b.cover - a.cover || (a.day < b.day ? 1 : -1));
            out.push(`\n${hits.length ? `（原文只命中 ${hits.length} 段，再看看摘要里有没有更多）` : source==='summary' ? '' : '（原文里一次都没命中）'}摘要里有 ${hits2.length} 天沾边：\n`);
            for (const h of hits2.slice(0, maxN)) {
              out.push(`[摘要 ${h.day.slice(5)} 覆盖 ${(h.cover * 100).toFixed(0)}%] ← ${h.chars.join('/')}\n  ${h.line}\n  → dfy_context_get(day="${h.day}")`);
            }
            out.push('\n（摘要里的是大意；核对原话用 dfy_context_raw 读当天原始记录。）');
          }
        }
      }

      if(archive?.active && !archive.active()) return '绑定已变化，无法读取本次检索结果。';
      if (!out.length) {
        const count=!lastN && primary ? dayList(source).length+previews.length : days.length-blocked.length;
        if(!count && blocked.length) return '原文暂不可核对，无法判断是否命中：'+blocked.join('、');
        if(!count && source!=='auto') return '没有可搜的记录。';
        out.push(`搜「${q}」：**没真正命中**。${count} 天记录里未找到相关片段。\n`
          + '（换个说法、或只留一个更口语的词再试。也可能那天根本没写进记录。）');
      }
      if(blocked.length) out.unshift('以下日期暂不可核对，未搜索其原文：'+blocked.join('、'));
      if(previews.length) out.unshift('【未封存】'+previews.join('、')+' 仅搜索了已确认的原文，记录可能继续更新。');
      return out.join('\n');
    },
  });
}
