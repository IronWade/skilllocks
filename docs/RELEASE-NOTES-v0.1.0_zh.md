# skilllocks v0.1.0

[English](RELEASE-NOTES-v0.1.0.md) | 简体中文

Agent Skills 的 lockfile、完整性校验、安全审计与回归评测。

## 亮点

- `skilllocks add`：从本地目录或 git 仓库安装 skill，锁定 commit 与逐文件 SHA-256。
- `skilllocks verify`：任何字节改动、缺失、多余文件或未锁定目录都会失败。
- `skilllocks audit`：启发式扫描提示词注入、隐瞒指令、数据外发、`curl | sh`、破坏性命令、硬编码密钥、隐藏 Unicode 等证据。
- `skilllocks test`：完整性与 frontmatter 校验 + 审计 + skill 自带 `evals/run.*`。
- 零运行时依赖；Node.js ≥ 20。

## 快速开始

```bash
npm install -g skilllocks
mkdir my-agent && cd my-agent
skilllocks init
skilllocks add /path/to/skilllocks/examples/demo-skill
skilllocks verify
skilllocks audit
skilllocks test
```

在 CI 中：

```yaml
- uses: IronWade/skilllocks@v0.1.0
  with:
    cwd: .
    strict: true
```

## 已在真实社区样本上校准

对 [anthropics/skills](https://github.com/anthropics/skills) 与 [obra/superpowers](https://github.com/obra/superpowers) 的 20 个 skill 运行审计：修复前 11 high + 5 medium，逐条复核后确认全部为文档/测试中的良性内容；修复上下文误报后为 **1 high + 0 medium**，19/20 个 skill 完全干净。剩余 1 条是官方文档里的真实 `curl … | sh` 安装命令，保留为 high 供人工决定。详见 [docs/AUDIT-REPORT_zh.md](AUDIT-REPORT_zh.md)。

## 已知限制

- `audit` 是启发式证据，不是沙箱，也不承诺拦截所有恶意 skill；不解析二进制/图片/PDF，文本扫描上限 1.5 MB。
- `evals/run.*` 是任意代码，以当前用户权限执行；对来源不明的 skill 请先审计脚本。
- v0.1 没有发布者签名，也没有 `upgrade`/`diff`/`rollback`；`add --force` 直接替换且不保留旧版本。

## v0.2 方向（待反馈）

优先做安全的更新链路：`upgrade --check` / `upgrade --apply`（重新解析 git 来源到临时目录、文件级 diff、审计增量、显式确认）、版本历史与 `rollback`。如果你有真实使用场景，欢迎在 Issues 里贴出脱敏后的审计误报上下文或你最想要的工作流。

## 许可证

Apache-2.0
