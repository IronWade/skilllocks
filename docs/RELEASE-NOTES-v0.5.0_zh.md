# skilllocks v0.5.0

[English](RELEASE-NOTES-v0.5.0.md) | 简体中文

**面向 Agent Skills 供应链的静态 registry、离线镜像与 ETag 缓存。**

v0.5 将 skilllocks 从“锁定并签名你已有的内容”推进为一个可托管在任何地方的小型开放分发层：一个仅由 `index.json` + `packages/` 组成的静态只读 registry，支持可选的逐条目 Ed25519 签名、面向 CI 的 ETag 缓存，以及一条命令即可完成的气隙/本地部署镜像。

## 亮点

- **`skilllocks registry build`** — 把项目中已锁定且校验通过的 skill 发布为静态 registry（`index.json` + `packages/<name>/<version>/`）。版本不可变：同版本 + 同内容幂等；同版本 + 不同内容失败。`--append` 追加新版本而不重写旧版本。可选 `--key` 使用 Ed25519 密钥重新签名条目。
- **`skilllocks registry info`** — 通过 HTTP(S) URL、`file://` URL 或本地目录查看 registry。HTTP 读取使用 `.skilllocks/cache/` 下的 ETag/If-None-Match 缓存；`--offline` 仅使用缓存数据，`--no-cache` 绕过缓存。
- **`add` 与 `upgrade` 支持 registry 来源** — `skilllocks add registry:<name>[@version] --registry <url|dir>` 安装已锁定的版本；`upgrade` 默认沿用锁文件中记录的 registry，并接受 `--registry` 覆盖。版本是精确版本，不是 semver 范围。
- **签名条目，沿用 v0.3 的信任模型** — registry 条目复用 `skilllocks-signature-v1` 载荷与项目的 `skilllocks.trust.json`。已签名条目若签名无效或密钥不在使用方的 trust store 中，会在 add 时 fail-closed；未签名条目仍然允许，除非启用 `--require-signature` 或策略中的 `requireSignature`。
- **`skilllocks mirror <url|dir> --out <dir>`** — 把 registry 复制为自包含的本地静态 registry，供离线或本地部署使用。默认只镜像最新版本；`--all` 镜像所有版本；`--force` 覆盖非空目标目录。
- **更多测试** — 23 个端到端测试（v0.5 新增 3 个），CI 在 Node 20/22/24 上运行 lint + 测试 + CLI 冒烟测试。

## 安全说明

- 签名针对**条目**而非整个 index。替换托管的 index 可以删除或遗漏条目；请通过独立的可信渠道固定 registry URL 与信任密钥。
- `registry build --key` 直接使用提供的私钥为条目签名，并不证明 registry 的运营者是谁。
- 签名不能替代审计、评测或沙箱。`skilllocks audit` 仍是启发式且只读的。
- 请勿将私钥提交到仓库或写入 CI 日志。显式传入 `--key <file>`；`keygen` 在受支持的平台上以 `0600` 权限写出私钥。
- 本次发布不包含托管服务、账号系统、搜索、撤销列表、透明日志、semver 范围解析或多 registry 联邦。

## 升级

```bash
npm install -g skilllocks@latest
skilllocks --version   # 0.5.0
```

现有锁文件与工作流保持不变，可继续使用。参见 [README](../README_zh.md#静态只读-registry-与离线镜像v05) 中的“静态只读 Registry 与离线镜像（v0.5）”一节，以及 [docs/PRD_zh.md](PRD_zh.md) §5.4 中的完整协议。

## 致谢

在公开环境下于 <https://github.com/IronWade/skilllocks> 构建。欢迎提交 Issue 和真实场景中的审计误报反馈。
