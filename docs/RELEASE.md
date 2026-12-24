# skilllocks 发布清单（v0.2.0）

本文件记录 `skilllocks` v0.2.0 发布到 GitHub 与 npm 的可复跑流程。

> 发布状态（2026-12-24）：v0.2.0 已发布。GitHub Release：<https://github.com/IronWade/skilllocks/releases/tag/v0.2.0>；npm `latest`：`0.2.0`（integrity `sha512-GSPMHNrQKzUNQNti8B0EYf6RJueuptzJb9qKPTmPtjiDiCDjOEGdddscSBQiaAID+K8W684vijlQ58Y4+daB0w==`，shasum `b4c91e145d318bcbdb7a42586f9a5fbc885c57fc`）。已用官方 registry 隔离安装并冒烟验证 `init → add → test --strict → upgrade --check → upgrade --apply --yes → history → rollback → test --strict`。

> 命名说明：项目最初叫 `skillpack`，发布前检查发现 npm 上已有同名包（`skillpack@0.1.3`），因此发布名改为 `skilllocks`。CLI 命令、包名、仓库名统一为 `skilllocks`。
>
> npm 首次发布流程备忘：npm 对新包/重要版本使用 **staged publishing**。注册表可能先出现 `0.0.0-stage` 占位版本；阶段包（staged package）批准后 `latest` 才指向正式版本。npm 11.12 自带的 CLI 还没有 `stage` 子命令，可用 `npx --yes npm@11.21.3 stage ...`（或更新版本），批准在 npm 网页完成并需要 2FA。

## 0. 发布前状态检查

```bash
git status --short          # 应为空
git log --oneline --decorate -1
gh auth status 2>&1 || true
npm whoami --registry https://registry.npmjs.org 2>&1 || true
git remote -v
```

需要：GitHub 账号 `IronWade` 的登录态（`gh auth login` 或可推送的凭据）与已登录 npm 的账号。本仓库的开发环境把临时凭据放在 `.audit-lab/`（已 gitignore）；不要提交或打印 token。

## 1. 发布前检查

```bash
node --version          # >= 20
npm test                # 14 个用例；仅当沙箱无法启动本地 git clone 传输时 1 个自动跳过
npm run lint
node bin/skilllocks.js --help
npm pack --dry-run
```

确认 npm 上的最新版本与本次要发布的版本（已发布过 0.1.0，不再是 404）：

```bash
npm view skilllocks version dist-tags --registry https://registry.npmjs.org
```

`package.json` 的 `repository`、`homepage`、`bugs` 指向 `IronWade/skilllocks`。发布前确认 `package.json` 的 `version` 为 `0.2.0`，并更新 `CHANGELOG.md`、`docs/RELEASE-NOTES-v0.2.0.md`。

## 2. 推送代码与 tag

```bash
git push origin main
git tag -a v0.2.0 -m "skilllocks v0.2.0"
git push origin v0.2.0
```

推送后确认仓库 Actions `CI` 在 Node 20/22/24 上通过。

若本机 schannel 凭据弹窗不可用，可临时用 `http.sslBackend=openssl` 与 `GIT_ASKPASS` 提供凭据（凭据放在仓库外或 `.audit-lab/`，不要提交）：

```bash
git -c credential.helper= -c http.sslBackend=openssl push origin main
git -c credential.helper= -c http.sslBackend=openssl push origin v0.2.0
```

## 3. 发布到 npm

```bash
npm whoami --registry https://registry.npmjs.org

# 方式 A：npm 11.21+ 显式 staged publishing（推荐，可先检查再批准）
npx --yes npm@11.21.3 stage publish --access public
npx --yes npm@11.21.3 stage list skilllocks --json

# 方式 B：默认 npm publish 也可能自动创建 staged package
npm publish --registry https://registry.npmjs.org --access public
```

随后在 npm 的 staged packages 页面批准（需要 2FA）：

`https://www.npmjs.com/settings/n872037965/staged-packages`

或使用 `npm stage approve <stage-id>` 并提供 `--otp`。如果 `stage list` 为空而 `latest` 已是 `0.2.0`，说明版本已经直接发布。若 `npm publish` 返回 `403 EOTP`，表示账号要求 OTP：在 npm 设置里创建最小权限的 granular token，或先完成网页登录/批准。

发布后验证：

```bash
npm view skilllocks version dist.integrity dist-tags --registry https://registry.npmjs.org
mkdir /tmp/skilllocks-smoke && cd /tmp/skilllocks-smoke
npm install -g skilllocks@0.2.0 --registry https://registry.npmjs.org
skilllocks --version          # 0.2.0
skilllocks init
skilllocks add /path/to/skilllocks/examples/demo-skill
skilllocks test --strict
skilllocks history
```

（Windows 下用临时目录代替 `/tmp/skilllocks-smoke`；本仓库用 `.audit-lab/registry-prefix` 做隔离安装，见 git 历史。）

## 4. 创建 GitHub Release

```bash
gh release create v0.2.0 --title "skilllocks v0.2.0" --notes-file docs/RELEASE-NOTES-v0.2.0.md --verify-tag
```

或在仓库 Releases 页面新建 tag `v0.2.0`，正文粘贴 `docs/RELEASE-NOTES-v0.2.0.md`。

## 5. 发布后回填文档

- 确认 README 状态行与安装说明反映实际发布的版本（npm 页面上的 README 是发布时 tarball 内的快照；本仓库 README 的后续修正不会自动回写 npm 页面，必要时发布 patch 版本）。
- 查看仓库主页、npm 页面与 Release；把链接发给种子用户与讨论区（文案见 `docs/LAUNCH.md`）。
- 在 Issues 收集反馈：
  1. 用真实 skill 跑 `skilllocks audit --json` 与 `skilllocks upgrade --check`，贴脱敏后的误报/漏报上下文；
  2. `upgrade --check` 的 diff/审计增量还缺什么；
  3. 是否需要团队策略文件/签名（v0.3）。

## 6. 回滚

- npm：72 小时内可按 npm 当前政策 `npm unpublish skilllocks@0.2.0`；更稳妥的是 `npm deprecate skilllocks@0.2.0 "use 0.1.0"` 并发布修复 patch 版本（语义化版本不重复使用同一版本号）。
- GitHub：在 Releases 页面把 `v0.2.0` 标记为 prerelease 或删除 tag；代码回滚用 `git revert <commit>` 后推新 commit，不要 force-push 已发布提交。
- 用户项目内：`skilllocks rollback <name>` 回到上一快照；历史在 `.skilllocks/history/`，不要手工删除正在使用的历史目录。
