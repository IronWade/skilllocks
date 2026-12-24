# skilllocks 产品说明（PRD）

> 版本：v0.5 · 2026-12-24 · 状态：v0.1.0–v0.4.0 已发布到 GitHub 与 npm；v0.5.0 静态只读 registry、离线 mirror 与缓存已实现并通过本地测试，发布流程见 RELEASE.md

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
| **skilllocks** | 统一 open lockfile + 完整性校验 + Ed25519 发布者签名与项目信任根 + 指令级审计（可提交的团队策略与插件）+ 自带评测 runner + 升级前 diff/回滚 + 静态只读 registry/离线 mirror + SARIF/CI 友好 | 不提供托管 registry 服务、账号/搜索/多 registry 联邦；签名是可选能力，默认不强制 |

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

- 不提供托管 registry/marketplace/账号系统（v0.5 交付的是静态只读 registry 产物与离线镜像，不是托管平台）；
- 不自动修改或安装到各客户端技能目录；
- 不提供 LLM-as-judge 评分；
- 不做数字签名（v0.3 已交付可选 Ed25519 签名与项目 trust store）；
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

- 自动跟随上游、后台自动更新、远程搜索/索引发现与多 registry 联邦（v0.5 已交付静态只读 registry 与离线 mirror）；
- 升级时自动运行评测（用户更新后自行 `skilllocks test`）；
- 并发锁、多项目共享历史、远程历史同步；
- 机器可读的 allow 策略文件 / 团队策略（已在 v0.4 以开源 `skilllocks.policy.json` 交付）。

## 5.2 v0.3 已交付：发布者签名与信任根

**问题**：锁文件里的哈希只能回答「安装内容是否等于锁定时记录的内容」，不能回答「这条锁记录由谁认可、是否属于项目信任的发布者」。`git` 来源的 commit、`integrity` 与 `auditAllow` 都可由持有仓库写权限的人改写。

**做**

- `keygen`：生成 Ed25519 密钥对（私钥 PKCS8 PEM、`0600`；公钥描述含 `keyId/algorithm/publicKey/createdAt`，`keyId` 为公钥 SPKI DER 的 SHA-256）。支持 `--out` 与 `SKILLLOCKS_KEY_HOME`。
- `sign`：为已锁定且安装内容 `verify` 干净的 skill 写入可选 `signature`；签名载荷是规范 JSON `{format: "skilllocks-signature-v1", name, version, integrity, files}`（`files` 按路径排序）的 UTF-8 字节。`source`、`description`、`auditAllow` 与 `signedAt` 不在载荷内。
- `trust list/add/remove`：项目级 `skilllocks.trust.json`（`trustVersion: 1`），按 `keyId + algorithm + publicKey` 精确匹配信任公钥；`trust add` 只校验格式与 keyId，不校验外部身份。
- `verify`/`test --require-signature`：强制每个锁条目具有受信任的有效签名。默认兼容旧项目允许未签名条目；但已签名而**无效**或**签名者不受信任**的条目默认即失败（fail-closed）。`verify` JSON 为每个条目输出 `signature: {signed, valid, trusted, keyId}`，未锁定目录为 `null`。
- 升级签名语义：候选内容载荷与当前一致时（如仅 commit 变化）沿用原签名；内容改动时清除旧签名（`signatureCleared`），不把旧发布者签名错误沿用；重签后恢复；`rollback` 连同锁条目恢复旧签名，`allow` 不影响签名有效性。
- composite Action 增加 `require-signature` 输入；README 增加「发布者签名与信任密钥（v0.3）」完整章节与三条限制。

**不做 / 边界**

- 不做身份注册、信任发现、密钥撤销列表、透明日志、可信时间戳、密钥轮换协议或门限签名；从 trust store 移除公钥后旧签名不再受信，但不追溯阻止已应用内容。
- 不加密私钥（文件权限 `0600` 依赖 OS 与用户自行保护）；不改变默认兼容策略（未签名仍放行，除非显式 `--require-signature`）。
- 签名不替代审计、评测或沙箱；能同时改写锁文件与 trust store 的攻击者仍不受本地校验约束，必须通过独立可信渠道核对 `keyId`。

