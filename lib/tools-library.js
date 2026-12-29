import { CATEGORIES, categoryLabel, categoryCounts } from './works.js';

export function registerLibraryTools(tool, f, pickProject) {
  /** 作品库总览的排版（dfy_works kind="overview"）。 */
  const formatOverview = (o) => {
    const t = o.totals;
    const lines = [
      `作品库：${o.dir}`,
      `当前稿 ${t.work} · 草稿 ${t.draft} · 归档 ${t.archive}${t.oldDraft ? `（其中旧草稿 ${t.oldDraft}）` : ''}`
        + `（索引 ${t.records} 条 / 磁盘上 ${t.live} 条）· ${categoryCounts(t)}`,
      '',
      '项目：',
    ];
    if (!o.projects.length) lines.push('  （还没有项目）');
    for (const p of o.projects) {
      const flag = p.registered ? '' : ' ⚠️未注册';
      const subs = p.subdirs.length
        ? p.subdirs.map((s) => `${s.name || '项目根'} ${s.work}`).join(' · ')
        : '还没有子分类';
      lines.push(`  · ${p.name}（${p.category}）${flag} 当前稿 ${p.work} · 草稿 ${p.draft} · 归档 ${p.archive}${p.oldDraft ? `（旧草稿 ${p.oldDraft}）` : ''}`);
      lines.push(`      ${subs}`);
    }
    if (o.loose) lines.push(`  · 还没归项目的散件：${o.loose} 件（dfy_works(kind="root") 看）`);
    lines.push('', '最近动过：');
    if (!o.recent.length) lines.push('  （空的）');
    for (const r of o.recent) {
      const kindLabel = r.kind === 'draft' ? '草稿' : r.kind === 'archive' ? (r.oldDraft ? '旧草稿' : '历史版本') : '当前稿';
      const where = [r.project || '未归项目', r.sub].filter(Boolean).join('/');
      lines.push(`  ${String(r.at).replace('T', ' ').slice(0, 16)}  ${kindLabel}  〔${where}〕「${r.title}」`);
    }
    const i = o.issues;
    lines.push('');
    if (i.missing || i.duplicated || i.mismarked || i.orphans) {
      lines.push(`⚠️ 对不上账：文件不见了 ${i.missing} 条 · 重复记录 ${i.duplicated} 条 · 标记和位置不一致 ${i.mismarked} 条 · 磁盘上有、索引里没有 ${i.orphans} 条`
        + '\n   （明细用 kind="check"；要我修就加上 repair=true）');
    } else {
      lines.push('索引和磁盘对得上 ✓');
    }
    return lines.join('\n');
  };

  /** 对账的排版（dfy_works kind="check"）。 */
  const formatCheck = (c) => {
    const head = `对账：索引 ${c.total} 条`;
    if (c.ok) return `${head}\n都对得上 ✓（文件都在、没有重复、标记和位置一致、没有漏登记的）`;
    const lines = [head];
    lines.push(`  文件不见了 ${c.missing} 条`);
    for (const x of c.items.missing.slice(0, 8)) lines.push(`    · ${x.category}/${x.file}`);
    if (c.duplicated) {
      lines.push(`  同一个文件被多条索引指着 ${c.duplicated} 条（列表里只显示最新的那条）`);
      for (const x of c.items.duplicated.slice(0, 8)) lines.push(`    · ${x.category}/${x.file}`);
    }
    if (c.mismarked) {
      lines.push(`  标记和位置不一致 ${c.mismarked} 条（列表按路径走，不影响你看，但容易误会）`);
      for (const x of c.items.mismarked.slice(0, 8)) lines.push(`    · ${x.category}/${x.file} → 其实在「${x.kind}」`);
    }
    if (c.orphans) {
      lines.push(`  磁盘上有、索引里没有 ${c.orphans} 条（手工搬/改名后落在这里，列表里看不见）`);
      for (const x of c.items.orphans.slice(0, 8)) lines.push(`    · ${x.category}/${x.file}`);
    }
    lines.push('想修就再调一次 dfy_works(kind="check", repair=true)：只动索引，不碰文件。');
    return lines.join('\n');
  };

  tool({
    name: 'dfy_works',
    description: '看作品库。默认列当前稿；也可以按项目、按标题前缀过滤，或者看草稿箱 / 归档 / 还没归项目的散件。'
      + 'kind="overview" 是**总览**：项目、子分类、草稿、归档各多少件，最近动过哪几件。'
      + 'kind="check" 是**对账**：索引和磁盘对不上的地方（加 repair=true 才修）。',
    parameters: {
      category: { type: 'string', enum: CATEGORIES, description: '只看某一类；不填就是全部' },
      project: { type: 'string', description: '可选：只看这个项目' },
      kind: { type: 'string', enum: ['works', 'drafts', 'archive', 'root', 'overview', 'check'], description: '看什么：当前稿（默认）/ 草稿 / 历史版本 / 还没归项目的散件 / overview=总览 / check=对账' },
      prefix: { type: 'string', description: '可选：标题前缀过滤，如 "白饭派·前传"' },
      limit: { type: 'number', description: '最多几条，默认 30（上限 200）' },
      repair: { type: 'boolean', description: '只在 kind="check" 时有用：true = 顺手把对不上的账修掉（只动索引，不碰文件）' },
    },
    async execute(args) {
      const kind = String(args.kind ?? 'works').toLowerCase();
      if (kind === 'overview') return formatOverview(f.works.overview());
      if (kind === 'check') {
        const before = f.works.check();
        if (!args.repair) return formatCheck(before);
        const rep = f.works.repair();
        const after = f.works.check();
        return `修账：删掉 ${rep.removed} 条对不上的记录，把 ${rep.fixed} 条的标记改回和位置一致，`
          + `把 ${rep.adopted} 个漏登记的文件补进索引（文件一个没动）\n\n`
          + formatCheck(after)
          + (rep.removedItems.length ? `\n删掉的（${rep.removedItems.length} 条）：` + rep.removedItems.slice(0, 8).map((x) => `\n  · ${x.category ?? ''}/${x.file} —— ${x.reason}`).join('') : '')
          + (rep.adoptedItems?.length ? `\n补登记的（${rep.adoptedItems.length} 条）：` + rep.adoptedItems.slice(0, 8).map((x) => `\n  · ${x.category}/${x.file}`).join('') : '');
      }
      const r = f.works.list({ category: args.category, project: args.project, kind: args.kind, prefix: args.prefix, limit: args.limit });
      const kindLabel = { works: '当前稿', drafts: '草稿', archive: '历史版本', root: '还没归项目的散件' }[r.kind] || r.kind;
      const head = `作品库：${r.dir}\n${kindLabel} 共 ${r.total} 条（${categoryCounts(r.byCat)}）`;
      if (!r.items.length) {
        return `${head}\n\n空了。${r.kind === 'root' ? '没有散件，都归项目了。' : '想留下的东西用 dfy_work_save / dfy_work_image 存进来。'}`;
      }
      const lines = r.items.map((e) => {
        const proj = e.project ? `〔${e.project}${e.sub ? '/' + e.sub : ''}〕` : '〔未归项目〕';
        const tag = e.archivedDraft ? '旧草稿·' : '';
        return `- [${tag}${categoryLabel(e.category)}] ${proj}「${e.title}」 ${String(e.created).replace('T', ' ')} · ${e.file}`;
      });
      return `${head}\n\n${lines.join('\n')}${r.total > r.items.length ? `\n…（还有 ${r.total - r.items.length} 条，用 limit 或 prefix 收窄）` : ''}`;
    },
  });

  tool({
    name: 'dfy_work_read',
    readonly: true,
    description: '读一件旧作品：文字、代码、数据最多返回前 4000 字，图片、音频、视频返回文件路径。',
    parameters: {
      title: { type: 'string', description: '作品标题' },
      category: { type: 'string', enum: CATEGORIES, description: '可选：限定类别（同名时用）' },
      project: { type: 'string', description: '可选：限定项目（同名作品散在多个项目时用）' },
      file: { type: 'string', description: '可选：直接用相对路径（dfy_works 里能看到，形如 "白饭派/前传/第一回.md"）' },
    },
    async execute(args) {
      const r = f.works.read({ title: args.title, category: args.category, file: args.file, project: args.project });
      if (!r.found) return `没找到这件作品${r.missing ? `（文件不见了：${r.missing}）` : ''}。用 dfy_works 看看有哪些。`;
      if (r.text === undefined) return `「${r.title}」是${categoryLabel(r.category)}作品（${r.created}）\n${r.path}`;
      const body = r.text.length > 4000 ? `${r.text.slice(0, 4000)}\n…（后面还有 ${r.text.length - 4000} 字，用文件路径去看全文）` : r.text;
      return `「${r.title}」（${r.created} · ${r.chars ?? r.text.length} 字 · ${r.project ? r.project + (r.sub ? '/' + r.sub : '') : '未归项目'}）\n文件：${r.path}\n\n${body}`;
    },
  });

  // ── 项目管理（2026-11-21）────────────────────────────────
  tool({
    name: 'dfy_work_project',
    description: '管理作品库的**项目**。项目必须先建出来，才能往里存东西（dfy_work_save / dfy_work_draft / dfy_work_image 都要求 project）。'
      + '一个项目下只有一个 drafts/ 和 archive/；项目里怎么分子类（前传/正传/设定…）由你自己定，不用注册。',
    parameters: {
      action: { type: 'string', enum: ['list', 'create', 'rename'], description: 'list=看有哪些项目；create=建一个；rename=改名' },
      name: { type: 'string', description: 'create/rename 时必填：项目名' },
      to: { type: 'string', description: 'rename 时必填：新名字' },
      category: { type: 'string', enum: CATEGORIES, description: '内置分类不可新增。建项目默认 text，列表默认全部' },
      description: { type: 'string', description: '可选：一句话说明这个项目是什么' },
    },
    async execute(args = {}) {
      const action = String(args.action ?? 'list').toLowerCase();
      try {
        if (action === 'list') {
          const list = f.works.projects({ category: args.category });
          if (!list.length) return '还没有项目，请用 dfy_work_project(action="create", name="项目名", category=所需分类) 创建。';
          const lines = list.map((p) => {
            const flag = p.unregistered ? ' ⚠️未注册（目录在、注册表没有）' : (p.exists ? '' : ' ⚠️目录不见了');
            const sub = p.subdirs.length ? `\n      子分类：${p.subdirs.join(' / ')}` : '\n      子分类：还没有';
            return `- 「${p.name}」（${p.category}）${flag}\n      作品 ${p.works} · 草稿 ${p.drafts} · 历史版本 ${p.archives}${sub}`
              + (p.description ? `\n      说明：${p.description}` : '');
          });
          return `共 ${list.length} 个项目：\n${lines.join('\n')}`;
        }
        if (action === 'create') {
          const r = f.works.createProject({ name: args.name, category: args.category, description: args.description });
          return `项目「${r.name}」已就绪 ✓（${r.category}）\n目录：${r.dir}\ndrafts/ 和 archive/ 都建好了。保存时用 dfy_work_save，指定 category="${r.category}" 和 project="${r.name}"`;
        }
        if (action === 'rename') {
          const r = f.works.renameProject({ from: args.name, to: args.to, category: args.category });
          if (!r.renamed) return `没改名：${r.reason ?? '未知原因'}`;
          return `改名了 ✓「${r.from}」→「${r.to}」（${r.category}）\n索引更新了 ${r.indexUpdated} 条`;
        }
        return `action 只能是 list / create / rename（收到 "${args.action}"）`;
      } catch (e) {
        return `没成：${e?.message ?? e}`;
      }
    },
  });

  // ── 搬家（2026-11-21）────────────────────────────────────
  tool({
    name: 'dfy_work_move',
    description: '把作品/草稿/归档**搬到项目里**（或搬回类型根目录）。这是整理作品库的主力工具：一次最多 50 个，'
      + '搬错了可以用 to="root" 搬回去。项目必须先注册；子分类（sub）会自动建。'
      + '目标位置已有同名时由 onConflict 决定：skip=跳过（默认）/ overwrite=挡路的那份收进它自己的 archive 再搬进去 / rename=新文件改叫「标题 (2)」。',
    parameters: {
      items: { type: 'array', items: { type: 'string' }, description: '要搬的标题数组（一次最多 50 个）' },
      project: { type: 'string', description: '目标项目（from=project 时是源项目；to=root 时也传它）' },
      sub: { type: 'string', description: '可选：项目内的子分类，不存在会自动建' },
      category: { type: 'string', enum: CATEGORIES, description: '可选：限定类别' },
      from: { type: 'string', enum: ['root', 'drafts', 'archive', 'project'], description: '从哪搬：类型根下的散件（默认）/ 草稿 / 归档 / 项目内' },
      to: { type: 'string', enum: ['project', 'root'], description: '搬到哪：项目里（默认）/ 搬回类型根目录' },
      onConflict: { type: 'string', enum: ['skip', 'overwrite', 'rename'], description: '目标已有同名时：skip=跳过（默认）/ overwrite=把挡路的那份收进归档（不丢）再搬进去 / rename=自动改名「标题 (2)」' },
    },
    async execute(args = {}) {
      const items = Array.isArray(args.items) ? args.items : [];
      if (!items.length) return '要给我 items（标题数组）。先用 dfy_works(kind="root") 看看有哪些。';
      const from = String(args.from ?? 'root').toLowerCase();
      const to = String(args.to ?? 'project').toLowerCase();
      // 往项目里搬才要求项目；搬回 root 时项目只用来定位来源
      if (to === 'project') {
        const p = pickProject(args, args.category);
        if (p.error) return p.error;
        args = { ...args, project: p.name };
      }
      try {
        const r = f.works.move({
          items, project: args.project, sub: args.sub, category: args.category, from, to,
          onConflict: args.onConflict ?? 'skip',
        });
        const lines = [`搬了 ${r.moved} 个`];
        if (r.overwritten) lines.push(`盖掉了 ${r.overwritten} 个同名的（原来那份已进 archive，没丢）：\n` + r.overwrittenItems.map((x) => `  · 「${x.title}」${x.was} → ${x.file}`).join('\n'));
        if (r.skipped) lines.push(`跳过 ${r.skipped} 个：\n` + r.skippedItems.map((x) => `  · ${x.title} —— ${x.reason}`).join('\n'));
        if (r.missing) lines.push(`没找到 ${r.missing} 个：\n` + r.missingItems.map((x) => `  · ${x.title} —— ${x.reason}`).join('\n'));
        if (r.moved) lines.push('搬到：\n' + r.items.map((x) => `  · 「${x.title}」${x.from} → ${x.to}${x.renamed ? '（改了名）' : ''}`).join('\n'));
        return lines.join('\n');
      } catch (e) {
        return `没搬成：${e?.message ?? e}`;
      }
    },
  });
}
