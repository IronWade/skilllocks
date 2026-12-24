# Changelog

English | [简体中文](CHANGELOG_zh.md)

Notable changes to this project are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [0.5.0] - 2026-12-24

Static read-only registry and offline mirror: no new server, but locked skills can be published as an index plus packages on any static host, and consumers can install, upgrade, verify, and mirror them offline by version.

### Added

- Lightweight static registry protocol `skilllocks-registry-v1`: `index.json` (`format`, `name`, `updatedAt`, `skills.<name>.{description,latest,versions}`, each version with `version`, `description`, `integrity`, `files`, `publishedAt`, optional `signature`) and the `packages/<skill>/<version>/<relative path>` layout; no server API — any static HTTP host or local directory works.
- `skilllocks registry build [project-dir] --out <dir> [--name <name>] [--append] [--key <file>] [--json]`: builds a registry from locked skills in the publisher project that pass `verify` and whose `SKILL.md` name/version match the lock. A non-empty output directory requires `--append`; versions are immutable (same version + same content is idempotent; same version + different content errors and requires a version bump); `--key` uses an Ed25519 private key to generate an entry-level signature for each published entry without modifying the lockfile; without `--key`, existing cryptographically valid signatures are copied, otherwise entries are unsigned.
- `skilllocks registry info <url|dir> [--offline] [--no-cache] [--cache-dir <dir>] [--json]`: reads and validates a registry and outputs its name, update time, skill list, versions, and `latest`.
- `skilllocks add registry:<skill>[@<version>] --registry <url|dir> [--offline] [--no-cache] [--cache-dir <dir>]`: fetches the requested version (default `latest`) into a temp directory and only swaps it in after verifying every file hash, aggregate `integrity`, and `SKILL.md` name/version against `index.json`; `--path`, `--ref`, and renaming (`--name`) are rejected; the lock `source` records `{type:"registry", registry, skill, version}`.
- `skilllocks upgrade` (`--check`/`--apply`) supports `type:"registry"` sources: re-resolves the recorded registry by default, with `--registry <url|dir>` selecting a mirror/other base, while keeping file-level diffs, audit deltas, policy blockers, signature rules, snapshots, and rollback; `--offline`/`--no-cache`/`--cache-dir` work as well.
- `skilllocks mirror <url|dir> --out <dir> [--all] [--force] [--offline] [--no-cache] [--cache-dir <dir>] [--json]`: copies a registry into a local static directory; mirrors each skill's `latest` by default, or every version with `--all`; verifies every file, recomputes each skill's `latest`, keeps entry signatures, and atomically replaces the target directory; non-empty targets require `--force`.
- HTTP (`http://`/`https://`) conditional requests and cache: `If-None-Match`/`ETag` → 304 reuses cached data; cache defaults to `<project-root>/.skilllocks/cache/` (index metadata + content-addressed package blobs), overridable with `--cache-dir` or `SKILLLOCKS_CACHE_DIR`; `--no-cache` skips cache reads/writes; `--offline` only reads cache/local directories and never makes requests; cold-cache offline runs fail with a clear error.
- Entry-level signature verification: signed registry entries are cryptographically verified before any package bytes are downloaded; install/upgrade require a key trusted in the current project's `skilllocks.trust.json`; untrusted signatures are rejected before anything half-installed is written. Unsigned entries are allowed by default; use `verify --require-signature`, `test --require-signature`, or policy `requireSignature: true` for gates (policy also applies to `upgrade` candidates).
- Tests: 3 new end-to-end cases (23 total, 23 passing locally): static registry build/info/add/upgrade/version immutability; signed registry trust enforcement and rejection of tampered index/signature/path without writing escape targets; local HTTP static server with ETag/304 caching, offline add/info/mirror after network loss, and cold-cache failure.

### Changed

- `package.json` version bumped to `0.5.0`; description/keywords add registry, static-hosting, offline, mirror; lint includes `src/lib/registry.js`.
- CLI help and README gain v0.5 sections; `upgrade` accepts `--registry`/`--offline`/`--no-cache`/`--cache-dir`; `add` can install `registry:` sources.
- `skills.lock.json` `lockfileVersion` remains `1`; the new `source.type: "registry"` entries require no migration for old git/local sources or lockfiles.
- Version comparison adds deterministic tie-breaking (semver-equal build metadata sorted by version string) so `latest` does not depend on JSON key order.

