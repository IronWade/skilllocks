# Changelog

本项目的显著变更记录在此。格式参照 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [0.4.0] - 2026-12-24

团队策略、审计插件与 SARIF：把"哪些问题必须拦截"从 CLI 参数变成可提交、可评审的项目配置，并把结果送进 GitHub code scanning。

### Added

- 团队策略文件 `skilllocks.policy.json`（或 `--policy <file>`，相对项目根目录解析）：`policyVersion: 1`，支持 `description`、`failOn`（`high`/`medium`/`low`/`info`/`none`）、`requireSignature`、`disabledRules`、`ruleSeverities`、`plugins`；未知字段、非法类型/版本/规则引用一律报错。项目根存在默认文件时自动启用；显式 `--policy` 时文件缺失也报错。
- `skilllocks policy [--policy <file>] [--strict] [--json]`：校验并展示生效策略、策略来源、失败阈值、签名要求、禁用/调级规则、已加载插件与生效规则列表；`--json` 输出 `{ok, policyFile, policyFileExists, failOn, policyFailOn, requireSignature, disabledRules, ruleSeverities, plugins, activeRules, rules}`。
- 策略接入所有门禁：`audit`/`test` 使用策略的 `failOn`（`--strict` 只收紧到至少 `medium`，不放宽）；`verify`/`test` 使用 `requireSignature`（与 `--require-signature` 为逻辑或）；`allow` 匹配原始发现时、`upgrade` 计算审计增量/阻断时使用策略规则集合与级别；`verify`/`audit`/`test`/`upgrade` 都接受 `--policy`。
- 审计规则插件：策略 `plugins` 列出相对项目根目录的 ESM 文件（不允许绝对路径或 `..` 跳出项目根），默认导出规则数组或 `{ name?, rules }`。规则必须有 `id`、`severity`（`high`/`medium`/`low`/`info`）、`message`，以及恰好一个匹配方式：`pattern`（+ 可选 `flags`，仅 `i`/`m`/`s`/`u`）、`re`（`RegExp`，禁止 `g`/`y`）、或 `test(line, ctx)`（返回 `true`、非空字符串自定义消息、或假值）。`ctx` 为 `{skill, file, line, raw, decoded}`，`line` 是 1 起始行号。重复 id、与内置规则冲突、空插件、坏正则、非函数 `test` 等 fail-closed；插件命中在 JSON finding 里带 `plugin`。
- SARIF 2.1.0 输出：`verify [--sarif <file>]`、`audit [--sarif <file>]`、`test [--sarif <file>]`、`upgrade [--sarif <file>]`。无论门禁通过还是失败都会写文件（父目录自动创建，退出码与文本/`--json` 行为保持不变）；包含 `tool.driver`（name/version/semanticVersion/informationUri/rules）、`invocations[0].executionSuccessful`、`properties.ok/resultCount`、去重规则描述、`skills/<name>/<file>` 相对 URI（`%SRCROOT%`、URI 编码）、行号/snippet、`partialFingerprints["skilllocks/v1"]`（SHA-256）。级别映射 `high→error`、`medium→warning`、`low`/`info→note`。`verify` 问题为 `VERIFY-<TYPE>`；`test` 的 frontmatter 为 `TEST-FRONTMATTER`、评测为 `TEST-EVAL`；`upgrade` 新增阻断为对应规则 id，执行/解析错误为 `UPGRADE-ERROR`。
- composite Action 新增输入：`policy`、`upgrade-check`（默认 `false`，只运行只读 `upgrade --check`）、`sarif-file`、`upload-sarif`（默认 `false`，为 `true` 时把 test 的 SARIF 上传到 code scanning，需要 `security-events: write`）；新增输出 `sarif-file`。
- 可运行示例 `examples/policy/team-rules.mjs` 与 `examples/policy/skilllocks.policy.json`；README 新增「团队策略文件」「审计规则插件」「SARIF 输出」章节。
- 测试新增 3 个端到端用例（共 20 个；本机 19 通过 + 1 个 git 传输用例因沙箱环境跳过）：策略字段/校验与门禁、插件规则/allow/升级阻断/失败加载、SARIF（verify/audit/test/upgrade、`policy failOn: none`、篡改、签名失败、评测失败、升级新增 finding）。

