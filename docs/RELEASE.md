# v0.1.0 发布清单

本文件记录 `skilllocks` v0.1.0 发布到 GitHub 与 npm 的可复跑流程。仓库已包含 CI workflow、composite GitHub Action、测试、审计报告与发布文案。

> 命名说明：项目最初叫 `skillpack`，发布前检查发现 npm 上已有同名包（`skillpack@0.1.3`），因此发布名改为 `skilllocks`（npm 与 GitHub 均未占用）。CLI 命令、包名、仓库名统一为 `skilllocks`。
>
> 状态：**v0.1.0 已发布**（GitHub 仓库与 npm 包均已上线，CI 在 Node 20/22/24 通过）。首次 npm 发布通过 staged publishing 完成：注册表先出现 `0.0.0-stage` 占位版本，批准后 `latest` 指向 `0.1.0`。

## 0. 发布前状态检查

```bash
git status --short          # 应为空
git log --oneline --decorate -1
gh auth status 2>&1 || true
npm whoami 2>&1 || true
git remote -v
```

需要：GitHub 账号 `IronWade` 的登录态（`gh auth login` 或可推送的凭据）与已登录 npm 的账号。

## 1. 发布前检查

```bash
cd skilllocks
node --version          # >= 20
npm test                # 9/9
npm run lint
node bin/skilllocks.js --help
npm pack --dry-run
```

确认 npm 包名仍可用（首次发布前应返回 404）：

```bash
npm view skilllocks version --registry https://registry.npmjs.org
```

`package.json` 的 `repository`、`homepage`、`bugs` 已指向 `IronWade/skilllocks`，无需再手动补全。

## 2. 创建 GitHub 仓库并推送

```bash
gh repo create IronWade/skilllocks --public --source=. --remote=origin --push
git push origin v0.1.0
```

或先在 GitHub 网页创建空仓库 `IronWade/skilllocks`（不要勾选 README/.gitignore），再执行：

```bash
git remote add origin https://github.com/IronWade/skilllocks.git
git push -u origin main
git push origin v0.1.0
```

推送后确认仓库的 Actions 页面 `CI` 在 Node 20/22/24 上通过。

## 3. 发布到 npm

```bash
npm login --auth-type=web --registry=https://registry.npmjs.org
npm whoami --registry https://registry.npmjs.org
npm publish --registry https://registry.npmjs.org --access public
```

发布后验证：

```bash
npm view skilllocks version dist.integrity --registry https://registry.npmjs.org
mkdir /tmp/skilllocks-smoke && cd /tmp/skilllocks-smoke
npm install -g skilllocks --registry https://registry.npmjs.org
skilllocks --version
skilllocks init
skilllocks add /path/to/skilllocks/examples/demo-skill
skilllocks test --strict
```

## 4. 创建 GitHub Release

```bash
gh release create v0.1.0 --title "skilllocks v0.1.0" --notes-file docs/RELEASE-NOTES-v0.1.0.md
```

或在仓库 Releases 页面新建 tag `v0.1.0`，正文粘贴 `docs/RELEASE-NOTES-v0.1.0.md`。

## 5. 发布后回填文档

- 将 README 状态行与安装说明更新为已发布状态（`npm install -g skilllocks`），并保留本地链接/`npm pack` 作为源码安装说明。
- 查看仓库主页与 npm 页面；把发布链接发给种子用户与讨论区（文案见 `docs/LAUNCH.md`）。
- 创建 GitHub Issues：至少开三个「help wanted / discussion」标签的 issue：
  1. 用你的真实 skill 跑 `skilllocks audit --json`，贴出误报上下文（脱敏）；
  2. 你希望 `upgrade --check` 展示什么信息；
  3. 你使用的 Agent 客户端（Claude Code / Codex / Cursor / DSH / 其他）。

## 6. 回滚

- npm 发布后 72 小时内可 `npm unpublish skilllocks@0.1.0 --registry https://registry.npmjs.org`（以 npm 当前政策为准）；更稳妥的是 `npm deprecate skilllocks@0.1.0 "message"` 并发布 patch 版本。
- GitHub：在 Releases 页面把 `v0.1.0` 标记为 prerelease 或删除 tag；代码回滚 `git revert <commit>` 后推新 commit。
