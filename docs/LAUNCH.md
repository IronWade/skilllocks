# 发布文案

## 中文版（V2EX / 掘金 / 即刻长文）

**标题：Agent Skill 也需要发布者签名：skilllocks v0.3.0 发布**

最近在把 agent 的 `SKILL.md` 当依赖来管。`skilllocks` v0.1 解决「锁住 + 审一遍」，v0.2 补上「升级前看 diff、升完可回滚」，v0.3 回答一个更根本的问题：**这条 lock 记录到底是谁认可的？**

1. **上游改了一个字你不知道**：`skilllocks add` 把 skill 的来源、git commit、逐文件 SHA-256 和聚合哈希写进 `skills.lock.json`；`verify` 任何一个字节对不上就失败。
2. **装之前没人看里面写了什么**：`audit` 用启发式规则扫描提示词覆盖、隐瞒指令、数据外发、`curl | sh`、破坏性命令、硬编码密钥、凭据路径、隐藏 Unicode 等证据，输出文件:行号与片段，`--json` 可接 CI。
3. **改完没有回归**：`test` 把 verify、签名、frontmatter、audit 和 skill 自带的 `evals/run.*` 串起来，一条命令跑完。
4. **升级前不知道改了啥、升完不敢回退（v0.2）**：`upgrade` 默认只检查不写文件，展示文件级 diff 和审计增量；`upgrade --apply --yes` 应用前自动存快照，`history` / `rollback` 可回到上一版或指定快照；`allow` 精确接受当前 integrity 下的一条误报，升级后不继承。
5. **不知道谁认可了这份锁（v0.3 新增）**：`keygen` 生成 Ed25519 密钥对，`sign` 给锁条目写入发布者签名，把公钥通过独立可信渠道核对后 `trust add` 进项目的 `skilllocks.trust.json`，CI 用 `verify --require-signature` 或 `test --strict --require-signature` 强制校验。签名覆盖 skill 名称、版本、`integrity` 和逐文件哈希的规范 JSON，不覆盖 `source`、`auditAllow`、`signedAt`，所以接受误报不会让签名失效，内容或版本一变旧签名立即失效。
6. **签名不是万能章**：未签名的 skill 在默认 `verify` / `test` 中仍然兼容通过（显示 `unsigned; not required`）；但任何已签名却密码学无效或签名者不在项目 trust store 的条目默认就会失败。升级时若内容载荷不变会保留原签名，内容变化会清除旧签名并提示重签；回滚会恢复旧快照里的签名。GitHub Action 也新增了 `require-signature` 输入。

审计不做「一看到 `Do not tell the user` 就报警」的傻事。我们拿两个真实仓库的 **20 个社区 skill** 跑了一遍：修之前 11 high + 5 medium，逐条看上下文后发现全是文档/测试里的禁止句、反例、占位 key 和 BOM；修掉上下文误报后是 **1 high + 0 medium**，唯一剩下的是官方文档里真实的 `curl … | sh` 安装命令，保留 high 让人决定。报告在仓库 `docs/AUDIT-REPORT.md`。

```bash
npm install -g skilllocks@0.3.0
skilllocks init
skilllocks add /path/to/your-skill

# v0.3：发布者签名与信任根
skilllocks keygen
skilllocks sign
skilllocks trust add ~/.skilllocks/keys/<key-id>.pub.json --label "my-release-key"
skilllocks verify --require-signature
skilllocks test --strict --require-signature

# v0.2：安全更新
skilllocks upgrade                  # 只检查
skilllocks upgrade --apply --yes    # 人工确认后应用
skilllocks history
skilllocks rollback <name>
skilllocks allow <name> REMOTE-EXEC SKILL.md:42 --reason "已对照上游发布页人工复核"
```

已知限制写得很直白：audit 是证据不是沙箱，正则能被绕过；`evals/run.*` 是任意代码，没有系统级隔离；`upgrade` 只重新解析锁文件已记录的 git/local 来源，不执行评测，也不做自动跟随；签名只证明某个密钥认可了这份内容载荷，不代表发布者真实身份，更不代表内容安全；私钥是未加密 PEM（权限 0600），trust store 没有撤销列表、透明日志或密钥轮换协议。历史快照只在本地 `.skilllocks/history`，不会同步进仓库或锁文件。