### Fixed

- Index building and existing-version lookup use `Object.hasOwn` for `skills[name]` and `versions[version]`, preventing valid skill/version names such as `constructor` from hitting object prototype properties.
- `registry build` cryptographically verifies entry signatures before copying them; refuses to append when a published version is malformed, a directory is missing, or a content hash mismatches, and cleans up newly created directories on failure.
- Concurrency/partial-write protection: package directories are written to a temp dir then renamed; mirror writes a temp dir then atomically replaces; registry downloads go to a temp dir and are cleaned up on verification failure.

### Security and limitations

- The registry is a static read-only index: no server auth, upload API, ACLs, search, statistics, retraction/deprecation markers, revocation lists, transparency logs, or mirror federation; static uploads and HTTPS/CDN setup are the user's responsibility.
- `--key` signs each published entry's `name/version/integrity/files`, not the whole `index.json`; `name`, `latest`, and `updatedAt` are not signature-protected, so index rollback or `latest` rollback is not prevented; use locked versions, manual review, and trusted hosting for additional assurance.
- Unsigned registries do not prove publisher identity and are allowed by default (use `--require-signature`/policy for gates); `add` does not require signatures; `trust add` does not verify external identity — verify public-key fingerprints via independent channels.
- Cache and mirror only guarantee content matches hashes/signatures in the index; the index itself must come from trusted HTTPS/signatures/manual review. No certificate pinning, OCSP, or cache expiration policy; `--offline` works with a warm cache and never silently falls back online on a cold cache.
- Still no concurrent locking, background upstream tracking, webhook auto-publishing, or multi-registry federation; `upgrade` still needs explicit `--apply --yes`, and `--accept-risk` applies only to that run.

## [0.4.0] - 2026-12-24

Team policy, audit plugins, and SARIF: turn "which issues must block" from CLI flags into a committable, reviewable project config, and feed results into GitHub code scanning.

### Added

- Team policy file `skilllocks.policy.json` (or `--policy <file>`, resolved relative to the project root): `policyVersion: 1`, supports `description`, `failOn` (`high`/`medium`/`low`/`info`/`none`), `requireSignature`, `disabledRules`, `ruleSeverities`, `plugins`; unknown fields or invalid types/versions/rule references always error. A default file in the project root is auto-enabled; an explicit `--policy` errors if missing.
- `skilllocks policy [--policy <file>] [--strict] [--json]`: validates and displays effective policy, source, failure threshold, signature requirement, disabled/overridden rules, loaded plugins, and the active rule list; `--json` outputs `{ok, policyFile, policyFileExists, failOn, policyFailOn, requireSignature, disabledRules, ruleSeverities, plugins, activeRules, rules}`.
- Policy drives every gate: `audit`/`test` use policy `failOn` (`--strict` only tightens to at least `medium`, never loosens); `verify`/`test` use `requireSignature` (OR with `--require-signature`); `allow` matches original findings under the policy rule set/severities; `upgrade` computes audit deltas/blockers under the policy; `verify`/`audit`/`test`/`upgrade` all accept `--policy`.
- Audit rule plugins: policy `plugins` lists ESM files relative to the project root (absolute paths or `..` escapes are forbidden), default-exporting a rule array or `{ name?, rules }`. Rules require `id`, `severity` (`high`/`medium`/`low`/`info`), `message`, and exactly one matcher: `pattern` (+ optional `flags`, only `i`/`m`/`s`/`u`), `re` (`RegExp`, `g`/`y` forbidden), or `test(line, ctx)` (returns `true`, a non-empty custom message string, or falsy). `ctx` is `{skill, file, line, raw, decoded}`; `line` is 1-based. Duplicate ids, collisions with built-ins, empty plugins, bad regexes, and non-function `test` fail closed; plugin findings carry `plugin` in JSON.
- SARIF 2.1.0 output: `verify [--sarif <file>]`, `audit [--sarif <file>]`, `test [--sarif <file>]`, `upgrade [--sarif <file>]`. Files are written whether gates pass or fail (parent directories created; exit codes and text/`--json` behavior unchanged); includes `tool.driver` (name/version/semanticVersion/informationUri/rules), `invocations[0].executionSuccessful`, `properties.ok/resultCount`, deduplicated rule descriptions, relative `skills/<name>/<file>` URIs (`%SRCROOT%`, URI-encoded), line/snippet, and `partialFingerprints["skilllocks/v1"]` (SHA-256). Severity mapping `high→error`, `medium→warning`, `low`/`info→note`. `verify` issues use `VERIFY-<TYPE>`; `test` frontmatter uses `TEST-FRONTMATTER` and evals `TEST-EVAL`; new `upgrade` blockers use their rule id and execution/parse errors use `UPGRADE-ERROR`.
- Composite Action adds inputs `policy`, `upgrade-check` (default `false`, runs read-only `upgrade --check` only), `sarif-file`, and `upload-sarif` (default `false`; when `true`, uploads test SARIF to code scanning, requiring `security-events: write`); adds output `sarif-file`.
- Runnable examples `examples/policy/team-rules.mjs` and `examples/policy/skilllocks.policy.json`; README adds "Team policy file", "Audit rule plugins", and "SARIF output" sections.
- Tests: 3 new end-to-end cases (20 total; 19 passing locally + 1 git transport case skipped in the sandbox environment): policy fields/validation and gates, plugin rules/allow/upgrade blockers/load failures, and SARIF (verify/audit/test/upgrade, `policy failOn: none`, tampering, signature failure, eval failure, new upgrade finding).

