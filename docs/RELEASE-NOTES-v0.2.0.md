# skilllocks v0.2.0

English | [简体中文](RELEASE-NOTES-v0.2.0_zh.md)

Release date: 2026-12-24

A safe update path: review the diff and audit delta before upgrading, apply after human confirmation, and roll back to the previous state if needed.

## Highlights

- `skilllocks upgrade` (defaults to `--check`): re-resolves the locked git/local source and outputs a file-level diff (A/M/D, line-count changes, unified hunks) and an audit delta (added / resolved / unchanged) without modifying any files.
- `skilllocks upgrade --apply --yes`: automatically saves a snapshot of the old state before applying and a new snapshot after success; blocks when the candidate introduces new high findings relative to the current version, and under `--strict` also blocks new medium findings; `--accept-risk` explicitly overrides this for that single apply only.
- `skilllocks history` and `skilllocks rollback <name> [--to <snapshot>]`: local version snapshots, parent links, and branch history; roll back to the previous or a specified snapshot, allowed only when the current installation verifies cleanly.
- `skilllocks allow <skill> <RULE> <file:line> --reason <why>`: after manual review, precisely accept one finding under the current integrity, bound to rule + file + line + snippetHash + skillIntegrity; `audit` and `test` apply it automatically, and `--json` outputs `allowed`.
- `add --force`: automatically saves a `pre-replace` snapshot when the old installation verifies cleanly; prints a warning when there are local modifications (overwrites in a v0.1-compatible way, without saving a dirty state).
- diff and JSON remain zero-dependency; binary/oversized files show metadata only and are marked `truncated`; the audit text scan limit remains 1.5 MB.

## Quick start

```bash
npm install -g skilllocks@0.2.0
skilllocks init
skilllocks add /path/to/skilllocks/examples/demo-skill

# Check only: writes nothing to the project
skilllocks upgrade
skilllocks upgrade my-skill --strict --json

# Apply after human confirmation
skilllocks upgrade --apply --yes my-skill

# View history and roll back
skilllocks history my-skill
skilllocks rollback my-skill
skilllocks rollback my-skill --to s0001-49e058ff

# Precisely accept a false positive
skilllocks allow my-skill REMOTE-EXEC SKILL.md:42 --reason "Manually reviewed against the upstream release page"
skilllocks allow --list
```

In CI (using v0.1.0 still works until the Action is bumped to the new tag; the v0.2.0 Action usage is unchanged):

```yaml
- uses: IronWade/skilllocks@v0.2.0
  with:
    cwd: .
    strict: true
```

## Blocking and allow semantics

- Blocking is computed from findings newly added in the candidate relative to the current effective findings; by default only high blocks, and `--strict` also blocks medium.
- `allow` does not delete the raw finding; it only removes it from the effective set; `allowed` in `--json` lists matched items and their reasons.
- `allow` is bound to the current integrity and exact snippet. Upgrades, replacements, and `add --force` never inherit old allows: if the same finding appears again in a candidate, it blocks as a new high and must be reviewed again.
- `--accept-risk` only allows that single apply; it does not write `auditAllow` and is not automatically saved as an exemption for next time.
- Upgrades do not execute eval scripts; after applying, run `skilllocks test`. Eval scripts are still arbitrary code running with the current user's privileges.

## Upgrading from v0.1.0

- The lockfile format remains `lockfileVersion: 1`; existing `skills.lock.json` files can be used as is.
- Skills installed by v0.1 have no history snapshots. The first `add --force`/`upgrade --apply` first saves the current clean state, after which `rollback` works; a direct `rollback` on the first try reports that there is no history.
- `upgrade` only re-resolves the git/local source recorded in the lockfile; git entries in `source` now record `ref` (`null` if unspecified). Lock entries published by v0.1 without `ref` resolve against the remote default branch.
- The `audit` rules are the same as v0.1.0, and still yield 1 high + 0 medium on the 20 real samples (the remaining high is the `curl | sh` install command in official documentation).

## Verification

- End-to-end tests: 14 cases; on this machine's current sandbox, 13 pass + 1 skipped (only the git-source transport case "local git clone transport is unavailable in this sandbox" is skipped automatically because the environment cannot start MSYS git pipes; a normal development machine/CI should run all 14). Coverage:
  - History and rollback: branch parent pointers, `--to` snapshot selection, refusal to roll back over local modifications;
  - allow: exact binding, `--reason` required, effective in `audit`/`test`, `--list`, non-inheritance across `add --force`;
  - Integration: up-to-date, benign update diff, high-risk blocking, `--accept-risk`, upgrading again after rollback, allow invalidated after upgrade and blocking again;
  - Binary and oversized files show metadata only, hunk caps;
  - git source ref/commit checks (skipped when the sandbox cannot clone).
- `npm run lint` passes; the text output of `upgrade`/`history`/`rollback`/`allow --list` and the 0.2.0 version number were verified manually.
- For the audit calibration report on the 20 real community skills, see [AUDIT-REPORT.md](AUDIT-REPORT.md).

## Known limitations

- `audit` is heuristic evidence, not a sandbox or a verdict; it can be bypassed by rewriting/translation/encoding, and Chinese coverage is limited.
- Still no publisher signatures/identity verification or registry; git sources pin the resolved commit but do not verify author identity. Signatures and trust keys are planned for v0.3.
- History snapshots live only in local `.skilllocks/history/<name>/`; they are not written to the lockfile or synced with the repository, so a clean CI checkout cannot roll back local history.
- Only serial commands and local/git sources are supported; no remote discovery, automatic upstream tracking, or background auto-updates.
- Hidden instructions in binaries/images/PDFs are not parsed; text over 1.5 MB is not audited; binary files or files over 3000 lines show diff metadata only.
- Lockfiles, audit rules, and `allow` are all auditable local files; attackers who can rewrite the whole repository and lockfile are not constrained by these mechanisms.

## License

Apache-2.0
