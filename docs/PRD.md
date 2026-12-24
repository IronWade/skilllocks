# skilllocks Product Requirements Document (PRD)

English | [简体中文](PRD_zh.md)

> Version: v0.5 · 2026-12-24 · Status: v0.1.0–v0.5.0 released to GitHub and npm. See `RELEASE.md` for the release process and release notes.

## 1. In One Sentence

**An npm lockfile + security gates + regression evals for Agent Skills.** Before installing any skill into an Agent, lock, verify, audit, and test it.

## 2. Problem

Skills are becoming the capability-distribution unit for Agents (the Anthropic Agent Skills spec, DSH, ClawHub, and various `SKILL.md` repositories). A skill is a mix of natural-language instructions and optional scripts/resources:

- Models execute the instructions as high-priority context, so **a single poisoning attempt can become data exfiltration or unauthorized action**;
- Scripts run with user permissions, and **without a lockfile, upstream tampering goes undetected**;
- Instruction changes often have no obvious syntax errors, so **unit tests and linters miss capability regressions**;
- Teams review dozens of lines of Markdown in PRs, **without an automatable gate**.

Existing tools each cover only one part: git handles distribution but not integrity semantics; npm/pnpm targets JS code rather than Agent instructions; directory and security scanners target code vulnerabilities rather than prompt injection and concealed instructions; client skill managers handle installation but offer no unified lockfile or evals.

## 3. Positioning and Differentiation

| Approach | What it does | What it lacks |
|---|---|---|
| git clone / submodule | Fetch and update | Per-file integrity semantics, audit, evals, and drift detection |
| npm / pnpm | JS package management, lockfile | Does not understand `SKILL.md`, instruction safety, or prompt injection; requires a registry/package structure |
| Client skill manager | Local discovery, enable/disable | Vendor lock-in; typically no hashing, audit, or regression evals |
| Code/dependency security scanners | CVEs, code rules | Do not scan natural-language instructions for hidden directives or unauthorized semantics |
| **skilllocks** | Unified open lockfile + integrity checks + Ed25519 publisher signatures and a project trust root + instruction-level audit (committable team policy and plugins) + built-in eval runner + pre-upgrade diff/rollback + static read-only registry/offline mirror + SARIF/CI-friendly | No hosted registry service, accounts/search, or multi-registry federation; signing is optional and not enforced by default |

**Wedge**: an open-format, zero-dependency `skills.lock.json` that any Agent client can consume, plus the most valuable official audit rule pack.

## 4. Target Users and JTBD

- **Heavy individual Agent users / independent developers**: when installing a skill from the community, they want to know “Is it safe? What changed? Does it still work?”
- **Team AI platform/tools engineers**: they need to distribute curated skills in an auditable way to every member’s Claude Code / Codex / Cursor / DSH.
- **Skill authors**: they want their skills to be easier to trust and adopt, with regression tests.

Typical job:

> When we bring third-party skills into our team’s Agents, I want to pin versions in CI, block dangerous instructions, and see evaluation results before upgrading, so we do not have to manually read hundreds of lines of Markdown.

## 5. Baseline Scope (v0.1, Released)

**In scope**

- `add`: supports local directories, `SKILL.md` files, and git URLs; locates the skill automatically or via `--path`; `--ref`; `--name`; `--force`.
- Per-file SHA-256 + aggregate integrity; fixed fields in `skills.lock.json`, no timestamps.
- `verify`: five issue types: missing / modified / extra / integrity / unlocked.
- `audit`: 9 rule categories (prompt override, concealment, exfiltration, remote-exec, destructive, secret, credential access, hidden unicode, frontmatter).
- `test`: verify + frontmatter + audit + optional `evals/run.{mjs,js,cjs}` subprocess evals.
- `list`, `init`, `--json`, `--strict`, `--cwd`.
- Security baseline: reject symlinks, 5 MB per file / 25 MB per skill limits, staging directory + atomic replacement, cleanup after temporary git clone.

**Out of scope (explicitly excluded from v0.1)**

