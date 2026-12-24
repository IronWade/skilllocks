# 发布文案

## 中文版（V2EX / 掘金 / 即刻长文）

**标题：Agent Skill 也需要 lockfile 和可回滚的升级：skilllocks v0.2.0 发布**

最近把 agent 的 `SKILL.md` 当依赖来管这件事，做了个小工具 `skilllocks`。v0.1 解决了「锁住 + 审一遍」，v0.2 补上最容易出事的更新链路。

1. **上游改了一个字你不知道**：`skilllocks add` 把 skill 的来源、git commit、逐文件 SHA-256 和聚合哈希写进 `skills.lock.json`；`verify` 任何一个字节对不上就失败。
2. **装之前没人看里面写了什么**：`audit` 用启发式规则扫描提示词覆盖、隐瞒指令、数据外发、`curl | sh`、破坏性命令、硬编码密钥、凭据路径、隐藏 Unicode 等证据，输出文件:行号与片段，`--json` 可接 CI。
3. **改完没有回归**：`test` 把 verify、frontmatter、audit 和 skill 自带的 `evals/run.*` 串起来，一条命令跑完。
4. **升级前不知道改了啥、升完不敢回退（v0.2 新增）**：`upgrade` 默认只检查不写文件，拉取锁定来源展示文件级 diff（A/M/D、行数、unified hunk）和审计增量；候选版新增 high（`--strict` 下含 medium）会阻断。确认后用 `upgrade --apply --yes` 应用，旧状态自动存快照；`history` 查看、`rollback` 一键回退，且可以按 `--to` 回到分支中的指定快照。误报则用 `allow <skill> <rule> <file:line> --reason ...` 精确接受当前 integrity 下的那一条发现，升级后不继承，必须重新复核。

审计不做「一看到 `Do not tell the user` 就报警」的傻事。我们拿两个真实仓库的 **20 个社区 skill** 跑了一遍：修之前 11 high + 5 medium，逐条看上下文后发现全是文档/测试里的禁止句、反例、占位 key 和 BOM；修掉上下文误报后是 **1 high + 0 medium**，唯一剩下的是官方文档里真实的 `curl … | sh` 安装命令，保留 high 让人决定。报告在仓库 `docs/AUDIT-REPORT.md`。

```bash
npm install -g skilllocks
skilllocks init
skilllocks add /path/to/your-skill
skilllocks verify
skilllocks audit
skilllocks test

# v0.2：安全更新
skilllocks upgrade                  # 只检查
skilllocks upgrade --apply --yes    # 人工确认后应用
skilllocks history
skilllocks rollback <name>
skilllocks allow <name> REMOTE-EXEC SKILL.md:42 --reason "已对照上游发布页人工复核"
```

已知限制写得很直白：audit 是证据不是沙箱，正则能被绕过；`evals/run.*` 是任意代码，没有系统级隔离；`upgrade` 只重新解析锁文件已记录的 git/local 来源，不执行评测，也不做自动跟随；签名/发布者身份校验还没做，排在 v0.3。历史快照只在本地 `.skilllocks/history`，不会同步进仓库或锁文件。

想请你帮两个忙：
- 拿你项目里的真实 skill 跑一下 `skilllocks audit --json` 与 `skilllocks upgrade`，把误报/漏报上下文（脱敏）或 diff 缺少的信息丢到 Issues；
- 告诉我团队场景下你更需要签名信任链，还是可提交的策略文件。源码/Issues：https://github.com/IronWade/skilllocks ；npm：https://www.npmjs.com/package/skilllocks 。Apache-2.0。

---

## English（Show HN / r/ClaudeAI / r/LocalLLaMA）

**Show HN: Skilllocks v0.2 – lockfiles, audits, and rollback-able updates for Agent Skills**

I built `skilllocks`, a zero-dependency Node CLI for managing Agent Skills (`SKILL.md` folders) as dependencies instead of loose copies. v0.1 locked and audited them; v0.2 adds the part where supply chains usually break: updates.

What it does:

- `skilllocks add` installs from a local folder or git repo, pins the commit, and writes `skills.lock.json` with per-file SHA-256 plus an aggregate integrity hash.
- `skilllocks verify` fails on any modified, missing, extra, or unlocked file.
- `skilllocks audit` scans skill text for prompt-override instructions, concealment, credential exfiltration, `curl | sh`, destructive commands, hardcoded secrets, credential paths, and hidden Unicode, with file:line evidence and `--json` output.
- `skilllocks test` chains verify + frontmatter + audit + the skill's own `evals/run.*`.
- **New in v0.2:** `skilllocks upgrade` is check-only by default: it re-resolves the recorded source, shows a file-level diff and the audit delta, and blocks new high findings (`--strict` includes medium). `upgrade --apply --yes` applies the update with an automatic snapshot; `history` and `rollback` (optionally `--to <snapshot>`) restore previous states. `allow <skill> <rule> <file:line> --reason ...` records an exact, integrity-bound acceptance for a false positive; it is never inherited by an upgrade.

We calibrated the audit heuristics against 20 real skills from two public repos (anthropics/skills and obra/superpowers). First run: 11 high + 5 medium, all traced to benign docs/tests (prohibition sentences, quoted anti-patterns, placeholder keys, UTF-8 BOMs, protocol docs). After narrowing the context rules: 1 high + 0 medium; the one remaining high is an actual documented `curl … | sh` install command, kept as high for a human decision. Report: `docs/AUDIT-REPORT.md`.

Limits, stated plainly: audit is heuristic evidence, not a sandbox or guarantee; `evals/run.*` is arbitrary code run with your user's privileges; upgrades only re-resolve recorded git/local sources, do not run evals, and are never background/automatic; there are no publisher signatures yet, and rollback history is local-only. Signatures are planned for v0.3.

```bash
npm install -g skilllocks
skilllocks init
skilllocks add /path/to/your-skill
skilllocks test
skilllocks upgrade          # check only
skilllocks upgrade --apply --yes
skilllocks history
```

Feedback wanted: try `skilllocks upgrade` on your own skills and file audit false positives (redacted context) or missing diff signals. Repo: https://github.com/IronWade/skilllocks · npm: https://www.npmjs.com/package/skilllocks · Apache-2.0.
