# skilllocks v0.1.0

English | [简体中文](RELEASE-NOTES-v0.1.0_zh.md)

Lockfiles, integrity verification, security auditing, and regression evaluation for Agent Skills.

## Highlights

- `skilllocks add`: install a skill from a local directory or git repository, pinning the commit and per-file SHA-256 hashes.
- `skilllocks verify`: fails on any byte change, missing or extra file, or unlocked directory.
- `skilllocks audit`: heuristically scans for evidence of prompt injection, concealed instructions, data exfiltration, `curl | sh`, destructive commands, hardcoded secrets, hidden Unicode, and more.
- `skilllocks test`: integrity and frontmatter validation + audit + the skill's own `evals/run.*`.
- Zero runtime dependencies; Node.js ≥ 20.

## Quick start

```bash
npm install -g skilllocks
mkdir my-agent && cd my-agent
skilllocks init
skilllocks add /path/to/skilllocks/examples/demo-skill
skilllocks verify
skilllocks audit
skilllocks test
```

In CI:

```yaml
- uses: IronWade/skilllocks@v0.1.0
  with:
    cwd: .
    strict: true
```

## Calibrated on real community samples

The audit was run on 20 skills from [anthropics/skills](https://github.com/anthropics/skills) and [obra/superpowers](https://github.com/obra/superpowers): before the fixes there were 11 high + 5 medium findings, and after reviewing each one individually all were confirmed to be benign content in documentation/tests; after fixing the context false positives the result was **1 high + 0 medium**, with 19/20 skills completely clean. The one remaining finding is a genuine `curl … | sh` install command in the official documentation, kept as high for a human to decide. See [docs/AUDIT-REPORT.md](AUDIT-REPORT.md) for details.

## Known limitations

- `audit` is heuristic evidence, not a sandbox, and does not promise to catch every malicious skill; it does not parse binaries/images/PDFs, and the text scan limit is 1.5 MB.
- `evals/run.*` is arbitrary code and runs with the current user's privileges; for skills from untrusted sources, audit the scripts first.
- v0.1 has no publisher signatures and no `upgrade`/`diff`/`rollback`; `add --force` replaces directly and does not keep the old version.

## v0.2 direction (feedback welcome)

The priority is a safe update path: `upgrade --check` / `upgrade --apply` (re-resolving the git source into a temporary directory, file-level diff, audit delta, explicit confirmation), version history, and `rollback`. If you have real-world use cases, feel free to post sanitized false-positive audit context or the workflow you want most in Issues.

## License

Apache-2.0