- No hosted registry/marketplace/account system (v0.5 delivers static read-only registry artifacts and offline mirrors, not a hosted platform);
- Does not automatically modify or install into client skill directories;
- No LLM-as-judge scoring;
- No digital signatures (v0.3 delivered optional Ed25519 signatures and a project trust store);
- No automatic updates/rollback (deferred to v0.2, since delivered).

## 5.1 Delivered in v0.2: Secure Update Path

Calibration on real samples showed that false positives mainly come from natural-language context, which signatures cannot solve; upstream updates are the most failure-prone moment in the supply chain. v0.2 therefore prioritized:

**In scope**

- `upgrade`: defaults to `--check`, with read-only display; only `--apply --yes` writes. Re-resolves the source recorded in the lockfile (git by recorded `ref`, local by recorded path), verifies the current installation, and builds a local candidate entry.
- File-level diff: A/M/D, line-count changes, unified hunk; pure JS, zero-dependency LCS; limits of 3000 lines / 4M cells / 120 lines per hunk / 300 lines total; binary and over-limit files show metadata + `truncated` only; warns when only line endings differ.
- Audit delta: `added` / `resolved` / `unchanged`; blocks newly added high by default, `--strict` blocks newly added medium; `--accept-risk` allows only this run and writes no allow entry.
- Version history and rollback: `history` / `rollback`; snapshots are stored in `.skilllocks/history/<name>/` with action/parent/entry; defaults to the parent snapshot, `--to` accepts a full id or unique prefix; rollback is allowed only when verify is clean; preserves branch history; failures/rollback use staging+backup atomic replacement.
- `allow`: after human review, accepts one exact finding and writes an `auditAllow` lock entry; bound to rule+file+line+snippetHash+skillIntegrity; audit/test output effective and allowed; not inherited on replacement/upgrade.
- `add --force`: automatically saves a `pre-replace` snapshot when the old installation verifies clean; if the old installation has local changes, does not write history, prints a warning, and then overwrites as before.

**Not in scope (left for later)**

- Automatically following upstream, background auto-updates, remote search/index discovery, and multi-registry federation (v0.5 has delivered the static read-only registry and offline mirror);
- Running evals automatically on upgrade (users run `skilllocks test` themselves after updating);
- Concurrency locks, shared history across projects, remote history sync;
- Machine-readable allow policy files / team policy (delivered in v0.4 as open-source `skilllocks.policy.json`).

## 5.2 Delivered in v0.3: Publisher Signatures and Trust Root

**Problem**: hashes in the lockfile can answer only “Does the installed content equal what was recorded at lock time?”, not “Who approved this lock entry, and is that publisher trusted by the project?” For `git` sources, the commit, `integrity`, and `auditAllow` can all be rewritten by anyone with repository write access.

**In scope**

- `keygen`: generates an Ed25519 key pair (private key in PKCS8 PEM, `0600`; public-key descriptor includes `keyId/algorithm/publicKey/createdAt`; `keyId` is the SHA-256 of the public key’s SPKI DER). Supports `--out` and `SKILLLOCKS_KEY_HOME`.
- `sign`: writes an optional `signature` for a locked skill whose installed content passes `verify`; the signing payload is the UTF-8 bytes of canonical JSON `{format: "skilllocks-signature-v1", name, version, integrity, files}` (`files` sorted by path). `source`, `description`, `auditAllow`, and `signedAt` are excluded from the payload.
- `trust list/add/remove`: project-level `skilllocks.trust.json` (`trustVersion: 1`) that matches trusted public keys exactly by `keyId + algorithm + publicKey`; `trust add` validates only format and keyId, not external identity.
- `verify`/`test --require-signature`: requires every lock entry to have a valid signature from a trusted key. Defaults remain compatible with old projects and allow unsigned entries; however, entries that are signed but **invalid** or whose **signer is untrusted** fail by default (fail-closed). `verify` JSON outputs `signature: {signed, valid, trusted, keyId}` for each entry, and `null` for unlocked directories.
- Upgrade signature semantics: if the candidate content payload matches the current one (for example, only the commit changed), reuse the original signature; if content changes, clear the old signature (`signatureCleared`) rather than incorrectly carrying over the old publisher’s signature; re-signing restores it; `rollback` restores the old signature along with the lock entry, and `allow` does not affect signature validity.
- The composite Action gains a `require-signature` input; README adds a complete “Publisher Signatures and Trusted Keys (v0.3)” section and three limitations.

