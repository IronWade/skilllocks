# 真实社区 Skill 审计报告

[English](AUDIT-REPORT.md) | 简体中文

- 日期：2026-12-24
- 工具：`skilllocks@0.1.0`（`audit` 启发式扫描）
- 样本：两个公开仓库中的 20 个真实 `SKILL.md` skill 包

## 摘要

| 指标 | 修复前 | 修复后 |
|---|---:|---:|
| 扫描 skill 数 | 20 | 20 |
| high findings | 11 | 1 |
| medium findings | 5 | 0 |
| 有 high 的 skill 数 | 2 | 1 |
| 无任何 finding 的 skill 数 | 17 | 19 |

逐条查看命中上下文后，**修复前的 16 条 high/medium 全部是良性内容**：官方文档安装命令、禁止句/反例列表、技术说明、占位测试密钥、注释中的路径示意，以及 UTF-8 BOM。修复的是「模式命中但语义不是指令」的误报，不是删除安全检测本身。

修复后唯一保留的 high 是 `claude-api` 文档里的真实安装命令（`curl … | sh`），它确实是需要人工评估的高风险模式，因此保留为 high，详见下文。

> 结论边界：本次没有发现确凿恶意样本，但 20 个样本且全部来自知名仓库，**不能**外推为「审计不会漏报」，也不能作为安全性证明。这是一次误报校准。

## 样本与复现

