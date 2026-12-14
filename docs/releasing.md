# 独立发布步骤

本项目的公开仓库为 https://github.com/water-joe/obsidian-plugin-ui-translator，首次 GitHub 发行沿用版本 `0.5.1`。维护者于 2026-12-09 授权创建仓库、推送源码和发布附件，并继续申请社区目录。GitHub 发布不代表社区目录已收录；原项目发布链接、官方目录状态和历史 CI 结论不作为新项目的发布证明。

Obsidian 当前流程是在 https://community.obsidian.md 登录 Obsidian 账号、关联 GitHub，在 Plugins → New plugin 中提交仓库；不是直接给旧目录 JSON 发 PR。官方 [fork 政策](https://docs.obsidian.md/community-directory/developer-policies)要求原作者公开可核实的书面许可，或满足长期无法联系的条件。本项目仍继承原代码，不因比例较小就声明已获许可；来源与未完成的授权核实应如实披露。

## 1. 先确认发布身份与来源

以下信息尚未由独立维护者确认，属于首次发布阻塞项：

- [x] 当前显示名为 `UI Translator`（插件界面翻译），ID `multilingual-ui-translator` 和项目目录 `obsidian-multilingual-ui-translator` 不变。维护者删除原公开仓库后，授权在同一地址重建，并以当前修正版 `0.5.1` 作为新仓库的起始发行；不带入旧仓库标签。
- [ ] 正式提交前核实名称／ID 未与社区目录冲突；本地命名完成不代表已获收录。ID 仅小写字母和连字符、不含 `obsidian`。
- [x] 维护者署名：water-joe，公开主页 https://github.com/water-joe；manifest 和 package 作者已同步，LICENSE 追加修改部分署名。
- [x] 公开仓库：https://github.com/water-joe/obsidian-plugin-ui-translator；反馈使用该仓库 Issues。
- [ ] 实际上游仓库／取得代码的版本或 commit，以及适用许可证。
- [x] 本次初始 GitHub 版本沿用 `0.5.1`（2026-12-09）；不将上游旧标签和发行当作本仓库历史。

当前发行版本为 `0.5.5`（2026-12-14），manifest、package、lockfile 根元数据和兼容表保持同步。社区目录维护者已告知条目更新完成，并要求发布高于目录原有 `0.5.2` 的 `0.5.3`；保留现有 ID，不再删除或重建仓库。客户端安装及更新需独立验证，不据此声明已通过。上述首次发行记录保留为历史；作者为 water-joe，作者主页已设置；npm 名称和插件 ID 保持原值，保留现有安装的更新路径。更改名称或作者并不解除原代码版权义务；MIT 通常允许修改和重新分发，但应保留原版权与许可。若实际继承的其他文件适用不同许可证，应先补齐其条款和署名，不能凭改动比例自行改为 MIT。

源码 ID 判断、旧插件并行启用防护、配置迁移、移动词典／进度复制、测试与中英文安装说明随新 ID 同步。升级前备份并停用旧插件；保留旧文件。桌面沿用历史库外词典目录，移动端只把缺失文件复制至新 ID，不覆盖已存在的新文件。公开前仍须完成真实宿主与平台验收；不是仅替换 ZIP 文件名。

上述描述对应已发布 `0.5.3`。0.5.4 将词典迁移至本插件 `data.json`，任务／进度仍沿用当前设备目录；发布前须额外验收旧数据校验复制、同步到另一设备、冲突拒绝、导入导出与分类删除，并明确保留旧备份。不能覆盖已发布 `0.5.3` 附件。

## 2. 版本与验证

身份确定后，使用：

```cmd
node scripts/version.mjs 1.0.0
npm run verify
npm run audit:release
npm ls --all
```

`1.0.0` 仅为示例，需先选定实际版本。`version.mjs` 同步 package、lockfile、manifest 和 versions 兼容表。独立项目的兼容表是否保留上游历史版本，应在身份确定后决策。

建议在正式发布前运行 `npm run reproduce`。它会联网安装依赖并审计，在 `work/` 创建两个隔离副本后比较三个安装文件与 ZIP 的 SHA-256，不会发布或调用翻译模型。Windows、Linux CI 和实际宿主的结果应分别记录。

## 3. 安装包

`npm run build` 清理生成目录，`npm run package` 生成：

```text
dist/<id>/main.js
dist/<id>/manifest.json
dist/<id>/styles.css
dist/<id>-<version>.zip
dist/<id>-<version>.zip.sha256
dist/SHA256SUMS
```

ZIP 只包含 `<id>/` 下的三个安装文件。项目与 Acorn、@noble/hashes、smol-toml 的完整许可证已嵌入 main.js。`dist/build-meta.json` 和 `dist/release-check.json` 用于本地／CI 验收，不是额外运行时依赖。

`SHA256SUMS` 记录根目录相对路径，可在 Git Bash／Linux 中运行 `sha256sum -c dist/SHA256SUMS` 检查。哈希由本次产物生成，取代旧版写死的 `release.sha256`。它证明文件一致性，不等于独立来源证明或签名。

## 4. 源码公开与仓库

- 源码按 `check:source` 清单整理，提交前另查暂存区；不要上传个人配置、词典、进度、日志、外部备份或本地工具设置。
- 独立公开之前核实上游来源与维护者署名，补充新仓库的实际安装／反馈链接。
- 当前 GitHub Actions 在 push、pull request 或手动触发时验证和上传 CI artifact，不自动创建 Release；只有读取仓库内容的权限，不申请发布写权限。
- 初始化 Git、建立远端、提交、推送、创建 tag、上传附件及公开 Release，均应由维护者明确决定，不因运行构建脚本自动发生。

## 5. 最终公开

在独立验收库中安装三个文件，确认实际加载的 ID／版本、默认无凭证、无自动模型请求，测试生成、补翻、手动保护、恢复、离线重载、取消与失败行为。

取得发布授权后再创建 tag／草稿 Release，上传三个文件和可选 ZIP／校验文件，下载回读校验，最后公开。不要覆盖上游或自己已经公开的旧标签与附件。

Obsidian 社区目录提交、官方审核、GitHub 发布和客户端可搜到是独立状态；任何一个待审核都不能写成已经通过。未完成的跨平台或真机测试应明确列出。

[发布检查清单](../RELEASE-CHECKLIST.md) · [验证范围](validation.md) · [返回 README](../README.md)
