// Generated from ui/ by npm run build:ui. Edit the sources, not this file.
/* ISC License

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2022.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
 */
// DSH loads this script directly. The build inserts the panel inside each host factory.

if (typeof window === 'undefined' || !window.__ModuleLoader__?.load) {
  try { console.warn('[dsh-dfy-memory] 缺少 window.__ModuleLoader__，客户端插件已跳过'); } catch { /* 忽略 */ }
} else window.__ModuleLoader__.load({
  id: 'dsh-dfy-memory',
  factory: (require) => {
    let panel;
    try {
var settings = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
    get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
  }) : x)(function(x) {
    if (typeof require !== "undefined") return require.apply(this, arguments);
    throw Error('Dynamic require of "' + x + '" is not supported');
  });
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // ui/panel.js
  var panel_exports = {};
  __export(panel_exports, {
    observeChat: () => observeChat,
    renderPanel: () => renderPanel
  });

  // <define:DFY_ICONS>
  var define_DFY_ICONS_default = { Fish: [["path", { d: "M6.5 12c.94-3.46 4.94-6 8.5-6 3.56 0 6.06 2.54 7 6-.94 3.47-3.44 6-7 6s-7.56-2.53-8.5-6Z" }], ["path", { d: "M18 12v.5" }], ["path", { d: "M16 17.93a9.77 9.77 0 0 1 0-11.86" }], ["path", { d: "M7 10.67C7 8 5.58 5.97 2.73 5.5c-1 1.5-1 5 .23 6.5-1.24 1.5-1.24 5-.23 6.5C5.58 18.03 7 16 7 13.33" }], ["path", { d: "M10.46 7.26C10.2 5.88 9.17 4.24 8 3h5.8a2 2 0 0 1 1.98 1.67l.23 1.4" }], ["path", { d: "m16.01 17.93-.23 1.4A2 2 0 0 1 13.8 21H9.5a5.96 5.96 0 0 0 1.49-3.98" }]], Settings: [["path", { d: "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" }], ["circle", { cx: "12", cy: "12", r: "3" }]], RefreshCw: [["path", { d: "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" }], ["path", { d: "M21 3v5h-5" }], ["path", { d: "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" }], ["path", { d: "M8 16H3v5" }]], Cpu: [["rect", { width: "16", height: "16", x: "4", y: "4", rx: "2" }], ["rect", { width: "6", height: "6", x: "9", y: "9", rx: "1" }], ["path", { d: "M15 2v2" }], ["path", { d: "M15 20v2" }], ["path", { d: "M2 15h2" }], ["path", { d: "M2 9h2" }], ["path", { d: "M20 15h2" }], ["path", { d: "M20 9h2" }], ["path", { d: "M9 2v2" }], ["path", { d: "M9 20v2" }]], Link2: [["path", { d: "M9 17H7A5 5 0 0 1 7 7h2" }], ["path", { d: "M15 7h2a5 5 0 1 1 0 10h-2" }], ["line", { x1: "8", x2: "16", y1: "12", y2: "12" }]], Plus: [["path", { d: "M5 12h14" }], ["path", { d: "M12 5v14" }]], Activity: [["path", { d: "M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2" }]], Moon: [["path", { d: "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" }]], Folder: [["path", { d: "M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" }]], SlidersHorizontal: [["line", { x1: "21", x2: "14", y1: "4", y2: "4" }], ["line", { x1: "10", x2: "3", y1: "4", y2: "4" }], ["line", { x1: "21", x2: "12", y1: "12", y2: "12" }], ["line", { x1: "8", x2: "3", y1: "12", y2: "12" }], ["line", { x1: "21", x2: "16", y1: "20", y2: "20" }], ["line", { x1: "12", x2: "3", y1: "20", y2: "20" }], ["line", { x1: "14", x2: "14", y1: "2", y2: "6" }], ["line", { x1: "8", x2: "8", y1: "10", y2: "14" }], ["line", { x1: "16", x2: "16", y1: "18", y2: "22" }]], LogIn: [["path", { d: "M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" }], ["polyline", { points: "10 17 15 12 10 7" }], ["line", { x1: "15", x2: "3", y1: "12", y2: "12" }]], Terminal: [["polyline", { points: "4 17 10 11 4 5" }], ["line", { x1: "12", x2: "20", y1: "19", y2: "19" }]], Info: [["circle", { cx: "12", cy: "12", r: "10" }], ["path", { d: "M12 16v-4" }], ["path", { d: "M12 8h.01" }]], Database: [["ellipse", { cx: "12", cy: "5", rx: "9", ry: "3" }], ["path", { d: "M3 5V19A9 3 0 0 0 21 19V5" }], ["path", { d: "M3 12A9 3 0 0 0 21 12" }]], BookOpen: [["path", { d: "M12 7v14" }], ["path", { d: "M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" }]], Inbox: [["polyline", { points: "22 12 16 12 14 15 10 15 8 12 2 12" }], ["path", { d: "M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" }]], Files: [["path", { d: "M20 7h-3a2 2 0 0 1-2-2V2" }], ["path", { d: "M9 18a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7l4 4v10a2 2 0 0 1-2 2Z" }], ["path", { d: "M3 7.6v12.8A1.6 1.6 0 0 0 4.6 22h9.8" }]], ListChecks: [["path", { d: "m3 17 2 2 4-4" }], ["path", { d: "m3 7 2 2 4-4" }], ["path", { d: "M13 6h8" }], ["path", { d: "M13 12h8" }], ["path", { d: "M13 18h8" }]], ChevronRight: [["path", { d: "m9 18 6-6-6-6" }]], ChevronDown: [["path", { d: "m6 9 6 6 6-6" }]] };

  // ui/react.js
  var React = __require("react");
  var h = React.createElement;

  // ui/api/settings.js
  var API = "/api/dfy-memory/panel";
  function chatOrigin(body, signal) {
    return fetch(API + "/chat-origin", {
      method: body ? "POST" : "GET",
      signal,
      redirect: "error",
      cache: "no-store",
      headers: { "x-dfy-panel": "settings", "content-type": "application/json" },
      body: JSON.stringify(body)
    });
  }
  var asJson = async (res) => {
    if (res.ok) return res.json();
    let detail = "";
    try {
      const body = await res.json();
      detail = body?.error ? `：${body.error}` : "";
    } catch {
    }
    const why = res.status === 404 ? "（端点没挂上）" : "";
    throw new Error(`HTTP ${res.status}${why}${detail}`);
  };
  function settingsApi() {
    const headers = { accept: "application/json", "x-dfy-panel": "settings" };
    return {
      jget: (p) => fetch(API + p, { headers, redirect: "error" }).then(asJson),
      jpost: (p, body) => fetch(API + p, {
        method: "POST",
        redirect: "error",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify(body)
      }).then(asJson)
    };
  }

  // ui/chat-observer.js
  function observeChat(ctx, request = chatOrigin, win = window) {
    let active, stopped = false, refreshTimer, refreshing, delay = 500;
    const key = "dfy.pendingOrigins.v1";
    function save() {
      try {
        if (active?.queue.size) win.sessionStorage.setItem(key, JSON.stringify({
          scope: active.scope,
          ids: [...active.queue]
        }));
        else win.sessionStorage.removeItem(key);
      } catch {
      }
    }
    function detach() {
      const old = active;
      active = void 0;
      old?.sending?.abort();
      old?.offSession?.();
      old?.offRetention?.();
    }
    function later(ms) {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(refresh, ms);
    }
    function retry() {
      later(delay);
      delay = Math.min(3e4, delay * 2);
    }
    async function drain(a) {
      if (active !== a || a.sending || a.waiting) return;
      const controller = a.sending = new AbortController();
      try {
        for (const requestId of a.queue) {
          const timeout = setTimeout(() => controller.abort(), 8e3);
          try {
            const { sessionId, revision, scope } = a;
            const res = await request({ sessionId, revision, scope, requestId }, controller.signal);
            if (active !== a) return;
            if (![200, 400, 409].includes(res.status)) throw Error();
            a.queue.delete(requestId);
            save();
            delay = 500;
          } finally {
            clearTimeout(timeout);
          }
        }
      } catch {
        if (active === a) {
          a.waiting = true;
          retry();
        }
      } finally {
        a.sending = null;
      }
    }
    function connect(a) {
      if (active !== a) return;
      const sessions = ctx.get("sessions");
      if (sessions !== a.sessions) {
        a.offRetention?.();
        a.sessions = sessions;
        a.offRetention = sessions?.retainInfo?.(a.sessionId)?.subscribe(() => connect(a));
      }
      const session = sessions?.binding?.(a.sessionId)?.session;
      if (session === a.session) return;
      a.offSession?.();
      a.session = session;
      a.offSession = void 0;
      if (!session) return;
      let seen = /* @__PURE__ */ new Set();
      function capture() {
        if (active !== a || session !== a.session) return;
        const next = /* @__PURE__ */ new Set();
        for (const { requestId, time } of session.getSnapshot().pendingSubmissions ?? []) {
          if (!Number.isSafeInteger(time) || time < a.boundAt || !requestId) continue;
          next.add(requestId);
          if (!seen.has(requestId)) a.queue.add(requestId);
        }
        seen = next;
        if (a.queue.size) {
          save();
          drain(a);
        }
      }
      a.offSession = session.subscribe(capture);
      capture();
    }
    async function refresh() {
      if (stopped) return;
      clearTimeout(refreshTimer);
      refreshing?.abort();
      const controller = refreshing = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8e3);
      try {
        const res = await request(void 0, controller.signal);
        if (!res.ok) throw Error();
        const info = await res.json();
        if (stopped || refreshing !== controller) return;
        if (!info.enabled || !info.scope) {
          detach();
          save();
          if (info.enabled) later(3e4);
          return;
        }
        if (active?.scope !== info.scope) {
          detach();
          const queue = /* @__PURE__ */ new Set();
          try {
            const stored = JSON.parse(win.sessionStorage.getItem(key));
            if (stored?.scope === info.scope) for (const id of stored.ids) queue.add(id);
          } catch {
          }
          active = { ...info, queue };
          save();
        }
        active.waiting = false;
        later(3e4);
        connect(active);
        drain(active);
      } catch {
        if (!stopped && refreshing === controller) retry();
      } finally {
        clearTimeout(timeout);
      }
    }
    function changed() {
      detach();
      refresh();
    }
    win.addEventListener("dfy-binding-change", changed);
    win.addEventListener("online", refresh);
    win.addEventListener("pageshow", refresh);
    refresh();
    return () => {
      stopped = true;
      win.removeEventListener("dfy-binding-change", changed);
      win.removeEventListener("online", refresh);
      win.removeEventListener("pageshow", refresh);
      clearTimeout(refreshTimer);
      refreshing?.abort();
      detach();
    };
  }

  // ui/components/icon.js
  var icons = define_DFY_ICONS_default;
  function icon(name, size = 16) {
    return h(
      "svg",
      {
        width: size,
        height: size,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.5,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": true
      },
      ...icons[name].map(([tag, attrs], key) => h(tag, { ...attrs, key }))
    );
  }

  // ui/styles/theme.js
  var MONO = "ui-monospace, SFMono-Regular, Consolas, monospace";
  var sectionGap = 10;
  var border = "1px solid #e4e4e7";
  var btn = {
    padding: "5px 11px",
    borderRadius: 6,
    cursor: "pointer",
    border,
    background: "var(--dfy-btn, #fff)",
    color: "#3f3f46",
    fontFamily: "inherit",
    fontSize: 12,
    lineHeight: "18px"
  };
  var note = { fontSize: 12, lineHeight: 1.6 };
  var S = {
    card: { border, background: "#fff", borderRadius: 8, padding: "14px 16px", marginBottom: sectionGap },
    label: { fontSize: 12, color: "#52525b", marginBottom: 4 },
    big: { fontSize: 15, fontWeight: 600, color: "#09090b" },
    stats: { display: "grid", gap: sectionGap, gridTemplateColumns: "repeat(2,minmax(0,1fr))" },
    actions: { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" },
    meta: { ...note, color: "#52525b" },
    btn,
    btnPrimary: { ...btn, background: "var(--dfy-primary, #18181b)", color: "white", fontWeight: 500 },
    btnTiny: { ...btn, padding: "2px 8px", fontSize: 11 },
    tab: { ...btn, border: 0, background: "var(--dfy-btn, transparent)", color: "#52525b" },
    tabOn: { background: "#fff", color: "#09090b", fontWeight: 600 },
    input: {
      flex: "1 1 240px",
      minWidth: 0,
      maxWidth: "100%",
      boxSizing: "border-box",
      height: 30,
      padding: "4px 8px",
      borderRadius: 6,
      border,
      background: "#fff",
      color: "#18181b",
      fontFamily: "inherit",
      fontSize: 12
    },
    err: { ...note, color: "#e11d48" },
    ok: { ...note, color: "#059669" },
    warn: { ...note, color: "#d97706" },
    code: { fontFamily: MONO, fontSize: 11, wordBreak: "break-all" },
    box: { marginTop: 10, padding: "10px 12px", borderRadius: 8, border, background: "#f8fafc" },
    dirItem: { ...btn, display: "inline-block", padding: "3px 10px", margin: "0 6px 6px 0" },
    kv: { display: "grid", gridTemplateColumns: "auto minmax(0,1fr)", gap: "2px 12px", fontSize: 12, lineHeight: 1.9, alignItems: "center" },
    kt: { color: "#52525b" },
    h3: { fontSize: 14, fontWeight: 600, margin: "0 0 6px", color: "#09090b" },
    p: { fontSize: 13, lineHeight: 1.7, margin: "0 0 10px" }
  };
  var numberInput = { ...S.input, flex: "0 1 150px", width: 150 };
  var selectInput = { ...S.input, flex: "0 1 210px", width: 210 };

  // ui/use-overview.js
  function useOverview({ jget, setErr }) {
    const [state, setState] = React.useState(null);
    const [info, setInfo] = React.useState(null);
    const [draft, setDraft] = React.useState("");
    const [connection, setConnection] = React.useState("loading");
    const load = React.useCallback(async () => {
      setConnection("loading");
      setErr("");
      try {
        const [s, pi] = await Promise.all([jget("/state"), jget("/paths")]);
        setConnection("ready");
        setState(s);
        setInfo(pi);
        setDraft((prev) => prev || pi?.dataRoot || "");
      } catch (e) {
        setConnection("error");
        setErr(String(e?.message ?? e));
      }
    }, [jget, setErr]);
    React.useEffect(() => {
      load();
    }, [load]);
    return { connection, state, setState, info, setInfo, draft, setDraft, load };
  }

  // ui/components/notices.js
  function notices(err, msg) {
    return [
      err ? h("div", { style: { ...S.err, marginTop: 8, whiteSpace: "pre-wrap" } }, err) : null,
      msg ? h("div", { style: { ...S.ok, marginTop: 8, whiteSpace: "pre-wrap" } }, msg) : null
    ];
  }

  // ui/pages/chat-model.js
  function ChatModel({ binding, jget, jpost, busy, setBusy }) {
    const [view, setView] = React.useState(null);
    const [index, setIndex] = React.useState(-1);
    const [effort, setEffort] = React.useState("");
    const [error, setError] = React.useState("");
    const [saved, setSaved] = React.useState(false);
    const choice = view?.options[index];
    const current = view?.selected;
    const changed = choice && (choice.provider !== current.provider || choice.model !== current.model || effort !== (current.reasoningEffort ?? ""));
    async function update(save) {
      setBusy(true);
      setError("");
      setSaved(false);
      try {
        const data = save ? await jpost("/chat-model", {
          revision: binding.revision,
          sessionId: binding.id,
          expected: current,
          provider: choice.provider,
          model: choice.model,
          reasoningEffort: effort || void 0
        }) : await jget("/chat-model");
        if (data.sessionId !== binding.id || data.revision !== binding.revision) throw Error("绑定已变化，请刷新会话");
        setView(data);
        setIndex(data.options.findIndex((o) => o.provider === data.selected.provider && o.model === data.selected.model));
        setEffort(data.selected.reasoningEffort ?? "");
        setSaved(save);
      } catch (e) {
        setError(e.message);
      } finally {
        setBusy(false);
      }
    }
    return h(
      "div",
      { style: { marginTop: 10 } },
      h(
        "div",
        { style: S.actions },
        h("strong", null, "对话模型"),
        current ? h("span", { style: { ...S.meta, overflowWrap: "anywhere" } }, [current.provider, current.model, current.reasoningEffort].filter(Boolean).join(" / ") || "尚未选择") : null,
        h("button", { style: S.btnTiny, disabled: busy, onClick: () => update(false) }, view ? "刷新模型" : "选择对话模型")
      ),
      error ? h("div", { role: "alert", style: S.err }, error) : null,
      view ? h(
        "div",
        { style: S.box },
        !view.options.length ? h("div", { style: S.warn }, "没有可用模型，请先在 DSH 配置提供方。") : h(
          "div",
          { style: S.actions },
          h(
            "select",
            { "aria-label": "对话模型", style: S.input, value: index, disabled: busy || view.readOnly, onChange: (e) => {
              setIndex(Number(e.target.value));
              setEffort("");
              setSaved(false);
            } },
            h("option", { value: -1, disabled: true }, "请选择模型"),
            view.options.map((o, i) => h("option", { key: i, value: i }, o.providerName + " · " + o.name + (o.name === o.model ? "" : " (" + o.model + ")")))
          ),
          choice?.efforts.length ? h(
            "select",
            {
              "aria-label": "思考强度",
              style: { ...S.input, flex: "1 1 120px" },
              value: effort,
              disabled: busy || view.readOnly,
              onChange: (e) => {
                setEffort(e.target.value);
                setSaved(false);
              }
            },
            h("option", { value: "" }, "默认思考强度"),
            choice.efforts.map((e) => h("option", { key: e.id, value: e.id }, e.name))
          ) : null,
          h("button", { style: S.btnPrimary, disabled: busy || view.readOnly || !changed, onClick: () => update(true) }, "应用到当前会话")
        ),
        h("div", { style: S.meta }, view.readOnly ? "只读模式，无法切换模型。" : "下次请求生效。同一会话的 DSH 和 QQ 共用此选择，DSH 全局默认保持不变。独处和日记仍沿用最近实际使用的模型。"),
        saved ? h("div", { role: "status", style: S.ok }, "已更新当前会话的对话模型") : null
      ) : null
    );
  }

  // ui/pages/binding.js
  function Binding({ initial, jget, jpost, busy, setBusy, setErr, flash, invalidateInjection }) {
    const [binding, setBinding] = React.useState(initial);
    const [sessionId, setSessionId] = React.useState("");
    const [choosing, setChoosing] = React.useState(false);
    const [removing, setRemoving] = React.useState(false);
    const [query, setQuery] = React.useState("");
    const visible = binding.sessions.filter((s) => (s.title + " " + s.id).toLowerCase().includes(query.trim().toLowerCase()));
    const selected = visible.find((s) => s.id === sessionId && s.id !== binding.id);
    const active = binding.sessions.find((s) => s.id === binding.id);
    const linked = !!binding.bridgeId && binding.bridgeId === binding.id;
    async function reloadBinding() {
      setBusy(true);
      try {
        setBinding(await jget("/binding"));
        setSessionId("");
        setRemoving(false);
        setErr("");
      } catch (e) {
        setErr(e.message);
      } finally {
        setBusy(false);
      }
    }
    async function bind(id) {
      setBusy(true);
      try {
        const next = await jpost("/binding", { chatSessionId: id, revision: binding.revision });
        window.dispatchEvent(new Event("dfy-binding-change"));
        setBinding(next);
        setChoosing(false);
        setRemoving(false);
        setQuery("");
        setSessionId("");
        setErr("");
        invalidateInjection();
        flash(id ? "已绑定，重新加载该会话让工具生效" : "已撤销会话访问");
      } catch (e) {
        setErr(String(e.message));
      } finally {
        setBusy(false);
      }
    }
    return h(
      "section",
      { className: "dfy-binding", "aria-label": "会话绑定" },
      h(
        "div",
        { style: S.actions },
        icon("Link2"),
        h("h3", { style: { ...S.h3, margin: 0 } }, "会话绑定"),
        h(
          "span",
          { className: "dfy-badge", style: binding.error ? S.err : active ? S.ok : S.meta },
          binding.error ? "绑定配置异常" : active ? "已绑定" : binding.bound ? "目标待核实" : "未绑定"
        ),
        h("button", { disabled: busy, style: { ...S.btnTiny, marginLeft: "auto" }, onClick: reloadBinding }, "刷新会话")
      ),
      h(
        "div",
        { className: "dfy-target" },
        h(
          "div",
          null,
          h("strong", null, active?.title || (binding.bound ? "未找到当前会话" : "选择使用记忆的 Agent 会话")),
          binding.id ? h("div", { style: { ...S.code, userSelect: "text" } }, "会话 ID  " + binding.id) : null,
          h("div", { style: S.meta }, binding.bound ? "仅此会话可使用记忆工具和自动注入。同名会话及其他办公会话不会共享记忆。" : "当前没有会话可以使用记忆工具。")
        ),
        !binding.available ? h("p", { style: S.warn }, "暂时无法读取 DSH 会话列表，请稍后刷新。") : null,
        h(
          "div",
          { style: S.actions },
          h("button", { style: S.btnPrimary, disabled: busy || !!binding.error || !binding.available, onClick: () => {
            setChoosing(!choosing);
            setSessionId("");
            setQuery("");
            setRemoving(false);
          } }, !choosing && icon("Plus", 14), choosing ? "取消选择" : "选择会话"),
          binding.bound ? h("button", { style: S.btn, disabled: busy, onClick: () => {
            setRemoving(!removing);
            setChoosing(false);
          } }, removing ? "取消解绑" : "解除绑定") : null
        )
      ),
      h("div", { className: "dfy-bridge", style: linked ? S.ok : S.meta }, "QQ 桥接映射 · " + (linked ? "对应当前会话" : binding.bridgeId ? "对应其他会话" : "未确认")),
      binding.bound && !choosing && !removing ? h(ChatModel, { key: binding.revision, binding, jget, jpost, busy, setBusy }) : null,
      removing ? h(
        "div",
        { style: S.box },
        h("p", { style: S.warn }, "解除后立即撤销记忆权限，保留记忆文件和聊天历史。"),
        h("button", { style: S.btn, disabled: busy, onClick: () => bind(null) }, "确认解绑")
      ) : null,
      choosing ? h(
        "div",
        { style: { marginTop: 14 } },
        h("input", { style: { ...S.input, width: "100%", minWidth: 0, boxSizing: "border-box" }, placeholder: "搜索会话名称或 ID", value: query, onChange: (e) => {
          setQuery(e.target.value);
          setSessionId("");
        } }),
        h(
          "div",
          { style: { maxHeight: 245, overflowY: "auto", marginTop: 8 } },
          visible.length ? visible.map((s) => h(
            "button",
            {
              key: s.id,
              type: "button",
              disabled: busy || s.id === binding.id,
              "aria-pressed": sessionId === s.id,
              style: { ...sessionId === s.id ? S.btnPrimary : S.btn, width: "100%", textAlign: "left", marginBottom: 5, overflowWrap: "anywhere" },
              onClick: () => setSessionId(s.id)
            },
            s.title,
            s.id === binding.bridgeId ? " · QQ 桥接" : "",
            s.id === binding.id ? " · 当前绑定" : "",
            h("div", { style: S.code }, s.id)
          )) : h("div", { style: S.meta }, query ? "未找到匹配的会话" : "没有可选会话，请先在 DSH 中建立聊天。")
        ),
        selected ? h(
          "div",
          { style: S.box },
          h("strong", null, selected.title),
          h("div", { style: S.code }, selected.id),
          h("p", { style: S.warn }, "该会话将获得现有记忆的读写权限。" + (binding.bound ? "原会话的权限将立即撤销。" : "") + (binding.bridgeId !== sessionId ? "选择不会更改 QQ 桥接的目标。" : "")),
          h("button", { style: S.btnPrimary, disabled: busy, onClick: () => bind(sessionId) }, binding.bound ? "确认换绑" : "确认绑定")
        ) : null
      ) : null
    );
  }

  // ui/pages/roles.js
  var row = { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 10 };
  var multiline = { ...S.input, width: "100%", height: 110, resize: "vertical", padding: 8 };
  var blank = () => ({ title: "", text: "", editable: false });
  function provenance(p) {
    const label = (r) => r.title + " v" + r.version;
    return p ? "自述卡「" + label(p.source) + "」" + (p.images.length ? " · 设定图 " + p.images.map(label).join("、") : "") : "未关联自述卡";
  }
  function useRoles({ tab, jpost, setErr, flash, busy, setBusy }) {
    const [data, setData] = React.useState(null);
    const [draft, setDraft] = React.useState(null);
    const [diff, setDiff] = React.useState(null);
    const generation = React.useRef(0);
    React.useEffect(() => {
      function reset() {
        generation.current++;
        setData(null);
        setDraft(null);
        setDiff(null);
      }
      window.addEventListener("dfy-binding-change", reset);
      return () => window.removeEventListener("dfy-binding-change", reset);
    }, []);
    async function request(action, fields = {}) {
      const mark = ++generation.current;
      setBusy(true);
      setErr("");
      try {
        const result = await jpost("/roles", { action, version: data?.version, ...fields });
        if (mark !== generation.current) return;
        if (action === "diff") {
          setDiff({ ...result, revision: fields.revision });
          return;
        }
        setDiff(null);
        setData(result);
        setDraft(result.draft ?? null);
        if (action === "injection") flash("角色卡注入设置已保存，下个符合条件的回合生效");
        else if (!["read", "preview"].includes(action)) flash("已更新插件卡，未改变角色卡注入设置");
      } catch (e) {
        if (mark === generation.current) setErr(e.message);
      } finally {
        setBusy(false);
      }
    }
    React.useEffect(() => {
      if (tab === "roles" && !data) request("read");
    }, [tab]);
    const button = (title2, fn, primary = false) => h("button", { type: "button", style: primary ? S.btnPrimary : S.btn, disabled: busy, onClick: fn }, title2);
    function modify(index, patch) {
      setDraft({ ...draft, sections: draft.sections.map((s, i) => i === index ? { ...s, ...patch } : s) });
    }
    return () => {
      const card = data?.card;
      return h(
        "div",
        { style: S.card },
        h("h3", null, "插件角色卡"),
        h("p", { style: S.meta }, "本页只管理插件卡。注入仅用于绑定聊天，独立于记忆开关，不会写回 Bridge。"),
        data?.policy && !draft && h(
          "div",
          null,
          h("label", null, h("input", {
            type: "checkbox",
            disabled: busy || !card || data.readOnly,
            checked: data.policy.enabled,
            onChange: (e) => request("injection", { enabled: e.target.checked })
          }), "角色卡注入"),
          h("p", { style: S.meta }, "Bridge " + { absent: "未接入", on: "开启（含旧版）", off: "关闭", unknown: "状态未知" }[data.policy.bridge] + " · 投递策略 " + { bridge: "Bridge 优先", plugin: "插件卡 v" + card?.revision, none: "均关闭", blocked: "配置或会话权限异常，暂停插件投递" }[data.policy.provider]),
          data.policy.conflict && h("p", { role: "alert" }, "两个开关同时开启，插件已暂停投递。要使用插件卡，请关闭 Bridge 的角色卡注入后重新读取。"),
          h("p", { style: S.meta }, data.confirmed ? "本会话最近确认的插件卡 · " + (data.choices.find((c) => c.id === data.confirmed.cardId)?.name ?? "历史卡") + " v" + data.confirmed.revision : "本会话暂无插件卡投递确认")
        ),
        draft ? h(
          "fieldset",
          { disabled: busy, style: { border: 0, padding: 0, minWidth: 0 } },
          h("legend", null, draft.source ? "导入预览 · 确认后复制并选用" : "编辑基础卡"),
          h("p", null, "默认仅用户可改。请只开放自我描述、表达方式或日常形象，保留身份与行为边界。"),
          h("input", { style: S.input, placeholder: "卡名", value: draft.name, onChange: (e) => setDraft({ ...draft, name: e.target.value }) }),
          draft.sections.map((s, i) => h(
            "div",
            { key: s.id ?? i, style: { marginTop: 14 } },
            h(
              "div",
              { style: row },
              h("input", { style: S.input, placeholder: "章节名", value: s.title, onChange: (e) => modify(i, { title: e.target.value }) }),
              h("label", null, h("input", { type: "checkbox", checked: s.editable, onChange: (e) => modify(i, { editable: e.target.checked }) }), "允许圆子修改"),
              button("移除章节", () => setDraft({ ...draft, sections: draft.sections.filter((_, j) => i !== j) }))
            ),
            h("textarea", { style: multiline, placeholder: "正文（无需标题）", value: s.text, onChange: (e) => modify(i, { text: e.target.value }) })
          )),
          h(
            "div",
            { style: row },
            button("添加章节", () => setDraft({ ...draft, sections: [...draft.sections, blank()] })),
            button(draft.id ? "保存修订" : "确认创建并选用", () => request(
              draft.id ? "edit" : "create",
              { name: draft.name, sections: draft.sections, source: draft.source }
            ), true),
            button("取消", () => setDraft(null))
          )
        ) : h(
          React.Fragment,
          null,
          h(
            "div",
            { style: row },
            button("重新读取", () => request("read")),
            data?.readOnly && h("span", null, "只读模式"),
            data && !data.readOnly && button("新建插件卡", () => setDraft({ name: "", sections: [blank()] })),
            data && !data.readOnly && button("预览 Bridge 当前卡", () => request("preview"))
          ),
          data && !card && h("p", null, "尚未创建插件角色卡"),
          card && h(
            React.Fragment,
            null,
            h(
              "div",
              { style: row },
              h(
                "select",
                {
                  style: S.input,
                  "aria-label": "当前插件卡",
                  disabled: busy || data.readOnly,
                  value: card.id,
                  onChange: (e) => request("select", { id: e.target.value })
                },
                data.choices.map((c) => h("option", { key: c.id, value: c.id }, c.name))
              ),
              !data.readOnly && button("编辑章节与权限", () => setDraft(card)),
              !data.readOnly && button(data.paused ? "恢复自主修改" : "暂停自主修改", () => request("pause", { paused: !data.paused }))
            ),
            h("strong", null, "当前组合 · 修订 " + card.revision),
            h("p", { style: S.meta }, "只有明确发布的自述卡版本会更新授权章节。首选、修改草稿或换图不会自动发布。图注与图片不进入聊天提示。"),
            card.sections.map((s) => h(
              "div",
              { key: s.id },
              h("h4", null, s.title, " · ", s.editable ? "圆子可改" : "用户专属"),
              s.published && h("p", { style: S.meta }, provenance(s.published)),
              h("p", { style: { whiteSpace: "pre-wrap", overflowWrap: "anywhere" } }, s.text)
            )),
            h("h4", null, "版本历史"),
            data.history.map((v) => h(
              "div",
              { key: v.revision, style: row },
              "#" + v.revision,
              new Date(v.at).toLocaleString(),
              v.by === "self" ? "圆子" : "用户",
              v.publication && h("span", null, "发布 · 从修订 " + v.publication.from),
              button("对比", () => request("diff", { revision: v.revision }))
            )),
            diff && h(
              "div",
              null,
              h("strong", null, "版本 " + diff.revision + " → 当前"),
              !data.readOnly && button("恢复全部章节与权限", () => {
                if (window.confirm("将恢复该版本的所有章节和授权。当前版本会保留在历史中。"))
                  request("restoreCard", { revision: diff.revision });
              }),
              !diff.changes.length && !diff.removed.length && h("p", null, "章节无变化"),
              diff.removed.map((title2) => h("p", { key: title2 }, "已移除：" + title2)),
              diff.changes.map((c) => h(
                "div",
                { key: c.id },
                h("h4", null, c.previousTitle && c.previousTitle !== c.title ? c.previousTitle + " → " + c.title : c.title),
                h("p", null, "允许圆子修改：", String(c.wasEditable ?? "新增"), " → ", String(c.editable)),
                (c.previousPublication || c.published) && h("p", { style: S.meta }, provenance(c.previousPublication) + " → " + provenance(c.published)),
                h("textarea", { readOnly: true, style: multiline, value: c.before }),
                h("textarea", { readOnly: true, style: multiline, value: c.after }),
                !data.readOnly && c.before && button(
                  c.previousPublication || c.published ? "恢复该节正文与关联" : "仅恢复该节正文",
                  () => request("restore", { section: c.id, revision: diff.revision })
                )
              ))
            )
          )
        )
      );
    };
  }

  // ui/components/stat.js
  var Stat = (props) => h(
    "div",
    { className: "dfy-stat", style: { ...S.card, marginBottom: 0, gridColumn: props.wide ? "1 / -1" : "auto" } },
    h("div", { style: S.label }, icon(props.symbol, 15), props.label),
    h("div", { className: "dfy-number" }, props.value === void 0 || props.value === null || props.value === "" ? "—" : String(props.value)),
    props.hint ? h("div", { style: S.meta }, props.hint) : null,
    props.children
  );

  // ui/pages/status.js
  function Status({ state }) {
    const mem = state?.memory || {};
    const mood = state?.mood;
    const diary = state?.diary || {};
    const prom = state?.promises || {};
    const works = state?.works;
    const mail = state?.mail;
    const snap = state?.snapshot?.multi ? state.snapshot : null;
    const feelings = snap?.feelings || [];
    const meters = snap ? [["精力", snap.energy], ...feelings.map((f) => [f.name, f.weight])] : [];
    return h(
      "div",
      { style: { overflowWrap: "anywhere" } },
      h(
        "section",
        { style: { ...S.card, display: "grid", gap: sectionGap } },
        h(
          "h3",
          { className: "dfy-heading", style: { ...S.h3, margin: 0 } },
          icon("Activity"),
          snap ? "此刻的感受与精力" : "现在的心情"
        ),
        h(
          "div",
          { className: "dfy-mood" },
          h(
            "div",
            null,
            h("div", { style: S.big }, mood ? mood.faded ? "已经散了" : mood.tone : "没什么特别"),
            mood && h("div", { style: S.meta }, [mood.hours + " 小时前", mood.cause].filter(Boolean).join(" · "))
          ),
          h("div", null, ...meters.map(([name, value], i) => {
            const percent = Math.round(value * 100) + "%";
            return h(
              "div",
              { key: i, className: "dfy-meter" },
              name,
              h("div", { className: "dfy-bar" }, h("span", { style: { width: percent } })),
              h("code", null, percent)
            );
          }))
        ),
        (snap || mood && !mood.faded) && h(
          "details",
          { style: { fontSize: 12, lineHeight: 1.8 } },
          h("summary", { style: { cursor: "pointer", color: "#52525b" } }, "查看状态详情"),
          mood && !mood.faded && h("div", null, "心情强度 " + mood.effective),
          ...feelings.filter((f) => f.cause && f.cause !== mood?.cause).map((f) => h("div", { key: f.type }, f.name + " · " + f.cause)),
          snap && h("div", null, "表达提示 · " + (snap.hint?.replace(/^【此刻感受】/, "") || "现在没有明显的情绪起伏")),
          snap && h("div", null, "独处单次正文上限 " + snap.maxBody + " 字")
        )
      ),
      h(
        "div",
        { style: S.stats },
        h(Stat, {
          symbol: "Database",
          wide: true,
          label: "长期记忆",
          value: mem.total,
          hint: `核心 ${mem.core ?? 0} · 重要 ${mem.important ?? 0} · 普通 ${mem.normal ?? 0}${mem.fading ? ` · 快淡忘 ${mem.fading}` : ""}`
        }, mem.total > 0 && h(
          "div",
          { className: "dfy-bar", "aria-hidden": true },
          ...[mem.core, mem.important, mem.normal].map((count, i) => h("span", { key: i, style: { width: 100 * (count || 0) / mem.total + "%" } }))
        )),
        h(Stat, { symbol: "ListChecks", label: "承诺", value: prom.total, hint: prom.due ? `到点未提醒 ${prom.due}` : "没有到点的" }),
        h(Stat, {
          symbol: "BookOpen",
          label: "今天日记",
          value: diary.todaySections ? `${diary.todaySections} 段` : "还没写",
          hint: diary.lastDate ? `最近一次 ${diary.lastDate}` : ""
        }),
        h(Stat, {
          symbol: "Files",
          label: "作品库",
          value: works?.total,
          hint: works ? h(
            "div",
            { style: { display: "flex", flexWrap: "wrap", columnGap: 8 } },
            h("span", null, "草稿 " + works.drafts),
            h("span", null, "旧稿 " + works.versions),
            h("span", null, "项目 " + works.projects)
          ) : ""
        }),
        h(Stat, {
          symbol: "Inbox",
          label: "信箱",
          value: mail?.total,
          hint: mail ? `未读 ${mail.unread}` : ""
        })
      )
    );
  }

  // ui/pages/about.js
  var About = ({ info, openDir }) => h(
    "div",
    null,
    h(
      "div",
      { style: S.card },
      h("h3", { style: S.h3 }, "这是什么"),
      h(
        "div",
        { style: S.p },
        "大肥鱼的人格数据层：她不随会话消失的那部分状态。全部落成普通文件（json / md），人和程序都能直接读。"
      )
    ),
    h(
      "div",
      { style: S.card },
      h("h3", { style: S.h3 }, "记忆怎么淡"),
      h(
        "div",
        { style: S.p },
        "core 永不淡忘 · important 半衰期 21 天 · normal 7 天。淡出不是删除，是模糊化后进归档 —— 「记不清了」和「没发生过」是两件事。"
      )
    ),
    h(
      "div",
      { style: S.card },
      h("h3", { style: S.h3 }, "心情怎么算"),
      h(
        "div",
        { style: S.p },
        "底色（慢变）+ 冲量（某件事带来的起伏）+ 渣（坏事散完也回不到原位的那一截）。"
      )
    ),
    h(
      "div",
      { style: S.card },
      h("h3", { style: S.h3 }, "和 QQ 桥接的关系"),
      h(
        "div",
        { style: S.p },
        "插件可以独立绑定会话、管理记忆参数和自注入。QQ 消息和桥接角色卡仍由桥接负责。若同时使用桥接，搬迁数据后请核对目录并重启桥接。"
      )
    ),
    h(
      "div",
      { style: S.card },
      h("h3", { style: S.h3 }, "备份 / 迁移"),
      h(
        "div",
        { style: S.p },
        "把整个数据根目录拷走就是完整备份，拷回来就是恢复。不要只拷 memory/ —— 日记、心情、作品库、信箱是分开的。"
      ),
      h("button", {
        style: S.btn,
        disabled: !info?.dataRoot,
        onClick: () => openDir(info.dataRoot)
      }, "打开数据目录")
    )
  );

  // ui/pages/logs.js
  function RuntimeLogs({ jget }) {
    const pageSize2 = 10;
    const [page, setPage] = React.useState(1);
    const top = React.useRef(null);
    const [data, setData] = React.useState(null);
    const [error, setError] = React.useState("");
    const [filter, setFilter] = React.useState("");
    const [failures, setFailures] = React.useState(false);
    const [busy, setBusy] = React.useState(false);
    const refresh = async () => {
      setBusy(true);
      try {
        setData(await jget("/logs"));
        setPage(1);
        setError("");
      } catch (e) {
        setError(e.message);
      } finally {
        setBusy(false);
      }
    };
    React.useEffect(() => {
      refresh();
    }, []);
    const state = { ok: "有记录", empty: "暂无日志", unconfigured: "未配置", unavailable: "读取失败" };
    const names = {
      start: "启动",
      stop: "退出",
      tool: "工具",
      http: "接口",
      binding: "会话绑定",
      mount: "工具挂载",
      wake: "唤醒",
      turn: "模型回合",
      decision: "行为选择",
      usage: "模型用量",
      incoming: "收到消息",
      reply: "已回复",
      prompt: "模型投递",
      plugin: "插件",
      injection: "记忆注入",
      "self-inject": "自注入",
      autonomy: "独处",
      mood: "心情",
      affinity: "关系",
      diary: "后台日记"
    };
    const results = { ok: "正常", denied: "拒绝", skipped: "跳过", error: "失败", started: "开始" };
    const rows = (data?.rows || []).filter((r) => (!failures || ["error", "denied"].includes(r.result)) && JSON.stringify(r).toLowerCase().includes(filter.trim().toLowerCase()));
    const pages = Math.ceil(rows.length / pageSize2);
    const start = (page - 1) * pageSize2;
    const pager = (bottom) => h(
      "div",
      { style: { ...S.actions, marginTop: sectionGap } },
      h("span", { style: { ...S.meta, marginRight: "auto" } }, "共 " + rows.length + " 条 · 第 " + page + " / " + pages + " 页"),
      ...[-1, 1].map((step) => {
        const disabled = page + step < 1 || page + step > pages;
        return h("button", {
          key: step,
          disabled,
          style: disabled ? { ...S.btn, opacity: 0.45, cursor: "default" } : S.btn,
          onClick: () => {
            setPage(page + step);
            if (bottom) top.current?.scrollIntoView({ block: "start" });
          }
        }, step < 0 ? "上一页" : "下一页");
      })
    );
    return h(
      "div",
      { ref: top, style: { overflowWrap: "anywhere" } },
      h(
        "div",
        { style: S.card },
        h(
          "div",
          { style: S.actions },
          h("input", { placeholder: "按追踪 ID、接口或工具筛选", value: filter, onChange: (e) => {
            setFilter(e.target.value);
            setPage(1);
          }, style: S.input }),
          h("label", null, h("input", { type: "checkbox", checked: failures, onChange: (e) => {
            setFailures(e.target.checked);
            setPage(1);
          } }), "只看失败和拒绝"),
          h("button", { style: S.btn, disabled: busy, onClick: refresh }, "刷新日志")
        ),
        data && h("p", { style: S.meta }, "记忆插件 · " + state[data.memory] + "　桥接 · " + state[data.bridge] + "　每端最多显示最近 100 条。点击追踪 ID 可查看同一次请求。"),
        error && h("p", { style: S.err }, error),
        rows.length > 0 && pager(false)
      ),
      data && !rows.length && h("p", { style: S.meta }, "暂无匹配记录"),
      rows.length > 0 && h(
        "div",
        { className: "dfy-console" },
        ...rows.slice(start, start + pageSize2).map((r, i) => h(
          "article",
          { key: start + i },
          h("div", null, h("time", null, new Date(r.ts).toLocaleString("zh-CN")), " · " + (r.component === "memory" ? "记忆插件" : "桥接") + " · " + (names[r.event] || r.event) + " · ", h("span", { style: { error: S.err, denied: S.warn, ok: S.ok, started: { color: "#2563eb" } }[r.result] }, results[r.result] || r.result)),
          h("div", { style: { ...S.meta, fontFamily: MONO } }, Object.entries(r).filter(([k]) => !["ts", "component", "event", "result", "traceId"].includes(k)).map(([k, v]) => k + "=" + v).join("  ")),
          r.traceId && h("button", { style: { ...S.btnTiny, maxWidth: "100%", overflowWrap: "anywhere" }, onClick: () => {
            setPage(1);
            setFailures(false);
            setFilter(filter === r.traceId ? "" : r.traceId);
          } }, r.traceId)
        ))
      ),
      pages > 1 && pager(true)
    );
  }

  // ui/pages/autonomy/continuity.js
  function Continuity({ s }) {
    return typeof s?.selfContext === "string" && h(
      "div",
      { style: S.card },
      h("h3", { style: S.h3 }, "主会话可见内容 · 预览"),
      h("p", { style: { ...S.p, whiteSpace: "pre-wrap", overflowWrap: "anywhere" } }, s.continuity ? s.selfContext || "暂时没有可带入聊天的经历或念头。" : "已关闭，之前带入聊天的内容仍会保留。"),
      h("div", { style: S.meta }, "最多 200 字。私人手记正文不会自动带入聊天。")
    );
  }

  // ui/pages/autonomy/preferences.js
  var choices = [
    ["guidance", "独处建议", "参考当前感受和已有进展，安排下一次独处。"],
    ["growth", "人格成长", "从新经历中记录偏好、观点和习惯。"],
    ["reflection", "自我反思", "在已有独处机会中回看相关决定和经历。"],
    ["continuity", "近况同步", "让聊天看到近况摘要。关闭后已写入聊天的内容仍会保留。"]
  ];
  function Preferences({ s, button, jpost, refresh }) {
    const available = choices.filter(([key]) => typeof s?.[key] === "boolean");
    if (!available.length) return null;
    const locked = s.reason === "busy";
    return h(
      "div",
      { style: S.card },
      h("h3", { style: S.h3 }, "成长与同步"),
      locked && h("p", { style: S.meta }, "本次独处结束后可调整。"),
      ...available.map(([key, title2, hint]) => h(
        "div",
        { key, style: {
          ...S.actions,
          justifyContent: "space-between",
          padding: "10px 0",
          borderTop: S.card.border
        } },
        h(
          "div",
          { style: { flex: "1 1 175px", minWidth: 0 } },
          h("strong", { style: { fontSize: 13 } }, title2),
          h("div", { style: S.meta }, hint)
        ),
        locked ? h("span", { style: S.meta }, s[key] ? "已开启" : "已关闭") : button((s[key] ? "关闭" : "开启") + title2, async () => {
          await jpost("/autonomy/" + key, { enabled: !s[key], revision: s.revision });
          await refresh();
        })
      ))
    );
  }

  // ui/pages/autonomy/executor.js
  var modes = { bridge: "桥接调度", observe: "插件观察", run: "插件执行" };
  var reasons = {
    "session-prepare": "创建独处会话失败",
    "session-input": "准备独处材料失败",
    "adapter-missing": "未找到模型适配器",
    "model-auth": "模型凭据无效",
    "model-quota": "模型账户额度不足",
    "model-rate": "模型服务限流",
    "model-network": "模型连接失败",
    "model-server": "模型服务端异常",
    "model-config": "模型或请求配置不兼容",
    "model-aborted": "模型服务取消请求",
    "model-dispatch": "提交模型请求失败",
    "model-stream": "读取模型响应失败",
    "model-finish": "模型异常结束",
    "model-empty": "模型未返回完整响应",
    "model-timeout": "模型请求超时",
    "route-check": "复核会话或模型失败",
    "save-failed": "保存独处结果失败",
    "not-ready": "等待绑定会话和模型",
    "idle-short": "尚未达到空闲时间",
    "qq-wait": "正在等待 QQ 消息，回合结束后核算空闲时间",
    "qq-busy": "桥接报告忙碌",
    "agent-busy": "聊天仍在进行",
    "inbox-pending": "聊天有待处理输入",
    "session-unavailable": "无法确认已保存的会话或上次模型",
    "model-missing": "聊天尚无可用模型",
    "host-unavailable": "宿主模型服务不可用",
    "read-only": "只读模式",
    "quiet-hours": "不在运行时段",
    observed: "符合条件，未调用模型",
    saved: "已保存",
    running: "本次独处进行中",
    interrupted: "已中断",
    stale: "需要重新授权",
    unavailable: "暂不可用",
    timeout: "已超时",
    bad_output: "结果未通过检查"
  };
  function Schedule({ s, names, format }) {
    const state = s.executor;
    if (!state || state.mode === "bridge") return null;
    const status = !state.authorized ? "绑定已变化，请重新授权" : !state.available ? "宿主暂不可用或处于只读模式" : s.paused ? "已暂停" : reasons[state.detail] || reasons[state.reason] || names[state.reason] || "等待检查";
    return h(
      "div",
      { style: { ...S.meta, borderTop: S.card.border, paddingTop: 8, marginTop: 8 } },
      h("div", null, status, state.lastCheckAt ? " · " + format(state.lastCheckAt) : ""),
      state.lastCheckAt && [
        Number.isFinite(state.idleMinutes) ? "检查时空闲 " + state.idleMinutes + " 分钟" : "",
        state.routeSource === "stored" ? "已保存会话" : state.routeSource === "loaded" ? "已加载会话" : "",
        state.nextCheckAt ? "下次检查约 " + format(state.nextCheckAt) : ""
      ].filter(Boolean).join(" · ")
    );
  }
  function Executor({ s, jpost, refresh, busy, run }) {
    const [confirm, setConfirm] = React.useState(false);
    const state = s?.executor;
    if (!state) return null;
    const change = (mode) => run(async () => {
      await jpost("/autonomy/executor", { revision: s.revision, bindingRevision: state.bindingRevision, mode, confirm: mode === "run" && confirm });
      setConfirm(false);
      await refresh();
    });
    const local = state.mode !== "bridge";
    return h(
      "div",
      { style: S.card },
      h("h3", { style: S.h3 }, "独处执行方 · " + modes[state.mode]),
      h("p", { style: S.p }, "插件观察只检查条件，不领取机会。插件执行会使用绑定会话最近的模型，可能产生费用。两种插件模式都会停止桥接领取独处任务。"),
      h("p", { style: S.meta }, state.storedAvailable ? "聊天会话卸载后仍可使用上次实际请求的模型。启用桥接可选接口后，QQ 新消息也会打断独处。" : "当前宿主需要聊天会话保持加载。"),
      h(
        "div",
        { style: S.actions },
        local && h("button", { style: S.btn, disabled: busy, onClick: () => change("bridge") }, "恢复桥接调度"),
        state.mode !== "observe" && h("button", { style: S.btn, disabled: busy || !state.available, onClick: () => change("observe") }, "仅插件观察")
      ),
      state.available && (state.mode !== "run" || !state.authorized) && h(
        "div",
        { style: S.actions },
        h("label", null, h("input", { type: "checkbox", checked: confirm, disabled: busy, onChange: (e) => setConfirm(e.target.checked) }), "允许后台调用模型"),
        h("button", { style: S.btn, disabled: busy || !confirm || s.reason === "unbound", onClick: () => change("run") }, "开启插件执行")
      )
    );
  }

  // ui/pages/autonomy/reflection.js
  function Reflection({ s, button, jpost, refresh, format, names }) {
    return Array.isArray(s?.reviews) && h(
      "div",
      { style: S.card },
      h("h3", { style: S.h3 }, "自我反思与认知 · " + (s.reflection ? "已开启" : "已关闭")),
      h("p", { style: S.meta }, "在已有独处机会中回看相隔至少 24 小时的相关决定与经历。每 7 天最多写一次。正文私密，只有另写的近况摘要可进入聊天。"),
      s.reflection && !s.reviews.length && h("p", { style: S.meta }, "暂时没有回顾。圆子可以选择跳过。"),
      ...s.reviews.map((r) => h(
        "details",
        { key: r.id, style: S.p },
        h("summary", null, format(r.createdAt) + " · " + r.evidence.map((e) => names[e.action]).join(" → ")),
        h("div", { style: S.meta }, r.evidence.map((e) => format(e.at) + " " + names[e.action]).join(" → ")),
        h("div", { style: { whiteSpace: "pre-wrap", overflowWrap: "anywhere" } }, r.body),
        h("p", { style: S.meta }, r.selfSummary ? "给自己的摘要 · " + r.selfSummary : "仅保留私密正文"),
        s.reason !== "busy" && button("移除这次回顾", async () => {
          if (!window.confirm("移除这篇回顾及摘要？保留原始手记和已有聊天记录。")) return;
          await jpost("/autonomy/forgetReview", { id: r.id, revision: s.revision });
          await refresh();
        })
      ))
    );
  }

  // ui/pages/autonomy/growth.js
  function Growth({ s, button, jpost, refresh, format }) {
    return Array.isArray(s?.traits) && h(
      "div",
      { style: S.card },
      h("h3", { style: S.h3 }, "经历与人格成长 · " + (s.growth ? "已开启" : "已关闭")),
      h("p", { style: S.meta }, "独处时可以记录自己的偏好、观点和习惯。每类保留一条，至少 3 天有手记支持且首尾相隔满 7 天后，才会随近况进入聊天。"),
      s.growth && !s.continuity && h("p", { style: S.meta }, "近况同步已关闭，成长记录仅供独处和此处查看。"),
      s.growth && !s.traits.length && h("p", { style: S.meta }, "尚未记录观察。不会从旧手记自动推断。"),
      ...s.traits.map((t) => h(
        "div",
        { key: t.kind, style: { ...S.p, overflowWrap: "anywhere" } },
        h("strong", null, t.label + " · " + (t.established ? "已形成" : "观察中")),
        h("div", null, t.text),
        h("div", { style: S.meta }, "有 " + t.days + " 天的手记支持 · 首次 " + format(t.first) + " · 最近 " + format(t.last)),
        s.reason !== "busy" && button("移除这条" + t.label, async () => {
          if (!window.confirm("移除这条观察及其累计记录？原始手记和已有聊天记录将保留。")) return;
          await jpost("/autonomy/forgetTrait", { kind: t.kind, revision: s.revision });
          await refresh();
        })
      ))
    );
  }

  // ui/pages/autonomy/guidance.js
  function Guidance({ s }) {
    return s?.preview && h(
      "div",
      { style: S.card },
      h("h3", { style: S.h3 }, "独处建议 · " + (s.guidance ? "已开启" : "已关闭")),
      h("p", { style: S.p }, "当前预览" + (s.preview.energy == null ? "" : " · 精力 " + Math.round(s.preview.energy * 100) + "%")),
      h("p", { style: S.p }, s.preview.text, s.preview.title ? "「" + s.preview.title + "」" : ""),
      h("div", { style: S.meta }, "预览不会调用模型，也不占用独处次数。")
    );
  }

  // ui/pages/autonomy/contact.js
  function Contact({ s, jpost, refresh, run, busy }) {
    return s?.contactMode && h(
      "div",
      { style: S.card },
      h("h3", { style: S.h3 }, "主动联系"),
      h(
        "label",
        { style: { ...S.actions, justifyContent: "space-between", fontSize: 13, marginBottom: 8 } },
        "私聊策略",
        h(
          "select",
          {
            style: selectInput,
            value: s.contactMode,
            disabled: busy || s.reason === "busy",
            onChange: (e) => {
              const mode = e.target.value;
              run(async () => {
                await jpost("/autonomy/contact", { mode, revision: s.revision });
                await refresh();
              });
            }
          },
          h("option", { value: "off" }, "沿用原策略"),
          h("option", { value: "natural" }, "自然联系"),
          h("option", { value: "topics" }, "只聊具体话题")
        )
      ),
      h("p", { style: S.p }, "有想分享的经历或待说的念头时，至少安静 30 分钟再考虑。自然联系还允许安静 4 小时后随意问候。"),
      h("p", { style: S.meta }, "新策略只在 9:00 至 22:00 之间考虑主动联系。精力不足、情绪紧绷或上次主动发言后 12 小时内没有回应时，先不打扰。正常回复和承诺提醒不受影响。"),
      s.reason === "busy" && h("p", { style: S.meta }, "本次独处结束后可切换。")
    );
  }

  // ui/pages/autonomy/sharing.js
  function Sharing({ s, button, jpost, refresh, format }) {
    return s?.shares && h(
      "div",
      { style: S.card },
      h("h3", { style: S.h3 }, "主动分享 · " + (s.sharing ? "已开启" : "已关闭")),
      h("p", { style: S.meta }, "仅在已有的私聊主动机会中考虑明确想分享的新手记。到时不自动发送，暂停独处也会暂停分享。"),
      s.reason !== "busy" && button(s.sharing ? "关闭主动分享" : "开启主动分享", async () => {
        await jpost("/autonomy/sharing", { enabled: !s.sharing, revision: s.revision });
        await refresh();
      }),
      !s.shares.length && h("p", { style: S.meta }, "还没有记录想主动分享的经历。"),
      ...s.shares.map((e, i) => h("div", { key: i, style: S.p }, e.title + " · " + (e.state === "waiting" ? "最早考虑于 " + format(e.due) : { opened: "已查看，未确认发送", shared: "已分享（模型标记）", dismiss: "已放下" }[e.state] || e.state)))
    );
  }

  // ui/pages/autonomy/interests.js
  function Interests({ s, format }) {
    return s && h(
      "div",
      { style: S.card },
      h("h3", { style: S.h3 }, "兴趣方向 · " + s.interests.length),
      s.interestDetails?.length > 0 && h("p", { style: S.meta }, "按实际留下手记的天数计算。探索满 3 天算深入，连续 14 天没有新念头或进展开始冷却，30 天后搁置。再次投入时保留以往积累。"),
      !s.interests.length && h("p", { style: S.meta }, "还没有明确的兴趣方向。零散的灵感会单独记在下面。"),
      ...(s.interestDetails || s.interests.map((label) => ({ id: label, label }))).map((i) => h(
        "div",
        { key: i.id, style: { ...S.p, overflowWrap: "anywhere" } },
        h("strong", null, i.label),
        i.stageLabel && h("span", null, " · " + i.stageLabel),
        i.stageLabel && h("div", { style: S.meta }, "探索 " + i.activityDays + " 天 · " + i.fragments + " 段手记 · " + (i.idleDays ? i.idleDays + " 天前有新动态" : "最近一天有新动态") + (i.revivedAt ? " · 上次重新燃起 " + format(i.revivedAt) : "")),
        i.source && h("div", { style: S.meta }, (i.source === "chat" ? "聊天中发现" : "独处时发现") + " · " + format(i.createdAt) + " · 未完成 " + i.openCount + " 项" + (i.lastEngagedAt ? " · 最近创作 " + format(i.lastEngagedAt) : ""))
      ))
    );
  }

  // ui/pages/autonomy/intentions.js
  function Intentions({ s, format }) {
    return s && h(
      "div",
      { style: S.card },
      h("h3", { style: S.h3 }, "未完成的念头 · " + s.intentions.length),
      !s.intentions.length && h("p", { style: S.meta }, "暂时没有想继续的事。"),
      ...s.intentions.map((i) => h(
        "div",
        { key: i.id, style: S.p },
        h("strong", null, i.title),
        h("div", { style: S.meta }, (i.source === "chat" ? "聊天" : "独处") + " · " + format(i.createdAt) + " · " + (i.interest || "独立灵感") + " · " + (i.fragments ? i.fragments + " 段手记" : "尚未写下片段")),
        i.purpose && h("div", null, i.purpose),
        i.nextStep && h("div", null, "下一步 · " + i.nextStep),
        i.status === "deferred" && h("div", { style: S.meta }, "推迟至 " + format(i.notBefore))
      ))
    );
  }

  // ui/pages/autonomy/history.js
  function History({ s, format, names }) {
    return s && h(
      "div",
      { style: S.card },
      h("h3", { style: S.h3 }, "最近尝试"),
      ...s.history.map((a, i) => h(
        "div",
        { key: i, style: S.p },
        format(a.startedAt) + " · " + (names[a.outcome] || a.outcome) + (a.reasonCode ? " · " + (reasons[a.detail] || reasons[a.reasonCode] || "原因未知") : ""),
        a.technical && h("div", { style: S.meta }, "技术故障，本次未占用独处额度"),
        a.advice && h("div", { style: S.meta }, "当时的建议 · " + a.advice)
      ))
    );
  }

  // ui/pages/autonomy/journal.js
  var pageSize = 5;
  var row2 = {
    ...S.btn,
    display: "flex",
    alignItems: "center",
    gap: 12,
    width: "100%",
    boxSizing: "border-box",
    padding: "12px 0",
    border: 0,
    textAlign: "left"
  };
  var summary = { ...S.actions, flex: "1 1 auto", minWidth: 0, rowGap: 2 };
  var title = { flex: "1 1 210px", minWidth: 0, fontSize: 13, fontWeight: 500, lineHeight: 1.6, overflowWrap: "anywhere" };
  var date = { ...S.meta, flex: "0 0 136px", textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
  function Journal({ s, run, busy, jpost, format, entry, setEntry }) {
    const [page, setPage] = React.useState(0);
    if (!s) return null;
    const pages = Math.ceil(s.recent.length / pageSize);
    const current = Math.min(page, Math.max(0, pages - 1));
    const offset = current * pageSize;
    const move = (delta) => {
      setEntry(null);
      setPage(current + delta);
    };
    return h(
      "div",
      { style: s.recent.length ? { ...S.card, paddingBottom: 0 } : S.card },
      h("h3", { style: { ...S.h3, marginBottom: 12 } }, "私人手记"),
      !s.recent.length && h("div", { style: S.meta }, "还没有手记。"),
      ...s.recent.slice(offset, offset + pageSize).map((e) => {
        const open = entry?.id === e.id;
        const time = format(e.createdAt);
        const toggle = () => run(async () => {
          if (open) return setEntry(null);
          const { entry: note2 } = await jpost("/autonomy/entry", { id: e.id });
          setEntry({ ...note2, id: e.id });
        });
        return h(
          "div",
          { key: e.id, style: { borderTop: S.card.border } },
          h(
            "button",
            {
              type: "button",
              style: row2,
              disabled: busy,
              onClick: toggle,
              "aria-expanded": open,
              "aria-label": (open ? "收起 · " : "") + e.title + " · " + time
            },
            h("span", { style: summary }, h("span", { style: title }, e.title), h("time", { style: date }, time)),
            icon(open ? "ChevronDown" : "ChevronRight", 14)
          ),
          open && h("div", { style: { ...S.p, margin: 0, paddingBottom: 12, whiteSpace: "pre-wrap" } }, entry.body)
        );
      }),
      pages > 1 && h(
        "nav",
        { "aria-label": "私人手记翻页", style: {
          ...S.actions,
          justifyContent: "space-between",
          borderTop: S.card.border,
          padding: "12px 0"
        } },
        h("button", { type: "button", style: S.btnTiny, disabled: busy || current === 0, onClick: () => move(-1) }, "上一页"),
        h("span", { style: S.meta, "aria-live": "polite" }, "最近 " + s.recent.length + " 条 · " + (current + 1) + " / " + pages),
        h("button", { type: "button", style: S.btnTiny, disabled: busy || current === pages - 1, onClick: () => move(1) }, "下一页")
      )
    );
  }

  // ui/pages/autonomy/index.js
  var views = ["近况与兴趣", "成长与手记", "独处设置"];
  function Activity({ jget, jpost }) {
    const [view, setView] = React.useState(views[0]);
    const [s, setStatus] = React.useState(null);
    const [entry, setEntry] = React.useState(null);
    const [error, setError] = React.useState("");
    const [busy, setBusy] = React.useState(false);
    const names = {
      propose: "产生念头",
      progress: "留下片段",
      finish: "完成",
      defer: "延期",
      drop: "放下",
      rest: "休息",
      review: "自我反思",
      running: "进行中",
      expired: "已过期",
      cancelled: "已取消",
      aborted: "中断",
      ready: "预算可用",
      disabled: "已停用",
      "retry-wait": "技术故障，等待重试",
      "retry-limit": "今日技术故障已达上限，暂停重试",
      unbound: "未绑定",
      busy: "已有任务",
      paused: "已暂停",
      capacity: "容量已满",
      cooldown: "冷却中",
      "daily-limit": "今日已达上限"
    };
    const format = (t) => new Date(t).toLocaleString("zh-CN");
    async function run(work) {
      setBusy(true);
      setError("");
      try {
        await work();
      } catch (e) {
        setError(e.message);
      } finally {
        setBusy(false);
      }
    }
    const refresh = async () => setStatus(await jget("/autonomy/status"));
    React.useEffect(() => {
      run(refresh);
    }, []);
    const button = (title2, work) => h("button", { style: S.btn, disabled: busy, onClick: () => run(work) }, title2);
    const props = { s, button, jpost, refresh, format, names, run, busy, entry, setEntry };
    return h(
      "div",
      { style: { overflowWrap: "anywhere" } },
      error ? h("p", { style: S.err }, error) : null,
      h(
        "div",
        { style: { ...S.actions, marginBottom: sectionGap } },
        button("刷新", refresh),
        s && button(s.paused ? "恢复独处资格" : "暂停独处", async () => {
          await jpost("/autonomy/pause", { paused: !s.paused, revision: s.revision });
          await refresh();
        })
      ),
      s && h(
        "div",
        { style: S.card },
        h(
          "div",
          { style: { ...S.actions, justifyContent: "space-between" } },
          h("strong", { style: S.big }, names[s.reason] || s.reason),
          s.executor && h("span", { style: S.meta }, modes[s.executor.mode])
        ),
        h("div", { style: { ...S.meta, marginTop: 4 } }, "今日已用额度 " + s.count + " 次 · 共保存 " + s.entries + " 段手记"),
        ["retry-wait", "retry-limit"].includes(s.reason) && h("div", { style: S.meta }, "最早重试时间 " + format(s.retryWindowAt ?? s.nextEligibleAt) + " · 仍需满足运行时段和空闲条件"),
        ["cooldown", "daily-limit", "busy"].includes(s.reason) && h("div", { style: S.meta }, "最早可再尝试 " + format(s.nextEligibleAt)),
        h(Schedule, props)
      ),
      s && h(
        "div",
        { role: "group", "aria-label": "独处内容", style: {
          display: "grid",
          gridTemplateColumns: "repeat(3,minmax(0,1fr))",
          gap: 3,
          borderRadius: 8,
          padding: 3,
          background: "#f4f4f5",
          marginBottom: sectionGap
        } },
        ...views.map((label) => h("button", {
          key: label,
          type: "button",
          "aria-pressed": view === label,
          onClick: () => setView(label),
          style: {
            ...S.tab,
            ...view === label ? S.tabOn : {},
            minWidth: 0,
            whiteSpace: "normal",
            padding: "7px 2px",
            fontSize: 12
          }
        }, label))
      ),
      s && view === views[0] && h(
        React.Fragment,
        null,
        h(Continuity, props),
        h(Interests, props),
        h(Intentions, props),
        h(Guidance, props)
      ),
      s && view === views[1] && h(
        React.Fragment,
        null,
        h(Growth, props),
        h(Reflection, props),
        h(Journal, props),
        h(History, props)
      ),
      s && view === views[2] && h(
        React.Fragment,
        null,
        h(Executor, { ...props, key: s.executor?.bindingRevision }),
        h(Preferences, props),
        h(Contact, props),
        h(Sharing, props)
      )
    );
  }

  // ui/pages/tuning.js
  function useTuning({ tab, jget, jpost, setErr, setMsg, flash }) {
    const [tune, setTune] = React.useState(null);
    const [tuneDraft, setTuneDraft] = React.useState({});
    const [tuneBusy, setTuneBusy] = React.useState(false);
    const [loadFailed, setLoadFailed] = React.useState(false);
    const loadTuning = React.useCallback(async () => {
      setErr("");
      setLoadFailed(false);
      try {
        const t = await jget("/tuning");
        setTune(t);
        setTuneDraft(t?.values || {});
      } catch (e) {
        setLoadFailed(true);
        setErr(String(e?.message ?? e));
      }
    }, []);
    React.useEffect(() => {
      if (tab === "tuning" && !tune) loadTuning();
    }, [tab, tune, loadTuning]);
    const tuningPatch = () => {
      const cur = tune?.values || {};
      const out = {};
      for (const [k, v] of Object.entries(tuneDraft)) {
        if (v === "" || v === null || v === void 0) continue;
        if (String(cur[k]) !== String(v)) out[k] = v;
      }
      return out;
    };
    const tuningDirty = () => Object.keys(tuningPatch()).length > 0;
    const saveTuning = async (importLegacy = false) => {
      const patch = tuningPatch();
      if (!importLegacy && !Object.keys(patch).length) {
        flash("没有改动");
        return;
      }
      setTuneBusy(true);
      setErr("");
      setMsg("");
      try {
        const r = await jpost("/tuning", importLegacy ? { importLegacy: true } : { patch });
        setTune((t) => ({ ...t || {}, ...r, values: r.values, fromFile: r.fromFile }));
        setTuneDraft(r.values || {});
        const tail = r.syncExport?.ok ? `｜memory.md 已同步（${r.syncExport.entries} 条）` : r.syncExport?.error ? `｜memory.md 没同步上：${r.syncExport.error}` : "";
        flash(`已保存 ${r.changed?.length || 0} 项${tail}`);
      } catch (e) {
        setErr(String(e?.message ?? e));
      } finally {
        setTuneBusy(false);
      }
    };
    const renderTuning = () => {
      const spec = tune?.spec || [];
      const dflt = tune?.defaults || {};
      if (!tune) return loadFailed ? h("button", { style: S.btn, onClick: loadTuning }, "重新读取参数") : h("div", { style: S.meta }, "读取中…");
      return h(
        "div",
        null,
        h(
          "div",
          { style: S.card },
          h("div", { style: S.h3 }, "这些参数存在哪"),
          h(
            "div",
            { style: S.p },
            tune.source === "bridge" ? "正在沿用桥接参数。导入或首次保存后由插件独立管理，不再跟随桥接配置变化。" : tune.source === "plugin" ? "正在使用插件保存的记忆参数。" : "正在使用默认参数，首次保存后写入插件状态目录。"
          ),
          h("div", { style: S.meta }, "周期适用于桥接唤醒和插件按回合注入。系统快照不使用周期。可在「注入 → 高级参数」选择方式。"),
          h("div", { style: S.code }, tune.file || "—"),
          tune.source === "bridge" && h("button", {
            style: S.btn,
            disabled: tuneBusy || tuningDirty(),
            onClick: () => saveTuning(true)
          }, "导入当前桥接参数")
        ),
        spec.map((g) => h(
          "div",
          { key: g.group, style: S.card },
          h("div", { style: { ...S.h3, marginBottom: 10 } }, g.group),
          (g.fields || []).map((f) => h(
            "div",
            { key: f.key, style: { marginBottom: 10 } },
            h(
              "div",
              { style: { display: "flex", alignItems: "center", gap: 10 } },
              h(
                "div",
                { style: { flex: "1 1 auto", fontSize: 13 } },
                f.label,
                f.unit ? h("span", { style: { ...S.meta, marginLeft: 4 } }, `（${f.unit}）`) : null,
                h("span", { style: { ...S.meta, marginLeft: 8 } }, `默认 ${dflt[f.key]}`)
              ),
              f.type === "bool" ? h("button", {
                style: tuneDraft[f.key] ? S.btnPrimary : S.btn,
                disabled: tuneBusy || tune.found === false,
                onClick: () => setTuneDraft((d) => ({ ...d, [f.key]: !d[f.key] }))
              }, tuneDraft[f.key] ? "开" : "关") : f.type === "enum" ? h("select", {
                style: selectInput,
                value: tuneDraft[f.key] ?? f.def,
                disabled: tuneBusy || tune.found === false || (f.disabledWhen ? f.disabledWhen(tuneDraft) : false),
                onChange: (ev) => setTuneDraft((d) => ({ ...d, [f.key]: ev.target.value }))
              }, (f.options || []).map(([v, label]) => h("option", { key: v, value: v }, label))) : h("input", {
                type: "number",
                style: numberInput,
                min: f.min,
                max: f.max,
                step: f.step,
                value: tuneDraft[f.key] === void 0 || tuneDraft[f.key] === null ? "" : tuneDraft[f.key],
                disabled: tuneBusy || tune.found === false,
                onChange: (ev) => {
                  const v = ev.target.value === "" ? "" : Number(ev.target.value);
                  setTuneDraft((d) => ({ ...d, [f.key]: v }));
                }
              })
            ),
            f.hint ? h("div", { style: S.meta }, f.hint) : null
          ))
        )),
        tuningDirty() ? h("div", { style: { ...S.warn, marginBottom: 8 } }, "有未保存的改动") : null,
        h(
          "div",
          { style: S.actions },
          h("button", {
            style: tuningDirty() ? S.btnPrimary : S.btn,
            disabled: tuneBusy || tune.found === false || !tuningDirty(),
            onClick: () => saveTuning()
          }, tuneBusy ? "保存中…" : "保存"),
          h("button", {
            style: S.btn,
            disabled: tuneBusy || tune.found === false,
            title: "只填进输入框，还要点保存",
            onClick: () => setTuneDraft({ ...tune.defaults || {} })
          }, "填默认值"),
          h("button", { style: S.btn, disabled: tuneBusy, onClick: loadTuning }, "重新读取")
        )
      );
    };
    return renderTuning;
  }

  // ui/pages/personal-import.js
  var labels = { identity: "自我认知", appearance: "形象设定", cards: "人设卡与角色卡", notes: "写给自己的笔记" };
  var kinds = { work: "当前稿", archive: "历史版本", draft: "草稿" };
  var states = { ready: "待复制", saved: "已保存", skip: "已跳过", conflict: "冲突", failed: "失败" };
  var row3 = { ...S.actions, marginTop: 10 };
  var wrap = { ...S.meta, overflowWrap: "anywhere" };
  function readImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(",")[1]);
      reader.onerror = () => reject(Error("图片读取失败"));
      reader.readAsDataURL(file);
    });
  }
  function PersonalImport({ jpost, disabled, open }) {
    const [catalog, setCatalog] = React.useState(null);
    const [selection, select] = React.useState([]);
    const [category, choose] = React.useState("");
    const [sub, folder] = React.useState("");
    const [merge, combine] = React.useState(false);
    const [filter, search] = React.useState("");
    const [preview, show] = React.useState(null);
    const [error, fail] = React.useState("");
    const [busy, wait] = React.useState(false);
    const lock = React.useRef(false);
    const blocked = busy || disabled;
    const request = (body) => jpost("/personal/import", body);
    async function run(fn) {
      if (lock.current || disabled) return;
      lock.current = true;
      wait(true);
      fail("");
      try {
        await fn();
      } catch (e) {
        fail(e.message);
      } finally {
        wait(false);
        lock.current = false;
      }
    }
    const reset = () => {
      select([]);
      choose("");
      folder("");
      combine(false);
      search("");
      show(null);
      fail("");
      setCatalog(null);
    };
    const button = (text, onClick, off = false, primary = false) => h("button", {
      type: "button",
      style: primary ? S.btnPrimary : S.btn,
      disabled: blocked || off,
      onClick
    }, text);
    const field = (placeholder, value, change) => h("input", {
      placeholder,
      "aria-label": placeholder,
      style: S.input,
      disabled: blocked,
      value,
      onChange: (e) => change(e.target.value)
    });
    const changeSelection = (next) => {
      select(next);
      combine(false);
      if (next.some((s) => s.type === "image")) choose("appearance");
      else if (category === "appearance") choose("");
    };
    const toggle = (source) => {
      if (selection.some((s) => s.key === source.key)) changeSelection(selection.filter((s) => s.key !== source.key));
      else changeSelection([...selection, source]);
    };
    const local = async (file) => {
      if (file.size > 16 * 1024 * 1024) throw Error("图片超过 16 MiB");
      const data = await readImage(file);
      changeSelection([{ title: file.name.replace(/\.[^.]+$/, ""), file: file.name, type: "image", local: data }]);
    };
    const makePreview = () => run(async () => {
      const targets = merge ? [selection[0]] : selection;
      const items = targets.map((s) => ({
        category,
        sub,
        title: s.title,
        ...s.local !== void 0 ? { local: s.local } : { keys: merge ? selection.map((r) => r.key) : [s.key] }
      }));
      const { results } = await request({ scope: catalog.scope, action: "preview", items });
      show({ items, results });
    });
    const apply = () => run(async () => {
      const ready = preview.results.filter((r) => r.status === "ready");
      const items = ready.map((r) => ({ ...preview.items[r.i], stamp: r.stamp }));
      const { results } = await request({ scope: catalog.scope, action: "apply", items });
      const updated = preview.results.slice();
      results.forEach((r, n) => {
        const previous = ready[n];
        updated[previous.i] = { ...previous, ...r, i: previous.i };
      });
      show({ ...preview, results: updated });
    });
    function picker() {
      const rows = catalog.rows.filter((s) => s.file.toLowerCase().includes(filter.trim().toLowerCase()));
      const isLocal = selection[0]?.local !== void 0;
      const hasImage = selection.some((s) => s.type === "image");
      return h(
        React.Fragment,
        null,
        !isLocal && h(
          "div",
          null,
          h("div", { style: row3 }, field("按项目或文件名筛选", filter, search)),
          h(
            "div",
            { style: { maxHeight: 230, overflowY: "auto", marginTop: 6 } },
            rows.length === 0 && h("div", { style: S.meta }, "没有符合条件的作品"),
            Object.entries(kinds).map(([kind, label]) => {
              const list = rows.filter((s) => s.kind === kind);
              return list.length > 0 && h(
                "div",
                { key: kind },
                h("div", { style: { ...S.label, marginTop: 8 } }, label + " · " + list.length),
                list.map((source) => {
                  const checked = selection.some((s) => s.key === source.key);
                  return h(
                    "label",
                    { key: source.key, style: { ...wrap, display: "block", padding: "4px 0" } },
                    h("input", {
                      type: "checkbox",
                      disabled: blocked || !checked && selection.length >= 30,
                      checked,
                      onChange: () => toggle(source)
                    }),
                    " ",
                    source.archivedDraft ? "旧草稿 · " : "",
                    source.file
                  );
                })
              );
            })
          )
        ),
        !selection.length && h(
          "label",
          { style: row3 },
          h("span", { style: S.meta }, "或选择一张本地设定图（最多 16 MiB）"),
          h("input", {
            type: "file",
            accept: "image/png,image/jpeg,image/webp",
            style: { ...S.meta, maxWidth: "100%" },
            disabled: blocked,
            onChange: (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) run(() => local(file));
            }
          })
        ),
        selection.length > 0 && h(
          "div",
          { style: S.box },
          h("div", { style: S.label }, "已选 " + selection.length + " 份 · 本批存放位置"),
          h(
            "div",
            { style: S.actions },
            h(
              "select",
              {
                style: S.input,
                "aria-label": "目标分类",
                disabled: blocked || hasImage,
                value: category,
                onChange: (e) => choose(e.target.value)
              },
              h("option", { value: "" }, "选择分类"),
              Object.entries(labels).map(([key, label]) => h("option", { key, value: key, disabled: key === "appearance" && !hasImage }, label))
            ),
            field("子目录（可选）", sub, folder)
          ),
          selection.length > 1 && h(
            "label",
            { style: { ...row3, ...S.meta } },
            h("input", { type: "checkbox", checked: merge, disabled: blocked, onChange: (e) => combine(e.target.checked) }),
            "合并为同一条目的历史版本（同一项目的同名当前稿和旧稿）"
          ),
          selection.map((s, i) => h(
            "div",
            { key: s.key ?? "local", style: row3 },
            h("span", { style: wrap }, s.file),
            (!merge || i === 0) && field("档案标题", s.title, (title2) => select(selection.map((entry, n) => n === i ? { ...entry, title: title2 } : entry))),
            button("移除", () => changeSelection(selection.filter((_, n) => n !== i)))
          ))
        ),
        h("div", { style: row3 }, button("预览导入", makePreview, !category || !selection.length, true), button("取消", reset))
      );
    }
    function review() {
      const { results, items } = preview;
      const counts = Object.keys(states).map((k) => [k, results.filter((r) => r.status === k).length]);
      const ready = results.some((r) => r.status === "ready");
      return h(
        "div",
        { style: S.box },
        h("div", { style: S.h3 }, counts.filter(([, n]) => n).map(([k, n]) => states[k] + " " + n).join(" · ")),
        results.map((r) => {
          const input = items[r.i];
          const from = selection.filter((s) => !input.keys || input.keys.includes(s.key));
          return h(
            "div",
            { key: r.i, style: { ...wrap, marginTop: 8 } },
            h("div", null, from.map((s) => s.file).join("、"), " → ", r.dest || [category, sub, input.title].filter(Boolean).join("/")),
            h(
              "div",
              { style: r.error ? S.err : S.meta },
              states[r.status],
              r.size ? " · " + r.count + " 个版本 · " + r.size + " 字节" : "",
              r.error ? " · " + r.error : ""
            )
          );
        }),
        h(
          "div",
          { style: row3 },
          ready && button("确认复制 " + results.filter((r) => r.status === "ready").length + " 项", apply, false, true),
          button("调整选择", () => {
            if (!ready) changeSelection(selection.filter((s) => results.some((r) => r.error && (!items[r.i].keys || items[r.i].keys.includes(s.key)))));
            show(null);
            fail("");
          }),
          button(ready ? "取消" : "完成", reset)
        )
      );
    }
    return h(
      "div",
      { style: S.card },
      h("div", { style: S.h3 }, "个人档案库"),
      h("div", { style: S.meta }, "只收录她本人的自我认知、形象设定、自述卡和给自己的笔记。主动查阅的内容可能保留在会话历史中。"),
      !catalog && h(
        "div",
        { style: row3 },
        button("从作品库导入", () => run(async () => setCatalog(await request({ action: "sources" })))),
        open && button("打开档案目录", open)
      ),
      catalog && h(
        "div",
        null,
        h("div", { style: { ...S.warn, marginTop: 6 } }, "复制后各自维护。作品原件仍保留，标题可能出现在最近作品和时间线中。"),
        preview ? review() : picker()
      ),
      busy && h("div", { style: S.meta }, "正在处理…"),
      error && h("div", { style: S.err, role: "alert" }, error)
    );
  }

  // ui/pages/directory.js
  var SOURCE_LABEL = {
    env: "环境变量 DFY_DATA_DIR（压过所有设置）",
    config: "插件配置",
    default: "默认值（没配）"
  };
  var joinPath = (base, name) => {
    const b = String(base || "");
    if (!b) return name;
    return b.endsWith("\\") || b.endsWith("/") ? `${b}${name}` : `${b}\\${name}`;
  };
  function probeText(probe) {
    if (!probe || !probe.path) return "";
    if (!probe.exists) return "不存在（保存时新建）";
    if (!probe.isDir) return "是个文件，不能当目录";
    const bits = [];
    if (!probe.writable) bits.push("⚠️ 不可写");
    const subs = Object.keys(probe.subdirs || {}).filter((k) => probe.subdirs[k]);
    if (subs.length) bits.push(`已有 ${subs.join(" / ")}`);
    if (typeof probe.memoryTotal === "number") bits.push(`记忆 ${probe.memoryTotal} 条`);
    if (probe.diaryDays) bits.push(`日记 ${probe.diaryDays} 天`);
    if (!bits.length) bits.push("空目录");
    return bits.join(" · ");
  }
  function useDirectory({ jget, jpost, busy, setBusy, setErr, setMsg, flash }, overview) {
    const { setState, info, setInfo, draft, setDraft, load } = overview;
    const [probe, setProbe] = React.useState(null);
    const [browse, setBrowse] = React.useState(null);
    const checkDraft = async () => {
      setBusy(true);
      setErr("");
      setProbe(null);
      try {
        const r = await jget(`/paths?probe=${encodeURIComponent(draft.trim())}`);
        setProbe(r?.probe?.candidate || null);
        setInfo(r);
      } catch (e) {
        setErr(String(e?.message ?? e));
      } finally {
        setBusy(false);
      }
    };
    const waitForRoot = async (want) => {
      const target = String(want || "").toLowerCase();
      for (let i = 0; i < 20; i += 1) {
        await new Promise((r) => {
          setTimeout(r, 800);
        });
        try {
          const pi = await jget("/paths");
          if (String(pi?.dataRoot || "").toLowerCase() === target) {
            setInfo(pi);
            setDraft(pi.dataRoot);
            setProbe(null);
            try {
              setState(await jget("/state"));
            } catch {
            }
            return true;
          }
        } catch {
        }
      }
      try {
        await load();
      } catch {
      }
      return false;
    };
    const saveDraft = async (value) => {
      const next = String(value ?? draft).trim();
      if (!next) {
        setErr("先填一个目录，或者点「用默认位置」");
        return;
      }
      setBusy(true);
      setMsg("");
      setErr("");
      try {
        const r = await jpost("/paths", { dataRoot: next });
        const lines = [`已改成 ${r?.dataRoot || next}`, ...r?.notes || []];
        if (r?.bridge && !r.bridge.skipped && r.bridge.ok === false) lines.push(`桥接那份没改：${r.bridge.reason}`);
        setMsg(lines.join("\n"));
        setProbe(null);
        const okNow = await waitForRoot(r?.dataRoot || next);
        flash(okNow ? `已切到 ${r?.dataRoot || next}${r?.move?.moved ? `，搬了 ${r.move.files} 个文件` : ""}` : lines.join("\n") + "\n\n（插件还在重启，过几秒这个页面会自动再读一次）");
      } catch (e) {
        setErr(String(e?.message ?? e));
      } finally {
        setBusy(false);
      }
    };
    const openDir = async (target) => {
      setErr("");
      try {
        await jpost("/open", { path: target });
        flash(`已打开 ${target}`);
      } catch (e) {
        setErr(String(e?.message ?? e));
      }
    };
    const openBrowse = async (at) => {
      const start = at || draft.trim() || info?.dataRoot || "";
      setBusy(true);
      setErr("");
      try {
        const r = await jget(`/fs?path=${encodeURIComponent(start)}`);
        setBrowse({ path: r?.path || "", parent: r?.parent || null, dirs: r?.dirs || [], drives: r?.drives || [], probe: r?.probe || null });
      } catch (e) {
        try {
          const r2 = await jget("/fs");
          setBrowse({ path: "", parent: null, dirs: [], drives: r2?.drives || [], probe: null });
        } catch (e2) {
          setErr(String(e2?.message ?? e2));
        }
      } finally {
        setBusy(false);
      }
    };
    const navTo = async (target) => {
      setBusy(true);
      setErr("");
      try {
        const r = await jget(`/fs?path=${encodeURIComponent(target)}`);
        setBrowse({ path: r?.path || "", parent: r?.parent || null, dirs: r?.dirs || [], drives: r?.drives || [], probe: r?.probe || null });
      } catch (e) {
        setErr(String(e?.message ?? e));
      } finally {
        setBusy(false);
      }
    };
    const renderDir = () => {
      const derived = info?.derived || {};
      const curProbe = info?.probe?.current || null;
      const candProbe = probe || (info?.probe?.candidate ?? null);
      const dirty = Boolean(info) && draft.trim() && draft.trim() !== info.dataRoot;
      const dirRows = [
        ["记忆", derived.memory],
        ["日记", derived.diary],
        ["心情·承诺", derived.state],
        ["作品库", derived.works],
        ["个人档案库", derived.personal],
        ["信箱", derived.mailbox],
        ["对话窗口", derived.context],
        ["归档", derived.archive]
      ].filter(([, v]) => v);
      return h(
        "div",
        null,
        h(
          "div",
          { style: S.card },
          h(
            "div",
            { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } },
            h(
              "div",
              { style: { flex: "1 1 auto" } },
              h("div", { style: S.label }, "数据根目录"),
              h("div", { style: { ...S.code, fontSize: 13 } }, info?.dataRoot || "…")
            ),
            h("button", {
              style: S.btn,
              disabled: busy || !info?.dataRoot,
              onClick: () => openDir(info.dataRoot)
            }, "打开目录")
          ),
          h(
            "div",
            { style: { ...S.meta, marginTop: 6 } },
            "来自：",
            SOURCE_LABEL[info?.source] || "…",
            curProbe ? h("span", null, " · ", probeText(curProbe)) : null,
            info?.envDataRoot ? h("div", { style: S.warn }, "环境变量指向 ", info.envDataRoot, "，改配置不会生效") : null
          ),
          dirRows.length ? h(
            "div",
            { style: S.box },
            h("div", { style: { ...S.label, marginBottom: 4 } }, "子目录（由根目录派生，不用单独配）"),
            h("div", { style: S.kv }, dirRows.map(([k, v]) => h(
              React.Fragment,
              { key: k },
              h("div", { style: S.kt }, k),
              h("div", { style: S.code }, v)
            )))
          ) : null,
          h(
            "div",
            { style: { ...S.actions, marginTop: 12 } },
            h("input", {
              style: { ...S.input, fontFamily: "ui-monospace, Consolas, monospace" },
              value: draft,
              spellCheck: false,
              placeholder: info?.defaultDataRoot || "D:\\…",
              onChange: (ev) => {
                setDraft(ev.target.value);
                setProbe(null);
              }
            }),
            h("button", { style: S.btn, disabled: busy, onClick: () => openBrowse() }, "浏览…"),
            h("button", { style: S.btn, disabled: busy || !draft.trim(), onClick: checkDraft }, "检查"),
            h("button", {
              style: dirty ? S.btnPrimary : S.btn,
              disabled: busy || !draft.trim(),
              onClick: () => saveDraft()
            }, "保存"),
            h("button", {
              style: S.btn,
              disabled: busy || !info?.defaultDataRoot,
              title: "填进输入框，再点保存",
              onClick: () => {
                setDraft(info.defaultDataRoot);
                setProbe(null);
              }
            }, "用默认位置")
          ),
          h(
            "div",
            { style: { ...S.meta, marginTop: 6 } },
            "默认位置 ",
            h("span", { style: S.code }, info?.defaultDataRoot || "…"),
            h("br"),
            "保存后自动搬迁并刷新。使用桥接时还需要重启桥接。"
          ),
          candProbe ? h(
            "div",
            { style: S.box },
            h("div", { style: S.label }, "这次要改成"),
            h("div", { style: S.code }, candProbe.path),
            h("div", { style: S.meta }, probeText(candProbe)),
            candProbe.relation === "same" ? h("div", { style: S.meta }, "和当前一样，保存不会改动") : null,
            candProbe.relation === "inside" ? h("div", { style: S.warn }, "⚠️ 在当前目录里面，保存会被拒") : null,
            candProbe.relation === "contains" ? h("div", { style: S.warn }, "⚠️ 当前目录在它里面，两个根会重叠") : null,
            candProbe.exists && candProbe.memoryTotal ? h("div", { style: S.warn }, "⚠️ 这个目录里已经有记忆数据") : null
          ) : null,
          browse ? h(
            "div",
            { style: S.box },
            h(
              "div",
              { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 } },
              h("div", { style: { ...S.label, margin: 0 } }, "浏览目录"),
              h("button", { style: S.btnTiny, onClick: () => setBrowse(null) }, "关闭")
            ),
            h("div", { style: { ...S.code, marginBottom: 8 } }, browse.path || "选一个盘"),
            browse.probe ? h("div", { style: { ...S.meta, marginBottom: 6 } }, probeText(browse.probe)) : null,
            h(
              "div",
              { style: { marginBottom: 8 } },
              browse.parent ? h("button", { style: S.btnTiny, disabled: busy, onClick: () => navTo(browse.parent) }, "↑ 上一级") : null,
              h("button", {
                style: { ...S.btnTiny, marginLeft: 8 },
                disabled: busy || !browse.path,
                onClick: () => {
                  setDraft(browse.path);
                  setProbe(browse.probe);
                  setBrowse(null);
                }
              }, "选这个目录"),
              h("button", {
                style: { ...S.btnTiny, marginLeft: 8 },
                disabled: busy || !browse.path,
                onClick: () => {
                  const p = browse.path;
                  setBrowse(null);
                  setDraft(p);
                  saveDraft(p);
                }
              }, "选并保存")
            ),
            h("div", null, (browse.drives || []).map((d) => h("button", {
              key: d,
              style: S.dirItem,
              disabled: busy,
              onClick: () => navTo(d)
            }, d))),
            (browse.dirs || []).length ? h("div", { style: { marginTop: 4 } }, browse.dirs.map((d) => h("button", {
              key: d,
              style: S.dirItem,
              disabled: busy,
              onClick: () => navTo(joinPath(browse.path, d))
            }, `${d}\\`))) : h("div", { style: S.meta }, "（没有子目录）")
          ) : null
        ),
        h(PersonalImport, {
          key: info?.dataRoot,
          jpost,
          disabled: busy,
          open: derived.personal && curProbe?.subdirs?.persona ? () => openDir(derived.personal) : null
        })
      );
    };
    return { openDir, renderDir };
  }

  // ui/pages/injection.js
  var SELF_INJECT_PARTS = [
    ["diary", "今天日记"],
    ["memory", "长期记忆"],
    ["mood", "心情 + 好感度"],
    ["promises", "答应过的事"],
    ["time", "时间感"]
  ];
  function useInjection({ tab, jget, jpost, setErr, setMsg, flash }) {
    const [inj, setInj] = React.useState(null);
    const [injDraft, setInjDraft] = React.useState(null);
    const [injBusy, setInjBusy] = React.useState(false);
    const [injAdv, setInjAdv] = React.useState(false);
    const loadInject = React.useCallback(async () => {
      setErr("");
      try {
        const r = await jget("/self-inject");
        setInj(r);
        const s = r?.settings || {};
        setInjDraft({
          enabled: s.enabled === true,
          delivery: s.delivery || "snapshot",
          order: s.order ?? 10150,
          refreshMs: s.refreshMs ?? 6e4,
          presets: (s.presets || []).join(", "),
          cwdContains: (s.cwdContains || []).join(", "),
          parts: Array.isArray(s.parts) ? [...s.parts] : []
        });
      } catch (e) {
        setErr(String(e?.message ?? e));
      }
    }, []);
    React.useEffect(() => {
      if (tab === "inject" && !inj) loadInject();
    }, [tab, inj, loadInject]);
    const injPatch = () => {
      if (!injDraft) return {};
      const cur = inj?.settings || {};
      const out = {};
      const list = (v) => String(v || "").split(",").map((x) => x.trim()).filter(Boolean);
      if (injDraft.enabled === true !== (cur.enabled === true)) out.enabled = injDraft.enabled === true;
      if (injDraft.delivery !== (cur.delivery || "snapshot")) out.delivery = injDraft.delivery;
      if (Number(injDraft.order) !== Number(cur.order)) out.order = Number(injDraft.order);
      if (Number(injDraft.refreshMs) !== Number(cur.refreshMs)) out.refreshMs = Number(injDraft.refreshMs);
      if (list(injDraft.presets).join("|") !== (cur.presets || []).join("|")) out.presets = list(injDraft.presets);
      if (list(injDraft.cwdContains).join("|") !== (cur.cwdContains || []).join("|")) out.cwdContains = list(injDraft.cwdContains);
      const partsOf = (v) => (Array.isArray(v) ? v : []).join("|");
      if (partsOf(injDraft.parts) !== partsOf(cur.parts)) out.parts = Array.isArray(injDraft.parts) ? [...injDraft.parts] : [];
      return out;
    };
    const injDirty = () => Object.keys(injPatch()).length > 0;
    const saveInject = async (patch) => {
      const body = patch || injPatch();
      if (!Object.keys(body).length) {
        flash("没有改动");
        return;
      }
      setInjBusy(true);
      setErr("");
      setMsg("");
      try {
        const r = await jpost("/self-inject", body);
        setInj(r);
        const s = r?.settings || {};
        setInjDraft({
          enabled: s.enabled === true,
          delivery: s.delivery || "snapshot",
          order: s.order ?? 10150,
          refreshMs: s.refreshMs ?? 6e4,
          presets: (s.presets || []).join(", "),
          cwdContains: (s.cwdContains || []).join(", "),
          parts: Array.isArray(s.parts) ? [...s.parts] : []
        });
        flash(s.enabled ? "自注入已打开（下一轮就生效）" : "自注入已关闭，桥接设置保持不变");
      } catch (e) {
        setErr(String(e?.message ?? e));
      } finally {
        setInjBusy(false);
      }
    };
    const injRow = (label, node, hint) => h(
      "div",
      { style: { marginBottom: 10 } },
      h("div", { style: S.label }, label),
      node,
      hint ? h("div", { style: S.meta }, hint) : null
    );
    const renderInject = () => {
      const cur = inj?.settings || {};
      const rt = inj?.runtime || null;
      const on = cur.enabled === true;
      const lastAt = Number(rt?.last?.at) || 0;
      const mounted = (rt?.mounted || []).length;
      const srcLabel = { file: "设置页", config: "cordis.patch.yml", default: "默认值" }[inj?.source] || "…";
      const partsBox = () => h(
        "div",
        { style: { display: "flex", gap: 14, flexWrap: "wrap" } },
        SELF_INJECT_PARTS.map(([k, label]) => h(
          "label",
          {
            key: k,
            style: { display: "flex", alignItems: "center", gap: 5, fontSize: 12, cursor: "pointer" }
          },
          h("input", {
            type: "checkbox",
            checked: (injDraft && Array.isArray(injDraft.parts) ? injDraft.parts : []).includes(k),
            disabled: injBusy,
            onChange: (ev) => setInjDraft((d) => {
              const next = new Set(d && Array.isArray(d.parts) ? d.parts : []);
              if (ev.target.checked) next.add(k);
              else next.delete(k);
              return { ...d, parts: [...next] };
            })
          }),
          label
        ))
      );
      return h(
        "div",
        null,
        /* ① 状态 + 开关：一屏能看完 */
        h(
          "div",
          { style: S.card },
          h("h3", { style: S.h3 }, on ? "自注入：开着" : "自注入：关着"),
          h(
            "div",
            { style: S.p },
            cur.delivery === "turn" ? "按回合注入已绑定会话，内容会保留在聊天历史中。启用且匹配时由插件接管记忆，桥接继续提供角色卡。" : "系统快照仅用于已绑定的聊天会话。若桥接也在注入记忆，请先关闭其记忆注入以免重复。角色卡不受影响。"
          ),
          h(
            "div",
            { style: S.kv },
            h("div", { style: S.kt }, "当前"),
            h("div", null, on ? "开" : "关", h("span", { style: S.meta }, "（来源：" + srcLabel + "）")),
            h("div", { style: S.kt }, "已挂载"),
            h(
              "div",
              null,
              mounted + " 个会话",
              h("span", { style: S.meta }, lastAt ? " · 上次计算 " + new Date(lastAt).toLocaleTimeString() : " · 还没算过")
            )
          ),
          h(
            "div",
            { style: { ...S.actions, marginTop: 12 } },
            h("button", {
              style: on ? S.btn : S.btnPrimary,
              disabled: injBusy || injDirty(),
              title: injDirty() ? "请先保存或还原高级参数" : void 0,
              onClick: () => saveInject({ enabled: !on })
            }, on ? "关闭自注入" : "打开自注入"),
            h("button", { style: S.btn, disabled: injBusy, onClick: loadInject }, "重新读取"),
            h("span", { style: S.meta }, "改完下一轮生效，不用重启")
          ),
          h("div", { style: { ...S.meta, marginTop: 6 } }, inj?.file || "")
        ),
        /* ② 高级参数：默认收起 */
        h(
          "div",
          { style: S.card },
          h(
            "div",
            {
              style: { display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer" },
              onClick: () => setInjAdv((v) => !v)
            },
            h("h3", { style: { ...S.h3, margin: 0 } }, "高级参数"),
            h("span", { style: S.meta }, injAdv ? "收起 ▲" : "展开 ▼")
          ),
          injAdv ? h(
            "div",
            { style: { marginTop: 12 } },
            injRow(
              "注入方式",
              h(
                "select",
                {
                  style: S.input,
                  value: injDraft?.delivery || "snapshot",
                  disabled: injBusy,
                  onChange: (ev) => {
                    const delivery = ev.target.value;
                    setInjDraft((d) => ({ ...d, delivery }));
                  }
                },
                h("option", { value: "snapshot" }, "系统快照（原方式）"),
                h("option", { value: "turn" }, "按回合注入（插件接管）")
              ),
              "按回合模式使用「记忆参数」中的周期。定期全量优先提供到期承诺和心情，日记和时间感用于每轮精简。选齐五项才同步近况。"
            ),
            injRow(
              "注入哪些内容",
              partsBox(),
              "只影响以后的自注入，已写入的历史不会清除。"
            ),
            injRow(
              "插在哪里（order）",
              h("input", {
                type: "number",
                style: numberInput,
                min: 0,
                max: 2e4,
                step: 10,
                value: injDraft?.order ?? "",
                disabled: injBusy,
                onChange: (ev) => setInjDraft((d) => ({ ...d, order: ev.target.value === "" ? "" : Number(ev.target.value) }))
              }),
              "仅系统快照使用，默认 10150，重新加载会话后生效。"
            ),
            injRow(
              "兜底刷新（毫秒）",
              h("input", {
                type: "number",
                style: numberInput,
                min: 5e3,
                max: 36e5,
                step: 5e3,
                value: injDraft?.refreshMs ?? "",
                disabled: injBusy,
                onChange: (ev) => setInjDraft((d) => ({ ...d, refreshMs: ev.target.value === "" ? "" : Number(ev.target.value) }))
              }),
              "仅系统快照使用。按回合模式在新回合开始时计算。"
            ),
            injRow(
              "只对这些 preset 生效",
              h("input", {
                style: S.input,
                spellCheck: false,
                placeholder: "qq-chat, qq-chat-v2（留空 = 所有会话）",
                value: injDraft?.presets ?? "",
                disabled: injBusy,
                onChange: (ev) => setInjDraft((d) => ({ ...d, presets: ev.target.value }))
              }),
              "逗号分隔。预设和工作目录都留空时，仅按绑定判断。"
            ),
            injRow(
              "或按工作目录匹配",
              h("input", {
                style: S.input,
                spellCheck: false,
                placeholder: "qq-bridge（留空 = 不按目录筛）",
                value: injDraft?.cwdContains ?? "",
                disabled: injBusy,
                onChange: (ev) => setInjDraft((d) => ({ ...d, cwdContains: ev.target.value }))
              }),
              "注意：桌面新会话的 cwd 也可能落在 qq-bridge 下，用 preset 更准。"
            ),
            injDirty() ? h("div", { style: { ...S.warn, marginBottom: 8 } }, "有未保存的改动") : null,
            h(
              "div",
              { style: S.actions },
              h("button", {
                style: injDirty() ? S.btnPrimary : S.btn,
                disabled: injBusy || !injDirty(),
                onClick: () => saveInject()
              }, injBusy ? "保存中…" : "保存"),
              h("button", {
                style: S.btn,
                disabled: injBusy || !injDirty(),
                title: "丢掉没保存的改动，重新从磁盘读一遍",
                onClick: loadInject
              }, "还原")
            )
          ) : null
        )
      );
    };
    return { renderInject, invalidateInjection: () => setInj(null) };
  }

  // ui/panel.js
  var TABS = [
    ["status", "大肥鱼状态"],
    ["autonomy", "独处与兴趣"],
    ["dir", "数据目录"],
    ["tuning", "记忆参数"],
    ["inject", "注入"],
    ["logs", "运行日志"],
    ["about", "介绍"],
    ["roles", "角色卡"]
  ];
  var symbols = ["Activity", "Moon", "Folder", "SlidersHorizontal", "LogIn", "Terminal", "Info", "Folder"];
  function Header({ connection, refresh, settings, busy }) {
    const status = { ready: "已连接", loading: "读取中", error: "读取失败" };
    return h(
      "header",
      null,
      h("span", { className: "dfy-logo" }, icon("Fish")),
      h("h2", null, "大肥鱼记忆"),
      h("code", { className: "dfy-version" }, "v0.16.0"),
      h(
        "div",
        { className: "dfy-service" },
        h("span", { role: "status", title: "插件状态与目录接口", "data-state": connection }, status[connection]),
        h("code", { title: "当前设置接口未返回模型名称" }, icon("Cpu", 14), "模型未提供")
      ),
      h("button", { type: "button", style: S.btn, title: "记忆参数", "aria-label": "打开记忆设置", onClick: settings }, icon("Settings")),
      h("button", { type: "button", style: S.btn, title: "刷新状态与目录", "aria-label": "刷新", disabled: busy || connection === "loading", onClick: refresh }, icon("RefreshCw"))
    );
  }
  var api = settingsApi();
  function Panel() {
    const [initial, setInitial] = React.useState(null);
    const [error, setError] = React.useState("");
    const load = () => api.jget("/binding").then(setInitial).catch((e) => setError(e.message));
    React.useEffect(() => {
      load();
    }, []);
    if (initial) return h(Settings, { ...api, initial });
    return h(
      "div",
      { style: S.card },
      h("h3", { style: S.h3 }, "会话绑定"),
      error ? h("div", { style: S.err }, error, h("button", { style: S.btn, onClick: load }, "重试")) : "正在读取 DSH 会话…"
    );
  }
  function renderPanel() {
    return h("div", { className: "dfy-light" }, h("style", null, `/* Keep Tailwind utilities local to the host settings slot. */
.dfy-light {
  margin-left: auto;
  margin-right: auto;
  width: 100%;
  font-size: 13px;
  line-height: 1.25rem;
  --tw-text-opacity: 1;
  color: rgb(24 24 27 / var(--tw-text-opacity, 1));
  font-family: Inter,-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;
  font-variant-numeric: tabular-nums;
  color-scheme: light;
  container-type: inline-size;
  overflow-wrap: anywhere; }
.dfy-light *, .dfy-light { box-sizing:border-box; }
.dfy-light .dfy-shell {
  margin-left: auto;
  margin-right: auto;
  max-width: 720px;
  border-radius: 0.75rem;
  --tw-bg-opacity: 1;
  background-color: rgb(255 255 255 / var(--tw-bg-opacity, 1));
  border:1px solid #e4e4e7; }
.dfy-light svg {
  flex-shrink: 0; }
.dfy-light :is(code,time,input[type=number],.dfy-console,.dfy-number) {
  font-family:ui-monospace,SFMono-Regular,Consolas,monospace !important;
  font-variant-numeric:tabular-nums;
}
.dfy-light time, .dfy-light input::placeholder { color:#71717a; }
.dfy-light input { accent-color:#18181b; }
.dfy-light button { transition:background-color .12s,transform .12s; }
.dfy-light button:enabled:hover { --dfy-btn:#fafafa; --dfy-primary:#27272a; }
.dfy-light button:enabled:active { transform:scale(.98); }
.dfy-light button:disabled { opacity:.5; cursor:default !important; }
.dfy-light :focus-visible { outline:3px solid #e4e4e7; outline-offset:2px; }
.dfy-light summary:hover { color:#09090b; }
.dfy-light header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  padding-left: 1.25rem;
  padding-right: 1.25rem;
  padding-top: 1rem;
  padding-bottom: 1rem; border-bottom:1px solid #e4e4e7; }
.dfy-light header h2 {
  margin: 0px;
  font-size: 15px;
  font-weight: 600;
  --tw-text-opacity: 1;
  color: rgb(9 9 11 / var(--tw-text-opacity, 1)); }
.dfy-light .dfy-logo {
  display: grid;
  height: 1.75rem;
  width: 1.75rem;
  place-items: center;
  border-radius: 0.5rem;
  --tw-bg-opacity: 1;
  background-color: rgb(24 24 27 / var(--tw-bg-opacity, 1));
  --tw-text-opacity: 1;
  color: rgb(255 255 255 / var(--tw-text-opacity, 1)); }
.dfy-light .dfy-version,.dfy-light .dfy-badge {
  border-radius: 0.375rem;
  --tw-bg-opacity: 1;
  background-color: rgb(244 244 245 / var(--tw-bg-opacity, 1));
  padding-left: 0.375rem;
  padding-right: 0.375rem;
  font-size: 11px;
  --tw-text-opacity: 1;
  color: rgb(82 82 91 / var(--tw-text-opacity, 1)); }
.dfy-light .dfy-service {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  font-size: 11px;
  --tw-text-opacity: 1;
  color: rgb(82 82 91 / var(--tw-text-opacity, 1)); }
.dfy-light .dfy-service > *,.dfy-light .dfy-binding button:not([aria-pressed]) {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem; }
.dfy-light .dfy-service code {
  margin-right: 0.25rem;
  padding-left: 0.75rem; border-left:1px solid #e4e4e7; }
.dfy-light [data-state]::before { content:''; height: 0.375rem; width: 0.375rem; border-radius: 9999px; --tw-bg-opacity: 1; background-color: rgb(37 99 235 / var(--tw-bg-opacity, 1)); }
.dfy-light [data-state=ready]::before {
  --tw-bg-opacity: 1;
  background-color: rgb(5 150 105 / var(--tw-bg-opacity, 1)); }
.dfy-light [data-state=error]::before {
  --tw-bg-opacity: 1;
  background-color: rgb(225 29 72 / var(--tw-bg-opacity, 1)); }
.dfy-light header button {
  display: grid;
  height: 30px;
  width: 30px;
  place-items: center; padding:0 !important; }
.dfy-light .dfy-binding {
  padding-left: 1.25rem;
  padding-right: 1.25rem;
  padding-top: 1rem;
  padding-bottom: 0.75rem; }
.dfy-light .dfy-target {
  margin-top: 0.5rem;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem; }
.dfy-light .dfy-target > :first-child { flex:1 1 250px; }
.dfy-light .dfy-bridge {
  margin-top: 0.25rem; }
.dfy-light .dfy-tabs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  padding-left: 1rem;
  padding-right: 1rem;
  border-bottom:1px solid #e4e4e7; }
.dfy-light .dfy-tabs button {
  position: relative;
  display: flex;
  cursor: pointer;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  padding-left: 0.375rem;
  padding-right: 0.375rem;
  padding-top: 0.75rem;
  padding-bottom: 0.75rem;
  font-size: 0.75rem;
  line-height: 1rem;
  --tw-text-opacity: 1;
  color: rgb(82 82 91 / var(--tw-text-opacity, 1));
  background:transparent; border:0; font-family:inherit; }
.dfy-light .dfy-tabs button:hover {
  --tw-bg-opacity: 1;
  background-color: rgb(250 250 250 / var(--tw-bg-opacity, 1));
  --tw-text-opacity: 1;
  color: rgb(9 9 11 / var(--tw-text-opacity, 1)); }
.dfy-light .dfy-tabs button[aria-pressed=true] {
  font-weight: 600;
  --tw-text-opacity: 1;
  color: rgb(9 9 11 / var(--tw-text-opacity, 1)); }
.dfy-light .dfy-tabs button[aria-pressed=true]::after {
  content:'';
  position: absolute;
  left: 0.25rem;
  right: 0.25rem;
  bottom: -1px;
  height: 0.125rem;
  --tw-bg-opacity: 1;
  background-color: rgb(24 24 27 / var(--tw-bg-opacity, 1));
}
.dfy-light .dfy-page {
  border-bottom-right-radius: 0.75rem;
  border-bottom-left-radius: 0.75rem;
  --tw-bg-opacity: 1;
  background-color: rgb(250 250 250 / var(--tw-bg-opacity, 1));
  padding: 1rem; }
.dfy-light .dfy-page > :last-child { margin-bottom:0 !important; }
.dfy-light .dfy-heading,.dfy-light .dfy-stat > :first-child {
  display: flex;
  align-items: center;
  gap: 0.5rem; }
.dfy-light .dfy-stat > .dfy-number {
  margin-bottom: 0.25rem;
  font-size: 1.25rem;
  font-weight: 600;
  line-height: 1.75rem;
  --tw-text-opacity: 1;
  color: rgb(9 9 11 / var(--tw-text-opacity, 1)); }
.dfy-light .dfy-bar {
  margin-top: 0.5rem;
  display: flex;
  height: 0.25rem;
  overflow: hidden;
  border-radius: 9999px;
  --tw-bg-opacity: 1;
  background-color: rgb(244 244 245 / var(--tw-bg-opacity, 1)); }
.dfy-light .dfy-bar span { background:#18181b; }
.dfy-light .dfy-bar span:nth-child(2) { background:#71717a; }
.dfy-light .dfy-bar span:nth-child(3) { background:#e4e4e7; }
.dfy-light .dfy-mood {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: center;
  gap: 0.75rem; }
.dfy-light .dfy-meter + .dfy-meter { margin-top:6px; }
.dfy-light .dfy-meter {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.75rem;
  line-height: 1rem;
  --tw-text-opacity: 1;
  color: rgb(82 82 91 / var(--tw-text-opacity, 1)); }
.dfy-light .dfy-meter .dfy-bar {
  margin-top: 0px;
  flex: 1 1 0%; }
.dfy-light .dfy-console {
  border-radius: 0.5rem;
  --tw-bg-opacity: 1;
  background-color: rgb(248 250 252 / var(--tw-bg-opacity, 1));
  font-size: 0.75rem;
  line-height: 1rem; border:1px solid #e4e4e7; }
.dfy-light .dfy-console article {
  padding-left: 0.75rem;
  padding-right: 0.75rem;
  padding-top: 0.5rem;
  padding-bottom: 0.5rem; }
.dfy-light .dfy-console article + article { border-top:1px solid #e4e4e7; }
.dfy-light .dfy-console article:hover {
  --tw-bg-opacity: 1;
  background-color: rgb(255 255 255 / var(--tw-bg-opacity, 1)); }
.dfy-light .dfy-console button { font-family:inherit; }
.dfy-light .dfy-console article > button { margin-top:4px; }
@container (max-width:640px) {
  .dfy-light .dfy-tabs svg { display:none; }
  .dfy-light .dfy-tabs { padding:0 8px; }
  .dfy-light .dfy-page,.dfy-light header,.dfy-light .dfy-binding { padding-inline:12px; }
}
@container (max-width:480px) {
  .dfy-light .dfy-service { order:1; width:100%; }
  .dfy-light .dfy-version { margin-right:auto; }
  .dfy-light .dfy-tabs button { flex:1 0 25%; padding:9px 0; }
  .dfy-light .dfy-mood { grid-template-columns:1fr; }
  .dfy-light .dfy-stat { padding:10px !important; }
}
`), h("div", { className: "dfy-shell" }, h(Panel)));
  }
  function Settings({ jget, jpost, initial }) {
    const [tab, setTab] = React.useState("status");
    const [err, setErr] = React.useState("");
    const [msg, setMsg] = React.useState("");
    const [busy, setBusy] = React.useState(false);
    const flash = (text) => {
      setMsg(text);
      setTimeout(() => setMsg(""), 6e3);
    };
    const shared = { tab, jget, jpost, setErr, setMsg, flash };
    const overview = useOverview(shared);
    const { state, info, load } = overview;
    const { openDir, renderDir } = useDirectory({ ...shared, busy, setBusy }, overview);
    const renderTuning = useTuning(shared);
    const { renderInject, invalidateInjection } = useInjection(shared);
    const renderRoles = useRoles({ ...shared, busy, setBusy });
    const pages = {
      roles: renderRoles,
      status: () => h(Status, { state }),
      autonomy: () => h(Activity, { jget, jpost }),
      logs: () => h(RuntimeLogs, { jget }),
      dir: renderDir,
      tuning: renderTuning,
      inject: renderInject,
      about: () => h(About, { info, openDir })
    };
    return h(
      React.Fragment,
      null,
      h(Header, { connection: overview.connection, refresh: load, settings: () => setTab("tuning"), busy }),
      h(Binding, { initial, jget, jpost, busy, setBusy, setErr, flash, invalidateInjection }),
      h(
        "nav",
        { className: "dfy-tabs", "aria-label": "记忆插件" },
        TABS.map(([k, label], i) => h("button", {
          key: k,
          type: "button",
          "aria-pressed": tab === k,
          onClick: () => setTab(k)
        }, icon(symbols[i], 14), label))
      ),
      h("div", { className: "dfy-page" }, ...notices(err, msg), pages[tab]())
    );
  }
  return __toCommonJS(panel_exports);
})();
      panel = settings;
    } catch (error) {
      console.warn("[dsh-dfy-memory] 设置页加载失败", error);
      return { apply() {} };
    }

    return {
      apply(ctx) {
        try {
          ctx.effect?.(()=>panel.observeChat(ctx));
        } catch { /* Optional session services may be unavailable. */ }
        // ⭐ 注册失败绝不上抛：少一个设置页，不能少一个能用的应用
        try {
          const slots = (typeof ctx.get === 'function' ? ctx.get('slots') : undefined) || ctx.slots;
          if (!slots?.inject) {
            try { console.warn('[dsh-dfy-memory] 没有 slots 服务，设置页跳过'); } catch { /* 忽略 */ }
            return;
          }
          slots.inject('settings.section', () => slots.register(
            { name: 'settings.section', id: 'dfy-memory', order: 45, label: '大肥鱼记忆' },
            () => panel.renderPanel(),
          ));
        } catch (e) {
          try { console.warn('[dsh-dfy-memory] 设置页注册失败：', e?.message ?? e); } catch { /* 忽略 */ }
        }
      },
    };
  },
});