**Out of scope / boundaries**

- No identity registry, trust discovery, key revocation list, transparency log, trusted timestamps, key rotation protocol, or threshold signatures; removing a public key from the trust store makes old signatures untrusted, but does not retroactively block content already applied.
- Private keys are not encrypted (`0600` file permissions depend on the OS and on users protecting them); the default compatibility policy is unchanged (unsigned entries are still allowed unless `--require-signature` is explicit).
- Signatures do not replace audit, evals, or sandboxing; an attacker who can rewrite both the lockfile and the trust store is still outside local verification, and `keyId` must be checked through an independent trusted channel.

## 5.3 Delivered in v0.4: Team Policy, Audit Plugins, and SARIF

**Problem**: each team defines “must block” differently: some fail only on high, others on medium; some disable a false-positive rule, others retune built-in rules or add checks for their own domain (deployment commands, internal tickets, data fields); CI needs SARIF to send results to GitHub code scanning. Hard-coding these in CLI arguments makes them neither committable nor reviewable.

**In scope**

- Team policy `skilllocks.policy.json` (`policyVersion: 1`): `description`, `failOn` (`high` default/`medium`/`low`/`info`/`none`), `requireSignature` (default `false`), `disabledRules`, `ruleSeverities`, `plugins` (relative to project root; traversal/absolute paths are not allowed). The default file is auto-enabled when present at the project root; `--policy <file>` overrides it explicitly and is resolved relative to the project root. Unknown fields, wrong version/type, unknown rule ids, out-of-bounds paths, and bad plugins all fail immediately.
- `policy [--policy <file>] [--strict] [--json]`: displays the effective policy, source, `failOn`, whether signatures are required, disabled/retuned rules, plugins, and the active rule list; `--strict` only tightens the threshold to at least `medium`.
- Policy integrates with `audit`/`test`/`verify`/`allow`/`upgrade`: `failOn` determines audit/test failure and upgrade blocking; `requireSignature` and `--require-signature` are logically ORed; rule additions, removals, and severity changes apply consistently to allow matching, audit output, SARIF, and upgrade audit deltas.
- Audit plugins (ESM): default-export a rule array or `{name?, rules}`; each rule has `id`, `severity` (high/medium/low/info), `message`, and exactly one matching method: `pattern` (+ optional `flags` i/m/s/u), `re` (g/y forbidden), or `test(line, ctx)` (returns `true`/a non-empty string/a falsy value). `ctx` is `{skill, file, line, raw, decoded}`; `line` is a 1-based line number, `raw` is the original line, and `decoded` is text with control characters made visible. Conflicts with built-in or other plugin rules, duplicate ids, empty plugins, etc. fail closed; finding JSON includes a `plugin` field.
- SARIF 2.1.0: `verify`/`audit`/`test`/`upgrade` all support `--sarif <file>` and write a report whether they pass or fail, without changing exit codes/text/`--json` behavior. The report includes the tool driver (name/version/informationUri/deduplicated rules), invocations executionSuccessful, properties ok/resultCount, relative URIs (`skills/<name>/<file>`, `%SRCROOT%`, URI encoding), line numbers and snippet, and `partialFingerprints["skilllocks/v1"]` (SHA-256). Severity mapping is high→error, medium→warning, low/info→note; verify uses `VERIFY-<TYPE>`, test frontmatter uses `TEST-FRONTMATTER`, evals use `TEST-EVAL`, upgrade’s newly added blocking findings use the rule id, and errors use `UPGRADE-ERROR`.
- The composite Action gains inputs `policy`, `upgrade-check` (read-only, default false), `sarif-file`, and `upload-sarif` (default false; requires `security-events: write`), plus output `sarif-file`; README adds policy, plugin, SARIF, and CI examples; `examples/policy/` provides copy-ready policy and plugin examples.
- Tests add 3 end-to-end cases, for 20 total (19 pass locally + 1 git transport case skipped automatically in the sandbox).

