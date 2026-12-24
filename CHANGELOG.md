# Changelog

本项目的显著变更记录在此。格式参照 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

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
