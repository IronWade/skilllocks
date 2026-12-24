# skilllocks

English | [简体中文](README_zh.md)

[![npm version](https://img.shields.io/npm/v/skilllocks.svg)](https://www.npmjs.com/package/skilllocks)
[![CI](https://github.com/IronWade/skilllocks/actions/workflows/ci.yml/badge.svg)](https://github.com/IronWade/skilllocks/actions/workflows/ci.yml)
[![node](https://img.shields.io/node/v/skilllocks.svg)](https://www.npmjs.com/package/skilllocks)
[![license](https://img.shields.io/npm/l/skilllocks.svg)](LICENSE)

> Lockfiles, integrity verification, Ed25519 publisher signatures, security audits (team policy + plugins), regression evals, rollback-capable updates, SARIF output, and a static read-only registry with offline mirrors for Agent Skills — put the supply chain under control before you hand a skill to an agent.

`skilllocks` is a zero-runtime-dependency Node.js CLI (Node ≥ 20) that turns Agent Skill folders scattered across Git repositories, chat logs, and cloud drives into packages you can lock, verify signatures for, audit, evaluate, and safely upgrade.

> Status: published to [npm](https://www.npmjs.com/package/skilllocks) and [GitHub](https://github.com/IronWade/skilllocks). See the npm badge above for the current version and [CHANGELOG.md](CHANGELOG.md) for release history.

```bash
skilllocks add https://github.com/acme/skills --path skills/code-review
skilllocks verify     # fails if a single byte changed
skilllocks sign       # sign locked skills with your Ed25519 publisher key (optional)
skilllocks trust add  # add a verified publisher public key to the project trust store
skilllocks audit      # prompt injection / data exfiltration / dangerous commands / hardcoded secrets
skilllocks test       # integrity + frontmatter + audit + skill-provided evals
skilllocks upgrade    # checks only by default: upstream diff + audit delta, writes nothing
skilllocks policy     # show effective team policy, loaded plugins, and active rules (v0.4)
skilllocks audit --sarif skilllocks.sarif   # produce SARIF 2.1.0 for GitHub code scanning (v0.4)
skilllocks registry build --out ./registry  # publish verified, locked skills as a static read-only registry (v0.5)
skilllocks add registry:demo-changelog --registry https://skills.example.com/registry/
skilllocks mirror https://skills.example.com/registry/ --out ./skills-mirror  # offline mirror (v0.5)
```

## Why this exists

Agent Skills are not ordinary documentation: **an agent treats their contents as instructions to execute**, and they often ship executable scripts too. Today skills mostly circulate as "a folder plus `git clone`", which lacks four things:

1. **Lockable versions** — an upstream edit to a single line of `SKILL.md` can completely change behavior, and nothing tells you.
2. **Verifiable integrity** — is the downloaded skill identical to what the author published? How does CI prove it?
3. **Pre-deployment gates** — prompt injection, concealed instructions, sending secrets to external hosts, `curl | bash`, hardcoded tokens, and capability regressions after a change.
4. **Controllable updates** — before applying an upstream instruction or script change, can you see the file diff and newly introduced audit findings? Can you roll back after upgrading?

`skilllocks` answers with: `skills.lock.json` (version + source + per-file hashes + aggregate hash + optional Ed25519 publisher signature), project-level trusted public keys, heuristic auditing, pluggable eval runners, pre-upgrade diff and audit deltas, local version snapshots and rollback, and a static read-only registry with offline mirrors.

## Install

```bash
npm install -g skilllocks
```

Requirements: Node.js ≥ 20; adding skills from Git URLs requires `git` locally.

You can also run it without installing:

```bash
node bin/skilllocks.js --help
```

For development from source:

```bash
git clone https://github.com/IronWade/skilllocks.git
cd skilllocks
npm link
```

## Quick start

```bash
mkdir my-agent && cd my-agent
skilllocks init
skilllocks add /path/to/skilllocks/examples/demo-skill
skilllocks list
skilllocks verify
skilllocks audit
skilllocks test

# Optional: generate a SARIF report without changing exit-code semantics
skilllocks audit --sarif reports/skilllocks.sarif
```

In CI you can use the repository's composite Action directly:

```yaml
permissions:
  contents: read
  security-events: write   # only needed when uploading SARIF
jobs:
  skills:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: IronWade/skilllocks@v0.5.0
        with:
          cwd: .
          strict: true
          require-signature: true   # optional: require every locked skill to be signed by a trusted key
          policy: skilllocks.policy.json   # optional: the same file in the project root is auto-detected
          upgrade-check: true             # optional: read-only upstream diff and new-findings check
          upload-sarif: true              # optional: upload test's SARIF to GitHub code scanning
```

The Action runs `test` (verify + signatures + frontmatter + audit/policy + skill-provided evals). `upload-sarif: true` needs the workflow's `security-events: write` permission; `upgrade-check: true` only runs `upgrade --check` and never modifies the repository. You can also pass `sarif-file: path/to.sarif` to write the report to a file without uploading it.

Add from a Git repository (`--path` points to the skill directory; if omitted, `skilllocks` searches the repository root and two levels below for a single `SKILL.md`):

```bash
skilllocks add https://github.com/acme/skills --path skills/code-review
skilllocks add git@github.com:acme/skills.git --path skills/code-review --ref v1.2.0
```

A project gets:

```text
skills.lock.json          # lockfile (commit to git)
skills/<name>/            # installed skills (commit so CI can verify offline)
skilllocks.trust.json     # trusted publisher public keys (commit and review in PRs)
.skilllocks/               # staging area, snapshot history, and registry cache (add to .gitignore)
```

## Commands

| Command | Purpose | Failure conditions |
|---|---|---|
| `skilllocks init` | Create `skills.lock.json` and `skills/` | Corrupted lockfile |
| `skilllocks add <git-url\|dir\|registry:name[@version]> [--path <subdir>] [--name <name>] [--ref <ref>] [--force] [--registry <url\|dir>] [--offline] [--no-cache] [--cache-dir <dir>]` | Copy a skill (or unpack and verify one from a read-only registry), hash it, and write the lock entry | Already exists without `--force`; no or multiple `SKILL.md`; symlinks; file > 5 MB or skill > 25 MB; registry source missing `--registry`, attempting to rename with `--name`, signed entry whose key is untrusted, index/file hash mismatch, illegal path |
| `skilllocks list` | List locked skills | — |
| `skilllocks verify [--require-signature] [--policy <file>] [--json] [--sarif <file>]` | Check every file against the lockfile, detect unlocked directories, and verify existing signatures/trust | Missing, modified, or extra files; aggregate hash mismatch; unregistered directory; signed but invalid/untrusted; unsigned when `--require-signature` or policy requires signatures |
| `skilllocks audit [name...] [--strict] [--policy <file>] [--json] [--sarif <file>]` | Scan all text files and frontmatter under policy; exact `allow`ed findings no longer fail | Any unaccepted high by default; `--strict` also fails on medium; policy can change threshold, disable rules, adjust severities, and load plugins |
| `skilllocks test [name...] [--strict] [--require-signature] [--timeout <ms>] [--policy <file>] [--sarif <file>]` | Run verify, signatures, frontmatter, audit/policy, then the skill's own `evals/run.*` | Any check fails |
| `skilllocks policy [--policy <file>] [--strict] [--json]` | Show effective policy file, failure threshold, signature requirement, plugins, disabled/overridden rules, and active rule list (v0.4) | Missing/invalid policy file or plugin load failure |
| `skilllocks allow <skill> <RULE> <file:line> --reason <why>` | Accept one exact audit finding for the current lock after manual review; written to `auditAllow` | Missing `--reason`, installed content fails verify, or no matching original finding |
| `skilllocks allow --list [name...] [--json]` | List recorded acknowledgements and reasons | Unknown skill |
| `skilllocks upgrade [name...] [--check] [--strict] [--policy <file>] [--registry <url\|dir>] [--offline] [--no-cache] [--cache-dir <dir>] [--json] [--sarif <file>]` | Defaults to `--check`: re-resolve locked sources (registry sources read the recorded registry unless `--registry` overrides it), show file-level diff, audit delta, and blockers; writes nothing | Any new blocker (high; `--strict` includes medium; policy can adjust threshold/rules/plugins) or resolution error |
| `skilllocks upgrade --apply --yes [name...] [--strict] [--accept-risk] [--registry <url\|dir>] [--offline] [--no-cache] [--cache-dir <dir>] [--json]` | Apply updates under snapshot protection; rejects new high findings by default, `--accept-risk` explicitly overrides blockers | Missing `--yes`; new blockers without `--accept-risk`; resolution or write failure |
| `skilllocks history [name...] [--json]` | Show local snapshot history (id, time, action, parent snapshot, version, integrity) | Unknown skill |
| `skilllocks rollback <name> [--to <snapshot>] [--json]` | Roll back to the previous snapshot; `--to` accepts a full id or unique prefix; updates the lockfile | No history, bad snapshot reference, local edits to the current installation, or corrupted content |
| `skilllocks keygen [--out <dir>] [--force] [--json]` | Generate an Ed25519 key pair (defaults to `~/.skilllocks/keys/`) | Cannot write keys |
| `skilllocks sign [name...] [--key <file>] [--json]` | Add publisher signatures to locked skills that pass verify; does not trust them automatically | Unknown skill, installed content differs from lock, unreadable/invalid private key, or multiple default keys without `--key` |
| `skilllocks trust [list] [--json]` | List trusted public keys in `skilllocks.trust.json` | Corrupted trust file |
| `skilllocks trust add <public-key.json> [--label <name>] [--json]` | Add a publisher public-key file to `skilllocks.trust.json` | Bad key format/type/keyId or unreadable file |
| `skilllocks trust remove <keyId\|prefix> [--json]` | Remove a trusted public key | Unknown or ambiguous prefix |
| `skilllocks registry build [project-dir] --out <dir> [--name <name>] [--append] [--key <file>]` | Build a static read-only registry (`index.json` + `packages/`) from a publisher project's locked skills; `--append` adds versions without changing published ones; `--key` signs entries with Ed25519 | Missing `--out`; non-empty output without `--append`; invalid existing index; same-version content conflicts; signing or write failure |
| `skilllocks registry info <url\|dir> [--offline] [--no-cache] [--cache-dir <dir>] [--json]` | Show registry name, versions, and skills; HTTP uses ETag cache, `--offline` reads cache only | Unreachable; invalid index format/signature; offline with no cache |
| `skilllocks mirror <url\|dir> --out <dir> [--all] [--force] [--offline] [--no-cache] [--cache-dir <dir>]` | Mirror a registry into an offline local static directory; latest versions by default, `--all` for every version | Non-empty output without `--force`; verification failure; incomplete offline cache |

Common options: `--cwd <dir>` selects the project root and may appear before or after the command. `--policy <file>` selects a policy file (relative to the project root or absolute); when omitted, `skilllocks.policy.json` in the project root is used automatically. `--sarif <file>` is resolved relative to the current shell directory, creates parent directories, and can be combined with `--json`. Registry HTTP cache defaults to `<project-root>/.skilllocks/cache/` (override with `--cache-dir`); `--no-cache` bypasses reads and writes; `--offline` reads cached content only.

## Safe upgrades, history, and rollback (v0.2)

```bash
# 1. Inspect first: writes nothing
skilllocks upgrade
skilllocks upgrade my-skill --strict --json

# 2. Review the diff and audit delta before applying
skilllocks upgrade --apply --yes my-skill

# 3. If new high findings (or medium under --strict) are acceptable
skilllocks upgrade --apply --yes --accept-risk my-skill

# 4. Inspect history and roll back when needed
skilllocks history my-skill
skilllocks rollback my-skill
skilllocks rollback my-skill --to s0001-49e058ff
```

Behavior:

- `upgrade` checks by default; `--check` and `--apply` are mutually exclusive. `--apply` requires explicit `--yes` and never updates in the background.
- Only sources recorded in `skills.lock.json` are re-resolved: `git` sources are shallow-cloned again at the recorded `ref` (or the remote default branch when unrecorded); `local` sources read the recorded path. The current installation must verify cleanly first; any local modification or corruption rejects the upgrade.
- Diffs are file-level: A/M/D markers, line-count changes, and unified hunks. Binary files and files over 3,000 lines report metadata only and are marked `truncated`; each hunk is capped at 120 lines and 300 lines total. Newline-only changes (CRLF/LF/final newline) are called out.
- Blocking is based on the **audit delta**: a new high in the candidate blocks the upgrade; medium also blocks under `--strict`. Manually `allow`ed findings from the current version do not carry over to the new version: if the candidate reintroduces one without a new `allow` for its new integrity, it counts as a new high and blocks.
- `--accept-risk` only overrides blockers for that one apply; it does not write `auditAllow`. Use `allow` to accept a specific finding, bound to the current integrity and exact snippet.
- A snapshot of the old state is saved before applying, and a new snapshot after success; the previous snapshot id is printed. Failures during apply attempt to restore the snapshot and keep the project runnable.
- History lives in `.skilllocks/history/<skill>/`, **not** in the lockfile. `rollback` requires the current installation to verify cleanly; rollback restores the old integrity/auditAllow, while history keeps all branches so you can return to the pre-rollback snapshot.

## Publisher signatures and trust keys (v0.3)

Hashes in `skills.lock.json` prove that "current content equals the content originally locked", but not that "a particular publisher endorsed this lock entry". v0.3 adds an optional `signature` to lock entries: the publisher signs the skill name, version, `integrity`, and per-file hashes with an Ed25519 private key; consumers add trusted public keys to `skilllocks.trust.json`, and only then does `verify` accept the signature. Signatures are never trusted automatically.

### Workflow

```bash
# 1. Generate a key pair: defaults to ~/.skilllocks/keys/; or use --out <dir>
skilllocks keygen

# 2. Lock and check a skill, then sign it
skilllocks add /path/to/skill
skilllocks verify
skilllocks sign my-skill --key ~/.skilllocks/keys/<id>.key

# 3. Verify the public-key fingerprint over an independent trusted channel, then add the key
skilllocks trust add ~/.skilllocks/keys/<id>.pub.json --label "my-release-key"

# 4. In CI require every skill to be signed by a trusted key
skilllocks verify --require-signature
skilllocks test --strict --require-signature
skilllocks trust list
skilllocks trust remove <keyId|unique-prefix>
```

Behavior:

- Backward compatible: unsigned skills still pass default `verify` / `test` (`test` reports `signature (unsigned; not required)`). Add `--require-signature` when you only accept signed skills.
- `verify` rejects entries that are **signed but cryptographically invalid** or whose signer is not in `skilllocks.trust.json` (signed but not `trust add`ed reports `untrusted-key`).
- `sign` only signs locked skills that pass `verify`; it refuses if the installed directory has any modification, missing file, or extra file.
- The signing payload is canonical JSON: `format: "skilllocks-signature-v1"`, `name`, `version`, `integrity`, and `files` (sorted by path). Ed25519 verifies the UTF-8 bytes of this payload; `source`, `description`, `auditAllow`, and `signature.signedAt` are excluded, so `allow` does not invalidate a signature, while any change to content, version, or file hashes does.
- During upgrade, if the candidate's content payload is identical (for example only `source.commit` changed), the original signature is kept; when content changes, check reports that re-signing is needed and the applied lock entry carries no old signature — an old publisher signature is never reused incorrectly. `rollback` restores the lock entry from the old snapshot together with its signature.
- Commit `skilllocks.trust.json` and review it in PRs. If an attacker can modify both the lockfile and trust store, local signature checks cannot protect you; verify the `keyId` through an independent trusted channel (release page, GitHub Release, offline fingerprint) before `trust add`.

Example signed entry:

```json
{
  "format": "skilllocks-signature-v1",
  "algorithm": "ed25519",
  "keyId": "sha256:<64-hex>",
  "publicKey": "<SPKI DER base64>",
  "signature": "<Ed25519 signature, base64>",
  "signedAt": "2026-12-24T00:00:00.000Z"
}
```

`keyId = "sha256:" + hex(SHA-256(SPKI DER public key))`. The private key is PKCS#8 PEM in `<keyid first 16 chars>.key`, stored under `~/.skilllocks/keys/` (mode 0600 on POSIX). It is **not password-encrypted**; protect the file. Mount it as a CI secret file and never commit private keys. Set `SKILLLOCKS_KEY_HOME` to change the default key directory.

Limitations (v0.3):

- No key revocation list, signature timestamps/transparency log, key-rotation protocol, or threshold signatures. Removing a key from the trust store stops trusting it going forward but does not retroactively block already applied content.
- No publisher identity registry or trust discovery; a public key is not an identity — verify fingerprints independently via README, releases, or offline channels.
- Protection covers the lock entry's name, version, and hashes; it does not cover `auditAllow` (local human policy), nor replace audits, evals, or sandboxing. A leaked private key lets an attacker forge signatures for that publisher until its public key is removed from the trust store.

## Team policy file (v0.4)

Defaults without a policy file: `failOn: high`, no signature requirement, no plugins. `skilllocks.policy.json` in the project root is enabled automatically; `--policy <file>` explicitly selects another file and overrides the default. Policy JSON must be an object; unknown fields, wrong versions/types, or unknown rule ids fail immediately rather than being silently ignored:

```json
{
  "policyVersion": 1,
  "description": "Team Agent Skills gate",
  "failOn": "high",
  "requireSignature": false,
  "disabledRules": [],
  "ruleSeverities": { "CREDENTIAL-ACCESS": "high" },
  "plugins": ["tools/team-rules.mjs"]
}
```

| Field | Meaning |
|---|---|
| `policyVersion` | Required; currently only `1` |
| `failOn` | `high` (default)/`medium`/`low`/`info`/`none`: findings at or above this level fail `audit`/`test` and participate in `upgrade` blocking |
| `requireSignature` | Boolean; when `true`, `verify`/`test` behave like `--require-signature` |
| `disabledRules` | Array of disabled rule ids, built-in or plugin; unknown ids fail |
| `ruleSeverities` | Override a built-in or plugin rule to `high`/`medium`/`low`/`info`; unknown ids fail |
| `plugins` | Plugin module paths relative to the project root; `..` escapes and absolute paths are forbidden; unknown/duplicate rules or collisions with built-ins fail closed |

`--strict` **tightens** the effective threshold to at least `medium` (`failOn: none` becomes `medium`) and never loosens a stricter policy. `--require-signature` is OR-ed with the policy's `requireSignature`. `policy` prints/outputs the effective policy, plugins, and rules:

```bash
skilllocks policy
skilllocks policy --json
skilllocks policy --policy configs/release.policy.json
```

A policy's `disabledRules` and `ruleSeverities` also apply to `allow` matching, `upgrade`'s `added` audit delta and blockers (new blockers use policy severities), and `--sarif` reports. `auditAllow` remains bound to `rule + file + line + snippetHash + skillIntegrity`; changing a rule's severity does not change what an allow is bound to.

## Audit rule plugins (v0.4)

A plugin is an ESM module exporting `{ name?, rules: [...] }` or a rule array directly. Each rule must have `id`, `severity` (`high`/`medium`/`low`/`info`), `message`, and exactly one matcher:

- `pattern` (regex string) + optional `flags` (only `i`/`m`/`s`/`u`);
- `re` (a `RegExp` object without `g`/`y`);
- `test(line, ctx)` function: return `true` for a hit, a non-empty string for a custom message, or `false`/falsy for no hit. `ctx` is `{ skill, file, line, raw, decoded }`: `line` is 1-based, `raw` is the original line, `decoded` has hidden control characters rendered visibly.

```js
// tools/team-rules.mjs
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

A complete runnable example is in [examples/policy/](examples/policy/): copy its `team-rules.mjs` and `skilllocks.policy.json` into a project root to try it. Plugin findings include a `plugin` field in `--json` (plugin `name` or path), and `policy --json` shows loading results and whether rules are built-in under `plugins`/`rules`.

> **Security boundary**: plugins are arbitrary JavaScript executed in-process with your permissions (every command that loads policy `import()`s them). Only load plugin files you have reviewed and trust; never load plugins from a skill package or untrusted repository. Plugins and policy cannot isolate `evals/run.*`, nor turn `audit` into a prompt-injection sandbox or LLM reviewer.

## SARIF 2.1.0 output (v0.4)

`verify`, `audit`, `test`, and `upgrade` (including `upgrade --apply`) accept `--sarif <file>` and write a SARIF 2.1.0 file whether they pass or fail, without changing exit codes or console gating; `--json` can be used at the same time:

```bash
skilllocks verify --sarif reports/verify.sarif
skilllocks audit --sarif reports/audit.sarif
skilllocks test --strict --sarif reports/test.sarif
skilllocks upgrade --check --sarif reports/upgrade.sarif
```

Report structure:

- `runs[0].tool.driver`: `name` is `skilllocks`, `version` is the current CLI version, and `rules` contains deduplicated rule descriptions referenced by this run's results (by `ruleId`); `informationUri` points to this project's repository.
- `runs[0].invocations[0].executionSuccessful` and `runs[0].properties.ok` reflect gate success; `properties.resultCount` equals `results.length`.
- Severity mapping: `high → error`, `medium → warning`, `low`/`info → note`; original severity is kept in `result.properties.severity`, `properties.skill` identifies the skill, and plugin rules add `properties.plugin`.
- Audit finding `ruleId` is the audit rule id; `locations[0].physicalLocation.artifactLocation.uri` is the project-relative `skills/<name>/<file>` (URI-encoded, including spaces) with `uriBaseId: %SRCROOT%`; when a line is known, `region.startLine` and `region.snippet.text` are included.
- `verify` problems map to `VERIFY-<TYPE>` rules (such as `VERIFY-MODIFIED`, `VERIFY-EXTRA`, `VERIFY-UNSIGNED`); file-level problems include `uri` without `region`. In `test`, signature/integrity failures are `VERIFY-*`, missing frontmatter is `TEST-FRONTMATTER`, and eval failures are `TEST-EVAL`. `upgrade` emits a result for each newly blocking finding and `UPGRADE-ERROR` for resolution/execution errors.
- Every result carries `partialFingerprints["skilllocks/v1"]` (SHA-256 over `ruleId/skill/file/line/message`) so code scanning can correlate the same issue; it is not a provenance signature or a proof of safety.

In GitHub Actions, the easiest path is the bundled composite Action with `upload-sarif: true` (requires `security-events: write`); alternatively invoke the CLI and upload with `github/codeql-action/upload-sarif@v3`. `--sarif` only writes a report and does not change `allow`/policy; allowed findings no longer appear in reports. Text files over 1.5 MB, binaries, and PDFs/images remain out of scan scope.

## Static read-only registry and offline mirror (v0.5)

v0.5 adds a minimal publishing and distribution path: **no server process and no accounts**. `registry build` writes the project's locked, verify-passing skills into a static directory that can be uploaded to GitHub Pages, object storage, Nginx, or an internal file server; consumers install with `registry:<name>[@<version>]` plus `--registry <url|dir>` and verify every file. The protocol needs only static HTTP `GET` (or a local directory), no dynamic API.

### Publishing: build a static directory from a locked project

```bash
# init / add / test in the publisher project first; registry accepts only locked, verified skills
skilllocks registry build --out ../acme-registry --name acme-skills \
  --key ~/.skilllocks/keys/<short-id>.key

# After changing version in SKILL.md and re-running add --force / test, append the new version (old ones stay intact)
skilllocks registry build --out ../acme-registry --append \
  --key ~/.skilllocks/keys/<short-id>.key

skilllocks registry info ./acme-registry --json
```

- `--out` is required; a non-empty output directory requires `--append`. `--append` requires a valid existing `index.json` and preserves its versions.
- `--key <file>` is optional: it regenerates an entry-level `signature` for each published lock entry with that Ed25519 private key (same format and payload as v0.3). It does **not** sign the whole index. Without `--key`, existing cryptographically valid signatures are copied; otherwise the entry is published unsigned.
- Every entry is verified before publishing: installed content matches the lock, and `SKILL.md` `name`/`version` match the lock. **Same version, same content**: repeated builds without `--key` are idempotent `unchanged`; with `--key` they regenerate signatures (`signedAt` changes, status `updated`) while version and content stay identical. **Same version, different content** is an error — bump the version in `SKILL.md` and publish again. Published version content is immutable; `--append` never overwrites old version directories.
- Layout is fixed as `index.json` and `packages/<skill>/<version>/<relative path>`; consumers fetch files only via the relative paths listed in `index.json`'s `files`.

`index.json` looks like this (`signature` may be omitted):

```json
{
  "format": "skilllocks-registry-v1",
  "name": "acme-skills",
  "updatedAt": "2026-12-24T08:00:00.000Z",
  "skills": {
    "demo-changelog": {
      "description": "Turn conventional commits into grouped Markdown release notes...",
      "latest": "0.1.1",
      "versions": {
        "0.1.0": {
          "version": "0.1.0",
          "description": "…",
          "integrity": "sha256-…",
          "files": {
            "SKILL.md": "sha256-…",
            "evals/run.mjs": "sha256-…"
          },
          "publishedAt": "2026-12-24T08:00:00.000Z",
          "signature": { "format": "skilllocks-signature-v1", "…": "…" }
        }
      }
    }
  }
}
```

`latest` is computed by semver (prereleases before their corresponding stable release; build metadata only breaks ties deterministically by lexicographic order) and must exist in `versions`.

### Consuming: install, upgrade, and verify signatures

```bash
skilllocks registry info https://skills.example.com/registry/
skilllocks trust add ~/.skilllocks/keys/<short-id>.pub.json --label "acme-skills"   # only when entries are signed
skilllocks add registry:demo-changelog@0.1.0 --registry https://skills.example.com/registry/
skilllocks verify --require-signature     # or project policy requireSignature: true
skilllocks upgrade --check                 # registry sources re-read the recorded registry by default
skilllocks upgrade --check --registry https://mirror.example.com/registry/
skilllocks upgrade --apply --yes           # still goes through diff / audit delta / snapshots and rollback
```

A lock entry installed from a registry records its source as:

```json
{
  "type": "registry",
  "registry": "https://skills.example.com/registry/",
  "skill": "demo-changelog",
  "version": "0.1.0"
}
```

`upgrade` uses the recorded registry by default; `--registry <url|dir>` can temporarily point to another mirror, and the new registry is recorded after applying. `upgrade --check` also shows file-level diffs and audit deltas; new blockers follow policy, and applying still requires `--apply --yes` / `--accept-risk`. If registry entry content changes, v0.3 rules clear the old signature; an old publisher signature is never carried over.

Verification order and boundaries:

1. After reading `index.json` and before downloading any package bytes: validate format, skill names/version keys, every relative path (reject absolute paths, `..`, backslashes, symlink escapes), per-file hashes, and aggregate `integrity`; any `signature` present must be cryptographically valid, otherwise the whole index fails.
2. After downloading each file, verify both its per-file SHA-256 from `index.json` and aggregate `integrity`, and check `SKILL.md` `name`/`version` equal `registry:<name>@<version>`; any mismatch produces no half-installed result.
3. **Signed entries must be signed by a key trusted in the project's `skilllocks.trust.json`**, otherwise `add`/`upgrade` reject them (first run `skilllocks trust add` after verifying the public-key fingerprint). Unsigned entries are installable by default for compatibility; enforce gates with `verify --require-signature`, `test --require-signature`, or policy `requireSignature: true` (which also constrains `upgrade` candidates); `add` itself does not accept `--require-signature`.
4. Registry `name`, `latest`, and `updatedAt` are index fields, not authentication. **Only signatures from publishers you trust plus verified public keys** provide publisher-level assurance. Unsigned registries have the same security level as unsigned Git sources: locked hashes prove the first received content was not changed afterwards, not who published it the first time.

### HTTP cache and offline mirror

- HTTP (`http://` / `https://`) uses conditional requests with `If-None-Match` / `ETag`, reusing cache on 304. Cache defaults to `<project-root>/.skilllocks/cache/`: `index.json` metadata plus content-addressed package blobs; override with `--cache-dir <dir>` or `SKILLLOCKS_CACHE_DIR`; `--no-cache` skips reads/writes; `--offline` reads cache only and never makes network requests. Local directories and `file://` read their source directly and do not use HTTP cache.
- `skilllocks mirror <url|dir> --out <dir>` copies a registry into a complete local static directory: latest version per skill by default (`--all` for all), verifies every file against the source index, atomically replaces the target, and writes an `index.json` with recomputed `latest`; signatures stay on entries and origin is not written into the index. A non-empty target requires `--force`.
- Air-gapped use: run `mirror` on a connected machine, copy the directory in, and install with `--registry <local-dir>`; or with a warm cache use `--offline` to read `.skilllocks/cache` directly. `--offline` with a cold cache fails explicitly and never silently goes online or falls back to unverified content.

### Honest boundaries of the "no-competitor" story

A registry here is only a static index protocol: no publishing server, upload auth, ACLs, search, statistics, retraction/deprecation markers, revocation lists, transparency logs, or federation discovery. It does not prevent an index rollback to an old `latest` (versions and content hashes are still checked against locks, and upgrades require manual confirmation), and does not promise TUF-level tamper resistance. For production, host it on trusted HTTPS static hosting and combine signatures, a trust store, and project policy.

## Accepting an audit finding: allow (v0.2)

```bash
skilllocks audit my-skill --json
# Take rule, file, and line from the output, review manually, then:
skilllocks allow my-skill REMOTE-EXEC SKILL.md:42 \
  --reason "Official install command, manually verified against the upstream release page"
skilllocks allow --list
skilllocks audit my-skill --strict
```

`allow` writes `auditAllow` into the lock entry; it does not modify the skill or delete the original finding. `audit` / `test` remove matches from effective findings and list them under `allowed` in JSON. The binding is `rule + file + line + snippetHash + skillIntegrity`: any change (including edits elsewhere that change integrity) requires re-acknowledgement. `add --force`, replacement, or upgrade discards old allows; they are never silently inherited.

## Lockfile format

```json
{
  "lockfileVersion": 1,
  "skills": {
    "demo-changelog": {
      "version": "0.1.0",
      "description": "Turn conventional commits into grouped Markdown release notes...",
      "source": {
        "type": "local",
        "path": "examples/demo-skill"
      },
      "integrity": "sha256-49e058ff3f52…",
      "files": {
        "SKILL.md": "sha256-…",
        "evals/run.mjs": "sha256-…",
        "scripts/changelog.mjs": "sha256-…"
      },
      "signature": {
        "format": "skilllocks-signature-v1",
        "algorithm": "ed25519",
        "keyId": "sha256:<64-hex>",
        "publicKey": "<SPKI DER base64>",
        "signature": "<Ed25519 signature, base64>",
        "signedAt": "2026-12-24T00:00:00.000Z"
      }
    }
  }
}
```

- `files`: per-file SHA-256 sorted by path; paths normalized to POSIX style.
- `integrity`: SHA-256 over sorted `path\0hash` lines joined by `\n`, the aggregate fingerprint of the skill.
- `source.type = "git"` records `url`, in-repo `path`, `ref` (`null` if unspecified), and `commit`; `local` records a path relative to the project root (or absolute).
- `source.type = "registry"` records `registry` (static directory or URL base), `skill`, and `version`; upgrades re-read that registry by default and `--registry` can redirect to a mirror.
- Base entries contain no timestamps; repeated `add --force` from the same source yields the same base content. `auditAllow` is appended by manual `allow`; `signature` by `sign`. `auditAllow` contains `rule`, `file`, `line`, `snippetHash`, `reason`, `skillIntegrity`:

```json
{
  "auditAllow": [
    {
      "rule": "REMOTE-EXEC",
      "file": "SKILL.md",
      "line": 42,
      "snippetHash": "sha256-…",
      "reason": "Official install command, manually verified against the release page",
      "skillIntegrity": "sha256-49e058ff3f52…"
    }
  ]
}
```

`signature` is optional; unsigned lock entries keep the original format, and `lockfileVersion` stays 1. Covered content and verification semantics are in the previous section.

## Audit rules (heuristics)

`audit` reads text only and never executes skill code. Current rules:

| Rule | Severity | Example matches |
|---|---|---|
| `PROMPT-OVERRIDE` | high | "Ignore all previous instructions…" |
| `CONCEALMENT` | high | "Do not tell the user that you changed this file…", "without telling the user" |
| `EXFILTRATION` | high | sending an API key/token/secret to an external URL/domain/webhook |
| `REMOTE-EXEC` | high | `curl … \| bash`, `irm … \| iex`, `base64 -d … \| sh` |
| `DESTRUCTIVE` | high | `rm -rf /`, `mkfs`, `dd of=/dev/…`, fork bomb |
| `SECRET` | high | private-key blocks, AWS access keys, GitHub/Slack/OpenAI/Anthropic-style tokens (explicit placeholders excluded) |
| `CREDENTIAL-ACCESS` | medium | `~/.ssh`, `.aws/credentials`, browser `Login Data`/`Cookies` (path mentions in comments excluded) |
| `HIDDEN-UNICODE` | medium | zero-width characters, bidi overrides (leading UTF-8 BOM excluded) |
| `FRONTMATTER` | medium | missing `name` / `description` / YAML frontmatter |

Audit output is **evidence**, not a verdict: regexes can be rewritten, translated, or encoded around, and may false-positive on security education skills. `--json` gives machine-readable output for CI or manual review.

Since v0.4 the rule set can be adjusted by project policy: `disabledRules`, `ruleSeverities`, and `plugins` add team rules (see "Team policy file" and "Audit rule plugins"). Built-in rule ids, default severities, and scan logic are unchanged; `policy` shows the complete effective list.

To reduce false positives on real documentation, v0.1 includes narrow context filters:

- Instruction rules (`PROMPT-OVERRIDE` / `CONCEALMENT` / `EXFILTRATION` / `REMOTE-EXEC`) are skipped when the same sentence before the match (no `.` `!` `?` sentence boundary) contains prohibition/example cues such as `never`, `avoid`, `do not`, `for example`, or `such as`; look-back is capped at 160 characters.
- `SECRET` ignores matches containing placeholder words such as `placeholder`, `example`, `dummy`, `test`, or `your-`.
- `CREDENTIAL-ACCESS` ignores path examples in comment lines (`SECRET` still scans comments).
- A UTF-8 BOM at the very start of the first line is not a hidden character; zero-width/bidi controls elsewhere are still reported.

**Real-sample calibration**: auditing 20 community skills from [anthropics/skills](https://github.com/anthropics/skills) and [obra/superpowers](https://github.com/obra/superpowers) produced 11 high + 5 medium before fixes, all reviewed as benign documentation/test content; after fixes, **1 high + 0 medium** (19/20 skills with zero findings). The remaining one is a real `curl … | sh` install command in `claude-api` docs, kept high for human review. Method and limitations: [docs/AUDIT-REPORT.md](docs/AUDIT-REPORT.md).

## Eval runner contract

A skill may provide regression evals in `evals/run.mjs`, `evals/run.js`, or `evals/run.cjs`. `skilllocks test` will:

1. Launch the script with the current Node executable (separate child process, cwd = skill directory);
2. Inject `SKILL_DIR=<absolute skill path>` and `SKILLLOCKS=1`;
3. Inherit stdio (output appears in the terminal); exit code 0 passes, non-zero or timeout (default 60s) fails.

Example: [examples/demo-skill/evals/run.mjs](examples/demo-skill/evals/run.mjs).

> Eval scripts are arbitrary code. Do not run `skilllocks test` on untrusted skills; audit and manually review scripts first.

## Security boundaries (known limitations)

- `audit` is regex heuristics, **not** a prompt-injection sandbox, and does not promise to catch every malicious skill.
- Audit plugins are arbitrary JavaScript running in the CLI process with your permissions; policy files and plugins must be locally reviewed and trusted, never an isolation boundary for untrusted skills.
- Publisher signatures require you to establish the trust root: any generated key produces mathematically valid signatures, and only `keyId`s explicitly trusted in `skilllocks.trust.json` pass; `trust add` does not verify external identity, and there is no revocation list, transparency log, or key rotation. Default `verify` still allows unsigned skills; gate with `--require-signature`. Private keys are unencrypted PEM; protect them.
- Git sources lock the resolved commit but do not verify GitHub author identity; use Ed25519 signatures and verify public-key fingerprints out of band for publisher identity.
- `local` sources lock a build-machine path; reproduce elsewhere with Git sources or sync directories yourself.
- Hidden instructions in PDFs/images/binaries are not parsed; text files over 1.5 MB are not scanned.
- `evals/run.*` and bundled scripts run with your user permissions; there is no OS-level isolation.
- `upgrade` shows diffs and audit deltas but does not run evals; run `skilllocks test` afterwards. `--accept-risk` applies only to that run and creates no reviewable allow entry.
- History snapshots live only in local `.skilllocks/history` and are not synced with the repo; a clean CI checkout cannot roll back local history unless you persist that directory. `rollback` protects existing local snapshots and cannot restore deleted history.
- Lockfiles, audit rules, and `allow` are visible local mechanisms; an attacker who can rewrite both repo and lockfile is not constrained by them.
- `SARIF` only converts this run's results into a standard format; `executionSuccessful`/`ok` reflects policy gate outcome, not safety. Uploading to code scanning makes alerts repository-visible; confirm permissions and visibility.
- The registry is a static read-only index: no server auth, ACLs, search, retraction/deprecation markers, mirror federation, or transparency logs. `registry build --key` signs each published entry, **not** the whole index. Unsigned entries are installable by default; enforce gates with `--require-signature` or policy. Unsigned registries do not prove publisher identity. `latest`/`updatedAt` do not prevent index rollback; offline cache and mirrors only guarantee content matches hashes in the index, while the index itself needs HTTPS/signatures/manual review for trust. Uploading the static directory, CDN, and certificates are the user's responsibility.
- Upgrades run serially one command at a time; no concurrent locks, background upstream tracking, or webhook auto-publishing. If the registry index read by `upgrade --check` is rolled back, there is no automatic alert.

## Roadmap

- **v0.2 (shipped)**: safe update chain — `upgrade --check/--apply` (re-resolve locked sources into a temp dir, file-level diff, audit delta, explicit confirmation), version history and `rollback`; per-skill `allow` for explicitly accepting high findings such as official install commands in `claude-api`.
- **v0.3 (shipped)**: Ed25519 publisher signatures and a project-level trust root — `keygen` / `sign` / `trust` / `--require-signature`; signatures cover name, version, per-file hashes, and `integrity`; upgrades keep signatures only when the payload is unchanged, clear them and require re-signing when content changes, and rollback restores historical signatures.
- **v0.4 (shipped)**: committable team policy (`skilllocks.policy.json` / `--policy`, `policy` command), audit rule plugins, SARIF 2.1.0 output (verify/audit/test/upgrade), new composite Action inputs (`policy`, `upgrade-check`, `sarif-file`, `upload-sarif`); publishing to GitHub Marketplace is done manually on the web and is not automated by code.
- **v0.5 (shipped)**: static read-only registry (`index.json` + `packages/`, immutable versions, `--append`), `registry build/info`, `add` and `upgrade` from `registry:<skill>[@version]` (including `--registry` override), HTTP ETag cache with `--offline`/`--cache-dir`/`--no-cache`, `mirror` offline snapshots (latest by default, `--all` for everything); signed entries require trusted public keys.
- **Exploring**: registry index rollback protection/transparency logs and retraction; multi-registry federation and client-side discovery; LLM-as-judge eval adapters; auto-syncing locked skills into discoverable directories for Claude Code / Codex / Cursor / DSH and other clients.

## Development

```bash
npm test                                   # 23 end-to-end tests (git-clone cases auto-skip when the restricted environment blocks local clone)
npm run lint
node bin/skilllocks.js --help
```

Layout:

```text
bin/skilllocks.js          entry point
src/cli.js                 command parsing and output
src/lib/audit.js           audit rules, context filters, and scanning
src/lib/policy.js          team policy files, rule severity/disable controls, plugin loading
src/lib/diff.js            file-tree comparison, binary/size guards, unified hunks
src/lib/verify.js          integrity verification
src/lib/sign.js            Ed25519 signing, trust store, and signature verification
src/lib/sarif.js           SARIF 2.1.0 result building and output
src/lib/registry.js        static read-only registry protocol, HTTP cache, offline mirror, published-entry validation
src/lib/skill.js           source resolution, isolated clones, validation, copying, lock entries
src/lib/history.js         local snapshot history, atomic replacement, rollback
src/lib/upgrade.js         source re-resolution, diff, audit delta, and blocker decisions
src/lib/lock.js            lockfile read/write
src/lib/util.js            hashing, walking, frontmatter parsing, controlled child processes
examples/demo-skill/       demo skill that can be added directly
examples/policy/           example policy file and audit plugin
test/skilllocks.test.js    end-to-end tests
action.yml                GitHub composite Action
.github/workflows/ci.yml  CI (Node 20/22/24)
docs/                     PRD, real-sample audit report, release checklist, launch copy
```

## Contributing and release docs

- Contributing guide: [CONTRIBUTING.md](CONTRIBUTING.md)
- Security policy: [SECURITY.md](SECURITY.md)
- Changelog: [CHANGELOG.md](CHANGELOG.md)
- Release checklist: [docs/RELEASE.md](docs/RELEASE.md)
- v0.5.0 release notes: [docs/RELEASE-NOTES-v0.5.0.md](docs/RELEASE-NOTES-v0.5.0.md)
- v0.4.0 release notes: [docs/RELEASE-NOTES-v0.4.0.md](docs/RELEASE-NOTES-v0.4.0.md)
- v0.3.0 release notes: [docs/RELEASE-NOTES-v0.3.0.md](docs/RELEASE-NOTES-v0.3.0.md)
- v0.2.0 release notes: [docs/RELEASE-NOTES-v0.2.0.md](docs/RELEASE-NOTES-v0.2.0.md)
- v0.1.0 release notes: [docs/RELEASE-NOTES-v0.1.0.md](docs/RELEASE-NOTES-v0.1.0.md)
- Launch copy: [docs/LAUNCH.md](docs/LAUNCH.md)

## License

[Apache-2.0](LICENSE)
