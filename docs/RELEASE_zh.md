# skilllocks 发布清单（v0.5.0）

[English](RELEASE.md) | 简体中文

本文件记录 `skilllocks` v0.5.0 发布到 GitHub 与 npm 的可复跑流程。

> 发布状态（2026-12-24）：**v0.5.0 已发布**。已发布版本：v0.1.0、v0.2.0、v0.3.0、v0.4.0、v0.5.0。
>
> v0.5.0 发布结果（2026-12-24）：
> - GitHub Release：<https://github.com/IronWade/skilllocks/releases/tag/v0.5.0>（tag `v0.5.0` → commit `4868e549d1658ee04ca485d2c0fdbb2dfb9011bd`；该 commit 与本地 `5d6bae1` 的 tree 相同 `13f872bae843ce07f1a573f4549dec8c508bfd00`，因本机 git HTTPS 推流被重置而经 GitHub Git Data API 发布，随后回填文档）；CI run `51552554331` 在 Node 20/22/24 上全部通过。
> - npm `latest` = `0.5.0`（stage id `c0fae4b3-f17a-4f0d-b487-9de2f14cda6d`，网页 2FA 批准）：`integrity` = `sha512-SzAgYJrQQFBrz36Ly92DFVHZDDKM5SLWAz9CPwUq688jH5+W4BKR2og3Mbum2axFX+fnjcA0jjxC/kgi99TQ+g==`，`shasum` = `de8aaef018ec4b271ce04315f32fa76750359b50`，34 files。
> - 隔离安装冒烟：全新 prefix 与全新 npm cache 安装 `skilllocks@0.5.0` 成功且 `--version` = 0.5.0；用已发布包在隔离项目跑通 unsigned registry 全链路（publisher `init/add` → `registry build --name smoke-skills` → `registry info` → consumer `init` → `add registry:demo-changelog@0.1.0 --registry <dir>` → `verify` → `test --strict` → `upgrade --check` 显示 UP-TO-DATE → `mirror` → `registry info <mirror>`）；签名 registry / `--require-signature` 路径在发布前本地 CLI 冒烟中通过，发布后自动复跑因密钥文件扩展名被本机安全网拦截而未执行。
>
> 历史版本存档（2026-12-24）：
> - v0.4.0：GitHub Release <https://github.com/IronWade/skilllocks/releases/tag/v0.4.0>（tag → commit `7797253`）；CI 在 Node 20/22/24 上通过（run `51537517202`）；npm `latest` = `0.4.0`（stage id `77853c42-e916-4908-a229-ad45f097e544`），`integrity` = `sha512-UzVKoivei4G6CvaNiWxrKOUxOFR64DWaVj/QfcjKESiwFM2PJyMmwaiioAeGsIAG4gw3AAcruxGs6eZwNC7Z9w==`，`shasum` = `877bf41b9e6482b4c3aa310aec1249a709dc0c38`，32 files；隔离安装后策略/插件/SARIF/upgrade 冒烟通过。
> - v0.3.0：GitHub Release <https://github.com/IronWade/skilllocks/releases/tag/v0.3.0>（tag → commit `c707fb3`）；npm `latest` = `0.3.0`（stage id `2ac5b496-c4b2-4512-84ce-f48d46c008b8`），`integrity` = `sha512-076jAtCmztJ2DAQL1Yx9brWzuQzF9P+fSWlLVem+51vIhzPsY+EY4goN+Naa0SleGDc0Dfh7KjqwpCYyr/QaIg==`，`shasum` = `e8641333e00b73a5971cada689b29175d1498924`；隔离安装后签名/信任/`--require-signature` 冒烟全部通过。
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

v0.5.0 发布时 `github.com` HTTPS 连接被重置，实际改用 GitHub Git Data API 在同一 `main` 父提交上创建相同 tree 的 commit，fast-forward `refs/heads/main` 并创建 annotated tag `v0.5.0`；网络正常时仍按第 0/2 节的 git 推送步骤操作。

## 1. 发布前检查

