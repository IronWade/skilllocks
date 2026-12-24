# skilllocks v0.4.0

[English](RELEASE-NOTES-v0.4.0.md) | 简体中文

发布日期：2026-12-24

团队策略、审计插件与 SARIF：把“哪些问题必须拦截”变成可提交、可评审的项目配置，并把检查结果送进 GitHub code scanning。

## 亮点

- **团队策略文件**：项目根下的 `skilllocks.policy.json`（或 `--policy <file>`）可配置 `failOn`、`requireSignature`、`disabledRules`、`ruleSeverities` 和 `plugins`；存在即生效，未知字段/类型/规则引用一律报错，不会静默放宽门禁。
- **`skilllocks policy [--policy <file>] [--strict] [--json]`**：查看当前生效的策略来源、失败阈值、签名要求、禁用与调级规则、插件及生效规则列表。
- **策略接入所有门禁**：`audit`/`test` 按策略 `failOn` 决定失败；`verify`/`test` 遵守 `requireSignature`；`allow`、`upgrade` 审计增量与阻断、JSON/SARIF 都使用同一套规则与级别；`--strict` 只会把阈值收紧到至少 `medium`，不会放宽更严格的策略。
- **审计规则插件**：ESM 模块默认导出规则数组或 `{ name?, rules }`；规则可用 `pattern`（+ 可选 `flags`）、`re`（`RegExp`，禁止 `g`/`y`）或 `test(line, ctx)` 函数（返回 `true`、自定义非空消息或假值）。插件规则参与扫描、精确 `allow`、升级阻断与 SARIF；与内置规则冲突、重复 id、空插件、坏正则等 fail-closed。
- **SARIF 2.1.0 输出**：`verify`、`audit`、`test`、`upgrade` 均支持 `--sarif <file>`；通过或失败都写出报告，退出码与 `--json`/文本行为不变。包含 tool driver、去重规则、相对 URI、行号/snippet、`partialFingerprints`、`properties.ok/resultCount`；`high→error`、`medium→warning`、`low|info→note`。
- **composite Action 新输入**：`policy`、`upgrade-check`（默认 `false`，仅运行只读 `upgrade --check`）、`sarif-file`、`upload-sarif`（默认 `false`，需要 `security-events: write`）；新增输出 `sarif-file`。README 提供完整 workflow 示例。
- **示例**：`examples/policy/team-rules.mjs` 与 `examples/policy/skilllocks.policy.json`，复制到项目根即可试用。
- **兼容性**：无策略文件的旧项目行为完全不变；`skills.lock.json` 与 `lockfileVersion: 1` 未改。

## 快速开始

```bash
npm install -g skilllocks@0.4.0
skilllocks init
skilllocks add /path/to/skilllocks/examples/demo-skill

# 项目根创建 skilllocks.policy.json 后：
skilllocks policy                 # 看生效策略、插件与规则
skilllocks policy --json
skilllocks audit --sarif reports/audit.sarif
skilllocks test --sarif reports/test.sarif
skilllocks upgrade --check --sarif reports/upgrade.sarif
```

策略文件示例：

```json
{
  "policyVersion": 1,
  "description": "团队 Agent Skills 门禁",
  "failOn": "high",
  "requireSignature": false,
  "disabledRules": ["TEAM-LONG-LINE"],
  "ruleSeverities": { "CREDENTIAL-ACCESS": "high" },
  "plugins": ["tools/team-rules.mjs"]
}
```

插件示例（`tools/team-rules.mjs`）：

```js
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

`test(line, ctx)` 的 `ctx` 为 `{ skill, file, line, raw, decoded }`：`line` 是 1 起始行号，`raw` 是原始行，`decoded` 是把隐藏控制字符转成可见形式后的文本。

## 团队策略语义

| 字段 | 说明 |
|---|---|
| `policyVersion` | 必填，目前只能是 `1` |
| `description` | 可选字符串，仅说明用途 |
| `failOn` | `high`（默认）/`medium`/`low`/`info`/`none`；达到该级别及以上的 finding 导致 `audit`/`test` 失败，并参与 `upgrade` 阻断；`--strict` 会把生效阈值收紧到至少 `medium` |
| `requireSignature` | 布尔，默认 `false`；为 `true` 时 `verify`/`test` 等价于带 `--require-signature`；与 CLI 标志取逻辑或 |
| `disabledRules` | 禁用规则 id 数组；内置或插件规则均可；未知 id 报错 |
| `ruleSeverities` | 把内置或插件规则改级为 `high`/`medium`/`low`/`info`；未知 id 报错 |
| `plugins` | 相对项目根的 ESM 模块路径数组；禁止绝对路径与 `..` 越界；重复路径自动去重；模块默认导出规则数组或 `{ name?, rules }` |

策略加载规则：

- 不传 `--policy`：读取项目根下的 `skilllocks.policy.json`；文件不存在则使用内置默认（`failOn: high`、不强制签名、无插件），旧项目行为不变。
- 传 `--policy <file>`：相对项目根目录（或绝对路径）解析；文件不存在报错；覆盖默认策略文件。
- 策略字段校验失败、规则引用未知、插件加载/校验失败都会使命令以非零退出，不会降级到默认。
- `auditAllow` 仍绑定 `rule + file + line + snippetHash + skillIntegrity`，策略改级不改变绑定条件；`allow` 查原始发现与后续扫描均使用策略的规则集合/级别/插件。
- 禁用规则不出现在生效规则中，也不产生对应 finding；策略允许的规则级别才能被 `allow`、`upgrade`、SARIF 一致使用。

## SARIF 输出

```bash
skilllocks verify --sarif reports/verify.sarif
skilllocks audit --sarif reports/audit.sarif
skilllocks test --strict --sarif reports/test.sarif
skilllocks upgrade --check --sarif reports/upgrade.sarif
```

映射与结构：

- `$schema = https://json.schemastore.org/sarif-2.1.0.json`，`version = 2.1.0`；`runs[0].tool.driver` 含 `name: skilllocks`、当前版本、`informationUri` 与本次引用到的去重规则描述。
- `runs[0].invocations[0].executionSuccessful` 与 `runs[0].properties.ok` 表示门禁是否通过；`properties.resultCount` 等于 `results.length`。
- 级别：`high → error`、`medium → warning`、`low`/`info → note`；`properties.severity` 保留原始级别；`properties.skill` 标识 skill；插件 finding 另带 `properties.plugin`。
- 审计 finding 的 `ruleId` 为规则 id；`locations[0].physicalLocation.artifactLocation.uri` 为相对仓库根的 `skills/<name>/<file>`（URI 编码），`uriBaseId: "%SRCROOT%"`；有行号时给 `region.startLine` 与 `region.snippet.text`。
- `verify` 的问题为 `VERIFY-<TYPE>`（如 `VERIFY-MODIFIED`、`VERIFY-EXTRA`、`VERIFY-UNSIGNED`），文件级问题有 `uri` 无 `region`；`test` 中 frontmatter 缺少为 `TEST-FRONTMATTER`、评测失败为 `TEST-EVAL`；`upgrade` 中每个新增阻断 finding 输出对应规则结果，解析/执行错误为 `UPGRADE-ERROR`。
- 每条结果带 `partialFingerprints["skilllocks/v1"]`（对 `ruleId/skill/file/line/message` 做 SHA-256），便于 GitHub code scanning 关联同一问题；它不是签名，也不是安全证明。
- 报告路径相对当前 shell 目录，父目录自动创建；`--sarif` 可与 `--json` 同用（JSON 打印到 stdout，SARIF 写入文件）。`allow` 后的 finding 不再出现在报告里。