## 5.3 v0.4 已交付：团队策略、审计插件与 SARIF

**问题**：每个团队的"必须拦截"标准不同：有的只要 high 失败，有的要 medium；有的要禁用某条误报规则，有的要给内置规则改级或加入自己领域（部署命令、内部 ticket、数据字段）的检查；CI 需要 SARIF 才能把结果送进 GitHub code scanning。把这些写死在 CLI 参数里既不可提交、也不可评审。

**做**

- 团队策略 `skilllocks.policy.json`（`policyVersion: 1`）：`description`、`failOn`（`high` 默认/`medium`/`low`/`info`/`none`）、`requireSignature`（默认 `false`）、`disabledRules`、`ruleSeverities`、`plugins`（相对项目根，不允许越界/绝对路径）。默认文件在项目根存在即自动启用；`--policy <file>` 显式覆盖并相对项目根解析。未知字段、错误版本/类型、未知规则 id、越界路径、坏插件均直接失败。
- `policy [--policy <file>] [--strict] [--json]`：展示生效策略、来源、`failOn`、是否强制签名、禁用/调级、插件与生效规则列表；`--strict` 只把阈值收紧到至少 `medium`。
- 策略接入 `audit`/`test`/`verify`/`allow`/`upgrade`：`failOn` 决定 audit/test 失败与 upgrade 阻断；`requireSignature` 与 `--require-signature` 取逻辑或；规则增删改级同步作用于 allow 匹配、audit 输出、SARIF 与升级审计增量。
- 审计插件（ESM）：默认导出规则数组或 `{name?, rules}`；规则含 `id`、`severity`（high/medium/low/info）、`message` 与恰好一种匹配方式：`pattern`（+ 可选 `flags` i/m/s/u）、`re`（禁止 g/y）、`test(line, ctx)`（返回 `true`/非空字符串/假值）。`ctx` 为 `{skill, file, line, raw, decoded}`，`line` 是 1 起始行号，`raw` 为原始行，`decoded` 为控制字符可见化文本。与内置或其他插件规则冲突、重复 id、空插件等 fail-closed；finding JSON 带 `plugin` 字段。
- SARIF 2.1.0：`verify`/`audit`/`test`/`upgrade` 均支持 `--sarif <file>`，通过或失败都写出报告，退出码/文本/`--json` 行为不变。报告含 tool driver（name/version/informationUri/去重 rules）、invocations executionSuccessful、properties ok/resultCount、相对 URI（`skills/<name>/<file>`、`%SRCROOT%`、URI 编码）、行号与 snippet、`partialFingerprints["skilllocks/v1"]`（SHA-256）。级别映射 high→error、medium→warning、low/info→note；verify 为 `VERIFY-<TYPE>`，test frontmatter 为 `TEST-FRONTMATTER`、评测为 `TEST-EVAL`，upgrade 新增阻断为规则 id、错误为 `UPGRADE-ERROR`。
- composite Action 新输入 `policy`、`upgrade-check`（只读，默认 false）、`sarif-file`、`upload-sarif`（默认 false，需要 `security-events: write`），新输出 `sarif-file`；README 增补策略、插件、SARIF 与 CI 示例；`examples/policy/` 提供可直接复制的策略与插件示例。
- 测试新增 3 个端到端用例，总数 20（本机 19 通过 + 1 个 git 传输用例在沙箱中自动跳过）。

**明确不做 / 边界**

- 插件是任意 JS，在 CLI 进程内以当前用户权限执行；策略文件与插件必须由团队审查信任，绝不从不可信 skill 包自动加载。插件不提供沙箱、不自动执行评测、不调用 LLM。
- 策略不支持按 skill 覆盖、远程继承、签名或规则包依赖解析；不支持从插件提升为内置规则。
- SARIF 只是结果转换，`ok`/`executionSuccessful` 反映策略门禁而非安全证明；上传 code scanning 的权限与告警可见性由仓库管理员负责。
- Marketplace 正式上架需在 GitHub 网页端完成，代码/发布流程不能替代人工确认。

