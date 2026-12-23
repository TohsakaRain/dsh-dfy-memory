# 开发流程（作者自己的规矩）

> 2026-11-08 定：
> 1. **先在运行实例里直接改**（`D:\dfy\plugins\dsh-dfy-memory`），她身上验证稳定；
> 2. 稳定之后**整理进这个仓库**，大改要开**版本号命名的分支**，回归通过再合 main。

## 零、先在实例上改（日常开发都在这里）

本机 desktop profile 链接的插件代码在 `D:\dfy\plugins\dsh-dfy-memory`。桥接运行目录是 `D:\dfy\qq-bridge`。`D:\dfy\dsh-dfy-memory` 存放真实记忆数据，不可作为源码同步目录。

```bash
# 直接改实例里的代码 → 重启 DSH → 看她用起来对不对
# 改完先跑实例自己的自检：
cd D:\dfy\plugins\dsh-dfy-memory
node selfcheck.mjs
```

**稳定的意思**：她实际用了一两天没出问题，或者至少你亲手验证过关键路径。

## 一、整理进仓库

```bash
cd D:\Workspace\dsh-dfy-memory

# 把实例的代码搬过来（自动跳过没变化的文件）
node scripts/sync-from-instance.mjs D:/dfy/plugins/dsh-dfy-memory --dry   # 先看会改哪些
node scripts/sync-from-instance.mjs D:/dfy/plugins/dsh-dfy-memory         # 真搬
```

**不会搬的东西**（各有各的理由）：

| 文件 | 为什么不同步 |
|---|---|
| `cordis.patch.yml` | 实例里写的是真实盘符路径；仓库靠 `~/.dsh` 默认值 |
| `client.js` | M1 起在仓库的 `ui/` 修改设置页，运行 `npm run build:ui` 生成，详见 [前端开发](docs/m1-ui.md) |
| `package.json` | 版本号和仓库地址要在仓库里手改 |
| `README.md` | 更新记录在仓库里写 |

## 二、日常小修（不值得开分支）

```bash
git add -A
git commit -m "fix: 一句话说清改了什么"
git push
```

## 三、一次大改（新功能、行为变更、数据结构调整）

### 1. 开分支，用版本号命名

```bash
cd D:\Workspace\dsh-dfy-memory
git checkout main
git pull                                   # 先跟上远端

git checkout -b 0.8.0                     # 分支名 = 目标版本号，**不带 v**
```

### 2. 在分支上迭代

```bash
# 改代码……
node selfcheck.mjs                          # 必须全过，条数只增不减（除非改的是断言本身的语义）
git add -A
git commit -m "feat(v0.7.0): 做了什么"
git push -u origin 0.8.0                   # 推分支（建议推，远端就是备份）
```

### 3. 顺手把版本号和三处说明改齐

| 改哪 | 内容 |
|---|---|
| `package.json` | `version` 改成 `0.8.0` |
| `README.md` | 「更新记录」加一节 `### 0.8.0（日期）` |
| `selfcheck.mjs` | 新功能的用例 + 工具数量断言 |

### 4. 验证通过后合回 main

```bash
git checkout main
git merge --no-ff 0.8.0 -m "merge: 0.8.0"
node selfcheck.mjs                          # 合完再跑一遍
git push
```

`--no-ff` 是为了保留分支痕迹 —— 以后 `git log --graph` 能看出"这一版是怎么长出来的"。

### 5. 打 tag

```bash
git tag -a v0.8.0 -m "v0.8.0：一句话说明"
git push origin v0.8.0
```

### 6. 版本分支**留着**（这就是每个版本的记录）

```bash
git branch                                  # 应该能同时看到 0.7.0 / 0.8.0 / main
```

每个版本一条分支，以后想看「这一版到底改了什么」：

```bash
git log main..0.8.0                         # 这一版自己的提交
git diff v0.7.0 v0.8.0                      # 两版之间的差异
```

只删临时/试错用的分支，**版本分支不删**。

## 四、出问题要回滚

```bash
git checkout main
git revert -m 1 <merge-commit-sha>          # 撤销一次合并（保留历史）
git push
```

别用 `reset --hard` 推上去 —— 别人 clone 过的仓库会被搞坏。

## 五、版本号怎么定

| 变化 | 版本 |
|---|---|
| 加了新工具 / 新数据字段 / 行为变了 | `0.X.0`（次版本 +1） |
| 只修 bug、不动对外行为 | `0.X.Y`（修订 +1） |
| 破坏性改名、数据格式不兼容 | `1.0.0` 或 `0.X.0` 并在 README 写明迁移 |

## 六、提交信息格式（简单够用）

```
feat: 新增邮箱（dfy_mail_send / list / read）
fix: D-1 滚动时不再删她写的摘要
docs: README 补 0.6.3 更新记录
refactor: 把窗口裁剪拆成 smartTrim
test: 补草稿→定稿的用例
```

## 七、提交前自查

```bash
git status --short                          # 确认没有 data/ 之类的私人文件混进来
node selfcheck.mjs                          # 全过
```

`.gitignore` 已经挡住 `memory/ diary/ state/ works/ mailbox/ context/ archive/`、`_backup-*`、`.idea`。
**永远不要** `git add -f` 去强加这些目录 —— 里面是她真实的记忆和作品。

## 八、加一个工具时必看这两条

DSH 对工具定义有两处**硬约束**，违反了不是"这个工具不可用"，而是**整轮运行失败**。
插件里已经封好了，照抄就不会踩。

### 1. `parameters` 必须是完整的 JSON Schema

```js
// ✗ 模型侧直接报错，整轮跑不下去
parameters: { text: { type: 'string' } }

// ✓ 完整对象
parameters: {
  type: 'object',
  properties: { text: { type: 'string' } },
  additionalProperties: false,
}
```

报错长这样：`Invalid schema for function 'dfy_xxx': schema must be a JSON Schema of 'type: "object"'`。

DSH 的 `defineTool` 在拿得到的时候会帮着转，但桌面版 profile 里它是 optional peer，
降级实现是"原样返回"——**必须自己写完整**。插件里统一用 `lib/toolkit.mjs` 的
`toJsonSchema()` 把简写转成完整 schema，新增工具照它的写法调用就行。

### 2. 工具返回值必须是对象

```js
// ✗ tool "dfy_xxx" returned invalid output: "value" must be an object
return '好的，记下了'

// ✓ `lib/toolkit.mjs` 的包装会自动把字符串包成 { message }
return { ok: true, id }
```

渲染层会把 `{ message }` 取出来当文本显示。**别直接返回字符串或数字**。

> 还有一条是清单层面的（不属于工具本身）：声明了 `dsh.client` 就必须在 `exports` 里
> 有 `"./client"`，否则 DSH 整个打不开。见 README「设置页」那节。

