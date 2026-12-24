# Security policy

English | [简体中文](SECURITY_zh.md)

`skilllocks` is an early-stage supply-chain tool, so security reports are very important.

## Supported versions

| Version | Security fixes accepted |
|---|---|
| 0.5.x | Yes (current supported release line) |

## How to report privately

Prefer the repository's **Security → Report a vulnerability** private advisory. If that entry is unavailable, contact the repository maintainer through a public contact channel and avoid posting directly exploitable bypass details in public issues.

Please include:

- Affected version and runtime environment (Node version, OS).
- Minimal reproduction: the problematic `SKILL.md`/file content or command (**redacted** sample; never send real credentials).
- Expected and actual results.
- The impact you believe it has.

## What we care about

- `audit` misses practically exploitable prompt injection, concealment instructions, credential exfiltration, hidden characters, etc. (especially bypasses that clearly make users underestimate risk).
- `verify` succeeds when files were modified, missing, extra, or unlocked.
- Lockfile/path-handling flaws: path traversal, symlink escape, out-of-bounds writes, temp-directory races, etc.
- Code execution outside the documented design: `skilllocks add/verify/audit/list` should not execute source-skill code; `test` running `evals/run.*` is documented behavior.
- Injected or supply-chain-compromised release packages or GitHub Actions.

## Known design outside scope

- `evals/run.*` and related commands run by `add`/`test` run with the current user's permissions and have no OS-level isolation; this is a known limitation of the current version.
- `audit` is heuristic evidence, not a sandbox, and does not promise to catch every malicious skill; public discussions of rule limits usually count as improvement suggestions.
- There are no runtime third-party dependencies; report problems with Node's built-in test runner to Node.js upstream.
- Social engineering, physical access, and issues after users voluntarily disable safety checks.

## Response

Maintainers will do their best to confirm and credit reporters after a fix (if desired). This is a spare-time project; no fixed SLA is promised.
