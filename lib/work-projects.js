export function createProjectPicker(f) {
  // ── 作品库（2026-11-21 起按项目组织）────────────────────────
  // 项目必须先注册；项目里的子分类（path）她自己定，不注册。
  // 为什么强制：187 件全平铺在 text/ 下，她自己都说"堆在一个抽屉里"。
  const projectHint = (category) => {
    let list = [];
    try { list = f.works.projects(category ? { category } : {}); } catch { list = []; }
    const known = list.filter((p) => !p.unregistered);
    if (!known.length) {
      return `\n还没有任何项目。先建一个：dfy_work_project(action="create", name="项目名", category="${category || "text"}")`;
    }
    const lines = known.map((p) => `  · ${p.name}（${p.category}${p.subdirs.length ? '，子目录：' + p.subdirs.join('/') : ''}${p.works ? `，${p.works} 件` : ''}）`);
    return `\n现有项目：\n${lines.join('\n')}\n要新建：dfy_work_project(action="create", name="…", category="${category || "text"}")`;
  };

  /** 解析并校验项目：必填 + 必须已注册。返回 { name } 或 { error }。 */
  const pickProject = (args, category) => {
    const raw = String(args?.project ?? '').trim();
    if (!raw) {
      return { error: '没有指定项目（project），我不猜。' + projectHint(category)
        + '\n示范：dfy_work_save(title="…", text="…", project="项目名", sub="子分类")' };
    }
    let name;
    try { name = f.works.sanitizeProject(raw); } catch (e) { return { error: String(e?.message ?? e) }; }
    let exists = false;
    try { exists = f.works.projects(category ? { category } : {}).some((p) => !p.unregistered && p.name === name); } catch (e) { return { error: e.message }; }
    if (!exists) return { error: `项目「${name}」还没注册，先建它。` + projectHint(category) };
    return { name };
  };

  return pickProject;
}
