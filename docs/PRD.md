# skilllocks 产品说明（PRD）

> 版本：v0.2 · 2026-12-24 · 状态：v0.1.0 已发布；v0.2.0 安全更新链路已交付

## 1. 一句话

**Agent Skills 的 npm lockfile + 安全门禁 + 回归评测。** 在你把任何 skill 装进 Agent 之前，lock、verify、audit、test。

## 2. 问题

Skill 正在成为 Agent 的能力分发单位（Anthropic Agent Skills 规范、DSH、ClawHub、各类 `SKILL.md` 仓库）。一个 skill 是「自然语言指令 + 可选脚本/资源」的混合体：

- 指令会被模型当作高优先级上下文执行，**一次投毒就可能变成数据外泄或越权操作**；
- 脚本以用户权限运行，**没有 lockfile 就无法发现上游被篡改**；
- 指令类改动没有明显语法错误，**单元测试与 linter 抓不到能力回归**；
- 团队在 PR 里 review 几十行 Markdown，**缺少可自动化的门禁**。

现有工具各自只覆盖一段：git 解决分发但不解决完整性语义；npm/pnpm 面向 JS 代码而非 Agent 指令；目录扫描器/安全扫描器面向代码漏洞而非提示词注入与隐蔽指令；各客户端的 skill manager 解决安装但不提供统一锁文件与评测。

## 3. 定位与差异化

| 方案 | 能做什么 | 缺什么 |
|---|---|---|
| git clone / submodule | 获取与更新 | 无逐文件完整性语义、无审计、无评测、无漂移检测 |
| npm / pnpm | JS 包管理、lockfile | 不理解 `SKILL.md`、指令安全、提示词注入；需要 registry/包结构 |
| 客户端 skill manager | 本地发现、启用/禁用 | 厂商绑定；通常不做哈希、审计、回归评测 |
| 代码/依赖安全扫描器 | CVE、代码规则 | 不扫描自然语言指令中的隐藏指令与越权语义 |
| **skilllocks** | 统一 open lockfile + 完整性校验 + 指令级审计 + 自带评测 runner + 升级前 diff/回滚 + CI 友好 | 不提供 registry；发布者签名在 v0.3 |

**楔子**：一个格式开放、零依赖、任何 Agent 客户端都能消费的 `skills.lock.json` + 最有价值的官方审计规则包。

## 4. 目标用户与 JTBD

- **个人 Agent 重度用户 / 独立开发者**：从社区装 skill 时想知道「它安全吗、改了什么、还能用吗」。
- **团队 AI 平台/Tools 工程师**：要把精选 skill 以可审计的方式分发到所有成员的 Claude Code / Codex / Cursor / DSH。
- **Skill 作者**：想让自己的 skill 更容易被信任和采用，并有回归测试。

典型任务：

> 当我们把第三方 skill 引入团队 Agent 时，我想在 CI 里锁住版本、拦截危险指令并在升级前看到评测结果，这样我们不必靠人工读几百行 Markdown。

## 5. 基础范围（v0.1，已发布）

**做**

- `add`：支持本地目录、`SKILL.md` 文件、git 地址；自动或 `--path` 定位 skill；`--ref`；`--name`；`--force`。
- 逐文件 SHA-256 + 聚合 integrity；`skills.lock.json` 固定字段、无时间戳。
- `verify`：missing / modified / extra / integrity / unlocked 五类问题。
- `audit`：9 类规则（prompt override、concealment、exfiltration、remote-exec、destructive、secret、credential access、hidden unicode、frontmatter）。
- `test`：verify + frontmatter + audit + 可选 `evals/run.{mjs,js,cjs}` 子进程评测。
- `list`、`init`、`--json`、`--strict`、`--cwd`。
- 安全基线：拒绝符号链接、单文件 5 MB / 单 skill 25 MB 上限、暂存目录 + 原子替换、git 临时 clone 后清理。

**不做（v0.1 明确排除）**

