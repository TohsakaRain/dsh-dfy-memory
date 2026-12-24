export async function handlePostMaintain({ res, facade, sendJson }) {
  try {
    const out = facade.memory.maintain();
    const a = facade.archive.stats();
    sendJson(res, 200, {
      ok: true,
      blurred: out.blurred ?? [],
      archived: out.archived ?? [],
      disabled: out.disabled ?? false,
      archive: a,
    });
  } catch (e) {
    sendJson(res, 500, { ok: false, error: String(e?.message ?? e) });
  }
  return true;
}

export async function handleGetArchive({ res, url, facade, sendJson }) {
  try {
    const q = url.searchParams.get('q') ?? '';
    const rows = facade.archive.search({ query: q, limit: Number(url.searchParams.get('limit')) || 5 });
    sendJson(res, 200, { ok: true, query: q, hits: rows });
  } catch (e) {
    sendJson(res, 500, { ok: false, error: String(e?.message ?? e) });
  }
  return true;
}

export async function handlePostWindowRoll({ res, facade, sendJson }) {
  try {
    const out = facade.window.roll();
    sendJson(res, 200, {
      ok: true,
      events: out.events ?? null,
      written: out.written ?? [],
      kept: out.kept ?? [],
      removed: out.removed ?? [],
      archiveLog: out.archiveLog ?? null,
      window: out.window ?? [],
    });
  } catch (e) {
    sendJson(res, 500, { ok: false, error: String(e?.message ?? e) });
  }
  return true;
}
