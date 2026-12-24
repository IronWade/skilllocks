# skilllocks 发布清单（v0.3.0）

本文件记录 `skilllocks` v0.3.0 发布到 GitHub 与 npm 的可复跑流程。

> 发布状态（2026-12-24）：**v0.3.0 已发布**。已发布版本：v0.1.0、v0.2.0、v0.3.0。
>
> 发布结果（2026-12-24）：
> - GitHub Release：<https://github.com/IronWade/skilllocks/releases/tag/v0.3.0>（tag `v0.3.0` → commit `c707fb3`）；CI 在 Node 20/22/24 上通过（run `51534483709`）。
> - npm `latest` = `0.3.0`（stage id `2ac5b496-c4b2-4512-84ce-f48d46c008b8`，网页 2FA 批准成功）：`integrity` = `sha512-076jAtCmztJ2DAQL1Yx9brWzuQzF9P+fSWlLVem+51vIhzPsY+EY4goN+Naa0SleGDc0Dfh7KjqwpCYyr/QaIg==`，`shasum` = `e8641333e00b73a5971cada689b29175d1498924`，27 files。
> - 隔离安装冒烟（来自官方 registry 的 `skilllocks@0.3.0`，使用隔离 prefix 与全新缓存）：`skilllocks --version` = `0.3.0`；`init` / `add examples/demo-skill` 成功；`test --strict` 通过 1/1（0 high / 0 medium）；`verify --require-signature` 对未签名 skill 按预期失败；`keygen` / `sign` 成功；trust add 前 `verify --require-signature` 报 `untrusted-key`；`trust add` 后 `verify --require-signature` = `1/1 skills verified`；`test --strict --require-signature` 通过 1/1。临时签名密钥只放在 `.audit-lab/`，未提交。

> 命名说明：项目最初叫 `skillpack`，发布前检查发现 npm 上已有同名包（`skillpack@0.1.3`），因此发布名改为 `skilllocks`。CLI 命令、包名、仓库名统一为 `skilllocks`。
>
> npm 首次发布流程备忘：npm 对新包/重要版本使用 **staged publishing**。注册表可能先出现 `0.0.0-stage` 占位版本；阶段包（staged package）批准后 `latest` 才指向正式版本。npm 11.12 自带的 CLI 还没有 `stage` 子命令，可用 `npx --yes npm@11.21.3 stage ...`（或更新版本），批准在 npm 网页完成并需要 2FA。`stage approve` 可能返回 `403/ EOTP`，此时打开 <https://www.npmjs.com/settings/n872037965/staged-packages> 在网页批准。

## 0. 发布前状态检查

```bash
git status --short          # 应为空
git log --oneline --decorate -1
gh auth status 2>&1 || true
npm whoami --registry https://registry.npmjs.org 2>&1 || true
git remote -v
```

需要：GitHub 账号 `IronWade` 的登录态（`gh auth login` 或可推送的凭据）与已登录 npm 的账号。本仓库的开发环境把临时凭据放在 `.audit-lab/`（已 gitignore）；不要提交或打印 token。npm 官方操作使用 `NPM_CONFIG_USERCONFIG=.audit-lab/npmrc` 与隔离缓存（例如 `.audit-lab/npm-cache-official`）；默认 registry 是镜像，发布与验证必须显式指定 `https://registry.npmjs.org`。

## 1. 发布前检查

```bash
node --version          # >= 20
npm test                # 17 个用例；仅当沙箱无法启动本地 git clone 传输时 1 个自动跳过
npm run lint
node bin/skilllocks.js --help
node bin/skilllocks.js --version   # 0.3.0
npm pack --dry-run --cache .audit-lab/npm-cache
```

确认 npm 上的最新版本与本次要发布的版本（已发布 0.1.0、0.2.0，不再是 404）：

```bash
npm view skilllocks version dist-tags --registry https://registry.npmjs.org
```

`package.json` 的 `repository`、`homepage`、`bugs` 指向 `IronWade/skilllocks`。发布前确认 `package.json` 的 `version` 为 `0.3.0`，并更新 `CHANGELOG.md`、`docs/RELEASE-NOTES-v0.3.0.md`。

发布前请确认包内容包含新文件 `src/lib/sign.js` 与 `docs/RELEASE-NOTES-v0.3.0.md`。

## 2. 推送代码与 tag

```bash
git push origin main
git tag -a v0.3.0 -m "skilllocks v0.3.0"
git push origin v0.3.0
```

推送后确认仓库 Actions `CI` 在 Node 20/22/24 上通过。

若本机 schannel 凭据弹窗不可用，可临时用 `http.sslBackend=openssl` 与 `GIT_ASKPASS` 提供凭据（凭据放在仓库外或 `.audit-lab/`，不要提交）：

```bash
git -c credential.helper= -c http.sslBackend=openssl push origin main
git -c credential.helper= -c http.sslBackend=openssl push origin v0.3.0
```

