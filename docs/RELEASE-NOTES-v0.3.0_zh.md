# skilllocks v0.3.0

[English](RELEASE-NOTES-v0.3.0.md) | 简体中文

发布日期：2026-12-24

发布者签名与信任根：用 Ed25519 把锁条目绑定到项目显式信任的公钥。

## 亮点

- `skilllocks keygen [--out <dir>] [--force] [--json]`：生成 Ed25519 发布者密钥对，默认保存在 `~/.skilllocks/keys`（可用 `SKILLLOCKS_KEY_HOME` 覆盖）。私钥是以 `0600` 权限写出的 PKCS8 PEM（`<keyId 前 16 位>.key`），公钥描述为 `<keyId 前 16 位>.pub.json`；`keyId` 是 SPKI DER 公钥的 SHA-256。同名文件已存在时默认报错，`--force` 才覆盖。
- `skilllocks sign [name...] [--key <file>] [--json]`：为已锁定且 `verify` 通过的 skill 写入可选 `signature` 锁字段。签名算法为 Ed25519，格式 `skilllocks-signature-v1`；签名载荷是规范 JSON `{format, name, version, integrity, files}`（`files` 按路径排序）的 UTF-8 字节。`sign` 不会自动信任公钥；安装内容有任何改动、缺失或多余文件时拒绝签名。
- `skilllocks trust list/add/remove`：维护项目级 `skilllocks.trust.json`（`trustVersion: 1`，公钥按 `keyId` 索引并以 `algorithm + publicKey` 精确匹配）。`trust add` 校验公钥格式与 keyId 一致性，但**不校验发布者真实身份**；建议把 trust 文件提交到仓库并在 PR 中评审。
- `skilllocks verify --require-signature` 与 `skilllocks test --require-signature`：要求每个已锁定 skill 具有受当前项目信任的有效签名。
- 兼容且 fail-closed：默认 `verify`/`test` 仍放行未签名 skill（`test` 显示 `unsigned; not required`）；但只要条目**带了签名而密码学无效**（`signature-invalid`）或**签名公钥不在 trust store**（`untrusted-key`），默认即失败。
- 升级与回滚的签名语义：候选的内容载荷与当前完全一致（例如只有 `source.commit` 变化）时保留原签名；内容载荷一旦变化，`upgrade --check` 报告 `signatureCleared: true` 并提示重签，`upgrade --apply` 后不携带旧签名。`rollback` 会同步恢复历史锁条目中的原签名；重签即可再次通过 `--require-signature`。
- composite GitHub Action 新增 `require-signature` 输入（默认 `false`），可直接在 CI 中强制签名。
- 锁文件仍为 `lockfileVersion: 1`，`signature` 是可选字段；未签名的 v0.1/v0.2 锁文件无需迁移。

## 快速开始

```bash
npm install -g skilllocks@0.3.0
skilllocks init
skilllocks add /path/to/skilllocks/examples/demo-skill

# 1. 生成发布者密钥对（输出 keyId、私钥路径、公钥路径）
skilllocks keygen

# 2. 为已锁定且 verify 干净的 skill 签名
skilllocks sign

# 3. 通过独立可信渠道核对公钥指纹后，把它加入项目 trust store
skilllocks trust add ~/.skilllocks/keys/<key-id>.pub.json --label "my-release-key"

# 4. 本地/CI 强制要求受信任签名
skilllocks verify --require-signature
skilllocks test --strict --require-signature

# 查看与移除信任公钥
skilllocks trust list
skilllocks trust list --json
skilllocks trust remove <keyId|唯一前缀>
```

为指定 skill 或指定密钥签名：

```bash
skilllocks sign my-skill another-skill --key ~/.skilllocks/keys/<key-id>.key --json
```

升级、回滚与重签：

```bash
skilllocks upgrade --check my-skill           # 看 diff、审计增量；内容变化时提示需要重签
skilllocks upgrade --apply --yes my-skill     # 内容变化后旧签名被清除
skilllocks sign my-skill                      # 用新内容载荷重新签名
skilllocks verify --require-signature
skilllocks rollback my-skill                  # 恢复旧快照与旧签名
skilllocks test --strict --require-signature
```

在 CI 中使用 composite Action：

```yaml
- uses: actions/checkout@v4
- uses: IronWade/skilllocks@v0.3.0
  with:
    cwd: .
    strict: true
    require-signature: true
```

## 签名与信任语义

- **签什么**：`{format: "skilllocks-signature-v1", name, version, integrity, files}`，其中 `files` 是锁条目的逐文件哈希，按路径排序后规范序列化。`source`、`description`、`auditAllow` 与 `signedAt` 不在载荷内：`allow` 接受误报不会使签名失效，而任何内容、版本或文件哈希变化都会使旧签名失效。
- **信谁的**：`sign` 只把签名写入锁条目，不等于受信。只有 `skilllocks.trust.json` 中存在 `keyId` 相同、`algorithm: "ed25519"` 且 `publicKey` 完全一致的公钥，条目才显示受信任。仅签名未信任会在默认 `verify` 中失败（`untrusted-key`）。
- **默认 vs 强制**：未签名条目在默认 `verify`/`test` 中兼容通过；`--require-signature` 让未签名条目报 `unsigned` 失败。`verify --json` 为每个已锁定 skill 输出 `signature: {signed, valid, trusted, keyId}`。
- **JSON 示例**（`signature` 位于锁条目内）：

