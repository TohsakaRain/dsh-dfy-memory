/** 汇总面板要显示的状态。 */
export function collectState(facade, describe) {
  const mem = facade.memory.stats();
  const byTier = mem.byTier || {};
  const mood = facade.emotion.current();
  const promises = facade.promises.list() || [];
  const diary = facade.diary.status();
  const info = typeof describe === 'function' ? describe() : null;
  return {
    ok: true,
    memory: {
      total: mem.total ?? 0,
      core: byTier.core ?? 0,
      important: byTier.important ?? 0,
      normal: byTier.normal ?? 0,
      fading: (mem.fading || []).length,
    },
    archive: facade.archive?.stats?.() ?? { total: 0, first: null, last: null },
    window: (facade.window?.list?.() ?? []).map((w) => ({ day: w.day, kind: w.kind, by: w.by, chars: w.chars })),
    windowDebug: (() => { try { return facade.window?.debug?.() ?? null; } catch (e) { return { error: String(e?.message ?? e) }; } })(),
    archiveLog: (() => { try { return facade.window?.archiveLog?.() ?? null; } catch (e) { return { error: String(e?.message ?? e) }; } })(),
    snapshot:facade.emotion.snapshot(),
    mood: mood ? {
      // ⚠️ currentMood() 返回的字段叫 tone，不叫 state。
      // 2026-11-22 之前这里映射成 mood.state ⇒ 界面上「现在的心情」永远显示 undefined。
      tone: mood.tone || '',
      score: mood.score,
      baseline: mood.baseline,
      cause: mood.cause,
      effective: mood.effective,
      impulse: mood.impulse,
      hours: mood.hours,
      faded: mood.faded,
    } : null,
    promises: {
      total: promises.length,
      due: promises.filter((x) => x.dueAt && !x.notifiedAt && Number(x.dueAt) <= Date.now()).length,
    },
    diary: {
      today: diary.today,
      todaySections: diary.todaySections,
      lastDate: diary.lastDate,
    },
    works: (() => {
      try {
        const w = facade.works.stats();
        return { total: w.total, text: w.text, image: w.image, code: w.code, audio: w.audio, video: w.video, data: w.data, drafts: w.drafts, versions: w.versions, projects: w.projects };
      } catch { return null; }
    })(),
    mail: (() => {
      try { return facade.mail.stats(); } catch { return null; }
    })(),
    paths: info
      ? { ...info.derived, dataRoot: info.dataRoot }
      : {
        diary: facade.paths.diaryDir,
        memory: facade.paths.memoryDir,
        state: facade.paths.stateDir,
        works: facade.paths.worksDir,
      },
  };
}