**Explicitly out of scope / boundaries**

- Plugins are arbitrary JS executed inside the CLI process with the current user’s privileges; policy files and plugins must be reviewed and trusted by the team, and must never be loaded automatically from untrusted skill packages. Plugins provide no sandbox, do not run evals automatically, and do not call an LLM.
- Policy does not support per-skill overrides, remote inheritance, signing, or rule-pack dependency resolution; it cannot promote a plugin to a built-in rule.
- SARIF only converts results; `ok`/`executionSuccessful` reflect policy gating, not a security proof; repository administrators are responsible for code scanning upload permissions and alert visibility.
- Official Marketplace listing must be completed in the GitHub web UI; code/release workflows cannot replace manual confirmation.

## 5.4 Delivered in v0.5: Static Read-Only Registry, Offline Mirror, and Cache

**Problem**: lockfiles, signatures, and policy gates answer “Is it installed correctly, who approved it, and what must the team block?” However, distribution still relies only on git: private/intranet environments, strict egress policies, or offline CI need a hostable read-only catalog for publishing curated skills; cloning upstream again on every `upgrade --check` and `add` is both slow and non-reproducible. Teams do not need another SaaS registry; they need an open artifact that can go on object storage, a static site, or an internal Nginx.

**In scope**

- `registry build [project-dir] --out <dir> [--name <name>] [--append] [--key <file>]`: packages locked, verification-clean skills from the publishing project into a static read-only registry artifact: `index.json` + `packages/<name>/<version>/` (files stored at their original relative paths, not as tarballs). Before publishing, it checks the lockfile, clean `verify` of the installed content, and that each `SKILL.md` frontmatter `name`/`version` matches the lock entry. Versions are immutable once published: the same version with the same content is idempotent, while the same version with different content fails as a conflict; `--append` adds new versions without rewriting existing ones; an empty or nonexistent target can be built directly, while a non-empty target without `--append` refuses to overwrite. `updatedAt` is refreshed only when content changes.
- Index fields: `format: "skilllocks-registry-v1"`, `name`, `updatedAt`, `skills[name] = { description, latest, versions }`; `versions[version] = { version, description, integrity, files, publishedAt, signature? }`. `files` maps relative paths to SHA-256 and is consistent with `integrity`; entries themselves contain no tarball URL or semver metadata.
- Optional Ed25519 entry signatures: `--key <file>` directly re-signs each published entry with the given private key (the publishing project does not need to run `sign` first); without `--key`, an existing signature on a lock entry is retained only if cryptographic verification succeeds, and unsigned entries may be published as unsigned. The signature format reuses v0.3’s `skilllocks-signature-v1`, with the UTF-8 bytes of canonical JSON `{format, name, version, integrity, files}` as payload; the `signature` object includes `format/algorithm/keyId/publicKey/signature/signedAt`. This is a per-entry signature, not a signature over the entire index.
- Consumer side: `skilllocks add registry:<name>[@version] --registry <url|dir>` resolves the registry into a lock entry with `source.type="registry"` and copies package files into `skills/`. For registry sources, `upgrade` defaults to the registry recorded in the lock, which `--registry` can override; version upgrades use `registry:name@version` semantics (exact versions, no semver range resolution). Before downloading entry files, it validates index structure, signatures, and aggregate hashes; signed entries must pass cryptographic verification and their public key must be in the **consumer project’s** `skilllocks.trust.json`, with invalid/untrusted signatures failing immediately (fail-closed); unsigned entries are allowed by default and their `signed` status is shown in output. After writing to the candidate directory, it rechecks per-file SHA-256 and aggregate integrity, rejecting path traversal/symlinks and content over the size limit. `add` itself accepts no `--require-signature`; enforce signatures afterward with `verify/test --require-signature` or policy `requireSignature: true` (policy also constrains `upgrade` candidates).
- `registry info <url|dir> [--offline] [--no-cache] [--cache-dir <dir>] [--json]`: shows the registry name, versions, and skill list. HTTP index reads use ETag conditional-request caching (`If-None-Match`, with 304 reusing the cache), with cache at `<project root>/.skilllocks/cache/` by default; `--offline` allows cache reads only, while `--no-cache` skips cache reads/writes and makes an online request.
- `mirror <url|dir> --out <dir> [--all] [--force] [--offline] [--no-cache] [--cache-dir <dir>]`: mirrors a registry into a local static directory usable offline; fetches only the latest versions by default, `--all` fetches all versions; a non-empty target requires `--force`; the mirror itself is a valid registry consumable directly via `--registry <dir>` or static HTTP. If the offline cache is incomplete, it fails explicitly rather than silently serving an incomplete mirror.
- Total tests: 23 (23 pass, 0 fail locally before this release; new v0.5 cases cover local static registry build→consume→strict signature verification→offline mirror/cache, plus immutable versions/conflicts/untrusted-signature fail-closed). CI runs lint, test, and CLI smoke on Node 20/22/24.

