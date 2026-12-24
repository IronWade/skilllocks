# Launch Copy

English | [简体中文](LAUNCH_zh.md)

## English (Show HN / r/ClaudeAI / r/LocalLLaMA)

**Show HN: Skilllocks v0.5 – static read-only registries, offline mirrors, and ETag caching for Agent Skills**

I built `skilllocks`, a zero-dependency Node CLI for managing Agent Skills (`SKILL.md` folders) as dependencies instead of loose copies. v0.1 locked and audited them; v0.2 added safe, reviewable updates with rollback; v0.3 added Ed25519 publisher signatures and a project trust store; v0.4 made the gate itself reviewable with a committable team policy, local audit plugins, and SARIF output for GitHub code scanning. v0.5 adds a small distribution layer: static read-only registries you can host anywhere, with optional per-entry signatures, ETag caching, and an offline mirror.

What it does:

- `skilllocks add` installs from a local folder or git repo, pins the commit, and writes `skills.lock.json` with per-file SHA-256 plus an aggregate integrity hash. `verify` fails on any modified, missing, extra, or unlocked file.
- `audit` scans skill text for prompt-override instructions, concealment, credential exfiltration, `curl | sh`, destructive commands, hardcoded secrets, credential paths, and hidden Unicode, with file:line evidence and `--json` output. `test` chains verify + signature + frontmatter + audit/policy + the skill's own `evals/run.*`. `allow` accepts one exact finding bound to the current integrity and never inherits it across upgrades.
- `upgrade` is check-only by default: it re-resolves the recorded source, shows a file-level diff and audit delta, and blocks new high findings (`--strict` includes medium). `upgrade --apply --yes` snapshots before writing; `history` and `rollback` restore previous states or a chosen snapshot. v0.3's `keygen`, `sign`, `trust`, and `--require-signature` add optional publisher signatures covering name, version, `integrity`, and per-file hashes; signed-yet-invalid or untrusted entries fail closed, signatures are cleared when an upgrade changes content, upgrades retain a signature only when the payload is unchanged, and `rollback` restores the old signature.
- **New in v0.4:** `skilllocks.policy.json` (or `--policy <file>`) configures `failOn`, `requireSignature`, `disabledRules`, `ruleSeverities`, and `plugins`. It is picked up automatically when present; unknown keys, bad types, unknown rule references, or invalid plugins fail closed. `skilllocks policy [--json]` shows the effective policy, plugins, and active rules. `--strict` only tightens the threshold (to at least medium), never relaxes a stricter policy.
- **Audit plugins:** a policy can load local ESM modules exporting an array of rules or `{ name?, rules }`. A rule needs `id`, `severity` (high/medium/low/info), `message`, and exactly one matcher: `pattern` (plus optional flags i/m/s/u), `re` (RegExp without g/y), or `test(line, ctx)` returning true, a non-empty custom message, or a falsy value. `ctx` is `{ skill, file, line, raw, decoded }` with a 1-based line number. Plugin findings carry a `plugin` field and participate in scanning, exact `allow`, upgrade delta/blocking, and SARIF. Plugins are ordinary JavaScript executed in the CLI process with your privileges: only load reviewed, trusted local modules.
- **SARIF 2.1.0:** `verify`, `audit`, `test`, and `upgrade` accept `--sarif <file>` and write a report whether the gate passes or fails, without changing exit codes or `--json`/text output. Results map `high→error`, `medium→warning`, `low|info→note`, with repo-relative URIs (`skills/<name>/<file>`, `%SRCROOT%`), regions/snippets, deduplicated rule descriptors, `partialFingerprints["skilllocks/v1"]` (SHA-256), and `properties.ok/resultCount`. Verify problems become `VERIFY-<TYPE>`; test adds `TEST-FRONTMATTER` and `TEST-EVAL`; upgrade emits added blocking findings and `UPGRADE-ERROR`.
- **Composite GitHub Action:** new inputs `policy`, `upgrade-check` (read-only diff of recorded sources, default false), `sarif-file`, and `upload-sarif` (default false; requires `security-events: write`), plus a `sarif-file` output. `examples/policy/` has a copyable policy and plugin example. Lockfiles and existing projects without a policy file behave exactly as before.
- **New in v0.5 — static registries and offline mirrors:** `registry build --out <dir>` turns a project's locked, verified skills into a static read-only directory (`index.json` + `packages/<name>/<version>/`) that can live on object storage, a static site, or an internal Nginx. Versions are immutable: the same version with the same content is idempotent; different content fails; `--append` only adds new versions. `add registry:<name>@<version> --registry <url|dir>` and `upgrade --registry` consume it; HTTP index reads use ETag caching with `--offline`/`--no-cache` controls, and `mirror --out <dir>` copies a registry into a self-contained local static registry (latest versions by default, `--all` for every version). Entries can be signed with `--key` using the same `skilllocks-signature-v1` payload and project trust store as v0.3: signed entries fail closed when untrusted or invalid, unsigned entries remain allowed unless you enforce `--require-signature` or policy `requireSignature`. Signatures are per entry, not per index; there is no hosted service, account system, search, semver range resolution, revocation list, transparency log, or multi-registry federation.

