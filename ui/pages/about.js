import { h } from '../react.js';
import { S } from '../styles/theme.js';

export const About = ({info, openDir}) => h('div', null,
  h('div', { style: S.card },
    h('h3', { style: S.h3 }, '这是什么'),
    h('div', { style: S.p },
      '大肥鱼的人格数据层：她不随会话消失的那部分状态。全部落成普通文件'
      + '（json / md），人和程序都能直接读。目前 40 个 dfy_ 工具、v0.2。')),

  h('div', { style: S.card },
    h('h3', { style: S.h3 }, '记忆怎么淡'),
    h('div', { style: S.p },
      'core 永不淡忘 · important 半衰期 21 天 · normal 7 天。'
      + '淡出不是删除，是模糊化后进归档 —— 「记不清了」和「没发生过」是两件事。')),

  h('div', { style: S.card },
    h('h3', { style: S.h3 }, '心情怎么算'),
    h('div', { style: S.p },
      '底色（慢变）+ 冲量（某件事带来的起伏）+ 渣（坏事散完也回不到原位的那一截）。')),

  h('div', { style: S.card },
    h('h3', { style: S.h3 }, '和 QQ 桥接的关系'),
    h('div', { style: S.p },
      '插件可以独立绑定会话、管理记忆参数和自注入。QQ 消息和桥接角色卡仍由桥接负责。'
      + '若同时使用桥接，搬迁数据后请核对目录并重启桥接。')),

  h('div', { style: S.card },
    h('h3', { style: S.h3 }, '备份 / 迁移'),
    h('div', { style: S.p },
      '把整个数据根目录拷走就是完整备份，拷回来就是恢复。不要只拷 memory/ —— '
      + '日记、心情、作品库、信箱是分开的。'),
    h('button', {
      style: S.btn, disabled: !info?.dataRoot,
      onClick: () => openDir(info.dataRoot),
    }, '打开数据目录')));
