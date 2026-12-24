# 发布文案

## 中文版（V2EX / 掘金 / 即刻长文）

**标题：Agent Skill 的门禁应该写进仓库：skilllocks v0.5.0 发布，带来静态只读 Registry 与离线镜像**

`skilllocks` 把 Agent 的 `SKILL.md` 当依赖来管：v0.1 锁住并审一遍，v0.2 升级前看 diff、升完可回滚，v0.3 用 Ed25519 回答「谁认可了这份锁」，v0.4 把「哪些问题必须拦」从命令行参数变成可提交、可评审的团队策略并接进 GitHub code scanning，v0.5 补上分发端：一个可以放在任何静态托管上的只读 registry 与离线镜像。

1. **上游改了一个字你不知道**：`skilllocks add` 把 skill 的来源、git commit、逐文件 SHA-256 和聚合哈希写进 `skills.lock.json`；`verify` 任何一个字节对不上就失败。
2. **装之前没人看里面写了什么**：`audit` 用启发式规则扫描提示词覆盖、隐瞒指令、数据外发、`curl | sh`、破坏性命令、硬编码密钥、凭据路径、隐藏 Unicode 等证据，输出文件:行号与片段。
3. **改完没有回归**：`test` 把 verify、签名、frontmatter、audit/policy 和 skill 自带的 `evals/run.*` 串起来，一条命令跑完。
4. **升级前不知道改了啥、升完不敢回退（v0.2）**：`upgrade` 默认只检查不写文件，展示文件级 diff 和审计增量；`upgrade --apply --yes` 应用前自动存快照，`history` / `rollback` 可回到上一版或指定快照；`allow` 精确接受当前 integrity 下的一条 finding，升级后不继承。
5. **不知道谁认可了这份锁（v0.3）**：`keygen` / `sign` / `trust add` / `--require-signature`；签名覆盖名称、版本、`integrity` 与逐文件哈希；已签名但无效或不受信任默认即失败；升级只在载荷不变时保留签名，回滚恢复旧签名。
6. **每家公司门禁不同，不能靠口口相传（v0.4 新增）**：项目根放一份 `skilllocks.policy.json`，配置 `failOn`（high/medium/low/info/none）、`requireSignature`、`disabledRules`、`ruleSeverities` 与 `plugins`；`skilllocks policy` 展示生效策略、插件与规则。字段/规则/插件非法一律 fail-closed，绝不静默放宽；`--strict` 只会收紧阈值，不会放宽策略。
7. **把团队领域规则也接进同一套门禁（v0.4 新增）**：策略 `plugins` 加载本地 ESM 规则，支持 `pattern`、`re` 或 `test(line, ctx)`（`line` 是 1 起始行号）；插件规则和内置规则一样参与扫描、精确 `allow`、升级增量阻断与报告。它只是普通 JS，在 CLI 进程内以你的权限运行——只加载审查过的本地插件，它不是不可信 skill 的沙箱。
8. **CI 告警要能进 code scanning（v0.4 新增）**：`verify` / `audit` / `test` / `upgrade` 都支持 `--sarif <file>`，通过或失败都写出 SARIF 2.1.0；包含相对 URI、行号/snippet、去重规则、`partialFingerprints` 与 `ok/resultCount`，退出码不变。composite Action 新增 `policy`、`upgrade-check`（只读检查上游 diff）、`sarif-file`、`upload-sarif`（默认关闭）。
9. **精选 skill 怎么在内网/离线 CI 分发（v0.5 新增）**：`registry build --out <dir>` 把项目里已锁定、校验过的 skill 打成静态只读目录（`index.json` + `packages/`），可托管在对象存储、静态站或内网 Nginx；版本不可变，`--append` 只能追加新版本。`add registry:<name>@<version> --registry <url|dir>` 与 `upgrade --registry` 消费它；HTTP 读取带 ETag 缓存，`--offline` 只读缓存。`mirror --out <dir>` 把 registry 复制成可离线使用的本地静态目录。条目可用 `--key` 做 Ed25519 签名，沿用 v0.3 的载荷格式与项目 trust store；带签名的条目在消费者不信任或验签失败时 fail-closed，未签名条目默认兼容，可用 `--require-signature` 或策略强制。它不是托管 SaaS，也没有账号、搜索、semver 范围解析或撤回协议。

审计不做「一看到 `Do not tell the user` 就报警」的傻事。我们拿两个真实仓库的 **20 个社区 skill** 跑了一遍：修之前 11 high + 5 medium，逐条看上下文后发现全是文档/测试里的禁止句、反例、占位 key 和 BOM；修掉上下文误报后是 **1 high + 0 medium**，唯一剩下的是官方文档里真实的 `curl … | sh` 安装命令，保留 high 让人决定。报告在仓库 `docs/AUDIT-REPORT.md`。

