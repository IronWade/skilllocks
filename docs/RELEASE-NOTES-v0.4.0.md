# skilllocks v0.4.0

English | [简体中文](RELEASE-NOTES-v0.4.0_zh.md)

Release date: 2026-12-24

Team policy, audit plugins, and SARIF: turn "which findings must be blocked" into project configuration that can be committed and reviewed, and send check results into GitHub code scanning.

## Highlights

- **Team policy file**: `skilllocks.policy.json` at the project root (or `--policy <file>`) can configure `failOn`, `requireSignature`, `disabledRules`, `ruleSeverities`, and `plugins`; it takes effect whenever present, and unknown fields/types/rule references always error instead of silently relaxing gates.
- **`skilllocks policy [--policy <file>] [--strict] [--json]`**: shows the currently effective policy source, failure threshold, signature requirement, disabled and re-leveled rules, plugins, and the effective rule list.
- **Policy applies to all gates**: `audit`/`test` decide failure according to the policy's `failOn`; `verify`/`test` honor `requireSignature`; `allow`, `upgrade` audit delta and blocking, JSON/SARIF all use the same rule set and levels; `--strict` only tightens the threshold to at least `medium` and never loosens a stricter policy.
- **Audit rule plugins**: an ESM module default-exports an array of rules or `{ name?, rules }`; a rule can use `pattern` (+ optional `flags`), `re` (`RegExp`, `g`/`y` forbidden), or a `test(line, ctx)` function (returning `true`, a custom non-empty message, or a falsy value). Plugin rules participate in scanning, precise `allow`, upgrade blocking, and SARIF; conflicts with built-in rules, duplicate ids, empty plugins, bad regexes, etc. are fail-closed.
- **SARIF 2.1.0 output**: `verify`, `audit`, `test`, and `upgrade` all support `--sarif <file>`; a report is written whether the command passes or fails, and exit codes and `--json`/text behavior are unchanged. It includes the tool driver, deduplicated rules, relative URIs, line numbers/snippets, `partialFingerprints`, `properties.ok/resultCount`; `high→error`, `medium→warning`, `low|info→note`.
- **New composite Action inputs**: `policy`, `upgrade-check` (default `false`, runs only the read-only `upgrade --check`), `sarif-file`, `upload-sarif` (default `false`, requires `security-events: write`); new output `sarif-file`. The README provides a complete workflow example.
- **Examples**: `examples/policy/team-rules.mjs` and `examples/policy/skilllocks.policy.json`; copy them to the project root to try them out.
- **Compatibility**: old projects without a policy file behave exactly as before; `skills.lock.json` and `lockfileVersion: 1` are unchanged.

## Quick start

```bash
npm install -g skilllocks@0.4.0
skilllocks init
skilllocks add /path/to/skilllocks/examples/demo-skill

# After creating skilllocks.policy.json at the project root:
skilllocks policy                 # show effective policy, plugins, and rules
skilllocks policy --json
skilllocks audit --sarif reports/audit.sarif
skilllocks test --sarif reports/test.sarif
skilllocks upgrade --check --sarif reports/upgrade.sarif
```

Policy file example:

```json
{
  "policyVersion": 1,
  "description": "Team Agent Skills gate",
  "failOn": "high",
  "requireSignature": false,
  "disabledRules": ["TEAM-LONG-LINE"],
  "ruleSeverities": { "CREDENTIAL-ACCESS": "high" },
  "plugins": ["tools/team-rules.mjs"]
}
```

Plugin example (`tools/team-rules.mjs`):

```js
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

`test(line, ctx)` receives `ctx` as `{ skill, file, line, raw, decoded }`: `line` is the 1-based line number, `raw` is the raw line, and `decoded` is the text after hidden control characters are turned into visible form.

## Team policy semantics

| Field | Description |
|---|---|
| `policyVersion` | Required; currently only `1` is accepted |
| `description` | Optional string, for documentation only |
| `failOn` | `high` (default)/`medium`/`low`/`info`/`none`; findings at or above this level cause `audit`/`test` to fail and participate in `upgrade` blocking; `--strict` tightens the effective threshold to at least `medium` |
| `requireSignature` | Boolean, default `false`; when `true`, `verify`/`test` are equivalent to passing `--require-signature`; logically ORed with the CLI flag |
| `disabledRules` | Array of rule ids to disable; built-in or plugin rules; unknown ids error |
| `ruleSeverities` | Re-level built-in or plugin rules to `high`/`medium`/`low`/`info`; unknown ids error |
| `plugins` | Array of ESM module paths relative to the project root; absolute paths and `..` traversal are forbidden; duplicate paths are deduplicated automatically; the module default-exports an array of rules or `{ name?, rules }` |

Policy loading rules:

- Without `--policy`: reads `skilllocks.policy.json` at the project root; if the file does not exist, the built-in default is used (`failOn: high`, no enforced signatures, no plugins), preserving old-project behavior.
- With `--policy <file>`: resolved relative to the project root (or as an absolute path); a missing file errors; it overrides the default policy file.
- Policy field validation failures, unknown rule references, and plugin load/validation failures all make the command exit non-zero instead of falling back to defaults.
- `auditAllow` is still bound to `rule + file + line + snippetHash + skillIntegrity`, and re-leveling by policy does not change the binding conditions; both `allow` lookup of raw findings and subsequent scans use the policy's rule set/levels/plugins.
- Disabled rules do not appear in the effective rules and produce no findings; `allow`, `upgrade`, and SARIF consistently use the rule levels the policy allows.

## SARIF output

```bash
skilllocks verify --sarif reports/verify.sarif
skilllocks audit --sarif reports/audit.sarif
skilllocks test --strict --sarif reports/test.sarif
skilllocks upgrade --check --sarif reports/upgrade.sarif
```

Mapping and structure:

- `$schema = https://json.schemastore.org/sarif-2.1.0.json`, `version = 2.1.0`; `runs[0].tool.driver` contains `name: skilllocks`, the current version, `informationUri`, and the deduplicated rule descriptors referenced by this run.
- `runs[0].invocations[0].executionSuccessful` and `runs[0].properties.ok` indicate whether the gate passed; `properties.resultCount` equals `results.length`.
- Levels: `high → error`, `medium → warning`, `low`/`info → note`; `properties.severity` keeps the original level; `properties.skill` identifies the skill; plugin findings also carry `properties.plugin`.
- For audit findings, `ruleId` is the rule id; `locations[0].physicalLocation.artifactLocation.uri` is `skills/<name>/<file>` relative to the repository root (URI-encoded), with `uriBaseId: "%SRCROOT%"`; when a line number is available, `region.startLine` and `region.snippet.text` are provided.
- `verify` issues are `VERIFY-<TYPE>` (e.g. `VERIFY-MODIFIED`, `VERIFY-EXTRA`, `VERIFY-UNSIGNED`), and file-level issues have a `uri` without a `region`; in `test`, missing frontmatter is `TEST-FRONTMATTER` and eval failure is `TEST-EVAL`; in `upgrade`, each newly blocked finding outputs a result for the corresponding rule, and resolution/execution errors are `UPGRADE-ERROR`.
- Each result carries `partialFingerprints["skilllocks/v1"]` (SHA-256 over `ruleId/skill/file/line/message`) to help GitHub code scanning correlate the same issue; it is not a signature and not a security proof.
- Report paths are relative to the current shell directory, and parent directories are created automatically; `--sarif` can be used together with `--json` (JSON is printed to stdout, SARIF is written to a file). Findings after `allow` no longer appear in reports.

