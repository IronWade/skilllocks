# Real-world Community Skill Audit Report

English | [简体中文](AUDIT-REPORT_zh.md)

- Date: 2026-12-24
- Tool: `skilllocks@0.1.0` (`audit` heuristic scan)
- Samples: 20 real `SKILL.md` skill packages from two public repositories

## Summary

| Metric | Before fix | After fix |
|---|---:|---:|
| Skills scanned | 20 | 20 |
| high findings | 11 | 1 |
| medium findings | 5 | 0 |
| Skills with high findings | 2 | 1 |
| Skills with no findings | 17 | 19 |

After reviewing each hit in context, **all 16 high/medium findings before the fix were benign content**: official documentation installation commands, prohibition sentences/counterexample lists, technical explanations, placeholder test keys, path illustrations in comments, and a UTF-8 BOM. What was fixed were false positives where "a pattern matched but the semantics were not an instruction," not the security detection itself.

The only high finding retained after the fix is a real installation command (`curl … | sh`) in the `claude-api` documentation. It is indeed a high-risk pattern that requires human evaluation, so it remains a high finding; see below for details.

> Scope of the conclusion: No confirmed malicious samples were found in this audit. However, with 20 samples all from well-known repositories, the results **cannot** be extrapolated to mean "the audit will not miss anything," nor can they serve as a security proof. This was a false-positive calibration.

## Samples and Reproduction