- 不做 registry/marketplace/账号系统；
- 不自动修改或安装到各客户端技能目录；
- 不提供 LLM-as-judge 评分；
- 不做数字签名（留给 v0.3）；
- 不做自动更新/回滚（留给 v0.2，已交付）。

## 5.1 v0.2 已交付：安全更新链路

真实样本校准显示，误报主要来自自然语言上下文，签名解决不了这个问题；上游更新才是供应链最容易出事的时刻。因此 v0.2 优先交付：

**做**

- `upgrade`：默认 `--check`，只读展示；`--apply --yes` 才写入。重新解析锁文件记录来源（git 按记录的 `ref`，local 按记录路径），verify 当前安装，生成本地候选条目。
- 文件级 diff：A/M/D、行数变化、unified hunk；纯 JS 零依赖 LCS；3000 行 / 4M cells / 单 hunk 120 行 / 总 300 行上限；二进制与超限文件仅元数据 + `truncated`；仅换行差异提示。
- 审计增量：`added` / `resolved` / `unchanged`；默认阻断新增 high，`--strict` 阻断新增 medium；`--accept-risk` 仅本次放行，不写 allow。
- 版本历史与回滚：`history` / `rollback`；快照存 `.skilllocks/history/<name>/`，有 action/parent/entry；默认回父快照，`--to` 支持完整 id/唯一前缀；只允许在 verify 干净时回滚；保留分支历史；失败/回滚用 staging+backup 原子替换。
- `allow`：人工复核后接受一条精确发现，写锁条 `auditAllow`；绑定 rule+file+line+snippetHash+skillIntegrity；audit/test 输出 effective 与 allowed；替换/升级不继承。
- `add --force`：旧安装 verify 干净时自动保存 `pre-replace` 快照；旧安装有本地改动时不写入历史，打印警告后按旧行为覆盖。

**不做（留给后续）**

- 签名/发布者身份校验（v0.3）；
- registry/远程发现/自动跟随上游、后台自动更新；
- 升级时自动运行评测（用户更新后自行 `skilllocks test`）；
- 并发锁、多项目共享历史、远程历史同步；
- 机器可读的 allow 策略文件 / 团队策略（open-core 候选）。

## 6. 关键设计决策

| 决策 | 理由 |
|---|---|
| 零运行时依赖、Node ≥ 20、纯 ESM | 供应链工具自身必须好审计、好安装；减少攻击面。 |
| 安装后的 skill 整树入库，锁文件也在仓库 | CI 可离线验证；评审看到全部内容；降低「安装时从网络拉取任意代码」的风险。 |
| 逐文件哈希 + 聚合哈希 | 文件级便于定位改动，聚合指纹便于列表展示与快速比较。 |
| 暂存目录复制后原子 rename | `--force` 失败时不留下半替换的 skill。 |
| 拒绝符号链接 | 避免 skill 目录把工作区外的敏感文件带入哈希树/运行环境。 |
| audit 只读不执行 | 保持 `audit` 可安全用于不可信包；评测执行单独放在 `test`。 |
| 评测 runner 用独立子进程 + 继承 stdio | skill 代码不进入 skilllocks 进程；长任务可实时输出；受限环境也能运行。 |
| git 只读 shallow clone 并记录 commit | 轻量；commit 即不可变标识。`--ref` 可传 tag/分支，最终都解析为 commit。 |
| 错误即非零退出码、`--json` 结构化 | 为 CI/GitHub Action 优先设计。 |
| 更新默认只看、写入必须显式确认 | `upgrade` 默认 `--check`；`--apply` 缺 `--yes` 直接报错；没有后台自动更新。 |
| 阻断看审计增量而非绝对数量 | 老问题不应吓唬人；但 allow 绑定旧 integrity，候选里再次出现需重新复核，不继承。 |
| diff 设硬上限 | 防止超大或二进制文件拖垮终端/内存；超限只展示元数据并标记 `truncated`。 |
| 历史独立于锁文件 | 锁文件保持可提交、确定性；快照与父指针在本地 `.skilllocks/history`，回滚后节点不删，支持分支与再升级。 |
| allow 绑定精确片段与 integrity | 防止改一行后旧豁免继续有效；`--accept-risk` 只是当次放行，不产生持久豁免。 |