### Changed

- 无策略文件的旧项目默认行为不变（`failOn: high`、不强制签名、仅内置规则），`skills.lock.json` 与 `lockfileVersion: 1` 未改。
- `package.json` 版本升至 `0.4.0`；lint 增加 `src/lib/policy.js` 与 `src/lib/sarif.js`；keywords 增加 `sarif`、`policy`、`github-action`。
- 审计规则现在可被策略禁用或改级；内置 9 条规则的默认级别与扫描逻辑保持不变。

### Security and limitations

- 策略插件是任意 JavaScript，在 `skilllocks` 进程内以当前用户权限执行（加载策略的命令都会 `import()` 插件）。只加载已审查、受信任的本地插件；插件不是对不可信 skill 的沙箱。
- SARIF 只转换本次检查结果；`ok`/`executionSuccessful` 只反映策略门禁，不代表内容安全。`audit` 仍为启发式，存在漏报/误报；插件与策略的可见性不豁免能同时改写仓库的攻击者。
- 策略文件无法为不同 skill 配置不同阈值；不支持远程策略继承、策略签名或规则包依赖；未做 Marketplace 自动上架，需要在 GitHub 网页端完成。

## [0.3.0] - 2026-12-24

发布者签名与信任根：用 Ed25519 把锁条目绑定到项目显式信任的公钥。

### Added

- `skilllocks keygen [--out <dir>] [--force] [--json]`：生成 Ed25519 发布者密钥对，默认存放在 `~/.skilllocks/keys`（`<keyId 前 16 位>.key` PKCS8 PEM、`<...>.pub.json` 公钥描述）；私钥文件权限设为 `0600`，`--out` 可指定目录，`--force` 覆盖同名密钥文件，`SKILLLOCKS_KEY_HOME` 可覆盖默认目录。
- `skilllocks sign [name...] [--key <file>] [--json]`：为已锁定且 `verify` 通过的 skill 在锁条目写入可选 `signature`（`format: skilllocks-signature-v1`、`algorithm: ed25519`、`keyId`、`publicKey`、base64 `signature`、`signedAt`）。签名载荷是规范 JSON `{format, name, version, integrity, files}`（`files` 按路径排序）的 UTF-8 字节；安装内容与锁不一致、私钥缺失或密钥不唯一时报错；不自动信任公钥。
- `skilllocks trust [list] [--json]`、`trust add <public-key.json> [--label <name>] [--json]`、`trust remove <keyId|唯一前缀> [--json]`：维护项目内的 `skilllocks.trust.json`（`trustVersion: 1`，按 `keyId + algorithm + publicKey` 精确匹配）；`trust add` 只校验公钥格式与 keyId，不校验外部身份。
- `verify --require-signature` 与 `test --require-signature`：要求每个锁条目都有受信任的有效签名。`verify` 结果新增每个 skill 的 `signature` 状态，`test` 会显示签名情况并把签名问题纳入失败条件。
- 签名状态语义：未签名 skill 在默认 `verify`/`test` 中仍可通过并显示 `unsigned; not required`；已签名但密码学无效（`signature-invalid`）或公钥不在 trust store（`untrusted-key`）默认即失败。
- 升级与回滚中的签名处理：候选与当前内容载荷完全相同时（例如仅 `source.commit` 变化）保留原签名；内容一变则清除旧签名（`upgrade --check` 显示 `signatureCleared` 并提示重签），`upgrade --apply` 后不携带旧签名；`rollback` 恢复旧快照的锁条目及原签名；重签后可恢复通过。
- composite Action 新增 `require-signature` 输入（`true` 时在 CI 中传入 `--require-signature`）。
- 测试新增 3 个端到端用例（共 17 个）：Ed25519 签名/信任/篡改检测、未签名策略与对篡改内容拒绝签名、升级清除签名与回滚恢复签名。