```json
"signature": {
  "format": "skilllocks-signature-v1",
  "algorithm": "ed25519",
  "keyId": "sha256:<64-hex>",
  "publicKey": "<base64 SPKI DER>",
  "signature": "<Ed25519 signature, base64>",
  "signedAt": "2026-12-24T00:00:00.000Z"
}
```

- **升级/回滚**：候选载荷不变时沿用原签名；载荷变化时清除旧签名，不会把旧发布者签名沿用到新内容。回滚连同锁条目恢复旧签名与旧的 `auditAllow`。
- **保护私钥**：私钥是未加密 PEM，权限 `0600` 只是文件系统层面的保护；不要把私钥提交进仓库、发到 CI 日志或随 artifact 上传。签名私钥应放在本机密钥目录或 CI secret 中。
- **信任根在项目仓库**：`skilllocks.trust.json` 建议提交并像代码一样评审；如果攻击者能同时改写锁文件与 trust store，本地验证无法保护你。请通过发布页、GitHub Release 或线下渠道独立核对公钥指纹（`keyId`）后再 `trust add`。

## 从 v0.2.0 升级

- 升级包后无需迁移锁文件：`lockfileVersion` 仍为 `1`，已有未签名锁条目默认继续通过 `verify`/`test`。
- 新项目或需要来源保证的项目：`keygen → sign → 独立渠道核对公钥 → trust add → --require-signature`。
- 对已有 v0.2 项目首次签名时，请先确认 `verify` 干净，再 `sign`；不要把未经审阅的公钥直接 `trust add`。
- Action 用法保持兼容；设置 `require-signature: true` 即启用强制签名。若期望所有团队项目强制签名，请同时在本地与 CI 使用 `--require-signature`。
- `allow` 的语义与 v0.2 相同；它不影响签名有效性，也不会在升级/替换后继承。

## 验证

- 端到端测试共 17 个；本机当前沙箱 16 通过 + 1 跳过（仅 “local git clone transport is unavailable in this sandbox” 的 git-source 传输用例因环境无法启动 MSYS git 管道而自动跳过；正常开发机/CI 应执行全部 17 个）。
- v0.3 新增 3 个用例：
  - `v0.3 Ed25519 signing, trust store, and tamper detection`：keygen、sign、未信任默认拒绝、trust add/list、强制通过、改动 `lock.version` 触发 `signature-invalid`、移除信任后 `untrusted-key`；
  - `v0.3 unsigned policy and sign refuses tampered skills`：默认放行 unsigned、`--require-signature` 拒绝未签名、篡改安装内容后 `sign` 拒绝且不写入签名、损坏的 trust/密钥报错；
  - `v0.3 upgrade clears signatures on content changes and rollback restores them`：内容改动后 `upgrade --check` 报 `signatureCleared`，apply 清除旧签名且强制校验失败，重签恢复通过，rollback 恢复旧版本与旧签名。
- `npm run lint` 通过（包含 `node --check src/lib/sign.js`）；手工验证 `keygen`/`sign`/`trust`/`verify --require-signature`/`--version` 输出。
- 前序 14 个 v0.1/v0.2 用例继续覆盖锁文件、审计、评测、diff、history/rollback、allow 与 git 来源行为；20 个真实社区 skill 的审计校准报告见 [AUDIT-REPORT_zh.md](AUDIT-REPORT_zh.md)。

## 已知限制

- `audit` 仍是启发式证据，不是沙箱或判决，可被改写、翻译、编码绕过，中文覆盖有限；签名不改变这一点，也不替代审计、评测或沙箱执行。
- 签名只证明持有对应私钥者对 `name/version/integrity/files` 载荷的认可，**不证明发布者真实身份，也不证明内容安全**；没有身份注册、信任发现、撤销列表、透明日志/可信时间戳、密钥轮换协议或多方门限签名。
- 从 trust store 移除公钥会让旧签名不再受信，但不会追溯阻止已经应用的内容；私钥泄露后需要移除对应公钥、生成新密钥并重新签名/发布。
- 私钥是未加密的 PKCS8 PEM（权限 `0600`）；私钥安全与公钥指纹的独立核对由使用者负责。
- 默认仍允许未签名 skill 通过；需要强制签名时请显式使用 `--require-signature` 或 Action 的 `require-signature: true`。
- `upgrade` 只重新解析锁文件记录的 git/local 来源，不远程发现版本、不自动跟随上游、不运行评测；签名只在本地校验，不提供发布者身份注册。
- 历史快照只在本地 `.skilllocks/history/<name>/`，不写进锁文件、不随仓库同步；干净 CI checkout 没有本地历史可回滚。
- 不解析二进制/图片/PDF 中的隐藏指令；超过 1.5 MB 的文本不审计；二进制或超过 3000 行的文件只显示 diff 元数据。
- 能同时改写锁文件、trust store 与 skill 内容的攻击者不受本地校验约束。

## 许可证

Apache-2.0