想请你帮两个忙：
- 拿你项目里的真实 skill 跑一下 `skilllocks audit --json` 与 `skilllocks upgrade --check`，把误报/漏报上下文（脱敏）或 diff 缺少的信息丢到 Issues；
- 试试从 `keygen → sign → trust add → verify --require-signature` 的信任流程，告诉我团队场景下还缺什么（例如密钥轮换、策略文件或 CI 中的强制签名）。源码/Issues：https://github.com/IronWade/skilllocks ；npm：https://www.npmjs.com/package/skilllocks 。Apache-2.0。

---

## English（Show HN / r/ClaudeAI / r/LocalLLaMA）

**Show HN: Skilllocks v0.3 – lockfiles, safe updates, and Ed25519 publisher signatures for Agent Skills**

I built `skilllocks`, a zero-dependency Node CLI for managing Agent Skills (`SKILL.md` folders) as dependencies instead of loose copies. v0.1 locked and audited them; v0.2 added safe, reviewable updates with rollback; v0.3 answers who actually endorsed a lock entry, using optional Ed25519 publisher signatures and a project-level trust store.

What it does:

- `skilllocks add` installs from a local folder or git repo, pins the commit, and writes `skills.lock.json` with per-file SHA-256 plus an aggregate integrity hash.
- `skilllocks verify` fails on any modified, missing, extra, or unlocked file.
- `skilllocks audit` scans skill text for prompt-override instructions, concealment, credential exfiltration, `curl | sh`, destructive commands, hardcoded secrets, credential paths, and hidden Unicode, with file:line evidence and `--json` output.
- `skilllocks test` chains verify + signature + frontmatter + audit + the skill's own `evals/run.*`.
- **New in v0.3:** `skilllocks keygen` creates an Ed25519 keypair; `skilllocks sign` signs a locked skill's canonical payload (`format`, `name`, `version`, `integrity`, sorted `files`) and embeds the signature in its lock entry; `skilllocks trust add` records a public key in `skilllocks.trust.json`; `skilllocks verify --require-signature` and `test --require-signature` enforce trusted signatures. Signing never auto-trusts a key. Unsigned skills still pass by default for compatibility, but signed-yet-invalid or untrusted keys fail closed. Upgrades keep a signature only when the signed content payload is unchanged, clear it when content changes, and `rollback` restores the previous signed lock entry. The composite GitHub Action gains a `require-signature` input.
- **Also in v0.2:** `skilllocks upgrade` is check-only by default: it re-resolves the recorded source, shows a file-level diff and the audit delta, and blocks new high findings (`--strict` includes medium). `upgrade --apply --yes` applies the update with an automatic snapshot; `history` and `rollback` (optionally `--to <snapshot>`) restore previous states. `allow <skill> <RULE> <file:line> --reason ...` records an exact, integrity-bound acceptance for a false positive; it is never inherited by an upgrade.

We calibrated the audit heuristics against 20 real skills from two public repos (anthropics/skills and obra/superpowers). First run: 11 high + 5 medium, all traced to benign docs/tests (prohibition sentences, quoted anti-patterns, placeholder keys, UTF-8 BOMs, protocol docs). After narrowing the context rules: 1 high + 0 medium; the one remaining high is an actual documented `curl … | sh` install command, kept as high for a human decision. Report: `docs/AUDIT-REPORT.md`.

Limits, stated plainly: audit is heuristic evidence, not a sandbox or guarantee; `evals/run.*` is arbitrary code run with your user's privileges; upgrades only re-resolve recorded git/local sources, do not run evals, and are never background/automatic; a signature proves that the holder of a key endorsed the signed payload, not their real-world identity and not that the skill is safe. The trust store is explicit opt-in, private keys are unencrypted PEM files with mode 0600, and there is no revocation list, transparency log, or key-rotation protocol yet. Unsigned skills are allowed by default unless `--require-signature` is set; rollback history is local-only.

```bash
npm install -g skilllocks@0.3.0
skilllocks init
skilllocks add /path/to/your-skill
skilllocks keygen
skilllocks sign
skilllocks trust add ~/.skilllocks/keys/<key-id>.pub.json --label "my-release-key"
skilllocks verify --require-signature
skilllocks test --strict --require-signature

skilllocks upgrade          # check only
skilllocks upgrade --apply --yes
skilllocks history
```

Feedback wanted: try `skilllocks audit --json`, `skilllocks upgrade --check`, or the `keygen → sign → trust add → verify --require-signature` workflow on your own skills. File audit false positives (redacted context), missing diff signals, or signature/trust workflow gaps. Repo: https://github.com/IronWade/skilllocks · npm: https://www.npmjs.com/package/skilllocks · Apache-2.0.