### Changed

- `skills.lock.json` 的 `lockfileVersion` 仍为 `1`；`signature` 是可选字段，未签名的旧锁文件无需迁移即可继续使用。
- 只有锁文件或信任库被同时篡改时本地信任链才会失效；文档明确要求通过独立可信渠道核对公钥指纹后再 `trust add`。
- `package.json` 与 `docs/`：版本升至 `0.3.0`；README 增加签名与信任章节，PRD/LAUNCH/发布说明同步更新。

### Known limitations

- 没有密钥撤销列表、签名透明日志/可信时间戳、密钥轮换协议、多方门限或发布者身份注册；从 trust store 移除公钥后旧签名不再受信，但不会追溯阻止已经应用的内容。
- 私钥是未加密的 PKCS8 PEM（权限 `0600`），泄露即可伪造该发布者签名；保护私钥和发布后通过独立渠道核对公钥指纹仍由用户负责。
- 默认仍允许未签名 skill 通过；需要强制签名时请在 CI 与本地显式使用 `--require-signature`（或在 Action 中设置 `require-signature: true`）。
- 签名只证明持有对应私钥者对 `name/version/integrity/files` 载荷的认可，不证明内容安全，不替代 `audit`、评测或沙箱；`source`、`description`、`auditAllow` 与 `signedAt` 不在载荷内。

## [0.2.0] - 2026-12-24

安全更新链路：升级前先看 diff 与审计增量，人工确认后应用，旧状态可回滚。

### Added

- `skilllocks upgrade [name...]`（默认 `--check`）：重新解析锁定的 git/local 来源，输出版本、commit、文件级 diff（A/M/D、行数、unified hunk）、审计增量与阻断项；`--json` 输出 `{mode, ok, results}`。
- `skilllocks upgrade --apply --yes`：在快照保护下应用更新；默认拒绝新增 high，`--strict` 拒绝新增 medium；`--accept-risk` 可显式放行本次阻断但不写入 allow；任一 skill 失败/阻断时退出 1。
- 纯 JS 文件树 diff（`src/lib/diff.js`）：零依赖 LCS；二进制与超过 3000 行的文件只显示元数据，每 hunk 最多 120 行、总共最多 300 行，单次比较上限 4M cells。
- 版本历史与回滚：`skilllocks history [name...] [--json]`、`skilllocks rollback <name> [--to <snapshot>]`；快照存放在 `.skilllocks/history/<name>/`，记录 action、父快照、版本与 integrity；`rollback` 默认回到父快照，`--to` 支持完整 id 或唯一前缀。
- `skilllocks allow <skill> <RULE> <file:line> --reason <why>` 与 `skilllocks allow --list`：人工复核后接受当前 integrity 下的一条精确原始 finding；绑定 rule + file + line + snippetHash + skillIntegrity；`audit`/`test` 生效并在 `--json` 的 `allowed` 中列出。
- `audit.js`：`applyAllowlist`、`buildAllowEntry`、`diffAudit` 与稳定 finding key。
- 测试新增 5 个端到端用例：历史/回滚分支、allow 绑定与不继承、高危阻断/接受风险/回滚/再升级集成、git 来源 ref/commit 检查、二进制与超大文件 diff 保护。

### Changed

- `add --force` 替换前若旧安装 verify 干净则自动快照；旧安装有本地改动时不创建快照，只打印警告后按旧行为覆盖，不把未锁定内容写入历史。
- `upgrade --apply` 成功后会保存新快照；失败时尝试把目录换回升级前快照并恢复 lockfile。
- git 来源在锁条 `source` 中记录 `ref`（未指定为 `null`）；`sourceLabel` 可显示 `ref@shortCommit`。
- `rollback` 只接受无本地改动的当前安装；回滚会同步恢复锁条的 integrity 与 `auditAllow`，历史分支保留。