## 5.4 v0.5 已交付：静态只读 registry、离线镜像与缓存

**问题**：lockfile、签名与策略门禁解决了「装得对不对、谁认可、团队怎么拦」，但分发端仍只有 git：私有/内网环境、严格出网策略或离线 CI 需要一个可托管的只读目录来发布精选 skill；每次 `upgrade --check` 与 `add` 都重新 clone 上游既慢又不可复现。团队需要的不是又一个 SaaS registry，而是一份可放进对象存储/静态站/内网 Nginx 的开放产物。

**做**

- `registry build [project-dir] --out <dir> [--name <name>] [--append] [--key <file>]`：把发布项目里已锁定且校验干净的 skill 打包成静态只读仓库产物：`index.json` + `packages/<name>/<version>/`（按原始相对路径保存文件，不是 tarball）。发布前检查锁文件、安装内容 `verify` 干净、每个 `SKILL.md` 的 frontmatter `name`/`version` 与锁条目一致。版本一经发布不可变：同版本同内容幂等，同版本不同内容冲突失败；`--append` 追加新版本，不改写已有版本；目标是空目录/不存在时可直接构建，非空且无 `--append` 拒绝覆盖。`updatedAt` 仅在内容变化时刷新。
- index 约定字段：`format: "skilllocks-registry-v1"`、`name`、`updatedAt`、`skills[name] = { description, latest, versions }`；`versions[version] = { version, description, integrity, files, publishedAt, signature? }`。`files` 为相对路径到 SHA-256 的映射，`integrity` 与 `files` 一致；条目本身不含 tarball URL 或 semver 元数据。
- 可选 Ed25519 条目签名：`--key <file>` 用给定私钥直接为每个发布条目重新签名（不需要发布项目先 `sign`）；未带 `--key` 时，锁条目已有签名则仅在密码学验签有效时保留，未签名条目允许按 unsigned 发布。签名格式沿用 v0.3 的 `skilllocks-signature-v1`，载荷是规范 JSON `{format, name, version, integrity, files}` 的 UTF-8 字节；`signature` 对象包含 `format/algorithm/keyId/publicKey/signature/signedAt`。这是条目级签名，不是整个 index 的签名。
- 消费端：`skilllocks add registry:<name>[@version] --registry <url|dir>` 把 registry 解析为 `source.type="registry"` 的锁条目并把包文件复制到 `skills/`。`upgrade` 对 registry 来源默认读锁中记录的 registry，可用 `--registry` 覆盖；版本升级使用 `registry:name@version` 语义（精确版本，不做 semver range 解析）。下载条目文件前先按 index 校验结构、签名与聚合哈希；带签名的条目必须通过密码学验证且公钥在**消费者项目**的 `skilllocks.trust.json` 中，签名无效/不受信任直接失败（fail-closed），未签名条目默认允许并在输出中体现 `signed` 状态。写入候选目录后再次校验逐文件 SHA-256 与聚合 integrity，拒绝路径穿越/符号链接与超过大小上限的内容。`add` 本身不接收 `--require-signature`；强制签名用之后的 `verify/test --require-signature` 或策略 `requireSignature: true`（策略同样约束 `upgrade` 候选）。
- `registry info <url|dir> [--offline] [--no-cache] [--cache-dir <dir>] [--json]`：查看 registry 名称、版本与 skill 列表。HTTP 读取 index 使用 ETag 条件请求缓存（`If-None-Match`，304 复用缓存），缓存默认位于 `<项目根>/.skilllocks/cache/`；`--offline` 只允许读缓存，`--no-cache` 跳过读写缓存并做在线请求。
- `mirror <url|dir> --out <dir> [--all] [--force] [--offline] [--no-cache] [--cache-dir <dir>]`：把 registry 镜像成可离线使用的本地静态目录；默认只拉最新版本，`--all` 拉全部版本；目标非空需 `--force`；镜像自身是一个可被 `--registry <dir>` 或静态 HTTP 直接消费的合法 registry。离线缓存不完整时明确失败，不回退静默不完整镜像。
- 测试总数 23（本次发布前本机 23 通过、0 失败；新增 v0.5 用例覆盖本地静态 registry 构建→消费→严格签名验证→离线镜像/缓存，以及版本不可变/冲突/未信任签名 fail-closed）。CI 在 Node 20/22/24 上运行 lint、test 与 CLI smoke。

