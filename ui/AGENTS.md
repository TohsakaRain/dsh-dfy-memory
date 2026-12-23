# 设置页开发

先读 [M1 开发和验收记录](../docs/m1-ui.md)。以下命令均在仓库根目录运行。

## 修改入口

- 修改 ui/ 源码，通过 `npm run build:ui` 更新 client.js。提交 UI 变更时保留对应产物，避免手改或从实例反向覆盖。
- entry.js 是宿主注册模板，保留构建插槽、插件 ID 和 settings.section 注册。react.js 从宿主获取 React，预览用的 React 不进入正式包。
- panel.js 负责导航，use-overview.js 共享状态与路径。页面放在 pages/，独处相关卡片放在 pages/autonomy/。通用组件和样式分别放在 components/、styles/。
- 页面通过 api/settings.js 提供的 jget、jpost 请求面板接口，保留来源校验所需的请求头和重定向策略。禁止导入后端代码、访问文件系统或将桥接凭据交给浏览器。
- 目录、调参、注入的草稿随面板保存。保留切换标签时的未保存输入、首次进入才加载的行为，以及加载失败、重试、重复点击保护。
- 纯 UI 修改保持后端和请求契约不变。若需要新能力，先单独验证向后兼容的接口。

## 验证

1. `npm run preview:ui` 使用 test/ui/ 下的虚构数据。刷新重置，修改模拟宿主后重启预览。
2. `npm run build:ui` 后执行 `npm run test:ui`。浏览器默认使用 Edge，可通过 `TEST_BROWSER_CHANNEL` 调整。
3. 纯前端任务执行 `npm run check:ui-only -- <起始提交>`，省略提交时对比 HEAD。该检查覆盖插件后端和运行配置，配套 Bridge 另行核对。
4. 保持外观的重构可运行 `node test/ui/compare.mjs <可信提交短哈希>` 对比桌面与窄屏。视觉改版需按预期变化检查差异截图。
5. 涉及宿主或请求时补跑 `npm run test:settings`，完整集成使用 `npm run test:profile`。性能回放见 [M0 基线](../docs/m0-baseline.md)。