### Changed

- Old projects without policy files keep the same defaults (`failOn: high`, no signature requirement, built-ins only); `skills.lock.json` and `lockfileVersion: 1` are unchanged.
- `package.json` version bumped to `0.4.0`; lint includes `src/lib/policy.js` and `src/lib/sarif.js`; keywords add `sarif`, `policy`, `github-action`.
- Audit rules can now be disabled or re-leveled by policy; the 9 built-in rules keep their default severities and scan logic.

### Security and limitations

- Policy plugins are arbitrary JavaScript executed in-process with current user permissions (every policy-loading command `import()`s them). Only load reviewed, trusted local plugins; plugins are not a sandbox for untrusted skills.
- SARIF only converts this run's results; `ok`/`executionSuccessful` reflects policy gates, not content safety. `audit` remains heuristic with false positives/negatives; visibility of plugins and policy does not stop an attacker who can rewrite the repository too.
- Policy files cannot set per-skill thresholds, nor support remote policy inheritance, policy signing, or rule-package dependencies; Marketplace listing is not automated and must be done on the GitHub web UI.

## [0.3.0] - 2026-12-24

Publisher signatures and trust root: bind lock entries to public keys the project explicitly trusts via Ed25519.

### Added

- `skilllocks keygen [--out <dir>] [--force] [--json]`: generates an Ed25519 publisher key pair under `~/.skilllocks/keys` by default (`<first 16 chars of keyId>.key` PKCS8 PEM, `<...>.pub.json` public-key descriptor); private-key file mode is `0600`; `--out` selects a directory, `--force` overwrites same-name key files, and `SKILLLOCKS_KEY_HOME` overrides the default directory.
- `skilllocks sign [name...] [--key <file>] [--json]`: writes an optional `signature` into lock entries for locked skills that pass `verify` (`format: skilllocks-signature-v1`, `algorithm: ed25519`, `keyId`, `publicKey`, base64 `signature`, `signedAt`). The signing payload is canonical JSON `{format, name, version, integrity, files}` (`files` sorted by path) as UTF-8 bytes; errors if installed content differs from the lock, the private key is missing, or keys are ambiguous; never auto-trusts the public key.
- `skilllocks trust [list] [--json]`, `trust add <public-key.json> [--label <name>] [--json]`, `trust remove <keyId|unique-prefix> [--json]`: maintain project `skilllocks.trust.json` (`trustVersion: 1`, exact `keyId + algorithm + publicKey` matching); `trust add` validates only key format and keyId, not external identity.
- `verify --require-signature` and `test --require-signature`: require a trusted, valid signature on every lock entry. `verify` results gain per-skill `signature` status; `test` reports signature status and includes signature problems in failure conditions.
- Signature status semantics: unsigned skills still pass default `verify`/`test` and report `unsigned; not required`; signed but cryptographically invalid (`signature-invalid`) or a public key not in the trust store (`untrusted-key`) fails by default.
- Signature handling across upgrade and rollback: if the candidate's content payload is identical to current (for example only `source.commit` changed), the old signature is kept; when content changes, the old signature is cleared (`upgrade --check` reports `signatureCleared` and asks for re-signing), and `upgrade --apply` stores no old signature; `rollback` restores the old snapshot's lock entry with its original signature; signing again restores passing status.
- Composite Action adds `require-signature` input (when `true`, passes `--require-signature` in CI).
- Tests: 3 new end-to-end cases (17 total): Ed25519 signing/trust/tamper detection, unsigned policy and refusing to sign tampered content, and upgrade clearing signatures with rollback restoring them.

