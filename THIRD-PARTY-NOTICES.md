# 第三方组件与来源

## 随安装包分发的运行时组件

|组件|锁定版本|用途|许可证|来源|
|---|---|---|---|---|
|Acorn|8.19.0|静态解析插件 JavaScript，提取界面候选|MIT|[acornjs/acorn](https://github.com/acornjs/acorn)|
|@noble/hashes|2.4.0|跨平台 SHA-256、密钥标识和文件身份计算|MIT|[paulmillr/noble-hashes](https://github.com/paulmillr/noble-hashes)|
|smol-toml|1.9.1|解析本地 CLI 的 TOML 配置，生成 MCP 禁用覆盖参数|BSD-3-Clause|[squirrelchat/smol-toml](https://github.com/squirrelchat/smol-toml)|

`build.mjs` 从已安装依赖的 `LICENSE` 文件读取上述三个组件的完整版权、许可条件和免责声明，与本项目 `LICENSE` 一起嵌入发行 `main.js`。`release:check` 核验三个依赖许可文本；不要在二次打包、压缩或修改时删除该文件头。特别是 **smol-toml 不是 MIT**，不能用本项目的 MIT 声明代替它的 BSD 条款。

实际解析版本以 `package-lock.json` 为准；`dist/build-meta.json` 记录本次构建引用的输入文件，不包含每个包的版本元数据。更新依赖后应同步本表并重新验收。

## 宿主与外部程序

Obsidian API 由宿主提供，不打包到本插件。桌面分支按需加载 Node 内置模块和 Electron 兼容接口。本插件不捆绑 Claude Code、Codex、OpenCode、Ollama 或模型权重；这些程序和远端服务的许可、认证、数据保留与收费由各自条款约束。

构建、类型检查、lint 和测试工具不随三个安装文件分发。其许可证保留在锁定依赖中；公开源码时保留 `package-lock.json`，不要把本地 `node_modules/` 当作源码附件上传。

## 继承代码与设计参考

此工作副本基于现有 Chinese UI Translator 项目改造。原 [MIT 许可证及版权声明](LICENSE)保留，新增 water-joe 的修改部分署名；准确上游仓库及取得代码的版本／commit，仍需在首次独立发布前确认。改动较大不意味着可以移除原作者声明。

本地历史研究记录提到 LLM Settings Translator、Obsidian Immersive Translate、KISS Translator、i18n、i18n+ 等参考。参考仓库不在当前构建入口或依赖清单中，也不随安装包分发；这不是对全部继承文件来源的独立法律审计。若确认有复制或派生自其他项目的代码，应逐项遵守其原有许可，不能因本项目标记 MIT 而改写其条款，尤其不能将 GPL 代码直接视为 MIT。

[返回 README](README.md) · [独立发布前的来源确认](docs/releasing.md)
