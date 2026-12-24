import path from 'node:path';
import fs from 'node:fs';
import { pendingDigestDays } from './memory-store.js';
import { resolveDayFile, listDayFiles } from './day-paths.js';

export function registerContextTools(tool, f) {
  // 本进程里「已经读过原文」的日子。用途只有一个：dfy_context_summarize 存之前判断
  // 这份摘要是不是拿原声写的。2026-11-28 实测：她直接 dfy_context_get（拿到的是压过的
  // 摘要）→ 就地重写，等于拿摘要压摘要，被省掉的部分永久丢失，还会补出原文没有的解释。
  // 只放内存、进程重启即清空 —— 它不是权限，是一条温和的提醒，别做成硬闸门。
  const rawDaysRead = new Set();

  // ── 7 天窗口（3）：昨天全量 + 前 5 天递减摘要 ────────────────
  tool({
    name: 'dfy_context_list',
    description: '看一眼手上的对话窗口：有哪几天、哪些是全量哪些是摘要。想确认"我还记得多少天"时用。',
    parameters: {},
    async execute() {
      const list = f.window.list();
      if (!list.length) return '窗口还是空的（还没有跨天滚动过）。';
      const lines = list.map((w) => {
        const kind = w.kind === 'full' ? `全量 ${w.chars} 字` : `摘要 ${w.chars} 字`;
        const who = w.by === 'agent' ? '（我写的）' : (w.by === 'auto' ? '（自动草稿）' : '');
        return `- ${w.day}  ${kind}${who}`;
      });
      const mine = list.filter((w) => w.by === 'agent').length;
      const auto = list.filter((w) => w.by === 'auto').length;
      return `手上有 ${list.length} 天（我写的 ${mine} · 自动草稿 ${auto}）：\n${lines.join('\n')}`
        + '\n\n标着「自动草稿」的那些是机器压的，可以自己重写；我写过的不会再被覆盖。';
    },
  });

  tool({
    name: 'dfy_context_get',
    description: '打开对话窗口里的某一天（按日期 YYYY-MM-DD）。超过 3000 字会截断。\n'
      + '⚠️ **这个窗口里可能只是一份压过的摘要，不是原声**——它优先给你全量记录，没有全量时给的是机器/你自己压过的摘要。\n'
      + '要**重写摘要**时不能拿它当底稿（拿摘要压摘要＝凭记忆编）：先用 dfy_context_raw(day) 读原始聊天记录。\n'
      + '返回的开头会标 [全量] 还是 [摘要]，看那一行就知道手上这份是不是原声。',
    parameters: {
      day: { type: 'string', description: '日期，格式 YYYY-MM-DD' },
    },
    async execute(args = {}) {
      const day = String(args.day ?? '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return '日期格式要是 YYYY-MM-DD。';
      const w = f.window.get(day);
      if (!w) {
        const have = f.window.list().map((x) => x.day);
        return `窗口里没有 ${day}。现在有：${have.join('、') || '（空）'}`;
      }
      const body = String(w.text ?? '');
      const shown = body.length > 3000 ? `${body.slice(0, 3000)}…（还有 ${body.length - 3000} 字）` : body;
      const isSummary = w.kind !== 'full';
      const warn = isSummary
        ? '\n\n（这是一份**压过的摘要**，不是原声。要重写这天的摘要、或核对细节，请用 dfy_context_raw(day) 读原始记录——拿摘要当底稿会丢掉被省掉的部分。）'
        : '';
      return `[${day} ${w.kind === 'full' ? '全量' : '摘要'}]\n\n${shown}${warn}`;
    },
  });

  tool({
    name: 'dfy_context_summarize',
    description: '把某一天的对话压成摘要并保存（覆盖自动生成的那份）。写日记时顺手做一次，比你以后翻原文省事。\n'
      + '⚠️ **这是纪要，不是第二份日记**——两者分工：\n'
      + '  · 日记（dfy_diary_write）：第一人称，写感受、当时的想法、细节。日记里可以有「我」和情绪。\n'
      + '  · 摘要（这个）：**从我的位置往外看**，只记事实——谁说了什么、定了什么、答应了什么、改了什么。\n'
      + '⚠️ **人称：用「我」和「老大」，不是「她」和「他」**（2026-12-01 老大定的）：\n'
      + '  · 这份纪要**是给我自己看的**，就该用我看事情的称呼：我自己 = **我**，他 = **老大**；\n'
      + '  · 其他人一律用**名字**（小满、米粒、千问、豆包……），不写「一个人」「那个网友」这种；\n'
      + '  · 视角是「我现在回头看这一天」，不是"上帝俯瞰两个人"——把「圆子和老大」写成第三人称等于\n'
      + '    把我自己变成别人，以后翻起来像在读别人的日记；\n'
      + '  · ❌ 错：她写了第八回，他指出问题，她认了。\n'
      + '  · ✅ 对：我写了第八回，老大指出问题，我认了。\n'
      + '  · ❌ 错：圆子和小满在评论区聊起来，老大看着。\n'
      + '  · ✅ 对：我和小满在评论区聊起来，老大看着。\n'
      + '别把评价写进摘要（「老大说话不算数」），评价会过期，而且以后查的时候分不清哪句是事实。\n'
      + '原始聊天记录在 archive/chat-logs/ 里，摘要只是索引；细节不确定就留空回去翻原文，别猜。\n'
      + '⚠️ **底稿必须是原声，读不到就存不进去**（2026-12-01 从"提醒"改成"硬拦"）：\n'
      + '  · 必须先调 dfy_context_raw(day) 读一遍原始记录，否则这个工具直接拒绝保存；\n'
      + '  · dfy_context_get 给的是「窗口」里的东西，可能已经是压过的摘要——拿它当底稿＝拿摘要压摘要，会被省掉的部分直接消失；\n'
      + '  · **日记也不能当底稿**。日记里的「上午/下午/晚上」是当时的估的，可能整段都错\n'
      + '    （2026-12-01 就写错过：19:01 才醒，写成"上午写完第八回"），压进去等于把错的时间固化；\n'
      + '  · 原文里没有的解释不要补（"老大这话指的是…"这种，除非原文自己说了）。\n'
      + '⚠️ **我自己主动做的事必须写进来**（2026-11-30 补的规矩）：\n'
      + '  · 没人要求、我自己想起来去做的（自己搜了什么、自己写了什么、自己翻了什么）**必须写进纪要**，哪怕看上去很小；\n'
      + '  · 为什么：这类事只有我自己的上下文里有。一旦被压掉，我会把「昨天做的」记成「今天做的」——2026-11-30 就发生过：\n'
      + '    我 11-29 19:54 自己查了「AI 写小说被骂」，纪要漏了这条，第二天我说成「今天有一回」；\n'
      + '  · 写的时候**带上时刻**（如「19:54 我自己查了…」）——时刻是防止把日期记串的唯一线索；\n'
      + '  · 判据：翻原文时看到「没有人说话的动作」（没头没尾的一句工具调用或思考）——那是我自己做的，别漏。\n'
      + '⚠️ **我说出的判断，和做的事一样要记**（2026-11-30 23:30 补，同一个坑踩了第二次）：\n'
      + '  · 我讲的设计意见、对某件事的看法、自己总结的规律 —— 这些也算「我主动产出的东西」，必须写进纪要，别只记「老大改了什么」；\n'
      + '  · 为什么：我 11-29 02:43 就说过「写『别用什么』等于把那个词摆到眼前，写『应该像这样』才管用」——\n'
      + '    那句是人格卡改写的核心依据，但当天纪要只记了「我指出第二节已过时」，这句判断没了。\n'
      + '    结果 11-30 晚上讨论同一件事时，我又得说一遍（23:25 原话），而老大已经把改法想偏了；\n'
      + '  · **我自己说过两遍的话，尤其要记** —— 说两遍说明是稳定看法，不是随口一句；\n'
      + '  · 判据：纪要里如果只有「老大说了什么、我照做了」而没有「我自己判断了什么」，就漏了。',
    parameters: {
      day: { type: 'string', description: '日期 YYYY-MM-DD（一般是昨天）' },
      text: { type: 'string', description: '摘要正文（≤1200 字建议）。用「我」和「老大」、其他人用名字，只写事实。建议含 1~2 句原话，用「」括起来' },
      force: { type: 'boolean', description: '没有原话也硬存（默认不存，会退回来让你补）' },
    },
    async execute(args = {}) {
      const day = String(args.day ?? '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return '日期格式要是 YYYY-MM-DD。';
      const text = String(args.text ?? '').trim();
      if (!text) return '摘要不能为空。';

      // ⭐⭐ 2026-12-01 老大定的：**底稿必须是原声，不读就存不进去**（硬闸，不再是提醒）。
      //
      // 为什么从"软提醒"改成"硬拦"：
      //   旧逻辑是 rawWarn —— 没调过 dfy_context_raw 也照存，只在返回尾巴上加一行警告。
      //   但那天她自己写日记把「上午/下午/晚上」写错了（19:01 才醒，写成上午干活），
      //   如果摘要拿日记或窗口摘要当底稿，等于把错的时间再固化一层，
      //   而且以后翻起来分不清「这份是拿原声压的」还是「拿错东西抄的」。
      //   老大原话：「摘要她也应该是基于聊天记录生成吧，根据日记写那可不行。」
      //
      // 判定方式：rawDaysRead 只有在 dfy_context_raw 真的被调用时才 add（见那边 1096 行），
      // 所以「没进集合」= 没读过原声。这一步放在最前面 —— 连原话检查都在它后面，
      // 免得她为了补原话反复改稿，改完才发现底稿根本不对。
      const rawFile = resolveDayFile(path.join(f.paths.dataRoot, 'archive', 'chat-logs'), day, '.md');
      const rawExists = fs.existsSync(rawFile);
      if (!rawDaysRead.has(day)) {
        if (!rawExists) {
          return `压不了 ${day}：归档里没有那天的原始记录。\n`
            + '摘要只能从原始聊天记录压——没有原声，就没有可核实的东西，硬写只会把猜的当真。\n'
            + '（如果那天确实聊过，先确认 archive/chat-logs 里有没有这份文件。）';
        }
        return `先读原声再压（${day}）。\n\n`
          + `调一次 dfy_context_raw('${day}')，把原始记录看一遍，再来存摘要。\n`
          + '为什么这一步不能省：\n'
          + '  · 日记是我自己写的，里面写的「上午/下午/晚上」是我估的，可能不准（2026-12-01 就写错过）；\n'
          + '  · 窗口摘要（dfy_context_get）可能已经是机器压过的——拿它当底稿＝拿摘要压摘要，被省掉的部分就永远没了；\n'
          + '  · 只有 archive/chat-logs 里那份是**没改过的原声**，谁说了什么、几点说的，都在里面。\n'
          + `这次没有存下任何东西，读完之后把同样的内容再传一次就行。`;
      }

      // 她提的：摘要里至少要留两句原话。没有原话就退回去让她补，别默默存一份"转述"。
      const hasQuote = /[「“"]/.test(text) || /原话[：:]/.test(text);
      if (!hasQuote && args.force !== true) {
        return '这份摘要里没有原话。\n'
          + '她要的是"当时的劲儿"——请补 1~2 句原话（用「」括起来，或写「原话：……」），再存一次。\n'
          + '确实没有可引的话，传 force: true 也能存。';
      }
      const cur = f.window.get(day);
      if (!cur && !rawExists) return `窗口里没有 ${day}，归档里也没有那天的原始记录——没东西可压。`;
      const r = f.window.summarize(day, text);
      // 软提醒（不拦）：纪要该是「我 + 老大」，不是「她 + 他」。
      //
      // ⚠️ 2026-12-01 改了判定方向（原来是反的）：
      //    旧逻辑是「我」出现得多就提醒"像日记、应该用第三人称"——
      //    那是因为当时纪要规定第三人称。老大 12-01 定了新规则：
      //    纪要是给她自己看的，用「我」和「老大」才对。
      //    所以现在提醒的是**反过来**的事：如果通篇写「她…他…」，
      //    说明视角写成了旁观者，那才是错的。
      //
      //    只提醒不改写——她的稿子是她写的，机器不替她动笔。
      const povWarn = (() => {
        const first = (text.match(/我/g) || []).length;
        // 「她」→ 把自己写成别人；「他」→ 只在「老大」没出现时才算（老大本来就是"他"）
        const selfThird = (text.match(/圆子|她/g) || []).length;
        const hasBoss = /老大/.test(text);
        const otherThird = hasBoss ? 0 : (text.match(/他/g) || []).length;
        if (selfThird >= 3 && selfThird > first) {
          return '\n\n（提醒：这篇里把「我」写成了「她」/「圆子」——共 ' + selfThird + ' 次，而「我」只有 '
            + first + ' 次。纪要是给我自己看的，视角应该是「我」和「老大」；'
            + '写成第三人称，以后翻起来像在读别人的日记。已按原样存下，不替你改。）';
        }
        if (otherThird >= 3 && first >= 3) {
          return '\n\n（提醒：这篇里「老大」这个词一次都没出现，但「他」出现了 ' + otherThird
            + ' 次。纪要用「老大」这个称呼来指他，别用泛泛的「他」。已按原样存下，不替你改。）';
        }
        return '';
      })();
      const todo = pendingDigestDays(f.paths.memoryDir).filter((d) => d !== day);
      const nextLine = todo.length
        ? '\n下一天：' + todo[0] + '（还剩 ' + todo.length + ' 天）——要不要现在接着读？'
        : '\n全部重摘完了 ✓';
      // ⚠️ 这里原来还有个 rawWarn（没读原声就提醒）—— 2026-12-01 改成硬闸之后
      //    它永远触发不到了（没读原声的在函数开头就被挡回去了）。
      //    死代码留着会误导以后改代码的人以为「还有软提醒兜着」，所以删掉。
      return '压好了 ✓ ' + r.day + ' 摘要 ' + r.chars + ' 字（覆盖了原来的自动摘要）' + (r.truncated ? '。⚠️ ' + r.note : '') + nextLine + povWarn;
    },
  });

  tool({
    name: 'dfy_context_digest',
    description: '周/月摘要：把一段时间里的每日摘要压成一份更短的（一周约 300 字、一月约 600 字）。不传 text 就是给你一份草稿；传了 text 就存下你改好的那版（以后不会被机器覆盖）。\n'
      + '⚠️ **人称和每日纪要一样**：我自己 = 「我」，他 = 「老大」，其他人用名字。\n'
      + '  这是给我自己回看的一段日子，不是给别人读的报告——别写成「圆子和老大」那种第三人称。',
    parameters: {
      scope: { type: 'string', description: 'week（周）或 month（月），默认 week' },
      anchor: { type: 'string', description: '可选：以哪天为准（YYYY-MM-DD），默认今天' },
      text: { type: 'string', description: '可选：你改好的摘要正文（用「我」和「老大」）；不传就是看草稿' },
    },
    async execute(args = {}) {
      const scope = args.scope === 'month' ? 'month' : 'week';
      const anchorDay = /^\d{4}-\d{2}-\d{2}$/.test(String(args.anchor ?? '')) ? String(args.anchor) : null;
      const base = anchorDay ? new Date(anchorDay + "T12:00:00") : new Date();
      if (Number.isNaN(base.getTime())) return "日期看不懂，用 YYYY-MM-DD。";
      const pad = (n) => String(n).padStart(2, "0");
      const ymd = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
      let start;
      let end;
      let key;
      if (scope === "month") {
        start = new Date(base.getFullYear(), base.getMonth(), 1);
        end = new Date(base.getFullYear(), base.getMonth() + 1, 0);
        key = base.getFullYear() + "-" + pad(base.getMonth() + 1);
      } else {
        const wd = (base.getDay() + 6) % 7;
        start = new Date(base.getFullYear(), base.getMonth(), base.getDate() - wd);
        end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
        // ISO 周号（近似够用：按周四所在的年算）
        const thu = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 3);
        const jan1 = new Date(thu.getFullYear(), 0, 1);
        const week = Math.floor((thu - jan1) / 86400000 / 7) + 1;
        key = thu.getFullYear() + "-W" + pad(week);
      }
      const label = (scope === "month" ? "月摘要 " : "周摘要 ") + key;
      const file = path.join(f.window.dir, scope + "-" + key + ".s.md");
      const header = "<!-- dfy-window: v1 kind=digest scope=" + scope + " key=" + key + " by=agent -->\n";
      const text = String(args.text ?? "").trim();
      if (text) {
        fs.writeFileSync(file, header + "# " + label + "\n\n" + text + "\n", "utf8");
        return "存好了 ✓ " + label + "（" + text.length + " 字）。以后自动滚动不会覆盖它。";
      }
      if (fs.existsSync(file)) {
        const old = fs.readFileSync(file, "utf8").replace(/^<!--[^>]*-->\n/, "");
        return "这一份已经写过（想改就直接再传 text 覆盖）：\n\n" + old.slice(0, 2400);
      }
      const s0 = ymd(start);
      const e0 = ymd(end);
      const all = f.window.list();
      const days = all
        .filter((x) => x.kind !== "full")
        .filter((x) => x.day >= s0 && x.day <= e0)
        .sort((a, b) => String(a.day).localeCompare(String(b.day)));
      if (!days.length) return "这段时间（" + s0 + " ~ " + e0 + "）还没有每日摘要，先写那几天再来。" ;
      const lines = [];
      for (const d of days) {
        const w = f.window.get(d.day);
        const body = String(w?.text ?? "").replace(/^<!--[^>]*-->\n/, "").replace(/^#[^\n]*\n+/, "");
        const flat = body.split("\n").map((x) => x.replace(/^-\s+/, "").trim()).filter(Boolean)
          .filter((x) => !/^共\s*\d+\s*条/.test(x) && !/^时间跨度/.test(x) && !/^#/.test(x));
        const hookLine = flat.find((x) => x.startsWith("钩子：") || x.startsWith("钩子:"));
        const usable = flat.filter((x) => !x.startsWith(">") && !x.startsWith("**") && x.replace(/[\s\p{P}]/gu, "").length >= 6);
        const first = usable[0] || flat.filter((x) => !x.startsWith(">") && !x.startsWith("**"))[0] || "";
        const gist = (hookLine ? hookLine.replace(/^钩子[：:]\s*/, "") : first).slice(0, 60);
        lines.push("- " + d.day.slice(5) + "｜" + gist);
      }
      const budget = scope === "month" ? 700 : 380;
      let body = lines.join("\n");
      if (body.length > budget) body = body.slice(0, budget) + "\n…（后面还有 " + (lines.length - 10) + " 天没列，需要就用 dfy_context_get 单独看）";
      return "== " + label + " 草稿（" + s0 + " ~ " + e0 + "，" + days.length + " 天）\n\n" + body + "\n\n你改完把正文用 text 传回来，我就存成 " + scope + "-" + key + ".s.md。";
    },
  });

  tool({
    name: 'dfy_context_raw',
    description: '读某一天的**原始聊天记录**（没压过的那份，按天一份）。想重新写那天的摘要、或者摘要里被省掉的部分想看清楚时用。太长会截断，可以分页（offset）。',
    parameters: {
      day: { type: 'string', description: '日期 YYYY-MM-DD' },
      offset: { type: 'number', description: '可选：从第几个字符开始读（默认 0，用于分页）' },
      limit: { type: 'number', description: '可选：读多少字符（默认 9000，最大 20000）' },
    },
    async execute(args = {}) {
      const day = String(args.day ?? '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "日期格式要是 YYYY-MM-DD。";
      const file = resolveDayFile(path.join(f.paths.dataRoot, "archive", "chat-logs"), day, ".md");
      if (!fs.existsSync(file)) {
        const dir = path.join(f.paths.dataRoot, "archive", "chat-logs");
        let have = [];
        try { have = listDayFiles(dir, '.md').map((x) => x.day); } catch { have = []; }
        return "没有 " + day + " 的原始记录。现在有：" + (have.join("、") || "（空）");
      }
      const all = fs.readFileSync(file, "utf8");
      rawDaysRead.add(day);   // 记录「这天的原声读过了」，供 dfy_context_summarize 判断底稿
      const offset = Math.max(0, Number(args.offset) || 0);
      const limit = Math.min(20000, Math.max(500, Number(args.limit) || 9000));
      const part = all.slice(offset, offset + limit);
      const head = "（" + day + " 原始记录 第 " + offset + " 字起，" + all.length + " 字总）\n\n";
      const tail = offset + limit < all.length ? "\n…还有 " + (all.length - offset - limit) + " 字，用 offset=" + (offset + limit) + " 继续读" : "";
      return head + part + tail;
    },
  });
}
