import os from 'node:os';
import path from 'node:path';

// 数据默认放在用户目录下（和 douyin-browser 等第三方插件一致）：
//   ~/.dsh/dsh-dfy-memory/
//   ├── memory/   长期记忆 memory.json + memory.md
//   ├── diary/    日记（按月分目录）
//   ├── state/    心情·好感度 emotion.json + emotion.md、承诺
//   ├── works/    作品库（默认 text / image，code / audio / video / data 按需创建）
//   ├── persona/ 个人档案库
//   ├── mailbox/  邮箱（电报式信件，和作品库分开）
//   ├── context/  按天的对话窗口
//   └── archive/  归档（聊天记录 / 记忆归档）
//
// ⭐ 2026-11-22 起路径收敛成**一个** dataRoot：其余目录全部由它派生。
//   优先级：环境变量 DFY_DATA_DIR > 插件 config.dataRoot > 默认（用户目录下）。
//   ⚠️ 单独写 memoryDir / diaryDir 等旧字段仍然有效（兼容老配置）；
//   但 dataRoot 一变，没被单独指定的目录都跟着走。
export const DEFAULT_DATA_ROOT = path.join(os.homedir(), '.dsh', 'dsh-dfy-memory');

/** 配置解析：环境变量 > 插件 config > 默认值。 */
export function resolvePaths(config = {}) {
  const dir = (v) => (typeof v === 'string' && v.trim() ? path.resolve(v) : '');
  const rootCfg = dir(process.env.DFY_DATA_DIR) || dir(config.dataRoot) || DEFAULT_DATA_ROOT;
  // memory 老配置里可能单独指过；它一旦被指，根目录就以它的父目录为准
  const memoryDir = dir(process.env.DFY_MEMORY_DIR || config.memoryDir) || path.join(rootCfg, 'memory');
  const dataRoot = path.dirname(path.resolve(memoryDir));
  return {
    dataRoot,
    personalDir: path.join(dataRoot, 'persona'),
    memoryDir,
    diaryDir: dir(process.env.DFY_DIARY_DIR || config.diaryDir) || path.join(dataRoot, 'diary'),
    stateDir: dir(process.env.DFY_STATE_DIR || config.stateDir) || path.join(dataRoot, 'state'),
    // 作品库默认跟 memory 同级（<dataRoot>/works）；也可用 config.worksDir 单独指到别处
    worksDir: dir(process.env.DFY_WORKS_DIR || config.worksDir) || path.join(dataRoot, 'works'),
    // 邮箱：她和执行者之间的信。<dataRoot>/mailbox，和作品库分开
    mailDir: dir(process.env.DFY_MAIL_DIR || config.mailDir) || path.join(dataRoot, 'mailbox'),
  };
}

/** 「这个路径是从哪来的」—— 设置页要如实告诉使用者，不能猜。 */
export function describePaths(config = {}) {
  const paths = resolvePaths(config);
  const env = String(process.env.DFY_DATA_DIR || '').trim();
  const cfg = String(config?.dataRoot || '').trim();
  return {
    dataRoot: paths.dataRoot,
    defaultDataRoot: DEFAULT_DATA_ROOT,
    envDataRoot: env || null,
    configDataRoot: cfg || null,
    source: env ? 'env' : cfg ? 'config' : 'default',
    derived: {
      memory: paths.memoryDir,
      diary: paths.diaryDir,
      state: paths.stateDir,
      works: paths.worksDir,
      personal: paths.personalDir,
      mailbox: paths.mailDir,
      context: path.join(paths.dataRoot, 'context'),
      archive: path.join(paths.dataRoot, 'archive'),
    },
  };
}
