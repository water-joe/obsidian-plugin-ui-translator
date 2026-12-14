# 开发与目录结构

使用 Node.js 24 与 npm。以下命令适用于 CMD；在项目根目录执行。

```cmd
npm ci --ignore-scripts
npm run verify
npm run audit:release
npm ls --all
```

## 目录

```text
src/                  当前插件源码；入口 main.ts → manager.ts
  local-cli.ts        桌面 CLI 进程与安全参数
  source-*.ts         源码词典请求、校验、合并与 Prompt 窗口
  page-*.ts           当前界面采集、审校、预览与作用域规则
  local-ui.ts         已保存词典的离线显示替换
  services.ts         API／机器翻译适配
  catalog.ts          词典与手动修正
  storage.ts          桌面／移动存储、旧加密配置迁移
  theme-settings.ts  当前主题 Style Settings 支持
tests/                当前实现的回归测试与宿主替身
scripts/              构建验收、打包、清理、源码审计和复现
docs/                 当前使用、隐私、验证和发布文档
.github/workflows/    只校验与上传 CI 构建产物，不自动公开发布
dist/                 生成目录，不提交源码仓库
```

不再保留旧 `legacy-main.ts`／`dom.ts` 笔记翻译实现及其专属测试；旧文件已移到项目外本地归档。**当前仍在使用的配置和词典兼容迁移保留**，不要因名称含 legacy 或旧 ID 就删除。

## 常用命令

|命令|作用|
|---|---|
|`npm run verify`|源码发布清单、类型、lint、测试、构建、安装包验收|
|`npm run check:source`|检查源文件白名单、敏感标记和本地 Markdown 链接|
|`npm run check`|TypeScript 类型检查|
|`npm run lint`|类型感知 ESLint 与 Obsidian 规则|
|`npm test`|当前实现的自动回归；不调用真实供应商|
|`npm run build`|清空并重建 `dist/`，嵌入项目与运行时依赖许可证|
|`npm run package`|验收已构建文件、生成确定性 ZIP 与 `dist/SHA256SUMS`|
|`npm run audit:release`|访问 npm 审计服务，任何已报告依赖漏洞使检查失败|
|`npm run verify:cli`|检查本机 Claude Code／Codex 的版本和帮助参数，不调用模型；需自行安装|
|`npm run reproduce`|两个全新目录按锁文件安装、校验、构建并比较产物哈希|
|`npm run clean:test`|删除 `tests/artifacts/` 和 `coverage/`|
|`npm run clean`|删除上述测试输出及 `dist/`，不删源码或依赖|

`dist/` 只放可重新生成的输出；不要在里面存需要保留的文件。更改代码后先重新 build，再 package。打包不会调用真实翻译模型；真实模型测试需另行批准范围与费用。

## 发布源码范围

`check:source` 和双目录复现共用明确的源码文件清单。`node_modules/`、`dist/`、`tests/artifacts/`、`work/`、`qa/`、个人工具设置和配置数据不在清单内。`.gitignore` 防止常见本地文件进入版本控制，但不代替提交前人工审查。

运行 `git add` 前检查暂存区；不要把本地目录整体压缩作为源码发行包。保留 lockfile，使用 `npm ci --ignore-scripts` 复现依赖。不要把“没有检测到密钥标记”理解成已完成完整安全审计。

## 存储写入约定

- `VaultDataStore` 通过原生 `loadData`／`saveData` 共用一条队列，分别更新设置与 `translationData`；外部字段优先保留，读取不触发保存。首次迁移先校验词典且保留源，空数组充当迁移标记。
- `Catalog` 保存前比较最新磁盘词典与内存快照，遇到外部变更拒绝覆盖；这不是跨进程锁或离线多设备合并。外部设置回调重载共享词典，任务中先取消并延迟重载。
- 通过 `TranslationFiles.write` 保存本机任务、检查点和备份完整快照；桌面按绝对路径、移动按 adapter／路径串行，相同文件跨包装实例也排序。不同文件不应被全局锁阻塞。
- 桌面用独占随机临时文件，关闭句柄后替换目标，失败清理临时文件；`SettingsStore.save` 复用此机制。未提供跨进程锁或断电后的 fsync 持久性保证。
- 移动端保留 DataAdapter 的 `process`／`write` 接口；不能把桌面的原子替换承诺套到移动平台上。
- 迁移包装器将每个文件的读取／复制和显式保存排序；当前文件优先，不改旧文件，不在迁移失败时宣称成功。外部直接绕过包装器的写入不受其排序保护。
- 队列失败应传回调用者，但不得永久阻塞后续保存；闲置项应释放。回归覆盖见 `tests/storage.test.ts`。

## 功能变更的最低检查

- 显示可恢复，输入／选项真实值和事件不变。
- 不翻译笔记、输入值、代码和无法确认归属的正文。
- 所有模型请求保持显式触发及确认边界；自动结果不覆盖手动修正。
- 取消、非法结果、源码／版本／目标语言改变时，正式词典不被错误覆盖。
- 不在移动端初始化时加载 Node/Electron；发行验收会在无 Node 模块的模拟宿主中检查。
- API、主题、CLI、页面规则与语言词典的测试结论分别记录。

[发布步骤](releasing.md) · [返回 README](../README.md)
