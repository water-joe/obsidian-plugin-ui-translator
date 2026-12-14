# UI Translator

[简体中文](../README.md) | **English**

Translate Obsidian plugin interfaces and current-theme Style Settings labels, then reuse saved dictionaries offline. **This plugin does not translate note bodies or rewrite plugin or theme source files.**

> **Releases and installation:** the current version is `0.5.4`, with plugin ID `multilingual-ui-translator`. [Source on GitHub](https://github.com/water-joe/obsidian-plugin-ui-translator) · [Release downloads](https://github.com/water-joe/obsidian-plugin-ui-translator/releases). [Community listing](https://community.obsidian.md/plugins/multilingual-ui-translator) is public; client search and installation have not been verified. Manual installation remains available below. A GitHub release does not establish community review approval.

**Upgrade to 0.5.4** Back up dictionaries and data.json before migration. Original files are retained.

## Features

- **Multilingual dictionaries:** 44 target-language options, including regional variants. Follow Obsidian's language or choose a target manually; dictionaries and resumable progress are isolated by target. The plugin's own UI supports Simplified Chinese and English, falling back to English for other app languages.
- **Generate from source:** a desktop CLI reviews local extraction results, existing dictionaries and complete plugin JS to fill gaps and correct automatic translations.
- **Batched labels:** translate extracted/observed interface text through an API or local CLI, with saved progress, cancellation and resumption. Complete JS is not sent.
- **Supplement the current interface:** capture an interface through its context menu or a command. Confirm candidates and Prompt before the request, then review results before saving. Desktop CLI only.
- **Offline editing and restoration:** search by source, translation or role. Automatic generation cannot overwrite manual corrections. Restore original text or re-enable translations without deleting dictionaries or automatically calling a model.
- **Current-theme translation:** translate Style Settings titles, descriptions and option labels from a custom theme's `theme.css`, preserving CSS and actual control values.

## Installation

Requires **Obsidian 1.11.5 or newer**. Installation is currently manual and does not depend on community-directory inclusion.

1. Use a trusted release package, or build locally using the [development](#development) instructions below. The build places installation files in `dist/multilingual-ui-translator/` and creates `dist/multilingual-ui-translator-0.5.4.zip`.
2. Copy the three files into your vault configuration directory (normally `.obsidian`), preserving the following structure. When using the ZIP, extract its `multilingual-ui-translator/` folder into `plugins/`; do not nest another folder with the same name.

   ```text
   <vault-config>/plugins/multilingual-ui-translator/
     main.js
     manifest.json
     styles.css
   ```

3. Enable **UI Translator** in Obsidian's community plugin settings. Reload Obsidian if necessary.

**Upgrades:** replace only the three program files; keep your own `data.json`, dictionaries and progress files. Before migrating from `chinese-ui-translator` or `bilingual-assistant`, back up and disable the old plugin; concurrent activation is blocked. Existing new settings take priority; otherwise settings are read from those two legacy IDs in that order. Desktop dictionaries retain their external location. Missing mobile dictionary/progress files are copied on demand, leaving old files intact. See the [upgrade guide](usage.md#7-升级移动端与常见问题) (Chinese).

## Quick start

1. Open this plugin's settings and choose a target language and translation service.
2. **Desktop CLI:** install and configure Claude Code, Codex, OpenCode or Ollama in your own terminal, then detect or select it in the plugin. Supply an absolute executable path, not a shell command. The default model and provider follow the CLI's configuration; Ollama requires an installed model. Detection does not verify login or available credit.
3. **API services:** DeepSeek, OpenAI, OpenRouter, custom compatible APIs, DeepL and DeepLX are supported. Select or create a credential through Obsidian's native secret storage and configure the endpoint/model where applicable. DeepL/DeepLX do not need a model and only support targets listed in this plugin's provider mappings.
4. Save the service configuration. **Save only** does not send a test translation. **Save and test** sends a real request and may incur charges; fetching a model list also accesses the service.
5. Visit the target plugin's settings to observe runtime labels, then return here to generate from source or translate labels. Source generation first opens a confirmation dialog with an editable Prompt, local results and system prompt. It does not provide a full-CLI-request viewer; inspect the selected source yourself before approval.
6. Reuse saved dictionaries offline. Use **Edit translations**, **Restore original** or **Enable translation** to manage display. Source generation saves after validating the entire result; only label mode supports batched resumption.

See the [detailed usage guide](usage.md) (Chinese).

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

API credentials are managed through **Obsidian SecretStorage**, with credential names stored in settings. Unlinking does not delete shared secrets. See [privacy and storage](privacy.md) (Chinese) for legacy migration cautions.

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

That call used the CLI's custom service configuration, not a direct official Anthropic endpoint. It does not establish coverage for every plugin or provider. This pre-publication check does not repeat real model calls. Current automation, historical samples and untested areas are separated in the [validation report](validation.md) (Chinese).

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

[Development and layout](development.md) · [Release procedure](releasing.md) · [Release checklist](../RELEASE-CHECKLIST.md) · [Changelog](../CHANGELOG.md) (Chinese)

## Attribution and licenses

This project derives from **Chinese UI Translator**, retaining **Tangerine.Cat**'s [MIT license and copyright notice](../LICENSE), with additional attribution for modifications by [water-joe](https://github.com/water-joe). It is not a complete independent rewrite. The reviewed public upstream is [Tangerine-Cat888/chinese-ui-translator](https://github.com/Tangerine-Cat888/chinese-ui-translator); the exact acquired revision and per-file provenance still need confirmation before the first independent release. GitHub distribution and Obsidian community-directory admission are separate matters; the latter also requires checking fork policy and permission requirements. See the [provenance review](validation.md#原项目与多语言改动核对) (Chinese).

Runtime components include Acorn (MIT), @noble/hashes (MIT) and smol-toml (BSD-3-Clause). Full notices are embedded in the release `main.js`; see [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md). This source does not include user settings, credentials, notes or private dictionaries.