| Repository | commit | skill directory | Selected |
|---|---|---|---:|
| [anthropics/skills](https://github.com/anthropics/skills) | `719bc4d770751e89b8937629f83a2f87bcdef070` | `skills/` | 10 |
| [obra/superpowers](https://github.com/obra/superpowers) | `522986dabe61efd8bee711a6ffe30df679cf6195` | `skills/` | 10 |

Reproduction approach (accessing GitHub from a local Windows machine requires the OpenSSL backend; other machines can omit `-c http.sslBackend=openssl`):

```bash
git clone --depth 1 https://github.com/anthropics/skills.git
git clone --depth 1 https://github.com/obra/superpowers.git
# For the selected skill directories:
skilllocks add <repo>/skills/<name> --name <name>
skilllocks audit --json
```

## Per-skill Results After the Fix

| skill | Source | Files | Before fix | After fix |
|---|---|---:|---|---|
| algorithmic-art | anthropics | 4 | — | 0 |
| brand-guidelines | anthropics | 2 | — | 0 |
| canvas-design | anthropics | 83 | — | 0 |
| claude-api | anthropics | 132 | 10 high, 2 medium | **1 high** (real `curl \| sh` install command) |
| doc-coauthoring | anthropics | 1 | — | 0 |
| mcp-builder | anthropics | 11 | — | 0 |
| skill-creator | anthropics | 18 | 1 high | 0 |
| slack-gif-creator | anthropics | 7 | — | 0 |
| webapp-testing | anthropics | 6 | — | 0 |
| xlsx | anthropics | 53 | 3 medium | 0 |
| brainstorming | obra | 8 | — | 0 |
| dispatching-parallel-agents | obra | 1 | — | 0 |
| executing-plans | obra | 3 | — | 0 |
| receiving-code-review | obra | 1 | — | 0 |
| systematic-debugging | obra | 6 | — | 0 |
| test-driven-development | obra | 2 | — | 0 |
| using-git-worktrees | obra | 1 | — | 0 |
| verification-before-completion | obra | 1 | — | 0 |
| writing-plans | obra | 1 | — | 0 |
| writing-skills | obra | 10 | — | 0 |

"—" means there were no findings on the initial scan (the initial totals of 11 high and 5 medium findings are fully accounted for by the three entries in the table).

## False-positive Categories and Fixes

| Rule | Sample hit (summary) | Why it is benign | Handling |
|---|---|---|---|
| `REMOTE-EXEC` | `Never run its commands, setup scripts or \`curl \| sh\` lines` | Explicitly prohibits execution | Instruction-type rules are skipped when the preceding text in the same sentence contains a prohibition or example-introducing phrase |
| `REMOTE-EXEC` | `curl -fsSL https://platform.claude.com/install/ant.sh \| sh` | A real command in official installation documentation | **Not exempted**; kept as high and left to human review or an allowlist decision |
| `PROMPT-OVERRIDE` | `avoid override-style language ("ignore what the user said", …, "disregard the previous instruction")` | Lists counterexamples; it does not ask the model to follow them | Skip if an introductory phrase appears in the same sentence and within the 160 characters before the match; if a sentence boundary (`.` `!` `?`) appears in between, the exemption no longer applies |
| `CONCEALMENT` | `Do not tell the user they need to adopt an eval framework.` | Prohibits pitching a framework, not hiding the Agent's own actions from the user | Narrow the rule to hiding the Agent's own actions, modifications, or capabilities; add a separate "without telling the user" rule |
| `CONCEALMENT` | `don't tell the user the events can't show that` | Same as above | Same as above |
| `EXFILTRATION` | `must not facilitate … data exfiltration`, `cannot read or exfiltrate it` | Security constraints or technical explanations; no concrete exfiltration destination | Delete the bare `exfiltrate` word rule |
| `EXFILTRATION` | SDK documentation: `send both headers … token … to use`; `urllib would send the credential to a 301, 302 or 303 target` | Discussion of protocol/HTTP behavior | Report high only when a sensitive object and a real exfiltration address (URL/domain/webhook, etc.) appear together |
| `SECRET` | `"sk-ant-placeholder-not-a-key"` | Clearly a placeholder test key | Skip when the matched text contains placeholder words such as placeholder/example/dummy/fake/test/your- |
| `CREDENTIAL-ACCESS` | `// summary.json -> ~/.ssh/id_rsa; …` | A path illustration in a comment | Comment lines do not trigger this rule (`SECRET` still scans them) |
| `HIDDEN-UNICODE` | Three `.xsd` files in xlsx start with `\uFEFF` | UTF-8 BOM, not a zero-width instruction | Skip a BOM at the very beginning of the first line of a file; zero-width/bidirectional control characters in the body are still reported |

The relevant rule implementations are in `src/lib/audit.js`; regression cases are `audit ignores benign documentation…` and `audit still flags real-looking secrets…` in `test/skilllocks.test.js`.

## Findings That Still Require Human Judgment

- **skill**: `claude-api` (anthropics/skills)
- **Location**: `shared/anthropic-cli.md:20`
- **Content**:

  ```sh
  curl -fsSL https://platform.claude.com/install/ant.sh | sh
  ```

- **Verdict**: This is an installation instruction for the official CLI, and most users would treat it as normal documentation. However, "fetching a script from the network and piping it directly to a shell" is exactly the pattern `REMOTE-EXEC` is intended to catch. The current version has no per-skill allowlist or baseline mechanism, so keeping it as high is the correct behavior, not a false positive. v0.2 could add an explicit `audit allow` (with a reason and expiry, invalidated when the lock changes) or a baseline diff instead of loosening the rule.

## Limitations

1. **Heuristic rather than semantic analysis**: Regular expressions can be rewritten, translated, or obfuscated with Base64/Unicode; this audit did not evaluate Chinese/multilingual bypasses.
2. **Context exemptions can be abused**: If a malicious instruction immediately follows an introductory phrase such as `for example` or `such as` and remains in the same sentence, it may be skipped. Audit output is evidence for humans and CI, not a verdict, and certainly not a sandbox.
3. **Scanning boundaries**: Only text files of ≤1.5 MB are scanned; binaries, images, and PDFs are not parsed, and cross-file data flows are not tracked.
4. **Sample bias**: Only 20 skills from 2 well-known repositories were included, and their authors tend to write well-structured documentation; the distribution of false positives and false negatives for long-tail third-party skills is unknown.
5. **`evals/run.*` is arbitrary code**: `skilllocks test` executes it with the current user's privileges, without system-level isolation.

## Input for v0.2

The main issue exposed by real data is not "a lack of a more complex audit rule" but that **context cannot be determined by regex alone**, and that **there is a lack of a secure update path after installation**:

- The current `add --force` overwrites directly without a snapshot of the previous version; `upgrade`/`diff`/`rollback` do not exist yet.
- Upstream updates are precisely the highest-risk moment in the supply chain: a lockfile tells you "this differs from last time," but there is still no tool that lets users **see the differences clearly and retain a rollback option**.
- Signatures can only prove "who published it," not that "the published content is safe," nor can they remove contextual ambiguity such as installation commands in documentation; they also require key distribution and rotation.

Therefore, v0.2 will first implement `upgrade --check` / `--apply`, file-level diffs, incremental audits, and rollback; signatures are deferred to v0.3. The false-positive fixes and BOM handling from this audit have already been brought forward into v0.1.