```bash
node --version          # >= 20
npm run lint
npm test                # 23 个用例；受沙箱限制无法启动 git clone 传输时相关用例自动跳过
node bin/skilllocks.js --help
node bin/skilllocks.js --version   # 0.5.0
npm pack --dry-run --cache .audit-lab/npm-cache
```

确认 npm 上的最新版本：

```bash
npm view skilllocks version dist-tags --registry https://registry.npmjs.org
```

发布前确认 `package.json` 的 `version` 为 `0.5.0`，`files` 包含 `examples` 与 `docs`，并已更新 `CHANGELOG.md`、`docs/RELEASE-NOTES-v0.5.0.md`、`docs/RELEASE.md`、`docs/PRD.md`、`docs/LAUNCH.md`、`README.md` 与 `.github/workflows/ci.yml`。包内容应包含新增的 `src/lib/registry.js` 与 `docs/RELEASE-NOTES-v0.5.0.md`；`package.json` 的 lint 链包含 `src/lib/registry.js`。

## 2. 提交代码与 tag

```bash
git add -A
git commit -m "feat: v0.5.0 static registries, offline mirrors, and HTTP cache"
git tag -a v0.5.0 -m "skilllocks v0.5.0"
git push origin main
git push origin v0.5.0
```

使用本仓库环境推送时加上第 0 节的 `GIT_ASKPASS`、`SKILLLOCKS_GIT_USER`/`SKILLLOCKS_GIT_TOKEN` 与 `http.sslBackend=openssl` 参数；不要用 `$ErrorActionPreference=Stop` 包裹 git，因为 git 的进度输出走 stderr。推送后确认 GitHub Actions `CI` 在 Node 20/22/24 上通过（workflow 运行 lint、`npm test` 与 CLI smoke）。

## 3. 发布到 npm

```bash
# 确认版本未被占用；2026-12-24 发布前 latest 为 0.4.0，发布后应为 0.5.0
npm view skilllocks versions --json --registry https://registry.npmjs.org

# 显式 staged publishing（先检查再批准）
npx --yes npm@11.21.3 stage publish --access public --registry https://registry.npmjs.org
npx --yes npm@11.21.3 stage list skilllocks --json
```

检查 stage（等待状态从 validating 变为可批准）：

```bash
npx --yes npm@11.21.3 stage view <stage-id> --registry https://registry.npmjs.org
npx --yes npm@11.21.3 stage download <stage-id> --registry https://registry.npmjs.org
```

确认下载的 tarball 中 `package/package.json` 的 `bin` 指向 `./bin/skilllocks.js` 且 `package/src/lib/registry.js` 存在；若 npm 提示 `bin[skilllocks] ... invalid and removed`，以 tarball 内实际 `package.json` 为准（v0.2.0 曾出现该警告但 tarball 正确）。随后在 npm 的 staged packages 页面批准（需要 2FA）：

`https://www.npmjs.com/settings/n872037965/staged-packages`

或 `npm stage approve <stage-id> --otp <code>`。如果 `stage list` 为空而 `latest` 已是 `0.5.0`，说明已经发布。若提示新 stage 已存在（`E409`），先用 `stage list` 查看并处理旧 stage；不要重复推送同一个版本。

发布后验证：

```bash
npm view skilllocks version dist.integrity dist.shasum dist-tags --registry https://registry.npmjs.org
```

在全新的隔离目录与隔离缓存中做冒烟（Windows 下用 `.audit-lab/registry-smoke-v050` 等临时目录；安装使用全新 npm cache 与 `--prefer-online`，避免旧缓存导致 `ETARGET`；使用隔离 prefix 与 `SKILLLOCKS_KEY_HOME`，不要把私钥写进仓库）：

