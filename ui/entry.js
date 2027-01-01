// DSH loads this script directly. The build inserts the panel inside each host factory.

if (typeof window === 'undefined' || !window.__ModuleLoader__?.load) {
  try { console.warn('[dsh-dfy-memory] 缺少 window.__ModuleLoader__，客户端插件已跳过'); } catch { /* 忽略 */ }
} else window.__ModuleLoader__.load({
  id: 'dsh-dfy-memory',
  factory: (require) => {
    let panel;
    try {
      /* @bundle */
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
            { name: 'settings.section', id: 'dfy-memory', order: 45, label: panel.settingsLabel },
            () => panel.renderPanel(),
          ));
        } catch (e) {
          try { console.warn('[dsh-dfy-memory] 设置页注册失败：', e?.message ?? e); } catch { /* 忽略 */ }
        }
      },
    };
  },
});