## 3. 发布到 npm

```bash
npm whoami --registry https://registry.npmjs.org

# 方式 A：npm 11.21+ 显式 staged publishing（推荐，可先检查再批准）
npx --yes npm@11.21.3 stage publish --access public --registry https://registry.npmjs.org
npx --yes npm@11.21.3 stage list skilllocks --json

# 方式 B：默认 npm publish 也可能自动创建 staged package
npm publish --registry https://registry.npmjs.org --access public
```

查看 stage 内容/状态：

```bash
npx --yes npm@11.21.3 stage view <stage-id> --registry https://registry.npmjs.org
```

随后在 npm 的 staged packages 页面批准（需要 2FA）：

`https://www.npmjs.com/settings/n872037965/staged-packages`

或使用 `npm stage approve <stage-id>` 并提供 `--otp`。如果 `stage list` 为空而 `latest` 已是 `0.3.0`，说明版本已经直接发布。若 `stage publish` 提示某个新建 stage 已存在（`E409`），先用 `stage list` 查看并批准/拒绝旧的 stage；不要重复推送同一个版本。

发布后验证：

```bash
npm view skilllocks version dist.integrity dist.shasum dist-tags --registry https://registry.npmjs.org
mkdir /tmp/skilllocks-smoke && cd /tmp/skilllocks-smoke
npm install -g skilllocks@0.3.0 --registry https://registry.npmjs.org --prefer-online
skilllocks --version          # 0.3.0
skilllocks init
skilllocks add /path/to/skilllocks/examples/demo-skill
skilllocks test --strict
skilllocks keygen
skilllocks sign
skilllocks verify --require-signature   # 尚未 trust add，应因 untrusted-key 失败
skilllocks trust add ~/.skilllocks/keys/<key-id>.pub.json --label "smoke-release-key"
skilllocks verify --require-signature   # 应通过 1/1
skilllocks test --strict --require-signature
skilllocks upgrade --check
skilllocks history
```

（Windows 下用临时目录代替 `/tmp/skilllocks-smoke`；本仓库用 `.audit-lab/registry-prefix` 做隔离安装，npm 缓存使用全新目录与 `--prefer-online` 避免镜像/旧缓存导致 `ETARGET`。安装验证使用隔离的项目目录与 `SKILLLOCKS_KEY_HOME`，不要把私钥写进仓库。）

## 4. 创建 GitHub Release

```bash
gh release create v0.3.0 --title "skilllocks v0.3.0" --notes-file docs/RELEASE-NOTES-v0.3.0.md --verify-tag
```

或在仓库 Releases 页面新建 tag `v0.3.0`，正文粘贴 `docs/RELEASE-NOTES-v0.3.0.md`。本仓库使用 `.audit-lab/tools/bin/gh.exe` 并设置 `GH_CONFIG_DIR=.audit-lab/gh-config`。

## 5. 发布后回填文档

- 把本文件顶部的发布状态更新为 v0.3.0 已发布，并写入 GitHub Release 链接、npm `latest` version、`integrity` 与 `shasum`、冒烟结果，提交并推送该文档更新。
- 确认 README 状态行与安装说明反映实际发布的版本（npm 页面上的 README 是发布时 tarball 内的快照；本仓库 README 的后续修正不会自动回写 npm 页面，必要时发布 patch 版本）。
- 查看仓库主页、npm 页面与 Release；把链接发给种子用户与讨论区（文案见 `docs/LAUNCH.md`）。
- 在 Issues 收集反馈：
  1. 用真实 skill 跑 `skilllocks audit --json` 与 `skilllocks upgrade --check`，贴脱敏后的误报/漏报上下文；
  2. `upgrade --check` 的 diff/审计增量还缺什么；
  3. 签名/信任流程（keygen、sign、trust add、`--require-signature`）在团队与 CI 中是否好用，还缺哪些能力（例如密钥轮换、撤销/透明日志或团队策略文件）。

## 6. 回滚

- npm：72 小时内可按 npm 当前政策 `npm unpublish skilllocks@0.3.0`；更稳妥的是 `npm deprecate skilllocks@0.3.0 "use 0.2.0"` 并发布修复 patch 版本（语义化版本不重复使用同一版本号）。
- GitHub：在 Releases 页面把 `v0.3.0` 标记为 prerelease 或删除 tag；代码回滚用 `git revert <commit>` 后推新 commit，不要 force-push 已发布提交。
- 用户项目内：`skilllocks rollback <name>` 回到上一快照；历史在 `.skilllocks/history/`，不要手工删除正在使用的历史目录。
- 签名相关：从 `skilllocks.trust.json` 移除有问题公钥（`skilllocks trust remove <keyId|prefix>`）会让旧签名立即不再受信，但不会追溯阻止已经应用的内容；私钥泄露时应移除公钥、生成新密钥并重新签名/发布。