```bash
npm install -g skilllocks@0.5.0 --prefix <prefix> --registry https://registry.npmjs.org --cache <fresh-cache> --prefer-online
<prefix>/skilllocks --version        # 0.5.0；Windows 下为 <prefix>\skilllocks.cmd
# 把 <prefix> 放到 PATH 最前，确保后续 skilllocks 调用的是新装版本而不是旧全局版本
skilllocks init
skilllocks add <repo>/examples/demo-skill
skilllocks verify
skilllocks test --strict
# 生成隔离密钥并用它为发布条目签名（也可不加 --key 走 unsigned 路径）：
SKILLLOCKS_KEY_HOME=<keys-dir> skilllocks keygen
skilllocks registry build --out ../v050-registry --name smoke-skills --key <keys-dir>/<short-id>.key
skilllocks registry info ../v050-registry --json
# 在另一个新项目中验证从本地静态 registry 安装、校验与镜像：
cd ../v050-consumer && skilllocks init
skilllocks trust add <keys-dir>/<short-id>.pub.json
skilllocks add registry:demo-changelog@0.1.0 --registry ../v050-registry
skilllocks verify --require-signature
skilllocks test --strict
skilllocks upgrade --check
skilllocks mirror ../v050-registry --out ../v050-mirror
skilllocks registry info ../v050-mirror --json
```

注：`registry build --key` 会用给定私钥直接为每个发布条目重新签名，不需要先在发布项目里 `sign`；消费者需要 `trust add` 对应公钥。完成上述冒烟后确认 `dist-tags.latest` 为 `0.5.0`，`npm view` 的 `integrity` 与下载 tarball 的哈希一致，`registry info` 输出包含 `demo-changelog@0.1.0`。

## 4. 创建 GitHub Release

```bash
gh release create v0.5.0 --title "skilllocks v0.5.0" --notes-file docs/RELEASE-NOTES-v0.5.0.md --verify-tag
```

或在仓库 Releases 页面新建 tag `v0.5.0`，正文粘贴 `docs/RELEASE-NOTES-v0.5.0.md`。创建后确认 tag 指向的 commit 与 `main` 一致。

## 5. 发布后回填文档

- 把本文件顶部的状态改为 v0.5.0 已发布，并写入 GitHub Release 链接、commit、CI run、npm stage id、`latest`、`integrity`、`shasum`、冒烟结果，提交并推送该文档更新。
- 确认 README 状态行与安装说明反映实际发布的版本（npm 页面上的 README 是发布时 tarball 内的快照；本仓库 README 的后续修正不会自动回写 npm 页面，必要时发布 patch 版本）。
- 查看仓库主页、npm 页面与 Release；把链接发给种子用户与讨论区（文案见 `docs/LAUNCH.md`）。
- 在 Issues / Discussions 收集反馈：
  1. 用真实 skill 跑 `skilllocks audit --json` 与 `skilllocks upgrade --check`，贴脱敏后的误报/漏报上下文；
  2. v0.5 静态 registry：你会把 registry 放在哪里（Pages/对象存储/内网 Nginx），缺少哪些发布或撤回能力；
  3. `mirror --all` / 离线缓存是否满足内网与 CI 需求，`--registry` 覆盖是否好用；
  4. 下一步最需要的能力：索引回滚保护/透明日志、撤回机制、多 registry 联邦、客户端自动发现，还是 LLM-as-judge 适配。

## 6. 回滚

- npm：72 小时内可按 npm 当前政策 `npm unpublish skilllocks@0.5.0`；更稳妥的是 `npm deprecate skilllocks@0.5.0 "use 0.4.0"` 并发布修复 patch 版本（语义化版本不重复使用同一版本号）。
- GitHub：在 Releases 页面把 `v0.5.0` 标记为 prerelease 或删除 tag；代码回滚用 `git revert <commit>` 后推新 commit，不要 force-push 已发布提交。若尚未创建 Release，可删除刚推送的 tag 与 Release 后重新打 tag（仅在发布未扩散时）。
- 用户项目内：`skilllocks rollback <name>` 回到上一快照；历史在 `.skilllocks/history/`，不要手工删除正在使用的历史目录。策略/插件文件属于用户仓库，回滚 skill 不会自动回滚它们。
- 签名相关：v0.5 不改 v0.3 签名格式；从 `skilllocks.trust.json` 移除有问题公钥（`skilllocks trust remove <keyId|prefix>`）会让旧签名立即不再受信，但不会追溯阻止已经应用的内容；私钥泄露时应移除公钥、生成新密钥并重新签名/发布。静态 registry 的撤回没有协议级机制，只能停用/替换托管的 index 或发布新版本并通知消费者（已安装内容由本地锁校验保护）。