**Explicitly out of scope / boundaries**

- No hosted registry service, accounts/permissions/SSO, online publishing API, search/ranking, comments, or transactions; artifacts are static files hosted by the team (object storage/static site/internal Nginx, etc.).
- No semver range resolution, version withdrawal/revocation lists, global namespace ownership, transparency logs, multi-registry federation, or auto-discovery; `mirror` only copies and verifies, and is not a full registry server.
- Private keys are not encrypted/hosted; `--key` re-signs entries, not the entire index, and does not resolve the identity question of “who operates this registry.” Signatures prove only that an entry payload is endorsed by a trusted key, not audit, evals, or sandboxing; if a publisher’s private key leaks, consumers can remove its public key from the trust store to immediately stop trusting old signatures, but content already applied is not retroactively blocked.
- HTTP caching and mirror guarantee only byte integrity after transport/storage; the index can be replaced wholesale by the host, so consumers must use public keys/repository addresses verified through an independent trusted channel as their trust root. A URL referenced by `registry` itself provides no authentication beyond TLS; TLS is the deployer’s responsibility.
- No LLM-as-judge, no automatic eval runs, and no automatic installation of skills into client directories; these continue to follow the boundaries stated above.

## 6. Key Design Decisions

| Decision | Rationale |
|---|---|
| Zero runtime dependencies, Node ≥ 20, pure ESM | Supply-chain tooling itself must be easy to audit and install; reduces attack surface. |
| Commit the full installed skill tree and the lockfile to the repository | CI can verify offline; reviewers see all content; reduces the risk of “pulling arbitrary code from the network at install time.” |
| Per-file hashes + aggregate hash | File-level hashes localize changes; the aggregate fingerprint helps with listings and quick comparisons. |
| Copy to a staging directory, then atomic rename | A failed `--force` never leaves a half-replaced skill. |
| Reject symlinks | Prevents skill directories from pulling sensitive files outside the workspace into the hash tree/runtime. |
| `audit` is read-only and never executes code | Keeps `audit` safe for untrusted packages; evaluation execution lives separately in `test`. |
| Eval runner uses a separate subprocess + inherited stdio | Skill code does not enter the skilllocks process; long tasks stream output in real time; works in restricted environments. |
| git uses read-only shallow clone and records the commit | Lightweight; the commit is an immutable identifier. `--ref` can be a tag or branch and is ultimately resolved to a commit. |
| Errors yield non-zero exit codes; `--json` is structured | Designed CI/GitHub Action first. |
| Updates are read-only by default; writes require explicit confirmation | `upgrade` defaults to `--check`; `--apply` without `--yes` errors immediately; no background auto-updates. |
| Blocking uses audit deltas rather than absolute counts | Old issues should not cause alarm; but `allow` is bound to the old integrity, so recurrence in a candidate requires re-review and is not inherited. |
| Hard limits on diff | Prevents huge or binary files from overwhelming the terminal/memory; over-limit files show metadata only and are marked `truncated`. |
| History is independent of the lockfile | The lockfile stays committable and deterministic; snapshots and parent pointers live in local `.skilllocks/history`, and nodes are not deleted after rollback, supporting branches and re-upgrades. |
| `allow` is bound to the exact snippet and integrity | Prevents old exemptions from surviving a one-line change; `--accept-risk` is a one-time pass and creates no persistent exemption. |
| Signatures use Ed25519 + canonical JSON payload | Node’s built-in crypto verifies directly with zero runtime dependencies; signing sorted, stable semantic fields keeps lockfile presentation fields or JSON whitespace from affecting verification. |
| Signing is optional, trust is explicit, and the trust store is independent | Old lockfiles and unsigned projects need no migration; `sign` does not equal trust, `trust add` is an explicit human trust decision, and the trust store can be reviewed with the repository. |
| Signed-but-invalid/untrusted fails closed; unsigned remains compatible by default | Only an explicit `--require-signature` covers every skill; any apparently signed entry must genuinely pass cryptographic and trust checks, preventing “fake signatures” from slipping through. |
| Upgrades keep signatures only when the payload is unchanged; rollback restores the original signature | A signature is the publisher’s endorsement of a specific content payload and cannot automatically carry over to new content; rolling back to an old signed state should verify again. |
| Policy is compatible by default, enabled when present, and errors on unknown fields | Old projects without policy behave exactly the same; once a team commits a policy, gates and CI must be reproducible, so typos must fail explicitly rather than silently relaxing rules. |
| Policy files are committed with the repo; plugins are local ESM | Reviewed through PRs like code, auditable, and zero-dependency; plugins are loaded directly as project modules via dynamic `import()`, adding no npm dependencies or subprocess execution channel. |
| Plugin rules share the audit/allow/SARIF pipeline with built-in rules | Team rules are not second-class: they participate equally in scanning, exact `allow`, upgrade delta blocking, and standard alerts; `ctx.line` keeps 1-based line semantics for easy localization. |
| SARIF is written to a separate file; exit codes stay unchanged | Existing scripts and `--json` consumers are unaffected; even a failed gate produces a report for code scanning, so CI failures still show evidence. |
| Code scanning upload is an optional Action input (default false) | Avoids unintentionally requiring `security-events: write` or exposing alerts to unintended repository visibility; enable explicitly when needed. |
| The registry is a static read-only directory artifact, not a hosted service | Teams can put `index.json` + `packages/` directly on a static site, object storage, or internal Nginx, with zero runtime dependencies, no accounts/billing/database, and without making the project take on SaaS operations and trust surface. |
| Registry entries reuse v0.3 signature payloads and the project-level trust store | No second key/identity system is invented for the registry; content signed with `sign` can be published directly, while `--key` is only a convenience for re-signing entries; consumers still explicitly `trust add` the public key, decoupling signatures from host identity. |
| Immutable versions, exact version resolution, no auto-follow | `upgrade --check` plus diff/audit delta are prerequisites of the secure update path; implicitly following latest or semver ranges would undermine eval and gate determinism, so v0.5 allows only explicit version targets. |
| ETag caching and mirror artifacts are isomorphic | Conditional requests save bandwidth when `upgrade --check` repeatedly reads the index; `mirror` copies a remote registry into a directly mountable local artifact, so offline/intranet CI and online consumption share the same resolution and verification path. |

