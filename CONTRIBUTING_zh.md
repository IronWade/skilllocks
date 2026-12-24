# 贡献指南

[English](CONTRIBUTING.md) | 简体中文

感谢愿意帮 `skilllocks` 变得更好。这是一个很小的零依赖 Node.js CLI，欢迎 issue、真实样本和聚焦的 PR。

## 最有用的反馈

- **审计误报**：在真实 skill 上运行 `skilllocks audit --json`，贴出命中的规则、文件:行号、前后文（至少一整句），并说明为什么它不是指令。**先脱敏**，不要贴真实密钥/内网地址。
- **审计漏报**：你构造的最小恶意 skill 目录，以及期望命中的规则。我们会把它加入回归用例。
- **工作流需求**：你安装、升级、评审 skill 时缺的那一步。

## 本地开发

```bash
git clone <your-fork-url>
cd skilllocks
node --version        # >= 20
npm test              # 23 个端到端用例，无第三方依赖（受限沙箱可能自动跳过本地 git clone 传输用例）
node bin/skilllocks.js --help
```

项目是原生 ESM，没有构建步骤、没有运行时依赖。请保持这一点，除非有充分理由并先在 issue 中讨论。

## 提交 PR

1. 从 `main` 开一个描述性分支（例如 `fix/audit-bom`）。
2. 修改后运行 `npm test`；涉及 CLI 的改动请同时手工跑一遍对应命令。
3. 行为变更同步更新 `README.md`、`README_zh.md`、`CHANGELOG.md` 与 `CHANGELOG_zh.md` 的 `Unreleased` 段。
4. 提交信息可用 Conventional Commits（`feat:`、`fix:`、`docs:`），非强制。
5. 一个 PR 只做一件事；不要顺手重排无关代码。

## 修改审计规则时的硬性要求

- 每条 `high`/`medium` 规则必须同时有 **positive fixture**（确实应报）与 **benign fixture**（不应报）的测试。
- 不要用「直接删规则」解决误报；先写明误报上下文与语义边界。上下文豁免必须尽量窄（同句、有限窗口、有明确引导词），不允许整文件或整规则静默跳过。
- 不要为了迁就某个热门仓库的文档而把真实的 `curl | sh`、凭据外发等模式降级；这类发现应由逐条复核后的 `skilllocks allow` 机制处理（v0.2 已提供，绑定精确片段与 integrity，升级不继承）。
- 修改后请用 `docs/AUDIT-REPORT_zh.md` 中的真实样本重新跑一次，并在 PR 描述中贴出前后数字。

## 代码风格

- 2 空格缩进、单引号、带分号；使用 `node:` 前缀导入内置模块。
- 用户可见文本保持简洁；锁文件必须确定性（不写时间戳，路径用 POSIX 分隔符，排序稳定）。
- 新增命令/选项时在 `usage()` 中写明，并加端到端测试。

## 许可证

提交贡献即表示你同意以 Apache-2.0 许可发布你的贡献（见 `LICENSE`）。