## 在 GitHub Actions 中使用

```yaml
permissions:
  contents: read
  security-events: write   # 仅上传 SARIF 时需要
jobs:
  skills:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: IronWade/skilllocks@v0.4.0
        with:
          cwd: .
          strict: true
          require-signature: true
          policy: skilllocks.policy.json
          upgrade-check: true
          upload-sarif: true
```

Action 先运行 `test`（verify + 签名 + frontmatter + audit/policy + 自带评测）；`upgrade-check: true` 额外运行只读的 `upgrade --check`，不修改仓库；`upload-sarif: true` 用 `github/codeql-action/upload-sarif@v3` 上传 test 生成的 SARIF。也可以只传 `sarif-file: path/to.sarif` 落盘而不上传。

## 从 v0.3.0 升级

- `npm install -g skilllocks@0.4.0` 即可，无需迁移锁文件或 trust store。
- 不创建策略文件时，`verify`/`audit`/`test`/`upgrade` 默认行为与 v0.3.0 一致。
- 引入策略文件后先运行 `skilllocks policy` 确认解析结果；`--strict` 仍可用于临时收紧阈值（不会放宽策略）。
- 已有 `skilllocks.trust.json`、`auditAllow` 与历史快照不受影响；`upgrade` 审计增量现在包含策略插件规则，并按策略级别判定新增阻断。
- Action 用户可继续只升级 tag；新输入均有向后兼容默认值。

## 安全边界与已知限制

- 插件是任意 JavaScript，在 `skilllocks` 进程内以当前用户权限执行（加载策略的每条命令都会 `import()` 插件）。只加载团队审查并信任的本地插件；不要把不可信 skill 包的脚本配置为 policy 插件。
- `audit` 仍是正则/函数启发式，不是沙箱或防提示词注入的保证，可能漏报/误报；插件与策略不能替代评测隔离、权限控制或人工审查。
- 策略不支持按 skill 覆盖、远程继承、策略签名或规则包依赖解析；插件规则不能声明为内置规则。重复/冲突/非法的插件配置直接失败，不会跳过。
- SARIF 只是本次检查结果的转换；`ok`/`executionSuccessful` 只反映门禁策略，不代表内容安全。上传 code scanning 需要 `security-events: write`，会产生仓库可见告警；请自行确认可见性与权限。
- 支持 `SARIF` 的命令不改变文本/`--json` 的退出码语义；`audit` 扫描上限仍为单文本文件 1.5 MB，二进制/图片/PDF 不解析。
- 当前未实现 GitHub Marketplace 自动上架、按 PR 改变自动对比两版 lock、远程策略/规则包或私有 registry；这些留给后续版本。

## 验证

- `npm run lint` 通过（新增 `src/lib/policy.js`、`src/lib/sarif.js`）。
- `npm test`：20 个端到端用例，本机 19 通过 + 1 跳过（仅 `local git clone transport is unavailable in this sandbox` 的 git 来源传输用例因环境无法启动本地 git 管道；正常开发机或 CI 应跑全部 20 个）。
- 新增 3 个用例覆盖：
  - 策略默认值/显式策略/非法配置/`failOn` 各档/`--strict`/禁用规则/改级/签名要求；
  - 插件规则（pattern/re/test）扫描、`policy --json`、allow 精确接受、升级新增阻断、未知/重复/冲突/坏插件 fail-closed；
  - SARIF 2.1.0 的 verify/audit/test/upgrade 结果、URI 编码、snippet、fingerprint、`policy failOn: none`、篡改、签名失败、评测失败与升级新增 finding。

## 许可证

Apache-2.0
