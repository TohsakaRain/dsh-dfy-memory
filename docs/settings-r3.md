# R3 会话绑定设置

打开 DSH 的「设置 → 大肥鱼记忆」。本机同源设置页直接展示当前绑定，不需要再输入插件口令。保留 DSH 自身登录和会话授权。本机能操作已登录 DSH 的人也能更改记忆设置。

- 核对名称和完整 ID。改名不影响授权。QQ 桥接映射指管理员私聊指向的会话，不代表 QQ 在线状态。
- 选择会话时按标题或 ID 搜索。确认换绑会把同一份已有记忆的权限交给所选会话，不复制数据，不改 QQ 路由。换绑后重载目标会话。旧会话已进入上下文的历史不会被改写。
- 归档会话、宿主确认删除或手动解除绑定后，旧授权撤销。恢复归档或创建同名会话不会自动得到权限。点「刷新会话」更新列表。
- 若当前绑定已经是目标会话，不需要重新绑定。未获取到列表时先刷新，避免误解绑。

从 R2b 更新只需替换正式插件目录下的 client.js、index.js 和 lib/webapi.mjs。停机后核对 manifest.json 的 before 摘要，备份三项再安装 after 版本并复核摘要。回退时同样先停机并核对当前版本，再还原 before。不要替换绑定、口令、历史或桥接配置。旧版管理凭据仍可用于本机自动化和程序回退。

## 桌面端 HF1

桌面端转发请求会移除 Origin 和 Sec-Fetch-Site。HF1 只替换 lib/webapi.mjs，尝试通过 Cookie 识别转发请求。实机仍出现 403，请继续更新到 HF2。

## 桌面端 HF2

dfy-settings-r3-hf2 以 R3 加 HF1 为基线，更新 client.js、index.js 和 lib/webapi.mjs。完整回退按 HF2、HF1、R3 的顺序逐包还原。

设置页使用 /api/dfy-memory/panel 前缀区分请求用途，插件通过 DSH 的 connection.requestRejection 校验本机请求。旧页面仍可通过 x-dfy-panel 标头标识用途。两种入口均须通过宿主校验。Bridge 继续校验会话 ID、授权和版本。

重启后打开设置页，核对当前名称、ID 和日志里的 binding 请求状态。401 时检查 DSH 登录，403 时检查请求来源和实际加载的前端版本，503 时检查连接服务。只看到 Bridge 定时请求成功不能证明页面可用。读取失败时无需解绑。

## 桌面端 HF3

DSH 0.3.0-rc.4 已将身份校验移到 WebServer，HF2 在此版本会返回 503。继续安装 dfy-settings-r3-hf3 中的 index.js 和 lib/webapi.mjs。插件在路由上声明需要认证，对设置页检查宿主传入的 peer.principal.kind 是否为 owner。仅当宿主没有传入身份参数时，尝试旧版 requestRejection 接口。两种方式均不可用时拒绝访问。回退时先恢复 HF3 包中的 before。

运行 scripts/verify-dsh-profile.mjs --ui 前，将 TEST_DSH_MODULES 指向当前安装包解出的 dsh/node_modules。用户目录的 extracted-asar 可能是旧版本，不能用它单独验证当前桌面端。
