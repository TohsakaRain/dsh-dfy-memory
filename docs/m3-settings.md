# M3 插件独立配置

## 只用 DSH

在当前 DSH profile 启用插件，打开「设置 → 大肥鱼记忆 → 选择会话」，核对完整 ID 后绑定，重新加载该会话使工具挂载。需要提示词时再到「注入」打开自注入。默认关闭，不自动选择会话。办公和独处会话不会因 preset 或目录相同而获得权限。

没有 Bridge 时可使用默认配置。若同机存在 Bridge 但希望完全跳过配置发现，可在插件的 config 中显式设置以下字段。

~~~yaml
bridgeConfig: false
personaId: default
ownerId: writer
~~~

- personaId 对应人格，默认 default。已有数据继续使用原值，切换人格时使用独立数据和绑定。ownerId 是好感度默认对象的本地标识，不是会话授权。保持旧关系记录时需使用之前的对象标识。未设置时兼容读取旧 ownerQQ，无旧配置则调用工具时显式填写 who。
- 未指定 bindingFile 时使用当前 DSH 的 profileContext.dir 下的 .dfy-memory/binding.json。没有可用 profile 或默认路径位于记忆目录内时不授予权限。旧宿主可指定独立于记忆目录的绝对 bindingFile。勿将绑定文件复制到其他 profile。
- 已配置 bindingFile 的实例继续使用该文件，保留既有授权、修订号与撤销机制。QQ 共用时保持两端路径和人格一致。不要在迁移参数时同时更换绑定路径。
- bridgeConfig 为布尔值 false 时禁用配置发现，包括环境变量和相邻目录。此选项不会停止正在运行的 QQ Bridge 或撤销已有共享绑定。

## 旧参数迁移

1. 先保留原配置，打开「记忆参数」核对来源。没有本地参数时按旧 Bridge 配置或插件默认值读取。单纯浏览不会迁移。
2. 点击「导入当前桥接参数」，或直接修改后首次保存。插件将有效参数和修改项一次性写入状态目录的 memory-settings.json。导入按钮仅在旧配置有效且尚未迁移时出现，有草稿时先保存或重新读取。
3. 回到页面确认已显示插件来源。后续编辑和注入计划从本地文件读，不再写桥接调参字段。原配置中的账号、目录、授权、角色正文等不会复制进参数文件。自注入继续使用原有 state/self-inject.json 和插件 selfInject 配置，不由参数导入操作开启。
4. 需要回退时先停写，单独备份并移出 memory-settings.json，恢复原有桥接配置发现方式后重新加载。不要删除记忆或绑定文件。新文件格式异常时保留原文件，修复后重新读取。

记忆参数与自注入开关分开。桥接仍负责角色卡和 QQ 收发。M3 默认采用系统快照，需手动避免桥接重复注入。自 [M4](m4-injection.md) 起也可选择按回合注入，由插件接管周期和去重。自 [M5](m5-maintenance.md) 起可单独选择维护执行方，插件接管后使用本地检查间隔。更改数据目录时若已接入 Bridge，仍保留原有目录同步行为。

## 验证

- node --test test/plugin-settings.test.mjs 覆盖独立重载、白名单迁移、共享绑定撤销、损坏文件、profile 隔离和自注入。
- node scripts/verify-dsh-profile.mjs --ui --standalone 使用临时 Web profile，无 QQ 预设、桥接配置和预配绑定文件。检查参数保存、绑定创建及撤销、自注入开关。
- npm run test:settings 验证导入按钮和旧配置未被修改。npm run test:profile 验证配套 Bridge 请求和撤销。真实模型、QQ 收发和正式数据不参与测试。
