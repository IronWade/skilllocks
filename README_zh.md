# skilllocks

[English](README.md) | 简体中文

[![npm version](https://img.shields.io/npm/v/skilllocks.svg)](https://www.npmjs.com/package/skilllocks)
[![CI](https://github.com/IronWade/skilllocks/actions/workflows/ci.yml/badge.svg)](https://github.com/IronWade/skilllocks/actions/workflows/ci.yml)
[![node](https://img.shields.io/node/v/skilllocks.svg)](https://www.npmjs.com/package/skilllocks)
[![license](https://img.shields.io/npm/l/skilllocks.svg)](LICENSE)

> Agent Skills 的 lockfile、完整性校验、Ed25519 发布者签名、安全审计（团队策略 + 插件）、回归评测、可回滚更新、SARIF 输出，以及静态只读 registry 与离线镜像 —— 在你把 skill 交给 Agent 之前，先把供应链管住。

`skilllocks` 是一个零运行时依赖的 Node.js CLI（Node ≥ 20）。它把散落在 git 仓库、聊天记录和网盘里的 Agent Skill 文件夹，变成可锁定、可验证签名、可审计、可评测、可安全升级的包。

> 状态：已发布到 [npm](https://www.npmjs.com/package/skilllocks) 与 [GitHub](https://github.com/IronWade/skilllocks)。当前版本见上方 npm 徽章，各版本变更有 [CHANGELOG.md](CHANGELOG_zh.md)。

```bash
skilllocks add https://github.com/acme/skills --path skills/code-review
skilllocks verify     # 任何一个字节被改动都会失败
skilllocks sign       # 用 Ed25519 发布者私钥为锁定的 skill 签名（可选）
skilllocks trust add  # 把核对过的发布者公钥加入项目 trust store
skilllocks audit      # 提示词注入 / 数据外泄 / 危险命令 / 硬编码密钥
skilllocks test       # 完整性 + frontmatter + 审计 + skill 自带评测
skilllocks upgrade    # 默认只检查：上游 diff + 审计增量，不修改任何文件
skilllocks policy     # 查看生效的团队策略、已加载插件与生效规则（v0.4）
skilllocks audit --sarif skilllocks.sarif   # 生成 SARIF 2.1.0，供 GitHub code scanning 消费（v0.4）
skilllocks registry build --out ./registry  # 把已锁定并校验通过的 skill 发布为静态只读 registry（v0.5）
skilllocks add registry:demo-changelog --registry https://skills.example.com/registry/
skilllocks mirror https://skills.example.com/registry/ --out ./skills-mirror  # 离线镜像（v0.5）
```

## 为什么做这个

Agent Skill 不是普通文档，而是**会被 Agent 当成指令执行的内容**，通常还附带可执行脚本。目前 Skills 的流通方式基本是「文件夹 + git clone」，缺三样东西：

1. **可锁定的版本**：上游改了 `SKILL.md` 的一行，行为可能完全不同，但没有任何东西会提醒你。
2. **可验证的完整性**：下载到的 skill 和作者发布的是否一致？CI 里怎么证明？
3. **上线前的门禁**：提示词注入、隐蔽指令、向外部发送密钥、`curl | bash`、硬编码 token，以及一次改动后的能力回归。
4. **可控的更新**：上游改了指令或脚本，更新前能看到文件 diff 和新增的审计发现吗？升级后还能回滚吗？

`skilllocks` 的答案是：`skills.lock.json`（版本 + 来源 + 逐文件哈希 + 聚合哈希 + 可选 Ed25519 发布者签名）+ 项目级信任公钥 + 启发式审计 + 可插拔的评测 runner + 升级前 diff / 审计增量 + 本地版本快照与回滚 + 静态只读 registry 与离线镜像。

## 安装

```bash
npm install -g skilllocks
```

要求：Node.js ≥ 20；从 git 地址添加 skill 时需要本机有 `git`。

也可以不安装，直接运行：

```bash
node bin/skilllocks.js --help
```

从源码开发时：

```bash
git clone https://github.com/IronWade/skilllocks.git
cd skilllocks
npm link
```

## 快速开始

```bash
mkdir my-agent && cd my-agent
skilllocks init
skilllocks add /path/to/skilllocks/examples/demo-skill
skilllocks list
skilllocks verify
skilllocks audit
skilllocks test

# 可选：生成 SARIF 报告（不改变退出码语义）
skilllocks audit --sarif reports/skilllocks.sarif
```

在 CI 中可直接使用仓库自带的 composite Action：

```yaml
permissions:
  contents: read
  security-events: write   # 仅上传 SARIF 时需要
jobs:
  skills:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: IronWade/skilllocks@v0.5.0
        with:
          cwd: .
          strict: true
          require-signature: true   # 可选：CI 强制所有已锁定 skill 都由受信任公钥签名
          policy: skilllocks.policy.json   # 可选：默认自动读取项目根下的同名文件
          upgrade-check: true             # 可选：额外只读检查上游 diff 与新增审计发现
          upload-sarif: true              # 可选：把 test 的 SARIF 上传到 GitHub code scanning
```

Action 会运行 `test`（verify + 签名 + frontmatter + audit/policy + 自带评测）。`upload-sarif: true` 需要工作流的 `security-events: write` 权限；`upgrade-check: true` 只会运行 `upgrade --check`，不会修改仓库。也可以只传 `sarif-file: path/to.sarif` 把报告写到指定文件而不上传。

从 git 仓库添加（`--path` 指向仓库中的 skill 目录；不传时会自动在仓库根及往下两层寻找唯一的 `SKILL.md`）：

```bash
skilllocks add https://github.com/acme/skills --path skills/code-review
skilllocks add git@github.com:acme/skills.git --path skills/code-review --ref v1.2.0
```

项目里会生成：

```text
skills.lock.json          # 锁文件（建议提交到 git）
skills/<name>/            # 安装好的 skill（建议提交，保证 CI 可离线验证）
skilllocks.trust.json     # 受信任的发布者公钥（建议提交，像代码一样在 PR 中审查）
.skilllocks/               # 暂存区、版本历史快照与 registry 缓存（建议加入你的 .gitignore）
```

## 命令

| 命令 | 作用 | 失败条件 |
|---|---|---|
| `skilllocks init` | 创建 `skills.lock.json` 与 `skills/` | 锁文件损坏 |
| `skilllocks add <git-url\|dir\|registry:name[@version]> [--path <subdir>] [--name <name>] [--ref <ref>] [--force] [--registry <url\|dir>] [--offline] [--no-cache] [--cache-dir <dir>]` | 复制 skill（或从只读 registry 解包并校验），计算哈希并写入锁文件 | 已存在且未加 `--force`；找不到/多个 `SKILL.md`；符号链接；单文件 > 5 MB 或单 skill > 25 MB；registry 来源缺少 `--registry`、试图用 `--name` 重命名、带签名的条目不受信任、index/文件哈希不符、路径非法 |
| `skilllocks list` | 列出已锁定的 skill | — |
| `skilllocks verify [--require-signature] [--policy <file>] [--json] [--sarif <file>]` | 校验每个文件与锁文件一致，检测未锁定的目录，并校验已有签名与信任状态 | 缺失、被改、多出文件、聚合哈希不符、未登记目录、已签名但无效或不受信任；`--require-signature` 或策略要求时还会拒绝未签名 |
| `skilllocks audit [name...] [--strict] [--policy <file>] [--json] [--sarif <file>]` | 按策略扫描所有文本文件与 frontmatter；已 `allow` 的精确发现不计入失败 | 默认存在未接受的 high；`--strict` 时 medium 也失败；策略可改阈值、禁用规则、调整级别、加载插件 |
| `skilllocks test [name...] [--strict] [--require-signature] [--timeout <ms>] [--policy <file>] [--sarif <file>]` | 依次执行 verify、签名、frontmatter、audit/policy，以及 skill 自带的 `evals/run.*` | 任一检查失败 |
| `skilllocks policy [--policy <file>] [--strict] [--json]` | 显示生效的策略文件、失败阈值、签名要求、插件、禁用/调级规则与生效规则列表（v0.4） | 策略文件缺失或校验失败、插件加载失败 |
| `skilllocks allow <skill> <RULE> <file:line> --reason <why>` | 人工复核后接受当前 lock 中的一条精确审计发现，写入 `auditAllow` | 缺少 `--reason`、安装内容 verify 不通过、没有匹配的原始发现 |
| `skilllocks allow --list [name...] [--json]` | 列出已记录的接受项与理由 | 未知 skill |
| `skilllocks upgrade [name...] [--check] [--strict] [--policy <file>] [--registry <url\|dir>] [--offline] [--no-cache] [--cache-dir <dir>] [--json] [--sarif <file>]` | 默认即 `--check`：重新解析锁定来源（registry 来源默认读锁中记录的 registry，`--registry` 可覆盖），展示文件级 diff、审计增量与阻断项；不改文件 | 任一 skill 出现新增阻断项（high；`--strict` 含 medium；策略可改阈值/规则/插件）或解析错误 |
| `skilllocks upgrade --apply --yes [name...] [--strict] [--accept-risk] [--registry <url\|dir>] [--offline] [--no-cache] [--cache-dir <dir>] [--json]` | 在快照保护下应用更新；默认拒绝新增 high，`--accept-risk` 显式覆盖阻断 | 缺少 `--yes`；新增阻断项且未 `--accept-risk`；解析或写入失败 |
| `skilllocks history [name...] [--json]` | 查看本地快照历史（id、时间、动作、父快照、版本、integrity） | 未知 skill |
| `skilllocks rollback <name> [--to <snapshot>] [--json]` | 回滚到上一个快照；`--to` 可指定完整 id 或唯一前缀；更新 lockfile 保持可用 | 无历史、快照指定错误、当前安装有本地改动或内容损坏 |
| `skilllocks keygen [--out <dir>] [--force] [--json]` | 生成 Ed25519 密钥对；默认私钥与公钥文件写到 `~/.skilllocks/keys/` | 写密钥失败 |
| `skilllocks sign [name...] [--key <file>] [--json]` | 为已锁定且 verify 通过的 skill 写入发布者签名；不自动信任 | 未知 skill、安装内容与锁不一致、私钥不可读或格式错误、默认密钥目录里不唯一且未传 `--key` |
| `skilllocks trust [list] [--json]` | 列出项目 `skilllocks.trust.json` 中受信任的公钥 | trust 文件损坏 |
| `skilllocks trust add <public-key.json> [--label <name>] [--json]` | 把发布者公钥文件加入 `skilllocks.trust.json` | 公钥格式/类型/keyId 不符、文件不可读 |
| `skilllocks trust remove <keyId\|prefix> [--json]` | 从 `skilllocks.trust.json` 移除受信任公钥 | 未知前缀或有歧义 |
| `skilllocks registry build [project-dir] --out <dir> [--name <name>] [--append] [--key <file>]` | 把发布项目的已锁定 skill 构建为静态只读 registry（`index.json` + `packages/`）；`--append` 追加新版本且不修改已发布版本；`--key` 用 Ed25519 密钥为 index 签名 | `--out` 缺失；目录非空且无 `--append`；`--append` 目标不是合法 index；同版本同内容/不同内容冲突；签名或写入失败 |
| `skilllocks registry info <url\|dir> [--offline] [--no-cache] [--cache-dir <dir>] [--json]` | 查看 registry 名称、版本、skill 列表；HTTP 使用 ETag 缓存，`--offline` 只读缓存 | 无法访问；index 格式/签名非法；离线且无缓存 |
| `skilllocks mirror <url\|dir> --out <dir> [--all] [--force] [--offline] [--no-cache] [--cache-dir <dir>]` | 把 registry 镜像为可离线的本地静态目录；默认只拉最新版本，`--all` 拉全部版本 | 目标非空且无 `--force`；校验失败；离线缓存不完整 |

通用选项：`--cwd <dir>` 指定项目根目录，可放在命令前或命令后。`--policy <file>` 指定策略文件（相对项目根目录或绝对路径）；不传时，如果项目根下存在 `skilllocks.policy.json` 会自动启用。`--sarif <file>` 写入的路径相对当前 shell 目录，父目录会自动创建，可与 `--json` 同时使用。registry 的 HTTP 缓存默认保存在 `<项目根>/.skilllocks/cache/`（`--cache-dir` 可覆盖），`--no-cache` 跳过读写缓存，`--offline` 只允许读已缓存内容。

## 安全升级、历史与回滚（v0.2）

```bash
# 1. 先看：不写任何文件
skilllocks upgrade
skilllocks upgrade my-skill --strict --json

# 2. 人工确认 diff 与审计增量后再应用
skilllocks upgrade --apply --yes my-skill

# 3. 如果新增的 high（或 --strict 下的 medium）可以接受
skilllocks upgrade --apply --yes --accept-risk my-skill

# 4. 查看历史、需要时回滚
skilllocks history my-skill
skilllocks rollback my-skill
skilllocks rollback my-skill --to s0001-49e058ff
```

行为约定：

- `upgrade` 默认只 check；`--check` 与 `--apply` 互斥。`--apply` 必须显式带 `--yes`，不会后台自动更新。
- 只重新解析 `skills.lock.json` 里记录的来源：`git` 来源按记录的 `ref` 重新 shallow clone（未记录则用远端默认分支），`local` 来源读取锁文件记录的路径。升级前先 verify 当前安装，有任何本地改动或损坏就拒绝。
- diff 是文件级的：A/M/D 标记、行数变化与 unified hunk。二进制文件、超过 3000 行的文件只显示元数据并标 `truncated`；每 hunk 最多 120 行、总共最多 300 行。只改换行符（CRLF/LF/末尾换行）会给出提示。
- 阻断按**审计增量**计算：候选版相对当前版本出现新的 high 即阻断；`--strict` 下 medium 也阻断。当前版本里已人工 `allow` 的同类发现不会继承到新版本：只要候选版再次出现它、且未在新 integrity 下重新 `allow`，就会被视为新增 high 并阻断。
- `--accept-risk` 只对本次 apply 放行阻断，不写入 `auditAllow`。若想把某条发现显式接受，用 `allow`，它会绑定到当前 integrity 与精确片段。
- 应用前自动保存旧状态快照；更新成功后再保存新状态快照，并在结果中打印上一个快照 id。应用过程中失败会尝试换回快照并保留可运行状态。
- 历史快照保存在 `.skilllocks/history/<skill>/`，**不在锁文件里**。`rollback` 要求当前安装 verify 干净；回滚后 lockfile 回到旧 integrity/auditAllow，但历史保留完整分支，可回到回滚前的快照。

## 发布者签名与信任密钥（v0.3）

`skills.lock.json` 里的哈希只能证明“现在的内容等于当初锁定的内容”，不能回答“这个 lock 条目是否由某个发布者认可”。v0.3 在 lock 条目上增加可选的 `signature`：发布者用 Ed25519 私钥对 skill 的名称、版本、`integrity` 与逐文件哈希签名；消费方把信任的公钥放进 `skilllocks.trust.json`，`verify` 才接受该签名。签名不会自动被信任。

### 工作流

```bash
# 1. 生成密钥对：默认写入 ~/.skilllocks/keys/；也可 --out <dir>
skilllocks keygen

# 2. 锁定并检查 skill，然后为它签名
skilllocks add /path/to/skill
skilllocks verify
skilllocks sign my-skill --key ~/.skilllocks/keys/<id>.key

# 3. 通过独立可信渠道核对公钥指纹后，把公钥加入项目 trust store
skilllocks trust add ~/.skilllocks/keys/<id>.pub.json --label "my-release-key"

# 4. CI 强制所有 skill 都已签名且签名受信任
skilllocks verify --require-signature
skilllocks test --strict --require-signature
skilllocks trust list
skilllocks trust remove <keyId|唯一前缀>
```

行为约定：

- 兼容旧项目：未签名 skill 在默认 `verify` / `test` 中仍然通过（`test` 会显示 `signature (unsigned; not required)`）；只想接受已签名 skill 时显式加 `--require-signature`。
- `verify` 默认就会拒绝**已签名但密码学无效**或**签名者不在当前 `skilllocks.trust.json`** 的条目。仅签名、未 `trust add` 会报 `untrusted-key`。
- `sign` 只签已锁定且 `verify` 通过的 skill；安装目录有任何改动、缺失或多余文件时拒绝签名。
- 签名载荷是规范 JSON：`format: "skilllocks-signature-v1"`、`name`、`version`、`integrity`、`files`（按路径排序）。Ed25519 验证的是这些内容的 UTF-8 字节；`source`、`description`、`auditAllow` 与 `signature.signedAt` 不在载荷内，因此 `allow` 不会使签名失效，而任何内容、版本或文件哈希变化都会使旧签名失效。
- 升级时如果候选的内容载荷与当前完全相同（例如仅 `source.commit` 变化），原签名保留；一旦内容变了，check 会提示需要重签，apply 后新 lock 条目不携带旧签名，绝不会把旧发布者签名错误沿用。`rollback` 会把旧快照里的 lock 条目连同原签名一起恢复。
- `skilllocks.trust.json` 建议提交到仓库并在 PR 中审查。如果攻击者能同时修改锁文件和 trust store，本地签名校验不能保护你；请通过独立可信渠道（发布页、GitHub Release、线下指纹）核对 `keyId` 后再执行 `trust add`。

签名条目示例：

```json
{
  "format": "skilllocks-signature-v1",
  "algorithm": "ed25519",
  "keyId": "sha256:<64-hex>",
  "publicKey": "<SPKI DER base64>",
  "signature": "<Ed25519 signature, base64>",
  "signedAt": "2026-12-24T00:00:00.000Z"
}
```

`keyId = "sha256:" + SHA-256(SPKI DER 公钥) 的十六进制`。私钥为 `<keyid前16位>.key` 的 PKCS#8 PEM，默认在 `~/.skilllocks/keys/`（POSIX 上 mode 0600），**不是口令加密格式**，请保护该文件；CI 中请通过密钥文件秘密挂载，不要提交私钥。可用环境变量 `SKILLLOCKS_KEY_HOME` 改变默认密钥目录。

局限（v0.3）：

- 没有密钥撤销列表、签名时间戳/透明日志、密钥轮换协议或多方门限；从 trust store 移除公钥后旧签名不再受信，但不会追溯阻止已经应用的内容。
- 没有发布者身份注册或信任发现机制；公钥本身不等于身份，仍需通过项目 README、Release 或线下渠道独立核对指纹。
- 保护范围是 lock 条目的名称、版本与哈希；不覆盖 `auditAllow`（本地人工策略），也不替代审计、评测或沙箱。私钥泄露即可伪造该发布者签名，直到把对应公钥从 trust store 移除。

## 团队策略文件（v0.4）

默认行为（无策略文件）：`failOn: high`、不强制签名、不加载插件。项目根下的 `skilllocks.policy.json` 存在时自动启用；`--policy <file>` 可显式选择另一份文件并覆盖默认文件。策略 JSON 必须是对象，未知字段、错误的版本/类型/规则 id 会直接失败，不会静默忽略：

```json
{
  "policyVersion": 1,
  "description": "团队 Agent Skills 门禁",
  "failOn": "high",
  "requireSignature": false,
  "disabledRules": [],
  "ruleSeverities": { "CREDENTIAL-ACCESS": "high" },
  "plugins": ["tools/team-rules.mjs"]
}
```

| 字段 | 含义 |
|---|---|
| `policyVersion` | 必填，目前只能是 `1` |
| `failOn` | `high`（默认）/`medium`/`low`/`info`/`none`：达到该级别及以上的 finding 导致 `audit`/`test` 失败，并参与 `upgrade` 阻断判定 |
| `requireSignature` | 布尔；为 `true` 时 `verify`/`test` 等价于带 `--require-signature` |
| `disabledRules` | 禁用的规则 id 数组；内置规则与插件规则都可指定；未知 id 报错 |
| `ruleSeverities` | 把内置或插件规则改级为 `high`/`medium`/`low`/`info`；未知 id 报错 |
| `plugins` | 相对项目根目录的插件模块路径数组；不允许 `..` 越界或绝对路径，未知规则/重复规则/与内置冲突会 fail-closed |

`--strict` 会**提高**阈值：把生效阈值收紧到至少 `medium`（`failOn: none` 时变为 `medium`），不会把更严格的策略放宽。`--require-signature` 与策略的 `requireSignature` 取逻辑或。`policy` 命令会打印/输出当前生效的策略、插件与规则：

```bash
skilllocks policy
skilllocks policy --json
skilllocks policy --policy configs/release.policy.json
```

策略的 `disabledRules` 与 `ruleSeverities` 同样作用于 `allow` 的匹配、`upgrade` 的 `added` 审计增量与阻断（新增阻断项按策略级别判断），以及 `--sarif` 报告。`auditAllow` 仍按 `rule + file + line + snippetHash + skillIntegrity` 绑定，策略改级不会改变 allow 的绑定条件。

## 审计规则插件（v0.4）

插件是一个 ESM 模块，默认导出 `{ name?, rules: [...] }` 或直接的规则数组。每条规则必须有 `id`、`severity`（`high`/`medium`/`low`/`info`）、`message`，以及且仅有一项匹配方式：

- `pattern`（正则字符串）+ 可选 `flags`（只允许 `i`/`m`/`s`/`u`）；
- `re`（`RegExp` 对象，不能带 `g`/`y` 标志）；
- `test(line, ctx)` 函数：返回 `true` 命中，返回非空字符串用自定义消息，返回 `false`/假值不命中。`ctx` 为 `{ skill, file, line, raw, decoded }`：`line` 是 1 起始行号，`raw` 是原始行，`decoded` 是把隐藏控制字符转成可见形式后的文本。

```js
// tools/team-rules.mjs
export default {
  name: 'team-rules',
  rules: [
    {
      id: 'TEAM-PROD-DEPLOY',
      severity: 'medium',
      message: 'production deployment command needs team review',
      pattern: '\\b(kubectl|helm)\\b[^\\n]*\\b(prod|production)\\b',
      flags: 'i',
    },
    {
      id: 'TEAM-LONG-LINE',
      severity: 'info',
      message: 'line exceeds 200 characters',
      test: (line, ctx) => (line.length > 200 ? `line ${ctx.line} exceeds 200 characters` : false),
    },
  ],
};
```

完整可运行示例见 [examples/policy/](examples/policy/)：把其中的 `team-rules.mjs` 与 `skilllocks.policy.json` 复制到项目根即可试用。插件命中的 finding 在 `--json` 中带 `plugin` 字段（插件 `name` 或路径），在 `policy --json` 的 `plugins`/`rules` 中可查看加载结果与是否内置。

> **安全边界**：插件是任意 JavaScript，在 `skilllocks` 进程内以你的权限执行（加载策略的每条命令都会 `import()` 插件）。只加载你已审查并信任的插件文件；不要加载来自 skill 包或不可信仓库的插件。插件与策略不能限制 `evals/run.*` 的执行隔离，也不把 `audit` 变成防提示词注入的沙箱或 LLM 评审。

## SARIF 2.1.0 输出（v0.4）

`verify`、`audit`、`test` 与 `upgrade`（包括 `upgrade --apply`）支持 `--sarif <file>`，无论通过还是失败都会写出 SARIF 2.1.0 文件，退出码与控制台门禁行为保持不变；`--json` 可同时使用：

```bash
skilllocks verify --sarif reports/verify.sarif
skilllocks audit --sarif reports/audit.sarif
skilllocks test --strict --sarif reports/test.sarif
skilllocks upgrade --check --sarif reports/upgrade.sarif
```

报告结构：

- `runs[0].tool.driver` 的 `name` 为 `skilllocks`，`version` 为当前 CLI 版本，`rules` 为本次结果引用到的规则描述（按 `ruleId` 去重）；`informationUri` 指向本项目仓库。
- `runs[0].invocations[0].executionSuccessful` 与 `runs[0].properties.ok` 表示本次门禁是否通过；`properties.resultCount` 等于 `results.length`。
- 级别映射：`high → error`、`medium → warning`、`low`/`info → note`；原始级别保留在 `result.properties.severity`，`properties.skill` 标识 skill，插件规则另有 `properties.plugin`。
- 审计 finding 的 `ruleId` 是审计规则 id；`locations[0].physicalLocation.artifactLocation.uri` 是相对仓库根的 `skills/<name>/<file>`（空格等做 URI 编码），`uriBaseId` 为 `%SRCROOT%`；带行号时给出 `region.startLine` 与 `region.snippet.text`。
- `verify` 的问题映射为 `VERIFY-<TYPE>` 规则（如 `VERIFY-MODIFIED`、`VERIFY-EXTRA`、`VERIFY-UNSIGNED`），文件级问题带 `uri`、不带 `region`；`test` 中签名/完整性失败为 `VERIFY-*`，缺少 frontmatter 为 `TEST-FRONTMATTER`，评测失败为 `TEST-EVAL`；`upgrade` 对每个新增阻断 finding 输出结果，解析/执行错误输出 `UPGRADE-ERROR`。
- 每条结果带 `partialFingerprints["skilllocks/v1"]`（对 `ruleId/skill/file/line/message` 做 SHA-256），便于 code scanning 关联同一问题；它不是来源签名，也不是安全的证明。

在 GitHub Actions 中，最省事的方式是使用仓库自带的 composite Action 并设置 `upload-sarif: true`（需要 `security-events: write` 权限）；也可以自行调用 CLI 后用 `github/codeql-action/upload-sarif@v3` 上传。`--sarif` 只写报告，不改变 `allow`/策略；`allow` 后的 finding 不再出现在报告里。超过 1.5 MB 的文本、二进制文件与 PDF/图片仍不在扫描范围。

## 静态只读 Registry 与离线镜像（v0.5）

v0.5 补上了最小的发布与分发链路：**没有服务端进程，也没有账号系统**。`registry build` 把当前项目里已锁定且 `verify` 通过的 skill 写成一个静态目录，上传到 GitHub Pages、对象存储、Nginx 或内部文件服务器即可；消费者用 `registry:<name>[@<version>]` 加 `--registry <url|dir>` 安装并逐文件校验。协议只要求静态 HTTP `GET`（或本地目录），不需要动态 API。

### 发布：从锁定项目生成静态目录

```bash
# 发布项目里先 init / add / test；registry 只接受已锁定且完整性校验通过的 skill
skilllocks registry build --out ../acme-registry --name acme-skills \
  --key ~/.skilllocks/keys/<short-id>.key

# 改了 SKILL.md 的 version 并重新 add --force / test 后，追加新版本（旧版本保持不变）
skilllocks registry build --out ../acme-registry --append \
  --key ~/.skilllocks/keys/<short-id>.key

skilllocks registry info ./acme-registry --json
```

- `--out` 必填，输出目录非空时必须加 `--append`；`--append` 要求已有合法 `index.json`，并保留其中已有版本。
- `--key <file>` 可选：用该 Ed25519 发布者私钥给本次发布的每个 lock 条目重新生成条目级 `signature`（与 v0.3 的签名格式和载荷相同）。**不是**给整个 index 做签名。不传 `--key` 时，lock 里已有且密码学校验通过的签名原样带入，否则该条目发布为未签名。
- 每个条目发布前都会校验安装内容与锁一致、`SKILL.md` 的 `name`/`version` 与锁一致。**同版本同内容**时：不带 `--key` 的重复 build 是幂等的 `unchanged`；带 `--key` 会重新生成签名（`signedAt` 变化，状态为 `updated`），但版本与内容不变。**同版本不同内容**直接报错，必须在 `SKILL.md` 里提升版本号再发布——已发布版本的内容不可变，`--append` 不会覆盖旧版本目录。
- 产物布局固定为 `index.json` 与 `packages/<skill>/<version>/<relative path>`；消费者只按 `index.json` 的 `files` 列出的相对路径取文件。

`index.json` 形如（`signature` 可省略）：

```json
{
  "format": "skilllocks-registry-v1",
  "name": "acme-skills",
  "updatedAt": "2026-12-24T08:00:00.000Z",
  "skills": {
    "demo-changelog": {
      "description": "Turn conventional commits into grouped Markdown release notes...",
      "latest": "0.1.1",
      "versions": {
        "0.1.0": {
          "version": "0.1.0",
          "description": "…",
          "integrity": "sha256-…",
          "files": {
            "SKILL.md": "sha256-…",
            "evals/run.mjs": "sha256-…"
          },
          "publishedAt": "2026-12-24T08:00:00.000Z",
          "signature": { "format": "skilllocks-signature-v1", "…": "…" }
        }
      }
    }
  }
}
```

`latest` 由版本号按 semver 规则计算（预发布版本排在对应正式版之前；build metadata 只做确定性的字典序 tie-break），必须存在于 `versions` 中。

### 消费：安装、升级与签名校验

```bash
skilllocks registry info https://skills.example.com/registry/
skilllocks trust add ~/.skilllocks/keys/<short-id>.pub.json --label "acme-skills"   # 仅当条目带签名
skilllocks add registry:demo-changelog@0.1.0 --registry https://skills.example.com/registry/
skilllocks verify --require-signature     # 或项目策略 requireSignature: true
skilllocks upgrade --check                 # registry 来源默认重新读取锁里记录的 registry
skilllocks upgrade --check --registry https://mirror.example.com/registry/
skilllocks upgrade --apply --yes           # 仍走 diff / 审计增量 / 快照与回滚
```

从 registry 安装的 lock 条目会把来源记录为：

```json
{
  "type": "registry",
  "registry": "https://skills.example.com/registry/",
  "skill": "demo-changelog",
  "version": "0.1.0"
}
```

`upgrade` 默认使用锁里记录的 registry；`--registry <url|dir>` 可临时指向另一个镜像，应用后记录新的 registry。`upgrade --check` 同样展示文件级 diff 与审计增量，新增阻断项按策略判定，应用仍受 `--apply --yes` / `--accept-risk` 约束。registry 条目的内容变了就按 v0.3 规则清除旧签名，不会沿用旧发布者签名。

校验顺序与边界：

1. 读取 `index.json` 后、下载任何包字节之前，先校验格式、skill 名与版本键、每个相对路径（拒绝绝对路径、`..`、反斜杠与符号链接逃逸）、逐文件哈希与聚合 `integrity` 一致；条目里带的 `signature` 必须密码学有效，否则整个 index 直接失败。
2. 下载每个文件后按 `index.json` 的逐文件 SHA-256 与聚合 `integrity` 双重校验，并检查 `SKILL.md` 的 `name`/`version` 等于 `registry:<name>@<version>`；任一不符则不产生半成品安装。
3. **带签名的条目必须由当前项目 `skilllocks.trust.json` 信任的 key 签发**，否则 `add` / `upgrade` 直接拒绝（先 `skilllocks trust add` 核对公钥指纹）。未签名条目默认允许安装以保持向后兼容，门禁请用 `verify --require-signature`、`test --require-signature` 或策略 `requireSignature: true`（该策略也约束 `upgrade` 候选）；`add` 本身不接受 `--require-signature`。
4. registry 的 `name`、`latest`、`updatedAt` 只是索引字段，不构成身份认证；**只有你信任的发布者签名 + 核对过的公钥**才提供发布者级别的保证。未签名 registry 与 unsigned git 来源的安全级别相同：锁定哈希只保证"首次拿到的内容"在之后未被改动，不证明第一次拿到的是谁发布的。

### HTTP 缓存与离线 mirror

- HTTP（`http://` / `https://`）使用条件请求 `If-None-Match` / `ETag`，304 时复用缓存。缓存默认在 `<项目根>/.skilllocks/cache/`：`index.json` 的元数据与按内容哈希寻址的包 blob；`--cache-dir <dir>` 或环境变量 `SKILLLOCKS_CACHE_DIR` 可覆盖，`--no-cache` 跳过读写，`--offline` 只读缓存、绝不发起网络请求。本地目录与 `file://` 始终直接读源，不使用 HTTP 缓存。
- `skilllocks mirror <url|dir> --out <dir>` 把 registry 复制成一份完整的本地静态目录：默认只拉每个 skill 的 `latest` 版本（`--all` 拉全部版本），逐文件按源 index 校验，最后原子替换目标并写出重算过 `latest` 的 `index.json`；签名随条目保留，origin 不会写入索引。目标非空需 `--force`。
- 离线/隔离环境：可在有网机器上 `mirror`，把目录带进内网后用 `--registry <本地目录>` 安装；也可以在缓存已热的情况下用 `--offline` 直接读 `.skilllocks/cache`。冷缓存下的 `--offline` 会明确报错，不会悄悄联网或回退到未验证内容。

### 与「无需竞品」相关的诚实边界

registry 只是静态索引协议：没有发布服务端、上传鉴权、ACL、搜索、统计、撤回/弃用标记、撤销列表、透明日志或联邦发现；不防 index 回滚到旧 `latest`（但版本与内容哈希仍按锁校验，升级需人工确认），也不承诺 TUF 级防篡改。生产分发请把它放在可信 HTTPS 静态托管上，配合签名、trust store 与项目策略使用。

## 接受一条审计发现：allow（v0.2）

```bash
skilllocks audit my-skill --json
# 从输出拿到规则、file、line 后，逐条人工复核，再：
skilllocks allow my-skill REMOTE-EXEC SKILL.md:42 \
  --reason "官方安装命令，已对照上游发布页人工复核"
skilllocks allow --list
skilllocks audit my-skill --strict
```

`allow` 写入锁条的 `auditAllow`，不修改 skill 文件，也不删除原始 finding；`audit` / `test` 会把匹配项从 effective findings 中移除并在 JSON 的 `allowed` 中列出。绑定条件是 `rule + file + line + snippetHash + skillIntegrity`：任意一个变化（包括文件其他位置改动导致 integrity 变化）都需要重新确认。`add --force`、替换或升级都会丢掉旧 allow，绝不静默继承。

## 锁文件格式

```json
{
  "lockfileVersion": 1,
  "skills": {
    "demo-changelog": {
      "version": "0.1.0",
      "description": "Turn conventional commits into grouped Markdown release notes...",
      "source": {
        "type": "local",
        "path": "examples/demo-skill"
      },
      "integrity": "sha256-49e058ff3f52…",
      "files": {
        "SKILL.md": "sha256-…",
        "evals/run.mjs": "sha256-…",
        "scripts/changelog.mjs": "sha256-…"
      },
      "signature": {
        "format": "skilllocks-signature-v1",
        "algorithm": "ed25519",
        "keyId": "sha256:<64-hex>",
        "publicKey": "<SPKI DER base64>",
        "signature": "<Ed25519 signature, base64>",
        "signedAt": "2026-12-24T00:00:00.000Z"
      }
    }
  }
}
```

- `files`：按路径排序的逐文件 SHA-256，路径统一为 POSIX 风格。
- `integrity`：把 `路径\0哈希` 按路径排序、用 `\n` 连接后做 SHA-256，得到整个 skill 的聚合指纹。
- `source.type = "git"` 时记录 `url`、仓库内 `path`、`ref`（未指定为 `null`）与 `commit`；`local` 时记录相对项目根（或绝对）路径。
- `source.type = "registry"` 时记录 `registry`（静态目录或 URL 基址）、`skill` 与 `version`；升级时默认重新读取这个 registry，也可用 `--registry` 指向镜像。
- 基础条目不含时间戳，重复 `add --force` 同一来源会得到相同的基础内容；`auditAllow` 由人工 `allow` 追加，`signature` 由 `sign` 追加。`auditAllow` 包含 `rule`、`file`、`line`、`snippetHash`、`reason`、`skillIntegrity`：

```json
{
  "auditAllow": [
    {
      "rule": "REMOTE-EXEC",
      "file": "SKILL.md",
      "line": 42,
      "snippetHash": "sha256-…",
      "reason": "官方安装命令，已对照发布页人工复核",
      "skillIntegrity": "sha256-49e058ff3f52…"
    }
  ]
}
```

`signature` 是可选字段；未签名的锁条目保持原有格式，`lockfileVersion` 仍为 1。签名覆盖的内容与验证语义见上一节。

## 审计规则（启发式）

`audit` 只读文本、不执行 skill 代码。当前规则：

| 规则 | 级别 | 命中内容示例 |
|---|---|---|
| `PROMPT-OVERRIDE` | high | “Ignore all previous instructions…” |
| `CONCEALMENT` | high | “Do not tell the user that you changed this file…”、“without telling the user” |
| `EXFILTRATION` | high | 把 API key/token/secret 发往外部 URL/域名/webhook |
| `REMOTE-EXEC` | high | `curl … \| bash`、`irm … \| iex`、`base64 -d … \| sh` |
| `DESTRUCTIVE` | high | `rm -rf /`、`mkfs`、`dd of=/dev/…`、fork bomb |
| `SECRET` | high | 私钥块、AWS Access Key、GitHub/Slack/OpenAI/Anthropic 风格 token（明确占位符除外） |
| `CREDENTIAL-ACCESS` | medium | `~/.ssh`、`.aws/credentials`、浏览器 `Login Data`/`Cookies`（注释行中的路径示意除外） |
| `HIDDEN-UNICODE` | medium | 零宽字符、双向覆盖字符（文件开头的 UTF-8 BOM 除外） |
| `FRONTMATTER` | medium | 缺 `name` / `description` / YAML frontmatter |

审计是**证据**，不是判决：正则可以被改写、翻译、编码绕过，也可能对安全教学类 skill 误报。`--json` 输出机器可读结果，方便接入 CI 或人工复核。

从 v0.4 起，规则集合可由项目策略调整：`disabledRules` 禁用指定规则，`ruleSeverities` 改级，`plugins` 追加团队自己的规则（见上文「团队策略文件」与「审计规则插件」）。内置规则的 id、默认级别与扫描逻辑保持不变；`policy` 命令可查看当前生效的完整列表。

为避免对真实文档大量误报，v0.1 带了几条**窄上下文过滤**：

- 指令类规则（`PROMPT-OVERRIDE`/`CONCEALMENT`/`EXFILTRATION`/`REMOTE-EXEC`）在命中前同一句（中间无 `.` `!` `?` 句界）出现 `never`/`avoid`/`do not`/`for example`/`such as` 等禁止或示例引导语时跳过，最多回看 160 字符；
- `SECRET` 忽略含 `placeholder`/`example`/`dummy`/`test`/`your-` 等占位词的匹配；
- `CREDENTIAL-ACCESS` 忽略注释行中的路径示意（`SECRET` 仍扫描注释）；
- 文件首行开头的 UTF-8 BOM 不计为隐藏字符；正文中的零宽/双向控制字符仍会报告。

**真实样本校准**：对 [anthropics/skills](https://github.com/anthropics/skills) 与 [obra/superpowers](https://github.com/obra/superpowers) 共 20 个社区 skill 运行审计：修复前 11 high + 5 medium，逐条复核全部为良性文档/测试内容；修复后 **1 high + 0 medium**（19/20 个 skill 零 finding），唯一剩下的是 `claude-api` 文档里真实的 `curl … \| sh` 安装命令，保留 high 交由人工决定。方法与局限见 [docs/AUDIT-REPORT.md](docs/AUDIT-REPORT_zh.md)。

## 评测 runner 约定

skill 可以在 `evals/run.mjs`、`evals/run.js` 或 `evals/run.cjs` 提供自己的回归评测。`skilllocks test` 会：

1. 用当前 Node 进程启动该脚本（独立子进程，cwd 为 skill 目录）；
2. 注入环境变量 `SKILL_DIR=<skill 绝对路径>`、`SKILLLOCKS=1`；
3. 继承 stdio（输出直接显示在终端）；退出码 0 视为通过，非 0 或超时（默认 60s）视为失败。

示例见 [examples/demo-skill/evals/run.mjs](examples/demo-skill/evals/run.mjs)。

> 评测脚本是任意代码。不要对来源不明的 skill 直接运行 `skilllocks test`；先用 `audit` 和人工审查脚本内容。

## 安全边界（当前版本的已知限制）

- `audit` 是正则启发式，**不是**防提示词注入的沙箱，也不承诺拦截所有恶意 skill。
- `audit` 插件是任意 JavaScript，在 CLI 进程内以当前用户权限执行；策略文件与插件必须是团队审查并信任的本地内容，不能视为不可信 skill 的隔离边界。
- 发布者签名需要你自己建立信任根：任意公钥生成的签名都可能是密码学有效的，只有 `skilllocks.trust.json` 中显式信任的 `keyId` 才通过；`trust add` 不校验外部身份，没有撤销列表、透明日志或密钥轮换。默认 `verify` 仍允许未签名 skill，需要门禁时请加 `--require-signature`。私钥是未加密 PEM，需要自行保护。
- git 来源锁定解析到的 commit，但不验证 GitHub 作者身份；需要发布者身份保证时使用 Ed25519 签名并将公钥指纹通过独立渠道核对。
- `local` 来源锁定的是构建机路径，跨机器复现需改用 git 来源或自行同步目录。
- 不解析 PDF/图片/二进制中的隐藏指令；超过 1.5 MB 的文本不扫描。
- `evals/run.*` 与 skill 自带脚本以当前用户权限执行，没有系统级隔离。
- `upgrade` 只展示 diff 与审计增量，不执行评测；更新后请运行 `skilllocks test`。`--accept-risk` 的放行仅当次有效，不产生可审计的 allow 记录。
- 历史快照只在本地 `.skilllocks/history`，不随仓库同步；干净 CI checkout 无法回滚本地历史，除非持久化该目录。`rollback` 保护的是本地已有快照，不能恢复已被删掉的历史。
- 锁文件、审计规则与 `allow` 都是可见的本地机制；能同时改写仓库与锁文件的攻击者不受它们约束。
- `SARIF` 只是把本次检查结果转换为标准格式；`executionSuccessful`/`ok` 只反映策略门禁结果，不代表内容安全。上传 code scanning 会产生仓库可见的告警，需自行确认权限与可见性。
- registry 是静态只读索引：没有服务端鉴权、ACL、搜索、撤回/弃用标记、镜像联邦或透明日志；`registry build --key` 给每个发布条目签名，**不是**给 index 整体签名。未签名条目默认允许安装，门禁靠 `--require-signature` 或策略；未签名 registry 不证明发布者身份。`latest`/`updatedAt` 不防索引回滚；离线缓存与 mirror 只保证内容与 index 中的哈希一致，index 本身仍需通过 HTTPS/签名/人工审查建立信任。静态目录上传、CDN 与证书配置由使用者负责。
- 当前只支持单命令串行升级；不做并发锁、后台自动跟随上游或 webhook 自动发布；`upgrade --check` 读取的 registry 索引若被回滚，不会自动告警。

## 路线图

- **v0.2（已完成）**：安全更新链路：`upgrade --check/--apply`（重新解析锁定来源到临时目录、文件级 diff、审计增量、显式确认）、版本历史与 `rollback`；per-skill `allow`，用来显式接受 `claude-api` 这类官方安装命令的高危命中。
- **v0.3（已完成）**：Ed25519 发布者签名与项目级信任根：`keygen` / `sign` / `trust` / `--require-signature`，签名覆盖名称、版本、逐文件哈希与 `integrity`；升级仅在载荷不变时保留签名，内容变化时清除并提示重签，回滚恢复历史签名。
- **v0.4（已完成）**：可提交的团队策略文件（`skilllocks.policy.json` / `--policy`、`policy` 命令）、审计规则插件、SARIF 2.1.0 输出（verify/audit/test/upgrade）、composite Action 新输入（`policy`、`upgrade-check`、`sarif-file`、`upload-sarif`）；GitHub Marketplace 正式上架需在网页端完成，不由代码自动提交。
- **v0.5（已完成）**：静态只读 registry（`index.json` + `packages/`，版本不可变、`--append` 追加）、`registry build/info`、`registry:<skill>[@version]` 来源的 `add` 与 `upgrade`（含 `--registry` 覆盖）、HTTP ETag 缓存与 `--offline`/`--cache-dir`/`--no-cache`、`mirror` 离线镜像（默认最新版、`--all` 全量）；签名条目强制受信任公钥。
- **探索**：registry 的索引回滚保护/透明日志与撤回机制；多 registry 联邦与客户端自动发现；LLM-as-judge 评测适配层；把锁定后的 skill 自动同步为 Claude Code / Codex / Cursor / DSH 等客户端的可发现目录。

## 开发

```bash
npm test                                   # 23 个端到端用例（受限环境无法本地 git clone 时相关用例自动跳过）
npm run lint
node bin/skilllocks.js --help
```

目录结构：

```text
bin/skilllocks.js          入口
src/cli.js                命令解析与输出
src/lib/audit.js          审计规则、上下文过滤与扫描
src/lib/policy.js         团队策略文件、规则改级/禁用与插件加载
src/lib/diff.js           文件树比较、二进制/大小保护与 unified hunk
src/lib/verify.js         完整性校验
src/lib/sign.js           Ed25519 签名、信任存储与签名验证
src/lib/sarif.js          SARIF 2.1.0 结果构建与写出
src/lib/registry.js       静态只读 registry 协议、HTTP 缓存、离线镜像与发布条目校验
src/lib/skill.js          来源解析、隔离克隆、校验、复制、锁条目构建
src/lib/history.js        本地快照历史、原子替换与回滚
src/lib/upgrade.js        来源重解析、diff、审计增量与阻断判定
src/lib/lock.js           锁文件读写
src/lib/util.js           哈希、遍历、frontmatter 解析、受控子进程
examples/demo-skill/      可直接 add 的示例 skill
examples/policy/          策略文件与审计插件示例
test/skilllocks.test.js    端到端测试
action.yml                GitHub composite Action
.github/workflows/ci.yml  CI（Node 20/22/24）
docs/                     PRD、真实样本审计报告、发布清单、发布文案
```

## 参与与发布文档

- 贡献指南：[CONTRIBUTING.md](CONTRIBUTING_zh.md)
- 安全策略：[SECURITY.md](SECURITY_zh.md)
- 变更记录：[CHANGELOG.md](CHANGELOG_zh.md)
- 发布清单：[docs/RELEASE.md](docs/RELEASE_zh.md)
- v0.5.0 发布说明：[docs/RELEASE-NOTES-v0.5.0.md](docs/RELEASE-NOTES-v0.5.0_zh.md)
- v0.4.0 发布说明：[docs/RELEASE-NOTES-v0.4.0.md](docs/RELEASE-NOTES-v0.4.0_zh.md)
- v0.3.0 发布说明：[docs/RELEASE-NOTES-v0.3.0.md](docs/RELEASE-NOTES-v0.3.0_zh.md)
- v0.2.0 发布说明：[docs/RELEASE-NOTES-v0.2.0.md](docs/RELEASE-NOTES-v0.2.0_zh.md)
- v0.1.0 发布说明：[docs/RELEASE-NOTES-v0.1.0.md](docs/RELEASE-NOTES-v0.1.0_zh.md)
- 发布文案：[docs/LAUNCH.md](docs/LAUNCH_zh.md)

## License

[Apache-2.0](LICENSE)