```bash
npm install -g skilllocks@0.5.0
skilllocks init
skilllocks add /path/to/your-skill

# v0.5：静态只读 registry 与离线镜像
skilllocks keygen
skilllocks registry build --out ../team-registry --name team-skills --key ~/.skilllocks/keys/<short-id>.key
skilllocks registry info ../team-registry
skilllocks trust add ~/.skilllocks/keys/<short-id>.pub.json --label "team-registry"
skilllocks add registry:my-skill@0.1.0 --registry ../team-registry
skilllocks verify --require-signature
skilllocks upgrade --check
skilllocks mirror ../team-registry --out ../team-registry-offline

# v0.4：团队策略 + 插件 + SARIF
skilllocks policy
skilllocks audit --sarif reports/audit.sarif
skilllocks test --strict --sarif reports/test.sarif
skilllocks upgrade --check --sarif reports/upgrade.sarif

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

已知限制写得很直白：audit 是证据不是沙箱，正则/函数启发式能被绕过；`evals/run.*` 是任意代码，没有系统级隔离；策略插件同样是任意代码，只加载审查过、受信任的本地模块；`upgrade` 只重新解析锁文件已记录的 git/local/registry 来源，不执行评测，也不做自动跟随或 semver 范围解析；签名只证明某个密钥认可了这份内容载荷，不代表真实身份或内容安全；私钥是未加密 PEM（权限 0600），trust store 没有撤销列表、透明日志或密钥轮换。registry 签名是**条目级**而非整个 index，托管方替换 index 可移除或替换条目，registry URL 与公钥必须从独立可信渠道核对；没有托管服务、账号、搜索、撤回列表、透明日志或多 registry 联邦。SARIF 的 `ok`/`executionSuccessful` 只是门禁结果，不是安全证明。历史快照只在本地 `.skilllocks/history`。

想请你帮两个忙：
- 拿你项目里的真实 skill 跑一下 `skilllocks audit --json` 与 `skilllocks upgrade --check`，把误报/漏报上下文（脱敏）或 diff 缺少的信息丢到 Issues；
- 试试 v0.5 的静态 registry 与离线镜像：你会把 registry 放在静态站、对象存储还是内网 Nginx？`mirror --all` 与离线缓存是否满足内网/CI 需求？`--registry` 覆盖与条目签名用起来顺不顺手？源码/Issues：https://github.com/IronWade/skilllocks ；npm：https://www.npmjs.com/package/skilllocks 。Apache-2.0。

---

## English（Show HN / r/ClaudeAI / r/LocalLLaMA）

**Show HN: Skilllocks v0.5 – static read-only registries, offline mirrors, and ETag caching for Agent Skills**

I built `skilllocks`, a zero-dependency Node CLI for managing Agent Skills (`SKILL.md` folders) as dependencies instead of loose copies. v0.1 locked and audited them; v0.2 added safe, reviewable updates with rollback; v0.3 added Ed25519 publisher signatures and a project trust store; v0.4 made the gate itself reviewable with a committable team policy, local audit plugins, and SARIF output for GitHub code scanning. v0.5 adds a small distribution layer: static read-only registries you can host anywhere, with optional per-entry signatures, ETag caching, and an offline mirror.

What it does:

- `skilllocks add` installs from a local folder or git repo, pins the commit, and writes `skills.lock.json` with per-file SHA-256 plus an aggregate integrity hash. `verify` fails on any modified, missing, extra, or unlocked file.
- `audit` scans skill text for prompt-override instructions, concealment, credential exfiltration, `curl | sh`, destructive commands, hardcoded secrets, credential paths, and hidden Unicode, with file:line evidence and `--json` output. `test` chains verify + signature + frontmatter + audit + the skill's own `evals/run.*`. `allow` accepts one exact finding bound to the current integrity and never inherits it across upgrades.
- `upgrade` is check-only by default: it re-resolves the recorded source, shows a file-level diff and audit delta, and blocks new high findings (`--strict` includes medium). `upgrade --apply --yes` snapshots before writing; `history` and `rollback` restore previous states. v0.3's `keygen`, `sign`, `trust`, and `--require-signature` add optional publisher signatures; signed-yet-invalid or untrusted entries fail closed, and signatures are cleared when an upgrade changes content.
- **New in v0.4:** `skilllocks.policy.json` (or `--policy <file>`) configures `failOn`, `requireSignature`, `disabledRules`, `ruleSeverities`, and `plugins`. It is picked up automatically when present; unknown keys, bad types, unknown rule references, or invalid plugins fail closed. `skilllocks policy [--json]` shows the effective policy, plugins, and active rules. `--strict` only tightens the threshold (to at least medium), never relaxes a stricter policy.
- **Audit plugins:** a policy can load local ESM modules exporting an array of rules or `{ name?, rules }`. A rule needs `id`, `severity` (high/medium/low/info), `message`, and exactly one matcher: `pattern` (plus optional flags i/m/s/u), `re` (RegExp without g/y), or `test(line, ctx)` returning true, a non-empty custom message, or a falsy value. `ctx` is `{ skill, file, line, raw, decoded }` with a 1-based line number. Plugin findings carry a `plugin` field and participate in scanning, exact `allow`, upgrade delta/blocking, and SARIF. Plugins are ordinary JavaScript executed in the CLI process with your privileges: only load reviewed, trusted local modules.
- **SARIF 2.1.0:** `verify`, `audit`, `test`, and `upgrade` accept `--sarif <file>` and write a report whether the gate passes or fails, without changing exit codes or `--json`/text output. Results map `high→error`, `medium→warning`, `low|info→note`, with repo-relative URIs (`skills/<name>/<file>`, `%SRCROOT%`), regions/snippets, deduplicated rule descriptors, `partialFingerprints["skilllocks/v1"]` (SHA-256), and `properties.ok/resultCount`. Verify problems become `VERIFY-<TYPE>`; test adds `TEST-FRONTMATTER` and `TEST-EVAL`; upgrade emits added blocking findings and `UPGRADE-ERROR`.
- **Composite GitHub Action:** new inputs `policy`, `upgrade-check` (read-only diff of recorded sources, default false), `sarif-file`, and `upload-sarif` (default false; requires `security-events: write`), plus a `sarif-file` output. `examples/policy/` has a copyable policy and plugin example. Lockfiles and existing projects without a policy file behave exactly as before.
- **New in v0.5 — static registries and offline mirrors:** `registry build --out <dir>` turns a project's locked, verified skills into a static read-only directory (`index.json` + `packages/<name>/<version>/`) that can live on object storage, a static site, or an internal Nginx. Versions are immutable: the same version with the same content is idempotent; different content fails; `--append` only adds new versions. `add registry:<name>@<version> --registry <url|dir>` and `upgrade --registry` consume it; HTTP index reads use ETag caching with `--offline`/`--no-cache` controls, and `mirror --out <dir>` copies a registry into a self-contained local static registry (latest versions by default, `--all` for every version). Entries can be signed with `--key` using the same `skilllocks-signature-v1` payload and project trust store as v0.3: signed entries fail closed when untrusted or invalid, unsigned entries remain allowed unless you enforce `--require-signature` or policy `requireSignature`. Signatures are per entry, not per index; there is no hosted service, account system, search, semver range resolution, revocation list, transparency log, or multi-registry federation.

We calibrated the audit heuristics against 20 real skills from two public repos (anthropics/skills and obra/superpowers). First run: 11 high + 5 medium, all traced to benign docs/tests (prohibition sentences, quoted anti-patterns, placeholder keys, UTF-8 BOMs, protocol docs). After narrowing the context rules: 1 high + 0 medium; the one remaining high is an actual documented `curl … | sh` install command, kept as high for a human decision. Report: `docs/AUDIT-REPORT.md`.

Limits, stated plainly: audit is heuristic evidence, not a sandbox or guarantee; `evals/run.*` and policy plugins are arbitrary code run with your user's privileges; upgrades only re-resolve recorded git/local/registry sources, do not run evals, and are never background/automatic or semver-range based; signatures prove that a key holder endorsed the signed payload, not their real-world identity or safety. There is no revocation list, transparency log, or key-rotation protocol yet. A policy cannot be scoped per skill, inherited remotely, or signed; SARIF is diagnostics, not proof of safety, and its `ok`/`executionSuccessful` reflect only policy gating. Registry signatures are per entry, not for the whole index: whoever controls the hosted index can drop or replace entries, so verify registry URLs and trust keys through a separate trusted channel. Rollback history is local-only; `audit` skips binaries/PDFs and text over 1.5 MB.

```bash
npm install -g skilllocks@0.5.0
skilllocks init
skilllocks add /path/to/your-skill
skilllocks policy
skilllocks audit --sarif reports/audit.sarif
skilllocks test --strict --sarif reports/test.sarif
skilllocks upgrade --check --sarif reports/upgrade.sarif

# v0.5: static read-only registry + offline mirror
skilllocks keygen
skilllocks registry build --out ../team-registry --name team-skills --key ~/.skilllocks/keys/<short-id>.key
skilllocks registry info ../team-registry
skilllocks trust add ~/.skilllocks/keys/<short-id>.pub.json --label "team-registry"
skilllocks add registry:my-skill@0.1.0 --registry ../team-registry
skilllocks verify --require-signature
skilllocks mirror ../team-registry --out ../team-registry-offline

skilllocks keygen
skilllocks sign
skilllocks trust add ~/.skilllocks/keys/<key-id>.pub.json --label "my-release-key"
skilllocks verify --require-signature
skilllocks upgrade          # check only
skilllocks upgrade --apply --yes
```

Feedback wanted: run `skilllocks audit --json` and `skilllocks upgrade --check` on your own skills; tell us where your team would host a static registry (static site, object storage, internal Nginx), whether `mirror --all` and the offline cache fit your air-gapped/CI setup, and how `--registry` overrides and per-entry signing feel in practice. Repo: https://github.com/IronWade/skilllocks · npm: https://www.npmjs.com/package/skilllocks · Apache-2.0.
