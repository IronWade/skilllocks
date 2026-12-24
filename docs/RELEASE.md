# skilllocks 发布清单（v0.4.0）

本文件记录 `skilllocks` v0.4.0 发布到 GitHub 与 npm 的可复跑流程。

> 发布状态（2026-12-24）：**v0.4.0 已发布**。已发布版本：v0.1.0、v0.2.0、v0.3.0、v0.4.0。
>
> 发布结果（2026-12-24）：
> - GitHub Release：<https://github.com/IronWade/skilllocks/releases/tag/v0.4.0>（tag `v0.4.0` → commit `7797253`）；CI 在 Node 20/22/24 上通过（run `51537517202`）。
> - npm `latest` = `0.4.0`（stage id `77853c42-e916-4908-a229-ad45f097e544`，网页 2FA 批准成功）：`integrity` = `sha512-UzVKoivei4G6CvaNiWxrKOUxOFR64DWaVj/QfcjKESiwFM2PJyMmwaiioAeGsIAG4gw3AAcruxGs6eZwNC7Z9w==`，`shasum` = `877bf41b9e6482b4c3aa310aec1249a709dc0c38`，32 files。
> - 隔离安装冒烟（来自官方 registry 的 `skilllocks@0.4.0`，使用隔离 prefix 与全新缓存）：`skilllocks --version` = `0.4.0`；`init` / `add examples/demo-skill` 成功；复制示例策略与 `team-rules.mjs` 后 `policy` 显示 team policy、1 个插件（TEAM-PROD-DEPLOY / TEAM-TODO / TEAM-LONG-LINE）与 11 个生效规则；`test --strict --sarif reports/test.sarif` 通过 1/1；`audit --sarif reports/audit.sarif` 0 findings；`upgrade --check --sarif reports/upgrade.sarif` 为 UP-TO-DATE；三份 SARIF 均为 `version: 2.1.0`、`properties.ok: true`、`resultCount: 0`；`policy --json` 包含生效策略、插件与规则描述。临时安装/冒烟目录均在 `.audit-lab/`，未提交。
>
> 历史版本存档（2026-12-24）：
> - v0.3.0：GitHub Release <https://github.com/IronWade/skilllocks/releases/tag/v0.3.0>（tag → commit `c707fb3`）；npm `latest` = `0.3.0`（stage id `2ac5b496-c4b2-4512-84ce-f48d46c008b8`），`integrity` = `sha512-076jAtCmztJ2DAQL1Yx9brWzuQzF9P+fSWlLVem+51vIhzPsY+EY4goN+Naa0SleGDc0Dfh7KjqwpCYyr/QaIg==`，`shasum` = `e8641333e00b73a5971cada689b29175d1498924`；隔离安装后 `test --strict`、签名/信任/`--require-signature` 冒烟全部通过。
> - v0.2.0：GitHub Release <https://github.com/IronWade/skilllocks/releases/tag/v0.2.0>；npm `latest` = `0.2.0`，`integrity` = `sha512-GSPMHNrQKzUNQn0bc7P6mMOvMnuv7o5+9PvFQtzRfxFb8TxFWjlQ58Y4+daB0w==`，`shasum` = `b4c91e145d318bcbdb7a42586f9a5fbc885c57fc`。
> - v0.1.0：GitHub Release <https://github.com/IronWade/skilllocks/releases/tag/v0.1.0>；npm `0.1.0`，`integrity` = `sha512-bLqJP4FfBceY4q6fu5pBKQ+hHpEHBHfqbyO+Scwg940dAV8gCAB7P4Q6Jr1kD4JwcPV7eLsQwTc/D0Ers63WbA==`。
>
> 命名说明：项目最初叫 `skillpack`，发布前检查发现 npm 上已有同名包（`skillpack@0.1.3`），因此发布名改为 `skilllocks`。CLI 命令、包名、仓库名统一为 `skilllocks`。
>
> npm 发布流程备忘：npm 对新包/重要版本使用 **staged publishing**。`latest` 只在 stage 批准后指向正式版本；npm 11.12 自带的 CLI 没有 `stage` 子命令，可用 `npx --yes npm@11.21.3 stage ...`。`stage approve` 在非交互终端可能返回 `EOTP`，此时打开 <https://www.npmjs.com/settings/n872037965/staged-packages> 在网页批准（需要 2FA）。批准前可用 `stage view` 或下载 stage tarball 检查内容。

