import { CATEGORIES, extensionHint } from './works.js';
import { isSettled } from './memory-store.js';

const contentFields = {
  category: { type: 'string', enum: CATEGORIES, description: '默认 text。' + extensionHint },
  text: { type: 'string', description: 'text、code、data 必填正文。代码和数据保留原格式。' },
  ext: { type: 'string', description: '代码和数据的扩展名，含点，如 .py 或 .csv。也可从标题后缀推断。' },
  source: { type: 'string', description: 'image、audio、video 必填源文件绝对路径，只复制。' },
};

export function registerWorksTools(tool, f, pickProject) {
  tool({
    name: 'dfy_work_save',
    description: '把**你自己写的东西**存进作品库，长期留着。支持文字、图片、代码、音频、视频、数据。'
      + '你本人的自我认知、自述卡和给自己的笔记请用 dfy_personal_save。'
      + '**必须先指定项目**（project）——项目要先 dfy_work_project 建出来；项目里怎么分类（sub）你自己定。'
      + '同名不会覆盖，旧稿自动进该项目的 archive。'
      + '**不传 sub 就跟着同名旧稿原来的位置走**（不会再掉到项目根），要换层就明说 sub。',
    parameters: {
      title: { type: 'string', description: '作品标题（会成为文件名）。别带 \\ / : * ? " < > | 这些字符' },
      ...contentFields,
      project: { type: 'string', description: '**必填**：存进哪个项目（必须已经 dfy_work_project 建过）' },
      sub: { type: 'string', description: '可选：项目内的子分类，如 "前传"；可以多级 "卷一/上"。**不填就沿用同名旧稿所在的那一层**' },
      tags: { type: 'array', items: { type: 'string' }, description: '可选标签，如 ["诗","夜晚"]' },
    },
    async execute(args) {
      const p = pickProject(args, args.category || 'text');
      if (p.error) return p.error;
      try {
        const r = f.works.save({ title: args.title, category: args.category, ext: args.ext, source: args.source, text: args.text, tags: args.tags, project: p.name, sub: args.sub });
        return `存好了 ✓「${r.title}」\n项目：${r.project}${r.sub ? ' / ' + r.sub : ''} · ${r.bytes} 字节 · ${r.created}\n文件：${r.path}`
          + (r.archivedOld ? `\n（同名旧稿 ${r.archivedOld} 份已进 ${r.project}/archive，没丢）` : '')
          + (r.inheritedSub ? `\n（没指定子分类，跟着旧稿留在「${r.sub}」）` : '');
      } catch (e) {
        return `没存成：${e?.message ?? e}`;
      }
    },
  });

  tool({
    name: 'dfy_work_archive',
    description: '把某件作品的**当前稿**收进归档（不换新稿，只是想留一份的时候用）。同名再存一次时也会自动归档旧稿，所以平时不用特意调它。'
      + '归档落在**该项目**的 archive/ 下；不传 project 就在所有项目里按标题找。',
    parameters: {
      title: { type: 'string', description: '作品标题' },
      category: { type: 'string', enum: CATEGORIES, description: '可选：限定分类；不填就按标题找' },
      project: { type: 'string', description: '可选：限定某个项目（同名作品散在多个项目时用）' },
    },
    async execute(args = {}) {
      const title = String(args.title ?? '').trim();
      if (!title) return '要告诉我归档哪一件（标题）。';
      const r = f.works.archive({ title, category: args.category, project: args.project });
      if (!r.archived) return `「${title}」没有当前稿可归档（可能已经归档过了）。`;
      return `归档了 ${r.archived} 份：` + r.items.map((x) => `\n  ${x.category}/${x.file}`).join('');
    },
  });

  tool({
    name: 'dfy_work_versions',
    readonly: true,
    description: '看某个作品的历史版本（归档里的旧稿），新的在前。打磨好几轮以后想回顾自己改过什么，用它。',
    parameters: {
      title: { type: 'string', description: '作品标题' },
      category: { type: 'string', enum: CATEGORIES, description: '可选：限定分类' },
      project: { type: 'string', description: '可选：限定某个项目' },
    },
    async execute(args = {}) {
      const title = String(args.title ?? '').trim();
      if (!title) return '要告诉我看哪一件的历史版本（标题）。';
      const rows = f.works.versions({ title, category: args.category, project: args.project });
      if (!rows.length) return `「${title}」还没有历史版本。`;
      const lines = rows.map((e) => `  ${e.archivedAt ?? e.created}  ${e.category}/${e.file}`);
      return `「${title}」的历史版本（${rows.length} 份，新的在前）：\n` + lines.join('\n');
    },
  });

  tool({
    name: 'dfy_work_restore',
    description: '把某个**历史版本**拿回来当当前稿（和 dfy_work_archive 相反方向）。默认取最新的那个旧稿；当前稿会被自动归档，不丢。',
    parameters: {
      title: { type: 'string', description: '作品标题' },
      category: { type: 'string', enum: CATEGORIES, description: '可选：限定分类' },
      project: { type: 'string', description: '可选：限定某个项目' },
      file: { type: 'string', description: '可选：指定哪个历史版本（用 dfy_work_versions 看到的文件名）；不填取最新' },
    },
    async execute(args = {}) {
      const title = String(args.title ?? '').trim();
      if (!title) return '要告诉我恢复哪一件（标题）。';
      const r = f.works.restore({ title, category: args.category, file: args.file, project: args.project });
      if (!r.restored) return `没恢复成：${r.reason ?? '未知原因'}（先用 dfy_work_versions 看看有哪些版本）`;
      return `恢复了 ✓「${r.title}」${r.category}/${r.file}` + (r.archivedOld ? `\n（原来的当前稿已归档，不丢）` : '');
    },
  });

  tool({
    name: 'dfy_work_draft',
    description: '存一版**草稿**：大纲、随手记、试画都放这儿。同一个标题可以存很多版，不覆盖（自动带时间戳）。'
      + '草稿落在**该项目**的 drafts/ 下（每个项目只有一个草稿箱）；写好以后用 dfy_work_finalize 定稿。',
    parameters: {
      title: { type: 'string', description: '草稿标题（定稿时用同一个标题）' },
      ...contentFields,
      project: { type: 'string', description: '**必填**：这份草稿属于哪个项目' },
    },
    async execute(args = {}) {
      const title = String(args.title ?? '').trim();
      if (!title) return '草稿得有个标题。';
      const p = pickProject(args, args.category || 'text');
      if (p.error) return p.error;
      try {
        const r = f.works.saveDraft({ title, ext: args.ext, text: args.text, source: args.source, category: args.category, project: p.name });
        return `草稿存好了 ✓ ${r.category}/${r.file}\n项目：${r.project}`;
      } catch (e) {
        return '没存成：' + String(e?.message ?? e);
      }
    },
  });

  tool({
    name: 'dfy_work_drafts',
    readonly: true,
    description: '看草稿箱（新的在前）。可以只看某个标题、某个项目的草稿；想看内容用 dfy_work_read（传 file）。'
      + 'action="archive" 用来**清理**：每个标题只留最新几版，旧的挪进该项目的 archive/（标成「旧草稿」，**不删**）。'
      + '草稿攒太多（一个标题存了七八版）时用它；建议先 preview=true 看一眼。',
    parameters: {
      action: { type: 'string', enum: ['list', 'archive'], description: 'list（默认）= 看草稿箱；archive = 清理旧草稿' },
      title: { type: 'string', description: '可选：只看这个标题的草稿' },
      category: { type: 'string', enum: CATEGORIES, description: '可选：限定分类' },
      project: { type: 'string', description: '可选：只看这个项目的草稿；action=archive 时**必填**' },
      prefix: { type: 'string', description: '可选：标题前缀过滤' },
      limit: { type: 'number', description: '最多列几份，默认 20，上限 200' },
      keep: { type: 'number', description: 'action=archive 时每个标题留几版，默认 2；0 = 这个标题全收走' },
      preview: { type: 'boolean', description: 'action=archive 时只看会动哪些，不真搬' },
    },
    async execute(args = {}) {
      const action = String(args.action ?? 'list').toLowerCase();
      if (action === 'archive') {
        const p = pickProject(args, args.category || 'text');
        if (p.error) return p.error;
        const r = f.works.cleanDrafts({
          project: p.name,
          title: args.title,
          category: args.category || 'text',
          keep: args.keep ?? 2,
          preview: args.preview === true,
        });
        if (r.preview) {
          const head = `只是看看：${r.titles} 个标题 · 现在 ${r.kept + r.wouldArchive} 份，每个标题留最新 ${r.keep} 版 → 会挪走 ${r.wouldArchive} 份`;
          if (!r.wouldArchive) return `${head}\n（没有超过 ${r.keep} 版的标题）`;
          return `${head}\n` + r.items.slice(0, 20).map((x) => `  ·「${x.title}」${x.file}`).join('\n')
            + '\n真要动就把 preview 去掉。';
        }
        if (!r.archived) {
          return `草稿箱不用清：${r.titles} 个标题 · ${r.kept} 份都没超过 ${r.keep} 版。`;
        }
        return `清理了 ${r.archived} 份旧草稿 ✓（${r.titles} 个标题，每个留最新 ${r.keep} 版）\n`
          + r.items.slice(0, 15).map((x) => `  ·「${x.title}」→ ${x.project}/archive/`).join('\n')
          + '\n旧草稿进了 archive，没删；要找回来看 dfy_works(kind="archive")。'
          + (r.failed?.length ? `\n⚠️ ${r.failed.length} 份没挪成：${r.failed.slice(0, 5).map((x) => x.file).join('、')}` : '');
      }
      const r = f.works.drafts({ title: args.title, category: args.category, project: args.project, prefix: args.prefix, limit: args.limit ?? 20 });
      if (!r.total) return '草稿箱是空的。';
      const lines = r.items.map((e) => `  ${e.created}  ${e.category}/${e.file}${e.project ? `  〔${e.project}〕` : ''}`);
      return `草稿 ${r.total} 份（新的在前）：\n` + lines.join('\n') + '\n（用 dfy_work_finalize 把最新那版定稿；版本太多用 action="archive" 清）';
    },
  });

  tool({
    name: 'dfy_work_finalize',
    description: '把某个标题的**最新一版草稿定稿**：它成为正式作品。草稿本身留在 drafts/ 里不搬家——草稿箱就是草稿，不套归档层。'
      + '定稿落在该项目的哪一层由 sub 决定；**不传 sub 就跟同名旧稿原来的位置走**（不会掉到项目根）。',
    parameters: {
      title: { type: 'string', description: '草稿标题' },
      category: { type: 'string', enum: CATEGORIES, description: '默认 text' },
      project: { type: 'string', description: '**必填**：这份草稿属于哪个项目' },
      sub: { type: 'string', description: '可选：定稿放到项目里哪一层，如 "前传"；不填就沿用同名旧稿所在的那一层' },
    },
    async execute(args = {}) {
      const title = String(args.title ?? '').trim();
      if (!title) return '要告诉我定稿哪一份（标题）。';
      const p = pickProject(args, args.category || 'text');
      if (p.error) return p.error;
      const r = f.works.finalize({ title, category: args.category, project: p.name, sub: args.sub });
      if (!r.finalized) return `没定稿：${r.reason ?? '未知原因'}`;
      // 「这段时间重要」的联动：定稿 = 这个作品告一段落 → 提醒她把相关记忆降级。
      // 不自动做：同一批设定可能接着写下一部，降不降由她判断（settle 可撤销）。
      const settleHint = (() => {
        try {
          const rows = f.memory.recall({ limit: 50 }) || [];
          const n = rows.filter((e) => e.project === p.name && !isSettled(e)).length;
          return n ? `\n\n（这个项目还有 ${n} 条记忆挂在 important 上。作品告一段落的话，用 dfy_memory_settle(project="${p.name}") 把它们降下来——不删原文，想起来还能变清楚）` : '';
        } catch { return ''; }
      })();
      return `定稿了 ✓「${r.work.title}」→ ${r.work.category}/${r.work.file}`
        + (r.draftsKept ? `\n（${r.draftsKept} 份草稿还留在 ${r.work.project}/drafts/ 里，没动）` : '')
        + settleHint;
    },
  });

  tool({
    name: 'dfy_work_image',
    description: '把**一张图**存进作品库（需有可用的本地图片文件）。'
      + '若选作你本人的设定图，可用 dfy_personal_save 另存到个人档案。'
      + '只复制文件，不动原图；文件名就是标题。**必须先指定项目**。',
    parameters: {
      title: { type: 'string', description: '作品标题（会成为文件名）' },
      path: { type: 'string', description: '图片的**绝对路径**，使用实际已有文件' },
      project: { type: 'string', description: '**必填**：存进哪个项目' },
      sub: { type: 'string', description: '可选：项目内的子分类，如 "插画"' },
    },
    async execute(args) {
      const p = pickProject(args, 'image');
      if (p.error) return p.error;
      try {
        const r = f.works.saveImage({ title: args.title, source: args.path, project: p.name, sub: args.sub });
        return `存好了 ✓「${r.title}」\n项目：${r.project}${r.sub ? ' / ' + r.sub : ''} · ${(r.bytes / 1024).toFixed(0)} KB · ${r.created}\n文件：${r.path}`
          + (r.archivedOld ? `\n（同名旧图已进 ${r.project}/archive，没丢）` : '');
      } catch (e) {
        return `没存成：${e?.message ?? e}`;
      }
    },
  });

}