### Changed

- `skills.lock.json` `lockfileVersion` remains `1`; `signature` is optional, so old unsigned lockfiles work without migration.
- The local trust chain only fails when lockfile and trust store are tampered with together; docs explicitly require verifying public-key fingerprints over an independent trusted channel before `trust add`.
- `package.json` and `docs/`: version bumped to `0.3.0`; README gains signing and trust sections; PRD/LAUNCH/release notes updated.

### Known limitations

- No key revocation list, signature transparency log/trusted timestamps, key-rotation protocol, threshold signatures, or publisher identity registry; removing a public key from the trust store stops trusting old signatures going forward but does not retroactively block already applied content.
- Private keys are unencrypted PKCS8 PEM (mode `0600`); a leak allows forging that publisher's signatures. Protecting private keys and verifying public-key fingerprints out of band remain the user's responsibility.
- Unsigned skills are still allowed by default; require signatures explicitly in CI and locally with `--require-signature` (or `require-signature: true` in the Action).
- Signatures only prove the holder of the corresponding private key endorsed the `name/version/integrity/files` payload; they do not prove content safety or replace `audit`, evals, or sandboxing. `source`, `description`, `auditAllow`, and `signedAt` are outside the payload.

## [0.2.0] - 2026-12-24

Safe update chain: see diff and audit delta before upgrading, apply after explicit confirmation, and roll back old state.

### Added

- `skilllocks upgrade [name...]` (defaults to `--check`): re-resolves locked git/local sources and prints versions, commits, file-level diffs (A/M/D, line counts, unified hunks), audit deltas, and blockers; `--json` outputs `{mode, ok, results}`.
- `skilllocks upgrade --apply --yes`: applies updates under snapshot protection; rejects new high findings by default and new medium under `--strict`; `--accept-risk` explicitly overrides blockers for this run without writing allow entries; exits 1 if any skill fails or is blocked.
- Pure-JS file-tree diff (`src/lib/diff.js`): zero-dependency LCS; binary and >3,000-line files show metadata only; at most 120 lines per hunk and 300 total; single comparison capped at 4M cells.
- Version history and rollback: `skilllocks history [name...] [--json]`, `skilllocks rollback <name> [--to <snapshot>]`; snapshots live in `.skilllocks/history/<name>/` and record action, parent snapshot, version, integrity; `rollback` defaults to the parent snapshot and `--to` accepts a full id or unique prefix.
- `skilllocks allow <skill> <RULE> <file:line> --reason <why>` and `skilllocks allow --list`: after manual review, accept one exact original finding under the current integrity; bound to rule + file + line + snippetHash + skillIntegrity; effective in `audit`/`test` and listed under `allowed` in `--json`.
- `audit.js`: `applyAllowlist`, `buildAllowEntry`, `diffAudit`, and stable finding keys.
- Tests: 5 new end-to-end cases: history/rollback branches, allow binding and non-inheritance, blocking/accepted-risk/rollback/re-upgrade integration, git source ref/commit checks, and binary/oversized diff guards.

