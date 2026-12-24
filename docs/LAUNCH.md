# 发布文案

## 中文版（V2EX / 掘金 / 即刻长文）

**标题：Agent Skill 也需要 lockfile：我写了 skilllocks v0.1.0，零依赖开源**

最近把 agent 的 `SKILL.md` 当依赖来管这件事，做了个小工具 `skilllocks`，v0.1 刚放出来。

它解决三个很小但很烦的问题：

1. **上游改了一个字你不知道**：`skilllocks add` 会把 skill 的来源、git commit、逐文件 SHA-256 和聚合哈希写进 `skills.lock.json`；`verify` 任何一个字节对不上就失败。
2. **装之前没人看里面写了什么**：`audit` 用启发式规则扫描提示词覆盖、隐瞒指令、数据外发、`curl | sh`、破坏性命令、硬编码密钥、凭据路径、隐藏 Unicode 等证据，输出文件:行号与片段，`--json` 可接 CI。
3. **改完没有回归**：`test` 把 verify、frontmatter、audit 和 skill 自带的 `evals/run.*` 串起来，一条命令跑完。

还有一个小心思：审计不做「一看到 `Do not tell the user` 就报警」的傻事。我们拿两个真实仓库的 **20 个社区 skill** 跑了一遍：修之前 11 high + 5 medium，逐条看上下文后发现全是文档/测试里的禁止句、反例、占位 key 和 BOM；修掉上下文误报后是 **1 high + 0 medium**，唯一剩下的是官方文档里真实的 `curl … | sh` 安装命令，保留 high 让人决定。报告在仓库 `docs/AUDIT-REPORT.md`。

```bash
npm install -g skilllocks
skilllocks init
skilllocks add /path/to/your-skill
skilllocks verify
skilllocks audit
skilllocks test
```

已知限制写得很直白：audit 是证据不是沙箱，正则能被绕过；`evals/run.*` 是任意代码，没有系统级隔离；v0.1 还没有发布者签名，也没有 upgrade/diff/rollback（`add --force` 会直接替换旧目录）。

所以 v0.2 打算先做安全更新链路：`upgrade --check` 拉上游到临时目录、展示文件级 diff 与审计增量，`upgrade --apply` 前显式确认，并保留旧版本可 `rollback`；签名放后面。理由是这次真实样本里最麻烦的是「上下文语义」，签名解决不了它，而且上游更新才是供应链最容易出事的时刻。

想请你帮两个忙：
- 拿你项目里的真实 skill 跑一下 `skilllocks audit --json`，把误报上下文（脱敏）丢到 Issues；
- 告诉我你更想要 `upgrade --check` 先展示什么。源码/Issues：https://github.com/IronWade/skilllocks ；npm：https://www.npmjs.com/package/skilllocks 。Apache-2.0。

---

## English（Show HN / r/ClaudeAI / r/LocalLLaMA）

**Show HN: Skilllocks – lockfiles, hashing, and heuristics for Agent Skills**

I built `skilllocks`, a zero-dependency Node CLI for managing Agent Skills (`SKILL.md` folders) as dependencies instead of loose copies.

What v0.1 does:

- `skilllocks add` installs from a local folder or git repo, pins the commit, and writes `skills.lock.json` with per-file SHA-256 plus an aggregate integrity hash.
- `skilllocks verify` fails on any modified, missing, extra, or unlocked file.
- `skilllocks audit` scans skill text for prompt-override instructions, concealment, credential exfiltration, `curl | sh`, destructive commands, hardcoded secrets, credential paths, and hidden Unicode, with file:line evidence and `--json` output.
- `skilllocks test` chains verify + frontmatter + audit + the skill's own `evals/run.*`.

We calibrated the audit heuristics against 20 real skills from two public repos (anthropics/skills and obra/superpowers). First run: 11 high + 5 medium, all traced to benign docs/tests (prohibition sentences, quoted anti-patterns, placeholder keys, UTF-8 BOMs, protocol docs). After narrowing the context rules: 1 high + 0 medium; the one remaining high is an actual documented `curl … | sh` install command, kept as high for a human decision. Report: `docs/AUDIT-REPORT.md`.

Limits, stated plainly: audit is heuristic evidence, not a sandbox or guarantee; `evals/run.*` is arbitrary code run with your user's privileges; v0.1 has no publisher signatures and no upgrade/diff/rollback.

v0.2 plan: safe updates first — `upgrade --check` resolves upstream into a temp dir, shows a file-level diff and audit delta; `--apply` requires confirmation and keeps a rollback snapshot; then signatures. Feedback wanted: what would you want `upgrade --check` to show? Try it on your own skills and file audit false positives with redacted context.

Install: `npm install -g skilllocks` · Repo: https://github.com/IronWade/skilllocks · Apache-2.0.