### Known limitations

- 仍无发布者签名/身份校验与 registry；审计是启发式，不执行评测。
- `upgrade` 不做远程发现/自动跟随上游，只重新解析锁中已记录的来源；不是后台自动更新。
- 历史快照只在本地，不同步进仓库/锁文件；干净 CI checkout 没有本地历史可回滚。
- `--accept-risk` 仅本次放行、不留 allow 记录；`allow` 只绑定当前 integrity，升级/替换/`add --force` 后不继承。
- 二进制/超大文件的 diff 只有摘要，审计文本扫描上限仍为 1.5 MB。

## [0.1.0] - 2026-12-24

首个公开版本。

### Added

- CLI 命令：`init`、`add`、`list`、`verify`、`audit`、`test`（零运行时依赖，Node ≥ 20）。
- `add` 支持本地目录与 git 仓库（`--path`、`--ref`、`--name`、`--force`），git 来源锁定到具体 commit，克隆在临时目录隔离进行，带符号链接、单文件 5 MB、单 skill 25 MB 上限。
- `skills.lock.json`：版本、来源、逐文件 SHA-256、聚合 integrity（不写时间戳，同输入可复现）。
- `verify`：检测被改、缺失、多出、聚合哈希不符以及未锁定的目录。
- 启发式 `audit`：提示词覆盖、隐瞒指令、数据外发、远程执行、破坏性命令、硬编码密钥、凭据访问、隐藏 Unicode、frontmatter 完整性。
- `test`：串联 verify、frontmatter、audit 与 skill 自带 `evals/run.{mjs,js,cjs}` runner（默认 60s 超时）。
- `examples/demo-skill`：包含可用 eval 的示例 skill。
- `.github/workflows/ci.yml`（Node 20/22/24）与 composite `action.yml`。
- `docs/AUDIT-REPORT.md`：20 个真实社区 skill 的误报校准报告。

### Changed

- `--cwd` 作为全局选项，现在在命令前（`skilllocks --cwd DIR verify`）和命令后（`skilllocks verify --cwd DIR`）均可使用。
- `init` 会自动创建不存在的嵌套项目目录。
- git clone 的 stderr 继承到终端，不再因受限环境无法捕获 piped stdio 而失败。
- 基于真实样本收窄审计误报：同句禁止/示例引导语上下文、占位测试密钥、注释中的凭据路径、文件开头的 UTF-8 BOM、技术文档中的普通 `send … token … to use` 语句。

### Fixed

- `CONCEALMENT` 不再把「不要向用户推销框架」之类的通用禁止句当作「要求 Agent 隐瞒自己的行为」。
- `EXFILTRATION` 不再因出现 `exfiltrate` 单词或泛化的 `send/token` 技术说明而报 high。
- `SECRET` 不再把明确带 placeholder 的示例 key 报 high。
- `HIDDEN-UNICODE` 不再把文件开头 UTF-8 BOM 当作隐藏指令；正文中的零宽/双向控制字符仍会报告。

### Known limitations

- `audit` 是启发式证据而非沙箱或判决，可被改写/翻译/编码绕过，中文覆盖有限；不解析二进制/图片/PDF，不扫描超过 1.5 MB 的文本。
- `evals/run.*` 与 skill 自带脚本以当前用户权限执行，没有系统级隔离。
- 尚无发布者签名/身份校验；git 来源只锁定 clone 时的 commit。
- 尚无 `upgrade`、`diff`、`rollback`；`add --force` 会直接替换旧目录（旧版本不保留）。
- `local` 来源记录的是构建机路径，跨机器复现需改用 git 来源或同步目录。