## 7. Success Metrics (30 Days Post-Launch)

- **North Star**: number of locked external skills (non-example entries in `skills.lock.json`).
- 10 repositories adopt lockfile + CI;
- 3 community skill authors accept a PR adding `evals/run.mjs`;
- 5 real user interviews (heavy Agent users/team platform engineers);
- At least 1 high-severity issue found by `audit` in a real community skill (or confirm the rules’ false-positive rate).

## 8. 14-Day Validation Plan

- **Days 1–2**: release v0.1 to GitHub + npm; write the README and record a 60-second demo; post to HN / r/ClaudeAI / r/LocalLLaMA / V2EX / Jike / Juejin.
- **Days 3–5**: manually test 20 popular community skills with `add`, collect `audit` false positives/negatives, and add real cases to the README.
- **Days 6–8**: implement a minimal `upgrade --check` diff prototype; collect feedback from 5 issues to decide whether it should take priority over signatures. **Actually delivered full v0.2.0**: `upgrade --check/--apply`, `history`/`rollback`, `allow`.
- **Days 9–12**: demo to 10 target users and ask, “How did you check the last third-party skill you brought in?”
- **Days 13–14**: retrospective: if fewer than 5 real users try it within 14 days, stop expanding features and fix positioning/distribution first.

## 9. Business Model (Later, Non-Blocking for v0.1)