### Changed

- `add --force` snapshots the old installation before replacing if it verifies cleanly; if the old installation has local edits, no snapshot is created, a warning is printed, and overwrite follows old behavior so unlocked content is never recorded in history.
- Successful `upgrade --apply` saves a new snapshot; failure attempts to swap the directory back to the pre-upgrade snapshot and restore the lockfile.
- Git sources record `ref` in lock `source` (`null` if unspecified); `sourceLabel` can show `ref@shortCommit`.
- `rollback` only accepts a current installation with no local edits; rollback restores the lock entry's integrity and `auditAllow` together while preserving history branches.

### Known limitations

- Still no publisher signatures/identity verification or registry; audit is heuristic and evals are not run.
- `upgrade` does no remote discovery or automatic upstream tracking; it only re-resolves sources already recorded in the lock — it is not a background auto-updater.
- History snapshots are local only and not synced with the repo/lockfile; a clean CI checkout has no local history to roll back.
- `--accept-risk` applies only to this run and leaves no allow record; `allow` binds only to current integrity and is not inherited after upgrade/replacement/`add --force`.
- Binary/oversized diffs are summary-only, and the audit text scan limit remains 1.5 MB.

## [0.1.0] - 2026-12-24

First public release.

### Added

- CLI commands: `init`, `add`, `list`, `verify`, `audit`, `test` (zero runtime dependencies, Node ≥ 20).
- `add` supports local directories and git repositories (`--path`, `--ref`, `--name`, `--force`); git sources lock to a specific commit, clones are isolated in temp directories, with guards for symlinks, 5 MB per file, and 25 MB per skill.
- `skills.lock.json`: version, source, per-file SHA-256, aggregate integrity (no timestamps; reproducible for the same input).
- `verify`: detects modified, missing, extra files, aggregate hash mismatches, and unlocked directories.
- Heuristic `audit`: prompt override, concealment instructions, data exfiltration, remote execution, destructive commands, hardcoded secrets, credential access, hidden Unicode, and frontmatter integrity.
- `test`: chains verify, frontmatter, audit, and the skill's own `evals/run.{mjs,js,cjs}` runner (default 60s timeout).
- `examples/demo-skill`: demo skill with a runnable eval.
- `.github/workflows/ci.yml` (Node 20/22/24) and composite `action.yml`.
- `docs/AUDIT-REPORT.md`: false-positive calibration report on 20 real community skills.

### Changed

- `--cwd` is a global option and now works both before (`skilllocks --cwd DIR verify`) and after (`skilllocks verify --cwd DIR`) the command.
- `init` creates missing nested project directories automatically.
- git clone stderr is inherited by the terminal, so it no longer fails in restricted environments that cannot capture piped stdio.
- Narrowed audit false positives from real samples: prohibition/example cue words in the same sentence, placeholder test keys, credential paths in comments, leading UTF-8 BOMs, and ordinary `send … token … to use` technical documentation sentences.

### Fixed

- `CONCEALMENT` no longer treats generic prohibitions such as "don't sell the framework to users" as instructions to hide an agent's own behavior.
- `EXFILTRATION` no longer reports high for the word `exfiltrate` or generic `send/token` technical explanations.
- `SECRET` no longer reports high for example keys explicitly marked as placeholders.
- `HIDDEN-UNICODE` no longer treats a leading UTF-8 BOM as a hidden instruction; zero-width/bidi controls in body text are still reported.

### Known limitations

- `audit` is heuristic evidence, not a sandbox or verdict; it can be bypassed by rewriting/translation/encoding, Chinese coverage is limited, and it does not parse binaries/images/PDFs or scan text over 1.5 MB.
- `evals/run.*` and bundled skill scripts run with current user permissions and have no OS-level isolation.
- No publisher signatures/identity verification yet; git sources lock only the commit cloned at that time.
- No `upgrade`, `diff`, or `rollback` yet; `add --force` directly replaces the old directory (old versions are not kept).
- `local` sources record a build-machine path; reproduce across machines with git sources or by syncing directories.
