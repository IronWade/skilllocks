# skilllocks v0.2.0

[English](RELEASE-NOTES-v0.2.0.md) | 简体中文

发布日期：2026-12-24

安全更新链路：升级前先看 diff 与审计增量，人工确认后应用，旧状态可回滚。

## 亮点

- `skilllocks upgrade`（默认 `--check`）：重新解析锁定的 git/local 来源，输出文件级 diff（A/M/D、行数变化、unified hunk）与审计增量（added / resolved / unchanged），不修改任何文件。
- `skilllocks upgrade --apply --yes`：应用前自动保存旧状态快照，成功后保存新快照；候选相对当前版本新增 high 时阻断，`--strict` 下新增 medium 也阻断；`--accept-risk` 显式覆盖仅本次有效。
- `skilllocks history` 与 `skilllocks rollback <name> [--to <snapshot>]`：本地版本快照、父链接与分支历史；回滚到上一个或指定快照，只允许在当前安装 verify 干净时执行。
- `skilllocks allow <skill> <RULE> <file:line> --reason <why>`：人工复核后精确接受当前 integrity 下的一条发现，绑定 rule + file + line + snippetHash + skillIntegrity；`audit` 与 `test` 自动应用，`--json` 输出 `allowed`。
- `add --force`：旧安装 verify 干净时自动保存 `pre-replace` 快照；有本地改动时打印警告（与 v0.1 兼容地覆盖，不保存脏状态）。
- diff 与 JSON 均零依赖；二进制/超大文件只展示元数据并标记 `truncated`，审计文本扫描上限仍为 1.5 MB。

## 快速开始

```bash
npm install -g skilllocks@0.2.0
skilllocks init
skilllocks add /path/to/skilllocks/examples/demo-skill

# 只检查：不写项目
skilllocks upgrade
skilllocks upgrade my-skill --strict --json

# 人工确认后应用
skilllocks upgrade --apply --yes my-skill

# 查看与回滚
skilllocks history my-skill
skilllocks rollback my-skill
skilllocks rollback my-skill --to s0001-49e058ff

# 精确接受误报
skilllocks allow my-skill REMOTE-EXEC SKILL.md:42 --reason "已对照上游发布页人工复核"
skilllocks allow --list
```

在 CI 中（Action 未升级到新 tag 前继续使用 v0.1.0 也可以工作；v0.2.0 的 Action 用法不变）：

```yaml
- uses: IronWade/skilllocks@v0.2.0
  with:
    cwd: .
    strict: true
```

## 阻断与 allow 的语义

- 阻断按候选相对当前 effective findings 的新增项计算；默认只阻断 high，`--strict` 同时阻断 medium。
- `allow` 不删除原始发现，只把它从 effective 中移除；`--json` 的 `allowed` 列出匹配项与理由。
- `allow` 绑定当前 integrity 与精确片段。升级、替换或 `add --force` 都不会继承旧 allow：若候选里再次出现同一发现，会作为新增 high 阻断，必须重新复核。
- `--accept-risk` 只放行当次 apply，不写 `auditAllow`，也不会自动保存为下一次的豁免。
- 升级不执行评测脚本；应用后请运行 `skilllocks test`，评测脚本仍是任意代码、以当前用户权限运行。

## 从 v0.1.0 升级

- 锁文件格式保持 `lockfileVersion: 1`；已有 `skills.lock.json` 可直接继续使用。
- v0.1 安装的 skill 没有历史快照。第一次 `add --force`/`upgrade --apply` 会先保存当前干净状态，之后即可 `rollback`；首次直接 `rollback` 会提示无历史。
- `upgrade` 只重新解析锁文件记录的 git/local 来源；`source` 的 git 条目现在会记录 `ref`（未指定为 `null`）。已发布 v0.1 的锁条目没有 `ref` 时按远端默认分支解析。
- `audit` 规则与 v0.1.0 相同，仍会在 20 个真实样本上给出 1 high + 0 medium（剩余 high 是官方文档中的 `curl | sh` 安装命令）。

## 验证

- 端到端测试：14 个用例；本机当前沙箱 13 通过 + 1 跳过（仅 “local git clone transport is unavailable in this sandbox” 的 git-source 传输用例因环境无法启动 MSYS git 管道而自动跳过；正常开发机/CI 应执行全部 14 个）。覆盖：
  - 历史与回滚：分支父指针、`--to` 指定快照、本地改动拒绝回滚；
  - allow：精确绑定、`--reason` 必填、`audit`/`test` 生效、`--list`、`add --force` 不继承；
  - 集成：up-to-date、良性更新 diff、高危阻断、`--accept-risk`、回滚后再次升级、升级后 allow 失效并重新阻断；
  - 二进制与超大文件仅展示元数据、hunk 上限；
  - git 来源 ref/commit 检查（沙箱无法 clone 时跳过）。
- `npm run lint` 通过；手工验证了 `upgrade`/`history`/`rollback`/`allow --list` 的文本输出与 0.2.0 版本号。
- 真实 20 个社区 skill 的审计校准报告见 [AUDIT-REPORT_zh.md](AUDIT-REPORT_zh.md)。

## 已知限制

- `audit` 是启发式证据，不是沙箱或判决，可被改写/翻译/编码绕过，中文覆盖有限。
- 仍无发布者签名/身份校验与 registry；git 来源锁定解析到的 commit，但不验证作者身份。签名与信任密钥计划在 v0.3。
- 历史快照只在本地 `.skilllocks/history/<name>/`，不写进锁文件、不随仓库同步；干净 CI checkout 无法回滚本地历史。
- 只支持串行命令、本地/git 来源，不做远程发现、自动跟随上游或后台自动更新。
- 不解析二进制/图片/PDF 中的隐藏指令；超过 1.5 MB 的文本不审计；二进制或超过 3000 行的文件只显示 diff 元数据。
- 锁文件、审计规则与 `allow` 都是可审计的本地文件；能改写整个仓库与锁文件的攻击者不受这些机制约束。

## 许可证

Apache-2.0