## 0. 发布前状态检查

```bash
git status --short
git log --oneline --decorate -1
gh auth status 2>&1 || true
npm whoami --registry https://registry.npmjs.org 2>&1 || true
git remote -v
```

本仓库的开发环境把临时凭据放在 `.audit-lab/`（已 gitignore）；不要提交或打印 token。GitHub CLI 使用 `.audit-lab/tools/bin/gh.exe` 与 `GH_CONFIG_DIR=.audit-lab/gh-config`；Git 推送需要 `SKILLLOCKS_GIT_USER` / `SKILLLOCKS_GIT_TOKEN`、`GIT_ASKPASS=.audit-lab/git-askpass.cmd`、`GIT_TERMINAL_PROMPT=0`，并在 schannel 不可用时用 `git -c credential.helper= -c http.sslBackend=openssl`。npm 官方操作使用 `NPM_CONFIG_USERCONFIG=.audit-lab/npmrc` 与隔离缓存；默认 registry 是镜像，发布与验证必须显式指定 `https://registry.npmjs.org`。

## 1. 发布前检查

```bash
node --version          # >= 20
npm test                # 20 个用例；仅当沙箱无法启动本地 git clone 传输时 1 个自动跳过
npm run lint
node bin/skilllocks.js --help
node bin/skilllocks.js --version   # 0.4.0
npm pack --dry-run --cache .audit-lab/npm-cache
```

确认 npm 上的最新版本：

```bash
npm view skilllocks version dist-tags --registry https://registry.npmjs.org
```

发布前确认 `package.json` 的 `version` 为 `0.4.0`，`files` 包含 `examples` 与 `docs`，并已更新 `CHANGELOG.md`、`docs/RELEASE-NOTES-v0.4.0.md`、`docs/RELEASE.md`、`docs/PRD.md`、`docs/LAUNCH.md`、`README.md` 与 `action.yml`。包内容应包含新增的 `src/lib/policy.js`、`src/lib/sarif.js`、`examples/policy/team-rules.mjs`、`examples/policy/skilllocks.policy.json` 与 `docs/RELEASE-NOTES-v0.4.0.md`。

## 2. 提交代码与 tag

```bash
git add -A
git commit -m "chore: release v0.4.0 (team policy, audit plugins, SARIF)"
git tag -a v0.4.0 -m "skilllocks v0.4.0"
git push origin main
git push origin v0.4.0
```

使用本仓库环境推送时加上第 0 节的 `GIT_ASKPASS` 与 `http.sslBackend=openssl` 参数；不要用 `$ErrorActionPreference=Stop` 包裹 git，因为 git 的进度输出走 stderr。推送后确认仓库 Actions `CI` 在 Node 20/22/24 上通过（workflow 会运行 lint、tests，并安装 `@anthropic-ai/mcpb` 验证 MCPB 打包/校验）。

## 3. 发布到 npm

```bash
# 先在本地与 registry 确认版本未被占用
npm view skilllocks versions --json --registry https://registry.npmjs.org

# 显式 staged publishing（先检查再批准）
npx --yes npm@11.21.3 stage publish --access public --registry https://registry.npmjs.org
npx --yes npm@11.21.3 stage list skilllocks --json
```

检查 stage：

```bash
npx --yes npm@11.21.3 stage view <stage-id> --registry https://registry.npmjs.org
```

随后在 npm 的 staged packages 页面批准（需要 2FA）：

`https://www.npmjs.com/settings/n872037965/staged-packages`

或使用 `npm stage approve <stage-id>` 并提供 `--otp`。如果 `stage list` 为空而 `latest` 已是 `0.4.0`，说明版本已经直接发布。若提示新 stage 已存在（`E409`），先用 `stage list` 查看并处理旧 stage；不要重复推送同一个版本。

发布后验证：

```bash
npm view skilllocks version dist.integrity dist.shasum dist-tags --registry https://registry.npmjs.org
```