**明确不做 / 边界**

- 不做托管 registry 服务、账号/权限/SSO、在线发布 API、搜索/排名、评论或交易；产物是静态文件，团队自行托管（对象存储/静态站/内网 Nginx 等）。
- 不做 semver 范围解析、版本撤回/撤销列表、全局命名空间所有权、透明日志、多 registry 联邦或自动发现；`mirror` 只是复制与校验，不是完整 registry 服务器。
- 不加密/托管私钥；`--key` 是条目级重签而非整个 index 的签名，不解决「谁经营这个 registry」的身份问题。签名只证明条目载荷由受信任密钥认可，不替代审计、评测或沙箱；发布者私钥泄露时消费者移除 trust store 公钥即可立即停止信任旧签名，但不会追溯阻止已经应用的内容。
- HTTP 缓存与 mirror 只保证传输/存储后的字节完整性；index 可被托管方整体替换，消费者必须以独立可信渠道核对的公钥/仓库地址作为信任根。`registry` 引用的 URL 本身不提供 TLS 之外的认证，TLS 由部署方负责。
- 不做 LLM-as-judge、不自动运行评测、不自动把 skill 安装到各客户端目录，这些仍遵循前文边界。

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
| 签名选 Ed25519 + 规范 JSON 载荷 | Node 内置 crypto 可直接验证、零运行时依赖；对稳定语义字段排序签名，避免锁文件展示字段或 JSON 空白影响验签。 |
| 签名可选、信任显式且信任库独立 | 旧锁文件与未签名项目无需迁移；`sign` 不等于受信，`trust add` 是明确的人工信任决定，trust store 可随仓库评审。 |
| 已签但无效/不受信任 fail-closed，未签默认兼容 | 只在明确要求 `--require-signature` 时强制覆盖所有 skill；但任何看起来已签名的条目必须真正通过密码学与信任校验，避免「假签名」蒙混。 |
| 升级只在载荷未变时保留签名，回滚恢复原签名 | 签名是发布者对特定内容载荷的认可，不能自动继承到新内容；回滚到被签名过的旧状态应能重新验证。 |
| 策略默认兼容、存在即启用、未知字段报错 | 无策略的旧项目行为完全不变；一旦团队提交策略，希望门禁与 CI 可复现，拼写错误必须显式失败而非静默放宽。 |
| 策略文件随仓库提交、插件为本地 ESM | 与代码一样走 PR 评审、可审计、零依赖；插件用动态 `import()` 直接加载项目模块，不引入 npm 依赖或子进程执行通道。 |
| 插件规则与内置规则共用审计/allow/SARIF 管线 | 团队规则不是二等公民：同样参与扫描、精确 allow、升级增量阻断与标准告警；`ctx.line` 保持 1 起始行号语义便于定位。 |
| SARIF 单独文件输出、退出码不变 | 现有脚本和 `--json` 消费者不受影响；即使门禁失败也写出报告供 code scanning 展示，CI 失败时仍能看到证据。 |
| 上传 code scanning 设为 Action 可选输入（默认 false） | 避免无意中要求 `security-events: write` 或把告警暴露到未预期的仓库可见性；需要时显式开启。 |
| registry 是静态只读目录产物而非托管服务 | 团队可直接把 `index.json` + `packages/` 放进静态站、对象存储或内网 Nginx，零运行时依赖、无账号/计费/数据库，也避免项目自身承担 SaaS 运维与信任面。 |
| registry 条目沿用 v0.3 签名载荷与项目级 trust store | 不为 registry 发明第二套密钥/身份体系；`sign` 过的内容可直接发布，`--key` 只是为条目重签的便利入口；消费者仍需显式 `trust add` 公钥，签名与托管方身份解耦。 |
| 版本不可变、精确版本解析、无自动跟随 | `upgrade --check` 与 diff/审计增量是安全更新链路的前置；隐式跟随 latest 或 semver 范围会让评测与门禁失去确定性，因此 v0.5 只允许显式版本目标。 |
| ETag 缓存与 mirror 产物同构 | `upgrade --check` 反复读取 index 时用条件请求省流量；mirror 把远程 registry 复制为可直接挂载的本地产物，离线/内网 CI 与在线消费共用同一套解析与校验路径。 |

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
- open-core：私有 registry/托管、SSO、审计日志、签名密钥托管、远程策略/规则包分发（开源核心已包含本地团队策略、插件与 SARIF）；
- 企业版售卖对象：已经用 Agent 处理内部代码/数据的平台团队；
- 暂不做：交易抽成、付费墙式社区。

