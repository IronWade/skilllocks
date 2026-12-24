# skilllocks

[![npm version](https://img.shields.io/npm/v/skilllocks.svg)](https://www.npmjs.com/package/skilllocks)
[![CI](https://github.com/IronWade/skilllocks/actions/workflows/ci.yml/badge.svg)](https://github.com/IronWade/skilllocks/actions/workflows/ci.yml)
[![node](https://img.shields.io/node/v/skilllocks.svg)](https://www.npmjs.com/package/skilllocks)
[![license](https://img.shields.io/npm/l/skilllocks.svg)](LICENSE)

> Agent Skills 的 lockfile、完整性校验、安全审计与回归评测 —— 在你把 skill 交给 Agent 之前，先把供应链管住。

`skilllocks` 是一个零运行时依赖的 Node.js CLI（Node ≥ 20）。它把散落在 git 仓库、聊天记录和网盘里的 Agent Skill 文件夹，变成可锁定、可验证、可审计、可评测的包。

> 状态：v0.1.0 已发布到 [npm](https://www.npmjs.com/package/skilllocks) 与 [GitHub](https://github.com/IronWade/skilllocks)。

```bash
skilllocks add https://github.com/acme/skills --path skills/code-review
skilllocks verify     # 任何一个字节被改动都会失败
skilllocks audit      # 提示词注入 / 数据外泄 / 危险命令 / 硬编码密钥
skilllocks test       # 完整性 + frontmatter + 审计 + skill 自带评测
```

## 为什么做这个

Agent Skill 不是普通文档，而是**会被 Agent 当成指令执行的内容**，通常还附带可执行脚本。目前 Skills 的流通方式基本是「文件夹 + git clone」，缺三样东西：

1. **可锁定的版本**：上游改了 `SKILL.md` 的一行，行为可能完全不同，但没有任何东西会提醒你。
2. **可验证的完整性**：下载到的 skill 和作者发布的是否一致？CI 里怎么证明？
3. **上线前的门禁**：提示词注入、隐蔽指令、向外部发送密钥、`curl | bash`、硬编码 token，以及一次改动后的能力回归。

`skilllocks` 的答案是：`skills.lock.json`（版本 + 来源 + 逐文件哈希 + 聚合哈希）+ 启发式审计 + 可插拔的评测 runner。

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
```

在 CI 中可直接使用仓库自带的 composite Action：

```yaml
- uses: actions/checkout@v4
- uses: IronWade/skilllocks@v0.1.0
  with:
    cwd: .
    strict: true
```

从 git 仓库添加（`--path` 指向仓库中的 skill 目录；不传时会自动在仓库根及往下两层寻找唯一的 `SKILL.md`）：

```bash
skilllocks add https://github.com/acme/skills --path skills/code-review
skilllocks add git@github.com:acme/skills.git --path skills/code-review --ref v1.2.0
```

项目里会生成：

```text
skills.lock.json          # 锁文件（建议提交到 git）
skills/<name>/            # 安装好的 skill（建议提交，保证 CI 可离线验证）
.skilllocks/               # 暂存区 / 后续版本历史目录（已在 .gitignore）
```

## 命令

| 命令 | 作用 | 失败条件 |
|---|---|---|
| `skilllocks init` | 创建 `skills.lock.json` 与 `skills/` | 锁文件损坏 |
| `skilllocks add <git-url\|dir> [--path <subdir>] [--name <name>] [--ref <ref>] [--force]` | 复制 skill，计算哈希并写入锁文件 | 已存在且未加 `--force`；找不到/多个 `SKILL.md`；符号链接；单文件 > 5 MB 或单 skill > 25 MB |
| `skilllocks list` | 列出已锁定的 skill | — |
| `skilllocks verify [--json]` | 校验每个文件与锁文件一致，并检测未锁定的目录 | 缺失、被改、多出文件、聚合哈希不符、未登记目录 |
| `skilllocks audit [name...] [--strict] [--json]` | 启发式扫描所有文本文件与 frontmatter | 默认存在 high；`--strict` 时 medium 也失败 |
| `skilllocks test [name...] [--strict] [--timeout <ms>]` | 依次执行 verify、frontmatter、audit，以及 skill 自带的 `evals/run.*` | 任一检查失败 |

通用选项：`--cwd <dir>` 指定项目根目录。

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
      }
    }
  }
}
```

- `files`：按路径排序的逐文件 SHA-256，路径统一为 POSIX 风格。
- `integrity`：把 `路径\0哈希` 按路径排序、用 `\n` 连接后做 SHA-256，得到整个 skill 的聚合指纹。
- `source.type = "git"` 时记录 `url`、仓库内 `path` 与 `commit`；`local` 时记录相对项目根（或绝对）路径。
- 锁文件不含时间戳，重复 `add --force` 同一来源会得到完全相同的内容。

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

为避免对真实文档大量误报，v0.1 带了几条**窄上下文过滤**：

- 指令类规则（`PROMPT-OVERRIDE`/`CONCEALMENT`/`EXFILTRATION`/`REMOTE-EXEC`）在命中前同一句（中间无 `.` `!` `?` 句界）出现 `never`/`avoid`/`do not`/`for example`/`such as` 等禁止或示例引导语时跳过，最多回看 160 字符；
- `SECRET` 忽略含 `placeholder`/`example`/`dummy`/`test`/`your-` 等占位词的匹配；
- `CREDENTIAL-ACCESS` 忽略注释行中的路径示意（`SECRET` 仍扫描注释）；
- 文件首行开头的 UTF-8 BOM 不计为隐藏字符；正文中的零宽/双向控制字符仍会报告。

**真实样本校准**：对 [anthropics/skills](https://github.com/anthropics/skills) 与 [obra/superpowers](https://github.com/obra/superpowers) 共 20 个社区 skill 运行审计：修复前 11 high + 5 medium，逐条复核全部为良性文档/测试内容；修复后 **1 high + 0 medium**（19/20 个 skill 零 finding），唯一剩下的是 `claude-api` 文档里真实的 `curl … \| sh` 安装命令，保留 high 交由人工决定。方法与局限见 [docs/AUDIT-REPORT.md](docs/AUDIT-REPORT.md)。

## 评测 runner 约定

skill 可以在 `evals/run.mjs`、`evals/run.js` 或 `evals/run.cjs` 提供自己的回归评测。`skilllocks test` 会：

1. 用当前 Node 进程启动该脚本（独立子进程，cwd 为 skill 目录）；
2. 注入环境变量 `SKILL_DIR=<skill 绝对路径>`、`SKILLLOCKS=1`；
3. 继承 stdio（输出直接显示在终端）；退出码 0 视为通过，非 0 或超时（默认 60s）视为失败。

示例见 [examples/demo-skill/evals/run.mjs](examples/demo-skill/evals/run.mjs)。

> 评测脚本是任意代码。不要对来源不明的 skill 直接运行 `skilllocks test`；先用 `audit` 和人工审查脚本内容。

## 安全边界（当前版本的已知限制）

- `audit` 是正则启发式，**不是**防提示词注入的沙箱，也不承诺拦截所有恶意 skill。
- 尚无签名/发布者身份校验；git 来源只锁定当前 clone 的 commit，不验证作者身份。
- `local` 来源锁定的是构建机路径，跨机器复现需改用 git 来源或自行同步目录。
- 不解析 PDF/图片/二进制中的隐藏指令；超过 1.5 MB 的文本不扫描。
- `evals/run.*` 与 skill 自带脚本以当前用户权限执行，没有系统级隔离。
- 没有 registry、没有版本历史/回滚/升级 diff（见路线图）。

## 路线图

- **v0.2**：安全更新链路（真实样本校准后的最高优先级）：`upgrade --check/--apply`（重新解析 git 来源到临时目录、文件级 diff、审计增量、显式确认）、版本历史与 `rollback`；以及 per-skill `allow`/baseline，用来显式接受 `claude-api` 这类官方安装命令的高危命中。
- **v0.3**：Ed25519 签名与信任密钥（`skilllocks sign` / `trust`），锁文件记录发布者公钥与签名。
- **v0.4**：GitHub Action 正式发布与 Marketplace 上架、PR 中自动 verify + audit + diff、审计规则插件化、SARIF 输出。
- **v0.5**：轻量 registry 协议与只读索引；CI 缓存与离线 mirror。
- **探索**：LLM-as-judge 评测适配层；把锁定后的 skill 自动同步为 Claude Code / Codex / Cursor / DSH 等客户端的可发现目录。

## 开发

```bash
npm test                                   # 9 个端到端用例
npm run lint
node bin/skilllocks.js --help
```

目录结构：

```text
bin/skilllocks.js          入口
src/cli.js                命令解析与输出
src/lib/audit.js          审计规则、上下文过滤与扫描
src/lib/verify.js         完整性校验
src/lib/skill.js          来源解析、隔离克隆、校验、复制、锁条目构建
src/lib/lock.js           锁文件读写
src/lib/util.js           哈希、遍历、frontmatter 解析、受控子进程
examples/demo-skill/      可直接 add 的示例 skill
test/skilllocks.test.js    端到端测试
action.yml                GitHub composite Action
.github/workflows/ci.yml  CI（Node 20/22/24）
docs/                     PRD、真实样本审计报告、发布清单、发布文案
```

## 参与与发布文档

- 贡献指南：[CONTRIBUTING.md](CONTRIBUTING.md)
- 安全策略：[SECURITY.md](SECURITY.md)
- 变更记录：[CHANGELOG.md](CHANGELOG.md)
- 发布清单：[docs/RELEASE.md](docs/RELEASE.md)
- 发布文案：[docs/LAUNCH.md](docs/LAUNCH.md)

## License

[Apache-2.0](LICENSE)