在全新的隔离目录与隔离缓存中做冒烟（Windows 下用 `.audit-lab/registry-smoke-v040` 等临时目录；安装使用全新 npm cache 与 `--prefer-online`，避免旧缓存导致 `ETARGET`；使用隔离 prefix 与 `SKILLLOCKS_KEY_HOME`，不要把私钥写进仓库）：

```bash
npm install -g skilllocks@0.4.0 --prefix <prefix> --registry https://registry.npmjs.org --cache <fresh-cache> --prefer-online
<prefix>/skilllocks --version        # 0.4.0
skilllocks init
skilllocks add <repo>/examples/demo-skill
cp <repo>/examples/policy/skilllocks.policy.json .
cp <repo>/examples/policy/team-rules.mjs .
skilllocks policy                    # 应显示 team policy 与 plugin rules
skilllocks audit --sarif reports/audit.sarif
skilllocks test --strict --sarif reports/test.sarif
skilllocks upgrade --check --sarif reports/upgrade.sarif
skilllocks policy --json
```

检查 `reports/*.sarif` 可被 JSON 解析，`version` 为 `2.1.0`，`runs[0].properties.ok` 与 `resultCount` 正确；`policy --json` 包含生效策略、插件规则与 `failOn` 等字段。可再验证一个策略失败场景（例如把临时 `skilllocks.policy.json` 的 `failOn` 设为 `high` 并加入自定义 high 插件）退出码为非零、SARIF `ok:false`。

## 4. 创建 GitHub Release

```bash
gh release create v0.4.0 --title "skilllocks v0.4.0" --notes-file docs/RELEASE-NOTES-v0.4.0.md --verify-tag
```

或在仓库 Releases 页面新建 tag `v0.4.0`，正文粘贴 `docs/RELEASE-NOTES-v0.4.0.md`。创建后确认 tag 指向的 commit 与 `main` 一致。

## 5. 发布后回填文档

- 把本文件顶部的状态改为 v0.4.0 已发布，并写入 GitHub Release 链接、commit、CI run、npm stage id、`latest`、`integrity`、`shasum`、冒烟结果，提交并推送该文档更新。
- 确认 README 状态行与安装说明反映实际发布的版本（npm 页面上的 README 是发布时 tarball 内的快照；本仓库 README 的后续修正不会自动回写 npm 页面，必要时发布 patch 版本）。
- 查看仓库主页、npm 页面与 Release；把链接发给种子用户与讨论区（文案见 `docs/LAUNCH.md`）。
- 在 Issues / Discussions 收集反馈：
  1. 用真实 skill 跑 `skilllocks audit --json` 与 `skilllocks upgrade --check`，贴脱敏后的误报/漏报上下文；
  2. v0.4 团队策略：你会禁用/改级哪些规则，需要哪些内置规则覆盖不到的检查，插件 API 是否好用；
  3. SARIF / GitHub code scanning / Action 集成是否好用，缺哪些字段或输入；
  4. 下一步最需要的能力：远程策略与策略签名、规则包依赖、按 skill 覆盖、策略可视化 diff 等。

## 6. 回滚

- npm：72 小时内可按 npm 当前政策 `npm unpublish skilllocks@0.4.0`；更稳妥的是 `npm deprecate skilllocks@0.4.0 "use 0.3.0"` 并发布修复 patch 版本（语义化版本不重复使用同一版本号）。
- GitHub：在 Releases 页面把 `v0.4.0` 标记为 prerelease 或删除 tag；代码回滚用 `git revert <commit>` 后推新 commit，不要 force-push 已发布提交。若尚未创建 Release，可删除刚推送的 tag 与 Release 后重新打 tag（仅在发布未扩散时）。
- 用户项目内：`skilllocks rollback <name>` 回到上一快照；历史在 `.skilllocks/history/`，不要手工删除正在使用的历史目录。策略/插件文件属于用户仓库，回滚 skill 不会自动回滚它们。
- 签名相关：v0.4 不改签名格式；从 `skilllocks.trust.json` 移除有问题公钥（`skilllocks trust remove <keyId|prefix>`）会让旧签名立即不再受信，但不会追溯阻止已经应用的内容；私钥泄露时应移除公钥、生成新密钥并重新签名/发布。