## 10. 风险与缓解

| 风险 | 影响 | 缓解 |
|---|---|---|
| 各客户端推出自己的 lock/skill manager | 被边缘化 | 保持格式开放、可迁移；优先支持多客户端；审计与评测做深。 |
| 审计误报导致用户忽略告警 | 规则失去信任 | 默认仅 high 阻断；`allow` 记录精确豁免与理由；`--json` 可审阅；用 20 个真实 skill 调参。 |
| 审计被轻易绕过 | 虚假安全感 | 文档明示启发式定位；v0.3 签名只解决「谁认可了该载荷」，不解决内容安全；后续加入沙箱/容器执行；不以「扫过即安全」宣传。 |
| 需求不足，用户觉得 git submodule 够用 | 增长停滞 | 用真实投毒/漂移案例和 CI 门禁价值验证；14 天止损。 |
| 执行不可信评测脚本的风险 | 安全事件 | 默认不跑评估；文档警示；后续沙箱/容器运行。 |
| 名称被占用/商标冲突 | 发布受阻 | 原名 `skillpack` 与 npm 已有包 `skillpack@0.1.3` 冲突，v0.1 发布名改为 `skilllocks`（已查 npm 未被占用，GitHub 无同名仓库，目标为 `IronWade/skilllocks`）；商标与域名未查。 |

## 11. 里程碑

- **M1（已完成）**：v0.1 CLI + 端到端测试 + 示例 skill。
- **M2（已完成）**：GitHub 仓库、README 打磨、npm 发布（`skilllocks@0.1.0`）、CI 自测。
- **M3（已完成）**：GitHub Action、真实 20 skill 兼容性测试报告、`upgrade --check/--apply`、`allow`。
- **M4（v0.2 已完成）**：版本历史与回滚、安全增量升级、14 个端到端用例（本沙箱 13 通过 + 1 git 传输用例自动跳过）。
- **M5（v0.3 已完成）**：Ed25519 发布者签名与项目级信任根（`keygen`/`sign`/`trust`/`--require-signature`、升级/回滚签名语义、Action `require-signature` 输入）、3 个新端到端用例（共 17 个，本沙箱 16 通过 + 1 git 传输用例自动跳过）。
- **M6（已完成）**：v0.4 可提交的团队策略文件、审计规则插件化、SARIF 2.1.0 输出与 composite Action 新输入；测试 20 个（19 通过 + 1 个 git 传输用例在沙箱跳过）。GitHub Marketplace 上架仍需网页端操作。
- **M7（v0.5 已完成）**：静态只读 registry（`registry build/info`、`add`/`upgrade` 的 `registry:` 来源、条目级 Ed25519 签名与信任校验）、HTTP ETag 缓存、离线 mirror；3 个新端到端用例（共 23 个，本次发布前本机 23 通过、0 失败）。
- **M8（后续，待真实反馈）**：优先做真实误报/漏报校准、registry 索引回滚保护/撤回机制与更多托管示例，再评估多 registry 联邦、自动发现、沙箱化评测；不先扩平台功能。