We calibrated the audit heuristics against 20 real skills from two public repos (anthropics/skills and obra/superpowers). First run: 11 high + 5 medium, all traced to benign docs/tests (prohibition sentences, quoted anti-patterns, placeholder keys, UTF-8 BOMs, protocol docs). After narrowing the context rules: 1 high + 0 medium; the one remaining high is an actual documented `curl … | sh` install command, kept as high for a human decision. Report: `docs/AUDIT-REPORT.md`.

Limits, stated plainly: audit is heuristic evidence, not a sandbox or guarantee; `evals/run.*` and policy plugins are arbitrary code run with your user's privileges; upgrades only re-resolve recorded git/local/registry sources, do not run evals, and are never background/automatic or semver-range based; signatures prove that a key holder endorsed the signed payload, not their real-world identity or safety. There is no revocation list, transparency log, or key-rotation protocol yet, and private keys are unencrypted PEM (`0600`). A policy cannot be scoped per skill, inherited remotely, or signed; SARIF is diagnostics, not proof of safety, and its `ok`/`executionSuccessful` reflect only policy gating. Registry signatures are per entry, not for the whole index: whoever controls the hosted index can drop or replace entries, so verify registry URLs and trust keys through a separate trusted channel. Rollback history is local-only; `audit` skips binaries/PDFs and text over 1.5 MB.

```bash
npm install -g skilllocks@0.5.0
skilllocks init
skilllocks add /path/to/your-skill
skilllocks policy
skilllocks audit --sarif reports/audit.sarif
skilllocks test --strict --sarif reports/test.sarif
skilllocks upgrade --check --sarif reports/upgrade.sarif

# v0.5: static read-only registry + offline mirror
skilllocks keygen
skilllocks registry build --out ../team-registry --name team-skills --key ~/.skilllocks/keys/<short-id>.key
skilllocks registry info ../team-registry
skilllocks trust add ~/.skilllocks/keys/<short-id>.pub.json --label "team-registry"
skilllocks add registry:my-skill@0.1.0 --registry ../team-registry
skilllocks verify --require-signature
skilllocks upgrade --check
skilllocks mirror ../team-registry --out ../team-registry-offline

# v0.3: publisher signatures + trust root
skilllocks keygen
skilllocks sign
skilllocks trust add ~/.skilllocks/keys/<key-id>.pub.json --label "my-release-key"
skilllocks verify --require-signature
skilllocks test --strict --require-signature

# v0.2: secure updates
skilllocks upgrade                  # check only
skilllocks upgrade --apply --yes    # apply after human confirmation
skilllocks history
skilllocks rollback <name>
skilllocks allow <name> REMOTE-EXEC SKILL.md:42 --reason "Manually reviewed against the upstream release page"
```

Feedback wanted: report false positives/negatives (redacted) and missing diff information via Issues; run `skilllocks audit --json` and `skilllocks upgrade --check` on your own skills; tell us where your team would host a static registry (static site, object storage, internal Nginx), whether `mirror --all` and the offline cache fit your air-gapped/CI setup, and how `--registry` overrides and per-entry signing feel in practice. Repo: https://github.com/IronWade/skilllocks · npm: https://www.npmjs.com/package/skilllocks · Apache-2.0.