## Using in GitHub Actions

```yaml
permissions:
  contents: read
  security-events: write   # only needed when uploading SARIF
jobs:
  skills:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: IronWade/skilllocks@v0.4.0
        with:
          cwd: .
          strict: true
          require-signature: true
          policy: skilllocks.policy.json
          upgrade-check: true
          upload-sarif: true
```

The Action first runs `test` (verify + signatures + frontmatter + audit/policy + bundled evals); `upgrade-check: true` additionally runs the read-only `upgrade --check` without modifying the repository; `upload-sarif: true` uploads the SARIF generated by test using `github/codeql-action/upload-sarif@v3`. You can also just pass `sarif-file: path/to.sarif` to write it to disk without uploading.

## Upgrading from v0.3.0

- Just `npm install -g skilllocks@0.4.0`; no lockfile or trust store migration is needed.
- Without a policy file, the default behavior of `verify`/`audit`/`test`/`upgrade` is the same as v0.3.0.
- After introducing a policy file, run `skilllocks policy` first to confirm the parsed result; `--strict` can still be used to temporarily tighten the threshold (it never loosens the policy).
- Existing `skilllocks.trust.json`, `auditAllow`, and history snapshots are unaffected; the `upgrade` audit delta now includes policy plugin rules and determines new blockers by policy level.
- Action users can continue to just bump the tag; all new inputs have backward-compatible defaults.

## Security boundaries and known limitations

- Plugins are arbitrary JavaScript that runs inside the `skilllocks` process with the current user's privileges (every command that loads policy calls `import()` on plugins). Only load local plugins that your team has reviewed and trusts; do not configure scripts from untrusted skill packages as policy plugins.
- `audit` is still regex/function heuristics, not a sandbox or a guarantee against prompt injection, and may miss findings or produce false positives; plugins and policy cannot replace eval isolation, permission control, or manual review.
- Policy does not support per-skill overrides, remote inheritance, policy signing, or rule-package dependency resolution; plugin rules cannot be declared as built-in rules. Duplicate/conflicting/invalid plugin configuration fails directly and is never skipped.
- SARIF is only a conversion of this run's results; `ok`/`executionSuccessful` reflect only the gate policy, not content safety. Uploading to code scanning requires `security-events: write` and produces repository-visible alerts; confirm visibility and permissions yourself.
- Commands that support `SARIF` do not change text/`--json` exit code semantics; the `audit` scan limit is still 1.5 MB per text file, and binaries/images/PDFs are not parsed.
- This release does not implement automatic GitHub Marketplace listing, automatically diffing two lock versions on PRs, remote policies/rule packs, or a private registry; these are left to future versions.

## Verification

- `npm run lint` passes (new `src/lib/policy.js`, `src/lib/sarif.js`).
- `npm test`: 20 end-to-end cases; on this machine 19 pass + 1 skipped (only the git-source transport case `local git clone transport is unavailable in this sandbox` is skipped because the environment cannot start local git pipes; a normal development machine or CI should run all 20).
- 3 new cases cover:
  - Policy defaults/explicit policy/invalid configuration/`failOn` levels/`--strict`/disabled rules/re-leveling/signature requirement;
  - Plugin rule (pattern/re/test) scanning, `policy --json`, precise `allow` acceptance, new upgrade blockers, unknown/duplicate/conflicting/broken plugins fail-closed;
  - SARIF 2.1.0 results for verify/audit/test/upgrade, URI encoding, snippet, fingerprint, `policy failOn: none`, tampering, signature failure, eval failure, and new upgrade findings.

## License

Apache-2.0