- Open-source core (Apache-2.0) + adoption first;
- open-core: private registry/hosting, SSO, audit logs, signing-key hosting, remote policy/rule-pack distribution (the open-source core already includes local team policy, plugins, and SARIF);
- Enterprise edition buyer: platform teams already using Agents on internal code/data;
- Not doing for now: transaction commissions, paywalled community.

## 10. Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Each client ships its own lock/skill manager | Marginalization | Keep the format open and portable; prioritize multi-client support; go deeper on audit and evals. |
| Audit false positives cause users to ignore alerts | Rules lose trust | Block only high by default; `allow` records the exact exemption and rationale; `--json` is reviewable; tune against 20 real skills. |
| Audit is easily bypassed | False sense of security | Docs explicitly state heuristic positioning; v0.3 signatures solve only “who endorsed this payload,” not content safety; add sandbox/container execution later; never market “scanned means safe.” |
| Insufficient demand; users consider git submodule sufficient | Growth stagnates | Validate with real poisoning/drift cases and the value of CI gates; 14-day stop-loss. |
| Risk of executing untrusted eval scripts | Security incident | Do not run evals by default; warn in docs; sandbox/container execution later. |
| Name taken/trademark conflict | Release blocked | The original name `skillpack` conflicts with the existing npm package `skillpack@0.1.3`, so the v0.1 release name changed to `skilllocks` (npm checked as available, no GitHub repository with the same name, target `IronWade/skilllocks`); trademark and domain not checked. |

## 11. Milestones

- **M1 (complete)**: v0.1 CLI + end-to-end tests + example skill.
- **M2 (complete)**: GitHub repository, README polish, npm release (`skilllocks@0.1.0`), CI self-testing.
- **M3 (complete)**: GitHub Action, real-world 20-skill compatibility test report, `upgrade --check/--apply`, `allow`.
- **M4 (v0.2 complete)**: version history and rollback, secure incremental upgrades, 14 end-to-end cases (13 pass + 1 git transport case auto-skipped in this sandbox).
- **M5 (v0.3 complete)**: Ed25519 publisher signatures and project-level trust root (`keygen`/`sign`/`trust`/`--require-signature`, upgrade/rollback signature semantics, Action `require-signature` input), 3 new end-to-end cases (17 total, 16 pass + 1 git transport case auto-skipped in this sandbox).
- **M6 (complete)**: v0.4 committable team policy file, audit rule plugin support, SARIF 2.1.0 output, and new composite Action inputs; 20 tests (19 pass + 1 git transport case skipped in the sandbox). GitHub Marketplace listing still requires web UI action.
- **M7 (v0.5 complete)**: static read-only registry (`registry build/info`, `registry:` source for `add`/`upgrade`, per-entry Ed25519 signatures and trust verification), HTTP ETag cache, offline mirror; 3 new end-to-end cases (23 total, 23 pass / 0 fail locally before this release).
- **M8 (later, pending real feedback)**: prioritize calibration on real false positives/negatives, registry index rollback protection/withdrawal mechanisms, and more hosting examples, then evaluate multi-registry federation, auto-discovery, and sandboxed evals; do not expand platform features first.
