# UI Translator · 插件界面翻译

[English](#english) | [简体中文](#简体中文)

## English

Translate Obsidian plugin interfaces and current-theme Style Settings labels, then reuse saved dictionaries offline. **This plugin does not translate note bodies or rewrite plugin or theme source files.**

> **Releases and installation:** the current version is `0.5.5`, with plugin ID `multilingual-ui-translator`. [Source on GitHub](https://github.com/water-joe/obsidian-plugin-ui-translator) · [Release downloads](https://github.com/water-joe/obsidian-plugin-ui-translator/releases). [Community listing](https://community.obsidian.md/plugins/multilingual-ui-translator) is public; client search and installation have not been verified. Manual installation remains available below. A GitHub release does not establish community review approval.

**Upgrade to 0.5.5** Back up dictionaries and data.json before migration. Original files are retained.

## Features

- **Multilingual dictionaries:** 44 target-language options, including regional variants. Follow Obsidian's language or choose a target manually; dictionaries and resumable progress are isolated by target. The plugin's own UI supports Simplified Chinese and English, falling back to English for other app languages.
- **Generate from source:** a desktop CLI reviews local extraction results, existing dictionaries and complete plugin JS to fill gaps and correct automatic translations.
- **Batched labels:** translate extracted/observed interface text through an API or local CLI, with saved progress, cancellation and resumption. Complete JS is not sent.
- **Supplement the current interface:** capture an interface through its context menu or a command. Confirm candidates and Prompt before the request, then review results before saving. Desktop CLI only.
- **Offline editing and restoration:** search by source, translation or role. Automatic generation cannot overwrite manual corrections. Restore original text or re-enable translations without deleting dictionaries or automatically calling a model.
- **Current-theme translation:** translate Style Settings titles, descriptions and option labels from a custom theme's `theme.css`, preserving CSS and actual control values.

## Installation

Requires **Obsidian 1.11.5 or newer**. Installation is currently manual and does not depend on community-directory inclusion.

1. Use a trusted release package, or build locally using the [development](#development) instructions below. The build places installation files in `dist/multilingual-ui-translator/` and creates `dist/multilingual-ui-translator-0.5.5.zip`.
2. Copy the three files into your vault configuration directory (normally `.obsidian`), preserving the following structure. When using the ZIP, extract its `multilingual-ui-translator/` folder into `plugins/`; do not nest another folder with the same name.

   ```text
   <vault-config>/plugins/multilingual-ui-translator/
     main.js
     manifest.json
     styles.css
   ```

3. Enable **UI Translator** in Obsidian's community plugin settings. Reload Obsidian if necessary.

**Upgrades:** replace only the three program files; keep your own `data.json`, dictionaries and progress files. Before migrating from `chinese-ui-translator` or `bilingual-assistant`, back up and disable the old plugin; concurrent activation is blocked. Existing new settings take priority; otherwise settings are read from those two legacy IDs in that order. Desktop dictionaries retain their external location. Missing mobile dictionary/progress files are copied on demand, leaving old files intact. See the [upgrade guide](docs/usage.md#7-升级移动端与常见问题) (Chinese).

## Quick start

1. Open this plugin's settings and choose a target language and translation service.
2. **Desktop CLI:** install and configure Claude Code, Codex, OpenCode or Ollama in your own terminal, then detect or select it in the plugin. Supply an absolute executable path, not a shell command. The default model and provider follow the CLI's configuration; Ollama requires an installed model. Detection does not verify login or available credit.
3. **API services:** DeepSeek, OpenAI, OpenRouter, custom compatible APIs, DeepL and DeepLX are supported. Select or create a credential through Obsidian's native secret storage and configure the endpoint/model where applicable. DeepL/DeepLX do not need a model and only support targets listed in this plugin's provider mappings.
4. Save the service configuration. **Save only** does not send a test translation. **Save and test** sends a real request and may incur charges; fetching a model list also accesses the service.
5. Visit the target plugin's settings to observe runtime labels, then return here to generate from source or translate labels. Source generation first opens a confirmation dialog with an editable Prompt, local results and system prompt. It does not provide a full-CLI-request viewer; inspect the selected source yourself before approval.
6. Reuse saved dictionaries offline. Use **Edit translations**, **Restore original** or **Enable translation** to manage display. Source generation saves after validating the entire result; only label mode supports batched resumption.

See the [detailed usage guide](docs/usage.md) (Chinese).

## Services, cost and privacy

There is no membership, activation code or paid feature unlock. External providers may charge. **A local CLI does not imply offline inference:** it may connect to cloud services.

|Operation|Content sent|
|---|---|
|Browse lists, apply dictionaries, edit manually, restore original text, reload offline|No translation-service request|
|Batched labels|Static/observed interface candidates; AI services also receive plugin and role context|
|CLI source generation|After confirmation: complete JS, existing dictionary, local results and observed labels|
|Supplement the current interface|Confirmed candidates, locations, nearby headings/descriptions and existing translations; no complete source|
|Theme translation|Theme configuration text; AI services also receive theme and setting context|

Complete source can contain sensitive constants, and dynamic descriptions may contain private information. Inspect content before sending it. The plugin does not deliberately read note bodies or input values for translation, or send other plugins' `data.json`, but **it does not guarantee automatic sensitive-data redaction**. CLI sessions or providers may retain requests. Cancellation cannot guarantee that remote execution or billing stops.

API credentials are managed through **Obsidian SecretStorage**, with credential names stored in settings. Unlinking does not delete shared secrets. See [privacy and storage](docs/privacy.md) (Chinese) for legacy migration cautions.

- **Dictionaries:** dictionaries, manual corrections and page rules are stored in this plugin's `data.json` on desktop and mobile. Enable community plugin settings sync on every device and use the same configuration folder. This is not a built-in cloud service or a guarantee of conflict-free offline editing. The published `0.5.3` assets still use the previous layout.
- **Tasks/checkpoints:** remain outside the vault on desktop under `ObsidianBilingualAssistant/<vault-path-hash>/` (`%APPDATA%` on Windows, `~/.config` elsewhere), and in the plugin folder on mobile. They are excluded from shared `data.json`, but other tools may sync mobile files. Configure credentials separately on every device.
- **Data management:** export all languages to `UI Translator exports/` in your vault, import after validation and confirmation (existing plugin/language dictionaries are skipped), copy paths, open folders on desktop, reload synced settings, or delete selected data after confirmation. Legacy backups are preserved. Exported dictionary text can be private; service settings and secrets are excluded.

## Compatibility and limitations

- Local CLI execution, source generation and current-interface supplementation are desktop-only. Mobile uses API label/theme translation.
- The most recent existing live integration sample used Windows / Obsidian **1.15.1**; it is not fresh acceptance testing of every host version. The minimum version **1.11.5**, Android/iPhone hardware and macOS/Linux have not completed this release's acceptance testing. Automated mobile simulation is not hardware testing.
- Dynamic composition, images, native menus, iframes, closed Shadow DOM and unknown custom controls may be unsupported. Ambiguous ownership or translation conflicts preserve original text; options without explicit `value` remain original to protect submitted values.
- Source generation does not truncate JS, but has a local size limit. Large plugins can also exceed model context or timeout limits; use label mode instead.
- Theme translation requires Style Settings and a selected custom theme. Default-theme settings, CSS snippets and settings supplied by other plugins are outside this theme route. Style Settings itself can be translated as a normal plugin.

## Validation scope

An earlier real CLI/API test used **Minimal Theme Settings 9.0.0** in an isolated vault: the inspected 33 names and 28 descriptions were displayed in Chinese. Manual protection, restoration and offline reload passed, while target source and actual control values remained unchanged.

That call used the CLI's custom service configuration, not a direct official Anthropic endpoint. It does not establish coverage for every plugin or provider. This pre-publication check does not repeat real model calls. Current automation, historical samples and untested areas are separated in the [validation report](docs/validation.md) (Chinese).

## Development

Use **Node.js 24** and npm from the project root (CMD):

```cmd
npm ci --ignore-scripts
npm run verify
npm run audit:release
npm ls --all
```

`verify` checks source publication scope/documentation links, TypeScript, lint, tests, build and packaging. `dist/` is generated output, cleared and recreated on each build; do not keep private files there. The audit accesses npm's service, but these commands do not call translation models.

Do not include `node_modules/`, `dist/`, test output, private settings, credentials, dictionaries or progress files in the source repository. GitHub Actions only verifies and uploads CI artifacts; **it does not automatically create a public Release**.

[Development and layout](docs/development.md) · [Release procedure](docs/releasing.md) · [Release checklist](RELEASE-CHECKLIST.md) · [Changelog](CHANGELOG.md) (Chinese)

## Attribution and licenses

This project derives from **Chinese UI Translator**, retaining **Tangerine.Cat**'s [MIT license and copyright notice](LICENSE), with additional attribution for modifications by [water-joe](https://github.com/water-joe). It is not a complete independent rewrite. The reviewed public upstream is [Tangerine-Cat888/chinese-ui-translator](https://github.com/Tangerine-Cat888/chinese-ui-translator); the exact acquired revision and per-file provenance still need confirmation before the first independent release. GitHub distribution and Obsidian community-directory admission are separate matters; the latter also requires checking fork policy and permission requirements. See the [provenance review](docs/validation.md#原项目与多语言改动核对) (Chinese).

Runtime components include Acorn (MIT), @noble/hashes (MIT) and smol-toml (BSD-3-Clause). Full notices are embedded in the release `main.js`; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). This source does not include user settings, credentials, notes or private dictionaries.

---

## 简体中文

为 Obsidian 的插件界面和当前主题的 Style Settings 配置项生成翻译，保存词典后离线应用。**不翻译笔记正文，不改写插件或主题源码。**

Translate Obsidian plugin interfaces and current-theme Style Settings labels, then reuse saved dictionaries offline.

> **发布与安装**：当前版本为 `0.5.5`，插件 ID 为 `multilingual-ui-translator`。[GitHub 源码](https://github.com/water-joe/obsidian-plugin-ui-translator) · [发行包](https://github.com/water-joe/obsidian-plugin-ui-translator/releases)。[社区展示页](https://community.obsidian.md/plugins/multilingual-ui-translator)已公开；客户端搜索与安装尚未验证，仍可按下方说明手动安装。GitHub 发布不代表社区审核通过。

**升级至 0.5.5** 请先备份词典和 data.json。迁移后保留原文件。

## 功能

- **多语言词典**：提供 44 个目标语言选项（含地区变体），默认跟随 Obsidian，也可手动指定；各目标语言分别保存词典和续翻进度。本插件自己的界面支持简体中文和英文，其他应用语言回退英文。
- **源码生成翻译**：桌面 CLI 审查本地规则结果、已有词典和完整插件 JS，查漏补缺、修正自动译文。
- **分批词条翻译**：通过 API 或本地 CLI 翻译提取／已观察的界面文案，支持保存进度、取消和续翻，不发送完整 JS。
- **补翻当前界面**：通过右键菜单或命令采集界面；请求前确认候选与 Prompt，保存前审查结果。仅桌面 CLI 可用。
- **离线修正与恢复**：按原文、译文或角色搜索并修正；自动生成不覆盖手动译文。随时恢复原文或重新启用，不删除词典、不自动请求模型。
- **当前主题翻译**：翻译自定义主题 `theme.css` 中 Style Settings 的标题、说明和选项标签，保留 CSS 与真实控件值。

## 安装

需要 **Obsidian 1.11.5 或更新版本**。当前采用手动安装，不依赖社区目录收录。

1. 使用可信发行包，或按下方[开发](#开发)步骤自行构建。构建后安装文件位于 `dist/multilingual-ui-translator/`，安装包为 `dist/multilingual-ui-translator-0.5.5.zip`。
2. 将该目录中的三个文件放入库配置目录（默认 `.obsidian`）下，保持以下结构。使用 ZIP 时，把其中的 `multilingual-ui-translator/` 文件夹解压到 `plugins/`，不要再套一层同名目录。

   ```text
   <vault-config>/plugins/multilingual-ui-translator/
     main.js
     manifest.json
     styles.css
   ```

3. 在 Obsidian 的“第三方插件”中启用 **UI Translator（插件界面翻译）**；必要时重新加载 Obsidian。

**升级**：只替换三个安装文件，保留自己的 `data.json`、词典和进度文件。从 `chinese-ui-translator`／`bilingual-assistant` 迁移前先备份并停用旧插件，新旧版本不能同时启用。新配置优先；没有新配置时依次读取这两个旧 ID 的配置。本版本首次启动会校验并复制旧词典至 `data.json`，旧文件保留；正式 `0.5.3` 仍使用原布局。详见[使用指南](docs/usage.md#7-升级移动端与常见问题)。

## 快速开始

1. 打开本插件设置，选择目标语言和翻译服务。
2. **桌面 CLI**：先在自己的终端安装并配置 Claude Code、Codex、OpenCode 或 Ollama，再在插件中检测或选择程序。填写程序绝对路径，不是整条 shell 命令。默认跟随 CLI 的模型和服务商配置；Ollama 需要已安装的模型。检测成功不等于已登录或有可用额度。
3. **API 服务**：支持 DeepSeek、OpenAI、OpenRouter、自定义兼容服务、DeepL 和 DeepLX。通过 Obsidian 原生钥匙串选择或创建密钥，按需设置地址和模型。DeepL／DeepLX 不需要模型，且只支持本插件映射表中的部分目标语言。
4. 保存服务设置。**仅保存**不发出测试翻译；**保存并测试**会发出真实请求，可能计费。获取模型列表也会联网。
5. 先访问目标插件的设置页以补充运行时文案，再返回本插件选择“生成翻译”或词条翻译。源码生成会先显示确认弹窗；弹窗可编辑 Prompt、查看本地结果和系统提示词，但不提供完整 CLI 请求查看区，确认前请自行检查源码。
6. 已保存词典可离线复用；用“修正译文”“恢复原文”或“启用译文”维护显示。源码生成是整次校验后保存，只有词条模式支持分批续翻。

详细操作见[使用指南](docs/usage.md)。

## 服务、费用与隐私

插件没有会员、授权码或付费解锁；第三方服务可能收费。**本地 CLI 不等于离线推理**，它也可能连接云端。

|操作|发送内容|
|---|---|
|浏览列表、应用词典、手动修正、恢复原文、离线重载|不请求翻译服务|
|分批词条翻译|静态／已观察界面候选；AI 服务还接收插件和角色等上下文|
|CLI 源码生成|确认后发送完整 JS、已有词典、本地结果与已观察文案|
|补翻当前界面|确认后的候选、位置、附近标题说明与已有译文；不发送完整源码|
|主题翻译|主题配置文案；AI 服务还接收主题和配置项上下文|

完整源码可能包含敏感常量，动态界面说明也可能带有私人信息；发送前请自行检查。插件不主动读取笔记正文或输入值进行翻译，也不发送其他插件的 `data.json`，但**不保证自动过滤所有敏感文本**。CLI 会话或服务商可能保留请求；取消不能保证服务端停止执行或停止计费。

API 密钥通过 **Obsidian SecretStorage** 管理，配置保存密钥名称；解除关联不删除共享密钥。旧配置迁移的注意事项见[隐私与数据存储](docs/privacy.md)。

- **词典**：桌面和移动端统一保存在本插件 `data.json` 中，包含所有语言、手动修正和页面规则。每台设备启用社区插件设置同步、使用相同库配置目录后，可复用同步工具；这不是插件自带云服务，也不保证离线并发编辑无冲突。已发布的 `0.5.3` 附件仍是旧布局。
- **任务／进度**：不写入共享 `data.json`。桌面继续使用库外 `ObsidianBilingualAssistant/<库路径哈希>/`（Windows `%APPDATA%`，其他桌面 `~/.config`）；移动端仍在插件目录，其他同步工具可能同步这些文件。各设备自行配置密钥。
- **数据管理**：导出全部语言至库内 `UI Translator exports/`，导入前校验、预览并确认（已有插件／语言词典整份跳过），复制路径、桌面打开文件夹、重新加载同步数据，以及确认后的分类删除。旧备份保留；导出不包含服务配置或密钥，但词条本身可能有私人内容。

## 兼容与限制

- 本地 CLI、源码生成和当前界面补翻仅桌面可用；移动端使用 API 词条／主题翻译。
- 最近一次已有真实集成样本使用 Windows / Obsidian **1.15.1**；不是本次对所有宿主版本的重新验收。最低版本 **1.11.5**、Android/iPhone 真机和 macOS/Linux 尚未完成本次验收；移动端自动化模拟不等于真机测试。
- 动态拼接、图片、系统原生菜单、iframe、封闭 Shadow DOM 和未知自定义控件不保证覆盖。归属不明或翻译冲突时保守保留原文；无显式 `value` 的选项保留原文以保护真实值。
- 源码生成不截断 JS，但有本地大小限制，大插件还可能超过模型上下文或超时；可改用词条模式。
- 主题翻译要求启用 Style Settings 并选择自定义主题；默认主题、CSS 片段和其他插件提供的配置不在此主题路径内。Style Settings 自身可作为普通插件翻译。

## 验证范围

此前在隔离库中对 **Minimal Theme Settings 9.0.0** 完成过一次真实 CLI/API 测试：所检查的 33 项名称和 28 项说明完成中文显示替换，手动保护、恢复原文和离线重载通过，目标源码与真实控件值保持不变。

该调用使用 CLI 的自定义服务配置，不是直连 Anthropic 官方地址，不代表所有插件或供应商的覆盖率。本次发布前检查不重新调用真实模型；当前自动化、历史样本及未测试范围分别记录在[验证说明](docs/validation.md)。

## 开发

使用 **Node.js 24** 与 npm，在项目根目录运行（CMD）：

```cmd
npm ci --ignore-scripts
npm run verify
npm run audit:release
npm ls --all
```

`verify` 检查源码发布清单／文档链接、TypeScript、lint、测试、构建和安装包。`dist/` 是生成目录，每次构建会清空并重建；不要在其中保存私人文件。审计访问 npm 服务，但这些命令不调用翻译模型。

源码仓库不要包含 `node_modules/`、`dist/`、测试输出、私人配置、密钥、词典或进度。GitHub Actions 仅验证和上传 CI 构建产物，**不会自动创建公开 Release**。

[开发与目录结构](docs/development.md) · [发布步骤](docs/releasing.md) · [发布清单](RELEASE-CHECKLIST.md) · [更新记录](CHANGELOG.md)

## 来源与许可证

本项目基于 **Chinese UI Translator** 改造，保留原作者 **Tangerine.Cat** 的 [MIT 许可证与版权声明](LICENSE)，并追加 [water-joe](https://github.com/water-joe) 的修改部分署名；不是完全独立重写。已核对的公开上游为 [Tangerine-Cat888/chinese-ui-translator](https://github.com/Tangerine-Cat888/chinese-ui-translator)；准确取得代码的版本与逐文件来源仍需在首次独立发布前确认。GitHub 分发和 Obsidian 社区目录准入是不同事项，后者还需单独核实 fork 政策与授权要求，见[来源核对](docs/validation.md#原项目与多语言改动核对)。

运行时组件包括 Acorn（MIT）、@noble/hashes（MIT）和 smol-toml（BSD-3-Clause），完整许可嵌入发行 `main.js`，详见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。本源码不附带用户配置、密钥、笔记或私人词典。