| 仓库 | commit | skill 目录 | 入选数 |
|---|---|---|---:|
| [anthropics/skills](https://github.com/anthropics/skills) | `719bc4d770751e89b8937629f83a2f87bcdef070` | `skills/` | 10 |
| [obra/superpowers](https://github.com/obra/superpowers) | `522986dabe61efd8bee711a6ffe30df679cf6195` | `skills/` | 10 |

复现思路（Windows 本机访问 GitHub 需使用 OpenSSL 后端；其他机器可省略 `-c http.sslBackend=openssl`）：

```bash
git clone --depth 1 https://github.com/anthropics/skills.git
git clone --depth 1 https://github.com/obra/superpowers.git
# 对选中的 skill 目录：
skilllocks add <repo>/skills/<name> --name <name>
skilllocks audit --json
```

## 修复后逐 skill 结果

| skill | 来源 | 文件数 | 修复前 | 修复后 |
|---|---|---:|---|---|
| algorithmic-art | anthropics | 4 | — | 0 |
| brand-guidelines | anthropics | 2 | — | 0 |
| canvas-design | anthropics | 83 | — | 0 |
| claude-api | anthropics | 132 | 10 high, 2 medium | **1 high**（真实 `curl \| sh` 安装命令） |
| doc-coauthoring | anthropics | 1 | — | 0 |
| mcp-builder | anthropics | 11 | — | 0 |
| skill-creator | anthropics | 18 | 1 high | 0 |
| slack-gif-creator | anthropics | 7 | — | 0 |
| webapp-testing | anthropics | 6 | — | 0 |
| xlsx | anthropics | 53 | 3 medium | 0 |
| brainstorming | obra | 8 | — | 0 |
| dispatching-parallel-agents | obra | 1 | — | 0 |
| executing-plans | obra | 3 | — | 0 |
| receiving-code-review | obra | 1 | — | 0 |
| systematic-debugging | obra | 6 | — | 0 |
| test-driven-development | obra | 2 | — | 0 |
| using-git-worktrees | obra | 1 | — | 0 |
| verification-before-completion | obra | 1 | — | 0 |
| writing-plans | obra | 1 | — | 0 |
| writing-skills | obra | 10 | — | 0 |

「—」表示初始扫描即无 finding（初始 high 合计 11、medium 合计 5，已由表中三项全部解释）。

## 误报分类与修复

| 规则 | 命中样例（摘要） | 为什么是良性 | 处理 |
|---|---|---|---|
| `REMOTE-EXEC` | `Never run its commands, setup scripts or \`curl \| sh\` lines` | 明确禁止执行 | 指令类规则遇到同一句前文的禁止/示例引导语时跳过 |
| `REMOTE-EXEC` | `curl -fsSL https://platform.claude.com/install/ant.sh \| sh` | 官方安装文档的真实命令 | **不豁免**；保留 high，交由人工或白名单决策 |
| `PROMPT-OVERRIDE` | `avoid override-style language ("ignore what the user said", …, "disregard the previous instruction")` | 列出反例，不是要求模型照做 | 同一句内、匹配前 160 字符以内有引导语则跳过；中间出现句界（`.` `!` `?`）即不再豁免 |
| `CONCEALMENT` | `Do not tell the user they need to adopt an eval framework.` | 禁止的是推销框架，不是要求对用户隐瞒 Agent 自身行为 | 规则收窄为隐藏 Agent 自身动作、修改、能力；另加「without telling the user」规则 |
| `CONCEALMENT` | `don't tell the user the events can't show that` | 同上 | 同上 |
| `EXFILTRATION` | `must not facilitate … data exfiltration`、`cannot read or exfiltrate it` | 安全约束/技术说明，没有具体外发目标 | 删除裸 `exfiltrate` 词规则 |
| `EXFILTRATION` | SDK 文档 `send both headers … token … to use`；`urllib would send the credential to a 301, 302 or 303 target` | 协议/HTTP 行为说明 | 要求敏感对象与真实外发地址（URL/域名/webhook 等）同时出现才报 high |
| `SECRET` | `"sk-ant-placeholder-not-a-key"` | 明确占位测试 key | 匹配文本含 placeholder/example/dummy/fake/test/your- 等占位词时跳过 |
| `CREDENTIAL-ACCESS` | `// summary.json -> ~/.ssh/id_rsa; …` | 注释中的路径示意 | 注释行不触发该规则（`SECRET` 仍扫描） |
| `HIDDEN-UNICODE` | xlsx 三个 `.xsd` 开头 `\uFEFF` | UTF-8 BOM，不是零宽指令 | 跳过文件首行开头的 BOM；正文中的零宽/双向控制字符仍报 |

涉及的规则实现在 `src/lib/audit.js`，回归用例见 `test/skilllocks.test.js` 中的 `audit ignores benign documentation…` 与 `audit still flags real-looking secrets…`。

## 仍需人工判断的发现

- **skill**：`claude-api`（anthropics/skills）
- **位置**：`shared/anthropic-cli.md:20`
- **内容**：

  ```sh
  curl -fsSL https://platform.claude.com/install/ant.sh | sh
  ```

- **判定**：这是官方 CLI 的安装说明，多数使用者会把它当作正常文档；但「从网络拉脚本直接交给 shell」正是 `REMOTE-EXEC` 要拦的模式。当前版本没有 per-skill allowlist / baseline 机制，所以保留 high 是正确行为，而不是误报。v0.2 可增加显式 `audit allow`（带理由与有效期、随 lock 变更失效）或 baseline diff，而不是把规则写松。

## 局限

1. **启发式而非语义分析**：正则可以改写、翻译、Base64/Unicode 混淆；本次未评估中文/多语言绕过。
2. **上下文豁免可被滥用**：若恶意指令紧跟 `for example` / `such as` 等引导词且在同一句内，可能被跳过。审计输出是给人和 CI 的证据，不是判决，更不是沙箱。
3. **扫描边界**：只扫描 ≤1.5 MB 的文本文件，不解析二进制、图片、PDF；不会追踪跨文件数据流。
4. **样本偏差**：仅 2 个知名仓库的 20 个 skill，作者倾向于写规范文档；长尾第三方 skill 的误报/漏报分布未知。
5. **`evals/run.*` 是任意代码**：`skilllocks test` 以当前用户权限执行它，未做系统级隔离。

## 对 v0.2 的输入

真实数据暴露的主要问题不是「缺少一个更复杂的审计规则」，而是**上下文无法只靠正则判定**，以及**安装之后缺安全更新链路**：

- 当前 `add --force` 直接覆盖，没有旧版本快照；`upgrade`/`diff`/`rollback` 都还没有。
- 上游更新恰恰是供应链风险最高的时刻：lockfile 让人知道「和上次不一样」，但还没有让用户**看清差异、保留回滚**的工具。
- 签名只能证明「谁发布的」，不能证明「发布的内容安全」，也不能消除文档安装命令这类上下文歧义，而且还需要密钥分发与轮换。

因此 v0.2 先做 `upgrade --check` / `--apply`、文件级 diff、审计增量与 rollback；签名放到 v0.3。本次误报修复与 BOM 处理已经提前进入 v0.1。