## 7. 成功指标（发布后 30 天）

- **北极星**：被锁定的外部 skill 数量（`skills.lock.json` 中的非示例条目）。
- 10 个仓库接入 lockfile + CI；
- 3 个社区 skill 作者接受 PR 加上 `evals/run.mjs`；
- 5 次真实用户访谈（Agent 重度用户/团队平台工程师）；
- 至少 1 次通过 `audit` 在真实社区 skill 发现 high 级别问题（或确认规则误报率）。

## 8. 14 天验证计划

- **第 1–2 天**：发布 v0.1 到 GitHub + npm；写 README、录制 60 秒 demo；发 HN / r/ClaudeAI / r/LocalLLaMA / V2EX / 即刻 / 掘金。
- **第 3–5 天**：手动用 `add` 测试 20 个热门社区 skill，收集 `audit` 误报/漏报，把真实案例写进 README。
- **第 6–8 天**：实现最小 `upgrade --check` diff 原型，收集 5 条 issue 反馈决定是否优先于签名。**实际已交付完整 v0.2.0**：`upgrade --check/--apply`、`history`/`rollback`、`allow`。
- **第 9–12 天**：找 10 个目标用户演示，问「上一次引入第三方 skill 怎么检查的」。
- **第 13–14 天**：复盘：若 14 天内不到 5 个真实用户试用，停止扩展功能，先修正定位/分发。

## 9. 商业模式（后续，不阻塞 v0.1）

- 开源核心（Apache-2.0）+ 采用率优先；
- open-core：团队策略包（`audit --policy`、白名单/黑名单规则、SARIF）、私有 registry/托管、SSO、审计日志、签名密钥托管；
- 企业版售卖对象：已经用 Agent 处理内部代码/数据的平台团队；
- 暂不做：交易抽成、付费墙式社区。

## 10. 风险与缓解

| 风险 | 影响 | 缓解 |
|---|---|---|
| 各客户端推出自己的 lock/skill manager | 被边缘化 | 保持格式开放、可迁移；优先支持多客户端；审计与评测做深。 |
| 审计误报导致用户忽略告警 | 规则失去信任 | 默认仅 high 阻断；`allow` 记录精确豁免与理由；`--json` 可审阅；用 20 个真实 skill 调参。 |
| 审计被轻易绕过 | 虚假安全感 | 文档明示启发式定位；后续加入签名与沙箱执行；不以「扫过即安全」宣传。 |
| 需求不足，用户觉得 git submodule 够用 | 增长停滞 | 用真实投毒/漂移案例和 CI 门禁价值验证；14 天止损。 |
| 执行不可信评测脚本的风险 | 安全事件 | 默认不跑评估；文档警示；后续沙箱/容器运行。 |
| 名称被占用/商标冲突 | 发布受阻 | 原名 `skillpack` 与 npm 已有包 `skillpack@0.1.3` 冲突，v0.1 发布名改为 `skilllocks`（已查 npm 未被占用，GitHub 无同名仓库，目标为 `IronWade/skilllocks`）；商标与域名未查。 |

## 11. 里程碑

- **M1（已完成）**：v0.1 CLI + 端到端测试 + 示例 skill。
- **M2（已完成）**：GitHub 仓库、README 打磨、npm 发布（`skilllocks@0.1.0`）、CI 自测。
- **M3（已完成）**：GitHub Action、真实 20 skill 兼容性测试报告、`upgrade --check/--apply`、`allow`。
- **M4（v0.2 已完成部分）**：版本历史与回滚、安全增量升级、14 个端到端用例（本沙箱 13 通过 + 1 git 传输用例自动跳过）。
- **M5（后续）**：v0.3 Ed25519 签名/信任密钥；v0.4 SARIF、Action Marketplace、审计插件化。
